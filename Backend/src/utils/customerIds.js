/**
 * Display ID of every customer, mirrored from `customerIds` in frontend/src/utils/constants.js:
 * S001, S002, ... in the order customers took their first plan (cancelled plans count), else
 * C001, C002, ... by the customer's place among all customers. Orders are shown by this ID too.
 * Returns Map customerId -> ID.
 */
export function customerIds(customers = [], subscriptions = []) {
  const first = new Map();
  for (const s of subscriptions) {
    const at = s.createdAt || (s.startDate ? `${s.startDate}T00:00:00` : '');
    const prev = first.get(s.customerId);
    if (prev === undefined || at < prev) first.set(s.customerId, at);
  }
  const number = (letter, i) => `${letter}${String(i + 1).padStart(3, '0')}`;
  const subs = new Map([...first.entries()]
    .sort((a, b) => a[1].localeCompare(b[1]) || String(a[0]).localeCompare(String(b[0])))
    .map(([id], i) => [id, number('S', i)]));
  return new Map([...customers]
    .sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')) || String(a.id).localeCompare(String(b.id)))
    .map((c, i) => [c.id, subs.get(c.id) ?? number('C', i)]));
}

/** What people see for an order: its customer's ID. The stored `order.number` stays unique per order. */
export const orderCode = (d, order) => customerIds(d.customers, d.subscriptions).get(order.customerId) ?? order.number;
