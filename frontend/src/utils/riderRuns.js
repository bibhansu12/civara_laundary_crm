import { dateKey } from './format';

/** When the clothes were collected: the rider's entry, else when the shop received them, else the booked day. */
function pickedUpDay(order) {
  const entry = order.history.find((h) => h.note?.startsWith('Picked up from customer'))
    ?? order.history.find((h) => h.status === 'received');
  return entry ? dateKey(entry.at) : order.pickup.date;
}

/** When the clothes reached the customer, or null if the delivery is not done. */
function deliveredDay(order) {
  const entry = order.history.find((h) => h.status === 'delivered') ?? order.history.find((h) => h.status === 'completed');
  return entry ? dateKey(entry.at) : null;
}

const READY = ['wash_completed', 'ironing', 'ready', 'at_store'];

/**
 * Where one pickup or delivery stands. group: 'done', 'pending' or 'cancelled'.
 * A pending run whose day has passed reads "Late".
 */
function pickupState(o, today) {
  if (o.status === 'cancelled') return { label: 'Cancelled', tone: 'red', group: 'cancelled' };
  if (o.pickup.done) return o.status === 'scheduled' ? { label: 'Picked up · with rider', tone: 'blue', group: 'done' } : { label: 'Picked up · at shop', tone: 'green', group: 'done' };
  return o.pickup.date && o.pickup.date < today ? { label: 'Late · not picked up', tone: 'red', group: 'pending' } : { label: 'Pending pickup', tone: 'amber', group: 'pending' };
}

function deliveryState(o, today) {
  if (o.status === 'cancelled') return { label: 'Cancelled', tone: 'red', group: 'cancelled' };
  const missed = o.delivery.missed ?? [];
  if (deliveredDay(o)) return { label: missed.length ? `Delivered · after ${missed.length} missed ${missed.length === 1 ? 'try' : 'tries'}` : 'Delivered', tone: 'green', group: 'done' };
  const late = o.delivery.date && o.delivery.date < today;
  // Brought back by the rider and not sent out again yet.
  if (missed.length && o.status !== 'out_for_delivery') {
    return { label: `Not delivered · ${missed.at(-1).reason}`, sub: `Next try ${o.delivery.date}${missed.length > 1 ? ` · ${missed.length} missed tries` : ''}`, tone: 'red', group: 'missed' };
  }
  if (o.status === 'out_for_delivery') return { label: late ? 'Out for delivery · late' : 'Out for delivery', tone: late ? 'red' : 'blue', group: 'pending' };
  if (READY.includes(o.status)) return { label: late ? 'Ready · late' : 'Ready to deliver', tone: late ? 'red' : 'amber', group: 'pending' };
  return { label: o.status === 'scheduled' ? 'Not at the shop yet' : 'Washing, not ready', tone: 'gray', group: 'pending' };
}

/**
 * The pickups and deliveries of the Riders page and the Reports: every run given to a rider, done or not. A done run is dated
 * by when it happened, a pending one by its booked day.
 */
export const KINDS = {
  pickup: {
    leg: 'pickup',
    has: (o) => Boolean(o.pickup && (o.pickup.done || o.pickup.riderId)),
    day: (o) => (o.pickup.done && o.status !== 'cancelled' ? pickedUpDay(o) : o.pickup.date),
    state: pickupState,
    riderId: (o) => o.pickup.riderId || '',
  },
  delivery: {
    leg: 'delivery',
    has: (o) => Boolean(o.delivery?.riderId) && !o.delivery.selfPick,
    day: (o) => deliveredDay(o) ?? o.delivery.date,
    state: deliveryState,
    riderId: (o) => o.delivery.riderId || '',
  },
};
