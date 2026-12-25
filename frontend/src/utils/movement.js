import { collectsFromShop, orderAddress, tripOrders } from './constants';

/** The steps clothes go through, in order. Shared by the Clothes movement report and the Riders page. */
export const MOVE_STEPS = [
  { key: 'to_warehouse', label: 'Reached warehouse', tone: 'blue' },
  { key: 'assigned_washing', label: 'Assigned to washing', tone: 'amber' },
  { key: 'to_washing', label: 'Reached washing', tone: 'orange' },
  { key: 'from_washing', label: 'Back from washing', tone: 'purple' },
  { key: 'delivered', label: 'Delivered to customer', tone: 'green' },
  { key: 'self_picked', label: 'Self picked up', tone: 'teal' },
];
// Clothes no longer go back to the store; older ones that did stay in the lists.
export const MOVE_STEP_META = Object.fromEntries([...MOVE_STEPS, { key: 'to_store', label: 'Brought to store', tone: 'gray' }].map((s) => [s.key, s]));

// Status that means a step was reached, for orders the staff moved without a rider's trip.
const ARRIVED = { at_warehouse: 'to_warehouse', washing: 'to_washing', ready: 'from_washing', at_store: 'to_store' };

/**
 * One row per order and step, newest first:
 * { id, step, at, order, customerId, address, riderId (null when no rider carried it), pieces }.
 */
export function clothesMovements(db) {
  const orders = new Map(db.orders.map((o) => [o.id, o]));
  const customers = new Map(db.customers.map((c) => [c.id, c]));
  const rows = [];
  const add = (id, step, at, order, customerId, riderId, pieces) => {
    const customer = customers.get(customerId);
    rows.push({
      id, step, at, order, customerId, riderId: riderId || null, pieces: Number(pieces || order?.totals?.pieces || 0),
      address: order ? orderAddress(order, customer) : customer?.address || customer?.area || '',
    });
  };
  db.warehouseTrips.forEach((t) => {
    if (t.direction === 'to_washing') t.items.forEach((x) => add(`${t.id}-${x.orderId}-given`, 'assigned_washing', t.assignedAt, orders.get(x.orderId), x.customerId, t.riderId, x.pieces));
    if (t.doneAt) tripOrders(t).forEach((x) => add(`${t.id}-${x.orderId}`, t.direction, t.doneAt, orders.get(x.orderId), x.customerId, t.riderId, x.brought));
  });
  db.orders.forEach((o) => {
    const history = o.history ?? [];
    history.forEach((h, i) => {
      const before = history[i - 1]?.status;
      // Clothes brought back after a missed delivery did not come from washing.
      if (!ARRIVED[h.status] || h.tripId || before === h.status || before === 'out_for_delivery') return;
      add(`${o.id}-${i}`, ARRIVED[h.status], h.at, o, o.customerId, null);
    });
    if (!['delivered', 'completed'].includes(o.status)) return;
    const done = history.findLast((h) => h.status === 'delivered') ?? history.find((h) => h.status === 'completed');
    if (done) add(`${o.id}-delivered`, collectsFromShop(o) ? 'self_picked' : 'delivered', done.at, o, o.customerId, collectsFromShop(o) ? null : o.delivery.riderId);
  });
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}
