import { balanceDue } from '../utils/pricing.js';
import { orderKg, pickupKg } from '../utils/riderPay.js';
import { customerIds, orderCode } from '../utils/customerIds.js';
import { ApiError } from '../utils/errors.js';
import { STATUS } from '../models/orderModel.js';
import { dateKey, formatMoney, nowIso, uid } from '../utils/util.js';
import { currentSubscription, shiftDateKey } from '../utils/subscriptions.js';
import { stateRepository } from '../repositories/index.js';
import { findById, insertFront } from '../repositories/collectionRepository.js';
import { applyPayment } from './paymentService.js';
import { addOrder, setStatus } from './orderService.js';
import { needsAccept, notify, notifyAssignedRuns } from './notificationService.js';

// Washed clothes go back to the warehouse (or the store) before a rider takes them to the customer.
const DISPATCHABLE = [STATUS.READY, STATUS.AT_STORE];
/** Pickup history in the frontend looks for this text too. */
const PICKED_UP_NOTE = 'Picked up from customer';

/** Riders may only touch their own runs; the shop can act on any run that has a rider. */
function findRun(d, orderId, leg, actor) {
  const order = findById(d, 'orders', orderId);
  const riderId = order?.[leg]?.riderId;
  if (!order || (actor.role === 'rider' && riderId !== actor.id)) throw ApiError.notFound('This run is not assigned to you.');
  if (!riderId) throw ApiError.badRequest('Assign a rider first.');
  if (leg === 'delivery' && order.delivery.selfPick) throw ApiError.badRequest('The customer collects this order from the shop.');
  return order;
}

const customerName = (d, order) => findById(d, 'customers', order.customerId)?.name ?? 'customer';

function collect(d, order, payment, actor) {
  applyPayment(d, {
    id: payment.id,
    orderId: order.id,
    customerId: order.customerId,
    amount: payment.amount,
    method: payment.method,
    note: payment.note || 'Cash on Delivery',
    kind: 'order',
    actorId: actor.id,
    // Cash stays with the rider until handover, also when the shop records it for the rider.
    heldBy: payment.method === 'cash' ? (actor.role === 'rider' ? actor.id : order.delivery?.riderId ?? null) : null,
  });
}

/** Riders always act for themselves; the shop says which rider it means. */
function riderFor(d, riderId, actor) {
  const rider = findById(d, 'staff', actor.role === 'rider' ? actor.id : riderId);
  if (rider?.role !== 'rider' || !rider.active) throw ApiError.badRequest('Choose a rider first.');
  return rider;
}

/** The work is the rider's only after they accepted it. */
function assertAccepted(leg) {
  if (needsAccept(leg)) throw ApiError.conflict('Accept this work first.');
}

function recordPickup(d, order, pieces, actor) {
  order.pickup.done = true;
  if (pieces) order.pickup.collectedPieces = pieces;
  order.history.push({ at: nowIso(), status: order.status, by: actor.id, note: `${PICKED_UP_NOTE}${pieces ? ` · ${pieces} clothes` : ''}` });
  notify(d, { title: 'Pickup collected', body: `${orderCode(d, order)} from ${customerName(d, order)} is on its way to the shop${pieces ? ` · ${pieces} clothes` : ''}.`, tone: 'blue', link: '/rider' });
}

/** A customer called the rider directly. The counter adds the weight and price when the clothes arrive. */
export function addPickup(draft, actor) {
  return stateRepository.mutate((d) => {
    const rider = riderFor(d, draft.riderId, actor);
    // Same id again: an earlier try was saved but its answer was lost on a weak signal.
    const saved = draft.id ? findById(d, 'orders', draft.id) : null;
    if (saved?.pickup?.riderId === rider.id) return saved;

    const customer = d.customers.find((c) => c.phone === draft.customer.phone)
      ?? insertFront(d, 'customers', { id: uid('cus'), ...draft.customer, createdAt: nowIso() });
    const address = draft.customer.address || customer.address || '';
    const { billing, slots } = d.settings;
    const dueDate = shiftDateKey(draft.date, Number(billing.defaultTurnaround || 0));
    const order = addOrder(d, {
      id: draft.id,
      customerId: customer.id,
      subscriptionId: currentSubscription(d.subscriptions, customer.id)?.id ?? null,
      status: STATUS.SCHEDULED,
      items: [],
      dueAt: new Date(`${dueDate}T18:00:00`).toISOString(),
      pickup: { date: draft.date, slot: draft.slot, address, riderId: rider.id, pieces: draft.collected ? null : draft.pieces, kg: draft.kg ?? null, charge: draft.charge ?? null, done: draft.collected },
      // When the shop books a pickup, the delivery rider is chosen later, after washing.
      delivery: draft.deliverBack
        ? { date: dueDate, slot: (draft.collected ? slots?.[0] : draft.slot) ?? '', address, riderId: actor.role === 'rider' || draft.collected ? rider.id : '', selfPick: false, done: false }
        : null,
      notes: draft.notes,
    }, actor.id);
    if (draft.collected) recordPickup(d, order, draft.pieces, actor);
    return order;
  });
}

/** Take a washed order nobody is delivering yet. One message for every miss, so numbers reveal nothing. */
export function takeDelivery({ number, riderId }, actor) {
  return stateRepository.mutate((d) => {
    const rider = riderFor(d, riderId, actor);
    const order = d.orders.find((o) => o.number.toLowerCase() === number.toLowerCase());
    const leg = order?.delivery;
    if (!leg || leg.selfPick || !DISPATCHABLE.includes(order.status) || (leg.riderId && leg.riderId !== rider.id)) {
      throw ApiError.notFound('No washed home-delivery order with this number is waiting for a rider. Ask the shop.');
    }
    if (leg.riderId) return order;
    leg.riderId = rider.id;
    notifyAssignedRuns(d, order, actor.id, { pickup: order.pickup?.riderId });
    order.history.push({ at: nowIso(), status: order.status, by: actor.id, note: `Delivery taken by ${rider.name}` });
    notify(d, { title: 'Delivery taken', body: `${rider.name} will deliver ${orderCode(d, order)} to ${customerName(d, order)}.`, tone: 'blue', link: '/rider' });
    return order;
  });
}

/** Every finished pickup, delivery, warehouse trip (one row for each order) and task of one rider, newest first. */
export function riderHistory(riderId, actor) {
  const d = stateRepository.rawState();
  const id = actor.role === 'rider' ? actor.id : riderId;
  if (!id) throw ApiError.badRequest('Choose a rider first.');
  const customers = new Map(d.customers.map((c) => [c.id, c]));
  const codes = customerIds(d.customers, d.subscriptions);
  const collected = new Map();
  d.payments.forEach((p) => {
    if (p.by === id && p.kind === 'order') collected.set(p.orderId, (collected.get(p.orderId) ?? 0) + p.amount);
  });

  const rows = [];
  d.warehouseTrips.filter((t) => t.riderId === id && t.doneAt).forEach((t) => t.items.filter((x) => !x.left).forEach((x) => {
    const order = findById(d, 'orders', x.orderId);
    const customer = customers.get(x.customerId);
    rows.push({
      type: t.direction, at: t.doneAt, orderId: x.orderId, number: order?.number ?? '', code: codes.get(x.customerId) ?? '', status: order?.status ?? '',
      customer: customer?.name ?? 'Customer', phone: customer?.phone ?? '', address: '',
      pieces: Number(x.brought ?? x.pieces ?? 0), kg: Number(x.kg || (order && orderKg(d, order)) || 0), collected: 0, due: 0,
    });
  }));
  d.tasks.filter((t) => t.assigneeId === id && t.done && t.doneAt).forEach((t) => rows.push({
    type: 'task', at: t.doneAt, orderId: t.id, number: '', code: '', status: '', customer: t.title, phone: '', address: '', pieces: 0, kg: 0, collected: 0, due: 0,
  }));
  const add = (type, order, at) => {
    const customer = customers.get(order.customerId);
    const delivery = type === 'delivery';
    const counted = order.pickup?.collectedPieces ?? order.pickup?.pieces ?? 0;
    const billed = Number(order.totals?.pieces || 0);
    rows.push({
      type,
      at,
      orderId: order.id,
      number: order.number,
      code: codes.get(order.customerId) ?? order.number,
      status: order.status,
      customer: customer?.name ?? 'Customer',
      phone: customer?.phone ?? '',
      address: order[type].address ?? '',
      pieces: delivery ? billed || counted : counted || billed,
      kg: Number((delivery ? orderKg(d, order) : pickupKg(d, order)) || 0),
      collected: delivery ? collected.get(order.id) ?? 0 : 0,
      due: delivery && order.status !== STATUS.CANCELLED ? balanceDue(order) : 0,
    });
  };
  d.orders.forEach((o) => {
    if (o.pickup?.riderId === id) {
      // pickup.done is also set when a booking is cancelled, so the history entry decides.
      const entry = o.history.find((h) => h.note?.startsWith(PICKED_UP_NOTE)) ?? o.history.find((h) => h.status === STATUS.RECEIVED);
      if (entry) add('pickup', o, entry.at);
    }
    if (o.delivery?.riderId === id && !o.delivery.selfPick) {
      const entry = o.history.find((h) => h.status === STATUS.DELIVERED) ?? o.history.find((h) => h.status === STATUS.COMPLETED);
      if (entry) add('delivery', o, entry.at);
    }
  });
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}

/** The rider has the clothes. The order stays scheduled until the counter counts them. */
export function markPickedUp(orderId, pieces, actor) {
  return stateRepository.mutate((d) => {
    const order = findRun(d, orderId, 'pickup', actor);
    if (order.status !== STATUS.SCHEDULED) throw ApiError.conflict('This pickup is already at the shop.');
    if (order.pickup.done) return order;
    assertAccepted(order.pickup);
    recordPickup(d, order, pieces, actor);
    return order;
  });
}

/** The rider brought the picked up clothes to the store. The counter still weighs and prices them. */
export function dropPickup(orderId, { pieces, kg, note }, actor) {
  return stateRepository.mutate((d) => {
    const order = findRun(d, orderId, 'pickup', actor);
    if (order.status !== STATUS.SCHEDULED) throw ApiError.conflict('This pickup is already at the shop.');
    if (!order.pickup.done) throw ApiError.conflict('Mark the clothes as picked up first.');
    order.pickup.collectedPieces = pieces;
    if (kg) order.pickup.kg = kg;
    order.pickup.dropped = { at: nowIso(), pieces, kg, note, by: actor.id };
    const detail = [`${pieces} clothes`, kg && `about ${kg} kg`, note].filter(Boolean).join(' · ');
    setStatus(d, order, STATUS.RECEIVED, `Pickup arrived · ${detail}`, actor.id);
    notify(d, { title: 'Pickup arrived', body: `${orderCode(d, order)} from ${customerName(d, order)} · ${detail}`, tone: 'green', link: '/orders' });
    return order;
  });
}

export function startDelivery(orderId, actor) {
  return stateRepository.mutate((d) => {
    const order = findRun(d, orderId, 'delivery', actor);
    if (!DISPATCHABLE.includes(order.status)) throw ApiError.conflict('This order is not ready to go out.');
    assertAccepted(order.delivery);
    return setStatus(d, order, STATUS.OUT_FOR_DELIVERY, '', actor.id);
  });
}

/** Hand over the clothes. Cash on Delivery is recorded in the same write; without it the balance stays due. */
export function completeDelivery(orderId, payment, actor) {
  return stateRepository.mutate((d) => {
    const order = findRun(d, orderId, 'delivery', actor);
    if (order.status !== STATUS.OUT_FOR_DELIVERY) throw ApiError.conflict('This order is not out for delivery.');
    if (payment) collect(d, order, payment, actor);
    const due = balanceDue(order);
    setStatus(d, order, STATUS.DELIVERED, due > 0 ? `Payment pending: ${formatMoney(due)}` : payment ? 'Paid on delivery' : '', actor.id);
    notify(d, {
      title: due > 0 ? 'Delivered, payment pending' : 'Order delivered',
      body: `${orderCode(d, order)} for ${customerName(d, order)}${payment ? ` · ${formatMoney(payment.amount)} collected` : ''}${due > 0 ? ` · ${formatMoney(due)} due` : ''}.`,
      tone: due > 0 ? 'amber' : 'green',
      link: '/orders?filter=delivered',
    });
    return order;
  });
}

/**
 * The rider could not hand the clothes over (nobody home, wrong address...). The order goes back
 * to where it left from (warehouse or store) for another try on `date` (default tomorrow); each miss is kept on `delivery.missed`.
 */
export function missDelivery(orderId, { reason, date }, actor) {
  return stateRepository.mutate((d) => {
    const order = findRun(d, orderId, 'delivery', actor);
    if (order.status !== STATUS.OUT_FOR_DELIVERY) throw ApiError.conflict('This order is not out for delivery.');
    const at = nowIso();
    const nextDate = date || shiftDateKey(dateKey(new Date()), 1);
    order.delivery.missed = [...(order.delivery.missed ?? []), { at, reason, by: actor.id }].slice(-20);
    order.delivery.date = nextDate;
    const from = order.history.findLast((h) => h.status !== STATUS.OUT_FOR_DELIVERY)?.status;
    setStatus(d, order, from === STATUS.AT_STORE ? STATUS.AT_STORE : STATUS.READY, `Not delivered: ${reason}`, actor.id);
    notify(d, {
      title: 'Not delivered',
      body: `${orderCode(d, order)} for ${customerName(d, order)} came back: ${reason}. Next try ${nextDate}.`,
      tone: 'red',
      link: '/rider',
    });
    return order;
  });
}

/** Money handed to the rider after the delivery was already completed. */
export function collectAfterDelivery(orderId, payment, actor) {
  return stateRepository.mutate((d) => {
    const order = findRun(d, orderId, 'delivery', actor);
    if (![STATUS.DELIVERED, STATUS.COMPLETED].includes(order.status)) throw ApiError.conflict('Deliver this order first.');
    collect(d, order, payment, actor);
    return order;
  });
}
