import { STATUS } from '../models/orderModel.js';
import { ApiError } from '../utils/errors.js';
import { customerIds, orderCode } from '../utils/customerIds.js';
import { balanceDue } from '../utils/pricing.js';
import { orderKg } from '../utils/riderPay.js';
import { stateRepository } from '../repositories/index.js';
import { findById } from '../repositories/collectionRepository.js';
import { assignRiders, setStatus } from './orderService.js';
import { needsAccept } from './notificationService.js';
import { assignTrip, cancelTrip, dropTrip } from './tripService.js';

/**
 * The warehouse and washing portals. Each place acts only on clothes that are there and on trips
 * that start there or come there. The rules of the steps are those of the order and trip services.
 */

/** Trips each place sends out, and those it receives. */
const SENDS = { warehouse: 'to_washing', washing: 'from_washing' };
const RECEIVES = { warehouse: ['to_warehouse', 'from_washing'], washing: ['to_washing'] };

const only = (place, wanted) => {
  if (place !== wanted) throw ApiError.forbidden(`Only the ${wanted} does this step.`);
};

const TRIPS_AT = { warehouse: ['to_warehouse', 'to_washing', 'from_washing', 'to_store'], washing: ['to_washing', 'from_washing'] };
/** The trip a status stands for when staff moved the order by hand; the same as ARRIVED in frontend/src/utils/movement.js. */
const MOVED = { at_warehouse: 'to_warehouse', washing: 'to_washing', ready: 'from_washing', at_store: 'to_store' };

/** What an order's status change means for this place, or null. */
function stepAt(place, order, entry, before) {
  if (entry.status === before) return null;
  if (place === 'washing' && entry.status === STATUS.WASH_COMPLETED) return 'washed';
  if (place === 'warehouse' && before === STATUS.READY) {
    if (entry.status === STATUS.OUT_FOR_DELIVERY) return 'out_for_delivery';
    if (entry.status === STATUS.DELIVERED) return !order.delivery || order.delivery.selfPick ? 'self_picked' : 'delivered';
  }
  // Clothes brought back after a missed delivery did not come from washing.
  if (entry.tripId || before === STATUS.OUT_FOR_DELIVERY) return null;
  return TRIPS_AT[place].includes(MOVED[entry.status]) ? MOVED[entry.status] : null;
}

/** Everything that came in, was finished or left at this place, newest first: one row for each order and step. No money and no phone numbers. */
export function placeHistory(place) {
  const d = stateRepository.rawState();
  const byId = (list) => new Map(list.map((x) => [x.id, x]));
  const [orders, customers, staff] = [byId(d.orders), byId(d.customers), byId(d.staff)];
  const codes = customerIds(d.customers, d.subscriptions);
  const rows = [];
  const add = (type, at, orderId, customerId, riderId, pieces, kg) => rows.push({
    type, at, orderId, code: codes.get(customerId) ?? '', customer: customers.get(customerId)?.name ?? 'Customer',
    status: orders.get(orderId)?.status ?? '', rider: staff.get(riderId)?.name ?? '', pieces: Number(pieces || 0), kg: Number(kg || 0),
  });
  d.warehouseTrips.filter((t) => t.doneAt && TRIPS_AT[place].includes(t.direction)).forEach((t) => {
    t.items.filter((x) => !x.left).forEach((x) => {
      const order = orders.get(x.orderId);
      add(t.direction, t.doneAt, x.orderId, x.customerId, t.riderId, x.brought ?? x.pieces, x.kg ?? (order && orderKg(d, order)));
    });
  });
  d.orders.forEach((o) => {
    const lastOut = o.history.findLastIndex((h) => h.status === STATUS.OUT_FOR_DELIVERY);
    o.history.forEach((h, i) => {
      const type = stepAt(place, o, h, o.history[i - 1]?.status);
      if (!type) return;
      // After a missed delivery another rider may have taken it, so only the last one is known.
      const riderId = type === 'delivered' || (type === 'out_for_delivery' && i === lastOut) ? o.delivery?.riderId : null;
      add(type, h.at, o.id, o.customerId, riderId, o.totals?.pieces, orderKg(d, o));
    });
  });
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}

/** The orders that are still in `status`; the others moved on another screen and are skipped. */
const ordersIn = (d, ids, status) => ids.map((id) => findById(d, 'orders', id)).filter((o) => o?.status === status);

export function sendTrip(place, trip, actor) {
  if (trip.direction !== SENDS[place]) throw ApiError.forbidden('This trip does not start here.');
  return assignTrip(trip, actor.id);
}

function findTrip(id, directions) {
  const trip = findById(stateRepository.rawState(), 'warehouseTrips', id);
  if (!trip || !directions.includes(trip.direction)) throw ApiError.notFound('Trip not found.');
}

export function cancelPlaceTrip(place, id) {
  findTrip(id, [SENDS[place]]);
  return cancelTrip(id);
}

export function receiveTrip(place, id, body, actor) {
  findTrip(id, RECEIVES[place]);
  return dropTrip(id, body, actor);
}

/** Washing is finished. */
export function markReady(place, ids, actor) {
  only(place, 'washing');
  return stateRepository.mutate((d) => {
    const orders = ordersIn(d, ids, STATUS.WASHING);
    orders.forEach((order) => setStatus(d, order, STATUS.WASH_COMPLETED, 'Ready', actor.id));
    return { updated: orders.length };
  });
}

export function chooseDeliveryRider(place, body, actor) {
  only(place, 'warehouse');
  const d = stateRepository.rawState();
  const ids = ordersIn(d, body.ids, STATUS.READY).map((o) => o.id);
  if (body.leg !== 'delivery' || ids.length === 0) throw ApiError.badRequest('Choose washed orders that are at the warehouse.');
  return assignRiders({ ...body, ids }, actor.id);
}

/** The riders leave with the clothes. Each rider must have accepted the delivery. */
export function sendForDelivery(place, ids, actor) {
  only(place, 'warehouse');
  return stateRepository.mutate((d) => {
    const orders = ordersIn(d, ids, STATUS.READY);
    const waiting = orders.filter((o) => needsAccept(o.delivery));
    if (waiting.length) throw ApiError.conflict(`The rider has not accepted ${waiting.map((o) => orderCode(d, o)).join(', ')} yet.`);
    orders.forEach((order) => setStatus(d, order, STATUS.OUT_FOR_DELIVERY, '', actor.id));
    return { updated: orders.length };
  });
}

/** The customer collects the clothes at the warehouse. Money is taken by the shop, so it must be paid already. */
export function handOver(place, ids, actor) {
  only(place, 'warehouse');
  return stateRepository.mutate((d) => {
    const orders = ordersIn(d, ids, STATUS.READY);
    orders.forEach((order) => {
      if (order.delivery && !order.delivery.selfPick) throw ApiError.badRequest(`${orderCode(d, order)} is for home delivery.`);
      if (balanceDue(order) > 0) throw ApiError.conflict(`${orderCode(d, order)} is not paid yet. The shop takes the payment first.`);
      setStatus(d, order, STATUS.DELIVERED, 'Self picked up', actor.id);
    });
    return { updated: orders.length };
  });
}
