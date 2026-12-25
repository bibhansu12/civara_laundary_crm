import { addDays, dateKey } from './format';
import { customerMoney, moneyOf } from './money';

/**
 * Rules for the Calls page. A customer is "regular" with an active plan, or with at least
 * REGULAR_MIN_ORDERS orders and the last one within REGULAR_WITHIN_DAYS days; everyone else is "rare".
 */
export const REGULAR_MIN_ORDERS = 3;
export const REGULAR_WITHIN_DAYS = 30;

/**
 * Call results. Keep the keys in step with CALL_OUTCOMES in Backend/src/validators/customerValidator.js.
 * `followUpDays` is when to call again (null = never again); `needsNote` makes the note required.
 */
export const CALL_OUTCOMES = [
  { key: 'order_confirmed', label: 'Confirmed order (no pickup)', tone: 'success', followUpDays: 30, hint: 'The customer brings the clothes. Call again in a month if they stop ordering.' },
  { key: 'confirmed', label: 'Confirmed pickup (day and time)', tone: 'success', followUpDays: 30, needsPickup: true, hint: 'Choose when the rider picks up the clothes. Call again in a month if they stop ordering.' },
  { key: 'booked', label: 'Booked a pickup / order', tone: 'success', followUpDays: 30, hint: 'Call again in a month if they stop ordering.' },
  { key: 'interested', label: 'Will order soon', tone: 'primary', followUpDays: 7, hint: 'Check again in a week.' },
  { key: 'call_back', label: 'Call later (asked to call back)', tone: 'warning', followUpDays: 2, hint: 'Pick the day they asked for. They wait under "Call later" until then.' },
  { key: 'no_answer', label: 'No answer', tone: 'gray', followUpDays: 1, hint: 'Try again tomorrow. After 3 missed calls in a row, wait a week.' },
  { key: 'unreachable', label: 'Switched off / not reachable', tone: 'gray', followUpDays: 3, hint: 'Try again in 3 days.' },
  { key: 'complaint', label: 'Had a complaint', tone: 'danger', followUpDays: 1, needsNote: true, hint: 'Write the complaint. Follow up tomorrow once it is sorted.' },
  { key: 'not_interested', label: 'Not interested', tone: 'orange', followUpDays: 90, hint: 'Leave them for 3 months.' },
  { key: 'stop_calling', label: 'Cancel follow-up (do not call again)', tone: 'danger', followUpDays: null, hint: 'They leave the call list and show under "Closed". Log a new call to bring them back.' },
  { key: 'wrong_number', label: 'Wrong number / moved away', tone: 'danger', followUpDays: null, hint: 'They leave the call list. Fix the number in Customers to bring them back.' },
];

export const outcomeMeta = (key) => CALL_OUTCOMES.find((o) => o.key === key) ?? { key, label: key, tone: 'gray', followUpDays: null };

/** Results that mean the customer ordered. */
export const ORDERED_OUTCOMES = new Set(['order_confirmed', 'confirmed', 'booked']);

const MISSED = new Set(['no_answer', 'unreachable']);
/** Results that take the customer off the call list. */
export const CLOSING_OUTCOMES = new Set(['stop_calling', 'wrong_number']);

/** Follow-up date key suggested for a new call with this result, given the earlier calls (newest first). */
export function suggestedFollowUp(outcome, calls = [], now = new Date()) {
  const meta = outcomeMeta(outcome);
  if (meta.followUpDays == null) return '';
  let days = meta.followUpDays;
  if (outcome === 'no_answer') {
    // This call plus two missed ones just before it: stop ringing daily.
    let streak = 1;
    for (const c of calls) {
      if (!MISSED.has(c.outcome)) break;
      streak += 1;
    }
    if (streak >= 3) days = 7;
  }
  return dateKey(addDays(now, days));
}

export const daysSince = (iso, now = new Date()) => (iso ? Math.max(0, Math.floor((now - new Date(iso)) / 86_400_000)) : null);

/**
 * Where a customer stands on the call list:
 * - 'due'    never called, or the follow-up date has come
 * - 'later'  follow-up date still ahead
 * - 'closed' last result was a wrong number or a cancelled follow-up
 */
export function callStatus(customer, today = dateKey(new Date())) {
  const last = customer.calls?.[0];
  if (!last) return 'due';
  if (CLOSING_OUTCOMES.has(last.outcome)) return 'closed';
  if (!last.followUp || last.followUp <= today) return 'due';
  return 'later';
}

/** Per-customer order stats and the regular/rare split. Cancelled orders do not count. */
export function classifyCustomers({ customers, orders, subscriptions, payments }, now = new Date()) {
  const today = dateKey(now);
  const stats = {};
  orders.forEach((o) => {
    if (o.status === 'cancelled') return;
    const s = (stats[o.customerId] ??= { orders: 0, last: null, first: null });
    s.orders += 1;
    if (!s.last || o.createdAt > s.last) s.last = o.createdAt;
    if (!s.first || o.createdAt < s.first) s.first = o.createdAt;
  });
  const onPlan = new Set(subscriptions
    .filter((x) => x.status === 'active' && x.startDate <= today && x.endDate >= today)
    .map((x) => x.customerId));

  const money = customerMoney(orders, subscriptions, payments);
  const regular = [];
  const rare = [];
  customers.forEach((c) => {
    const s = stats[c.id] ?? { orders: 0, last: null, first: null };
    const idle = daysSince(s.last, now);
    const row = { ...c, ...s, totalMoney: moneyOf(money, c.id).total, idle, onPlan: onPlan.has(c.id), status: callStatus(c, today) };
    const isRegular = row.onPlan || (s.orders >= REGULAR_MIN_ORDERS && idle !== null && idle <= REGULAR_WITHIN_DAYS);
    if (isRegular) regular.push(row);
    else rare.push({ ...row, reason: rareReason(row) });
  });
  regular.sort((a, b) => b.orders - a.orders || (b.last ?? '').localeCompare(a.last ?? ''));
  return { regular, rare };
}

function rareReason(c) {
  if (!c.orders) return 'No orders yet';
  const last = `last ${c.idle === 0 ? 'today' : `${c.idle} day${c.idle === 1 ? '' : 's'} ago`}`;
  return `${c.orders} order${c.orders === 1 ? '' : 's'} · ${last}`;
}

/** Call-list order: follow-ups that are due (oldest first), then never-called customers with the biggest bills. */
export function compareForCalling(a, b) {
  const fa = a.calls?.[0]?.followUp ?? '';
  const fb = b.calls?.[0]?.followUp ?? '';
  if (fa && fb) return fa.localeCompare(fb);
  if (fa || fb) return fa ? -1 : 1;
  return b.totalMoney - a.totalMoney || (a.last ?? '').localeCompare(b.last ?? '');
}
