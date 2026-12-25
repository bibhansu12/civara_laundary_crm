// Monthly plan rules. Mirrors Backend/src/utils/subscriptions.js.

const pad = (n) => String(n).padStart(2, '0');
const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;

/** Today's date in Nepal, so plans start and end correctly whatever timezone this runs in. */
export function shopToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

export function shiftDateKey(key, days) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Last day of a one-month plan: 15 Jan runs to 14 Feb, 31 Jan runs to the end of February. */
export function planEndDate(start) {
  const [y, m, d] = start.split('-').map(Number);
  const year = m === 12 ? y + 1 : y;
  const month = m === 12 ? 1 : m + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (d > lastDay) return `${year}-${pad(month)}-${pad(lastDay)}`;
  return shiftDateKey(`${year}-${pad(month)}-${pad(d)}`, -1);
}

/** active | upcoming | expired | ended (replaced early) | cancelled */
export function subscriptionState(sub, today = shopToday()) {
  if (sub.status !== 'active') return sub.status;
  if (sub.startDate > today) return 'upcoming';
  return sub.endDate < today ? 'expired' : 'active';
}

export function currentSubscription(subscriptions, customerId, today = shopToday()) {
  return subscriptions.find((s) => s.customerId === customerId && subscriptionState(s, today) === 'active') ?? null;
}

/** Usage always comes from the linked orders, so cancelling or deleting one gives its kg and pickup back. */
export function subscriptionUsage(sub, orders, exceptOrderId = null) {
  const linked = orders.filter((o) => o.subscriptionId === sub.id && o.status !== 'cancelled' && o.id !== exceptOrderId);
  const kgUsed = round2(linked.reduce((sum, o) => sum + Number(o.totals?.planWeight || 0), 0));
  const pickupsUsed = linked.filter((o) => o.totals?.planPickup).length;
  return {
    kgUsed,
    kgLeft: Math.max(0, round2(sub.kgLimit - kgUsed)),
    pickupsUsed,
    pickupsLeft: Math.max(0, sub.pickupLimit - pickupsUsed),
  };
}

/** What a customer has paid on a plan so far, and what is still owed on it. */
export function subscriptionMoney(sub, payments) {
  const paid = payments.reduce((sum, p) => (p.kind === 'subscription' && p.subscriptionId === sub.id ? sum + Number(p.amount || 0) : sum), 0);
  return { paid, due: sub.status === 'cancelled' ? 0 : Math.max(0, Number(sub.price || 0) - paid) };
}

export const subscriptionDues = (subscriptions, payments, customerId = null) => subscriptions
  .reduce((sum, s) => (!customerId || s.customerId === customerId ? sum + subscriptionMoney(s, payments).due : sum), 0);

/* Display helpers (frontend only) */

export const SUBSCRIPTION_STATE_META = {
  active: { label: 'Active', tone: 'green' },
  upcoming: { label: 'Upcoming', tone: 'blue' },
  expired: { label: 'Expired', tone: 'gray' },
  ended: { label: 'Replaced', tone: 'gray' },
  cancelled: { label: 'Cancelled', tone: 'red' },
};

export function daysLeft(sub, today = shopToday()) {
  const days = Math.round((Date.parse(sub.endDate) - Date.parse(today)) / 86400000);
  return days <= 0 ? 'Ends today' : `${days} ${days === 1 ? 'day' : 'days'} left`;
}

const LOW_KG_SHARE = 0.2;
const LAPSED_DAYS = 30;

/** The customer's most recent plan that is running or has run out, used to offer a renewal. */
export function latestSubscription(subscriptions, customerId, today = shopToday()) {
  return currentSubscription(subscriptions, customerId, today)
    ?? subscriptions
      .filter((s) => s.customerId === customerId && subscriptionState(s, today) === 'expired')
      .sort((a, b) => b.endDate.localeCompare(a.endDate))[0]
    ?? null;
}

/** Why this customer should renew now, or null when there is nothing to do. */
export function renewalReason(sub, subscriptions, orders, today = shopToday()) {
  const state = subscriptionState(sub, today);
  if (!['active', 'expired'].includes(state)) return null;
  const hasLater = subscriptions.some((s) => s.id !== sub.id && s.customerId === sub.customerId
    && s.status === 'active' && s.startDate > sub.startDate);
  if (hasLater) return null;
  if (state === 'expired') {
    const days = Math.round((Date.parse(today) - Date.parse(sub.endDate)) / 86400000);
    return days <= LAPSED_DAYS ? `Ended ${days} ${days === 1 ? 'day' : 'days'} ago` : null;
  }
  const { kgLeft } = subscriptionUsage(sub, orders);
  if (kgLeft <= 0) return 'All kg used';
  if (isExpiringSoon(sub, subscriptions, today)) return daysLeft(sub, today);
  return kgLeft <= sub.kgLimit * LOW_KG_SHARE ? `Only ${kgLeft} kg left` : null;
}

/** Plans to renew, soonest end first. */
export function renewalsDue(subscriptions, orders, today = shopToday()) {
  return subscriptions
    .map((sub) => ({ sub, reason: renewalReason(sub, subscriptions, orders, today) }))
    .filter((x) => x.reason)
    .sort((a, b) => a.sub.endDate.localeCompare(b.sub.endDate));
}

/** Ends within a week and the customer has no later plan queued. */
export function isExpiringSoon(sub, subscriptions, today = shopToday()) {
  return subscriptionState(sub, today) === 'active'
    && sub.endDate <= shiftDateKey(today, 7)
    && !subscriptions.some((s) => s.customerId === sub.customerId && s.status === 'active' && s.startDate > sub.endDate);
}
