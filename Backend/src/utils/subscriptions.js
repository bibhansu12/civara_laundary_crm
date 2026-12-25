// Monthly plan rules. Mirrors frontend/src/utils/subscriptions.js.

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
