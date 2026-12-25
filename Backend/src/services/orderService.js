import { dateKey, formatMoney, formatSlot, nowIso, uid } from '../utils/util.js';
import { balanceDue, computeTotals, tripFees, tripKey, tripOptions } from '../utils/pricing.js';
import { subscriptionState, subscriptionUsage } from '../utils/subscriptions.js';
import { orderCode } from '../utils/customerIds.js';
import { earnOnStatus, refreshPickupEarning } from '../utils/riderPay.js';
import { releaseFromTrips } from '../utils/trips.js';
import { ApiError } from '../utils/errors.js';
import { STATUS, PRICING_ORDER_FIELDS, buildOrderRecord } from '../models/orderModel.js';
import { stateRepository } from '../repositories/index.js';
import { findById, idExists, insertFront, removeById } from '../repositories/collectionRepository.js';
import { ORDER_STATUS_KEYS } from '../utils/util.js';
import { applyPayment } from './paymentService.js';
import { needsAccept, notify, notifyAssignedRuns, notifyChargeChanged, notifyCod } from './notificationService.js';

const catalogOf = (d) => ({ services: d.services, addons: d.addons, billing: d.settings.billing });

/** Self pick and rider assignment are mutually exclusive; self pick always wins. */
function normalizeDeliveryLeg(leg) {
  if (!leg) return leg;
  const next = { ...leg, selfPick: Boolean(leg.selfPick) };
  if (next.selfPick) next.riderId = '';
  return next;
}

/** Payment and rider rules enforced on the server as well as in the UI. */
function assertFulfilmentRules(order, status) {
  const delivery = order.delivery;
  if (status === STATUS.OUT_FOR_DELIVERY) {
    if (!delivery || delivery.selfPick) throw ApiError.badRequest('Self pick orders do not go out for delivery.');
    if (!delivery.riderId) throw ApiError.badRequest('Assign a rider before dispatching.');
    if (needsAccept(delivery)) throw ApiError.conflict('The rider has not accepted this delivery yet.');
  }
  if (status === STATUS.DELIVERED || status === STATUS.COMPLETED) {
    if (delivery && !delivery.selfPick && !delivery.riderId) {
      throw ApiError.badRequest('Assign a rider or choose Self pick before handing over this order.');
    }
    if (delivery && !delivery.selfPick && needsAccept(delivery)) throw ApiError.conflict('The rider has not accepted this delivery yet.');
    if (delivery?.selfPick && balanceDue(order) > 0) {
      throw ApiError.badRequest('Self pick orders must be paid in full before handover.');
    }
  }
}

/** A plan can only be put on an order of its own customer while it is running. */
function assertSubscription(d, order) {
  if (!order.subscriptionId) return;
  const sub = findById(d, 'subscriptions', order.subscriptionId);
  if (!sub) throw ApiError.badRequest('That subscription no longer exists.');
  if (sub.customerId !== order.customerId) throw ApiError.badRequest('That subscription belongs to a different customer.');
  if (subscriptionState(sub) !== 'active') throw ApiError.badRequest('That subscription is not active today.');
}

/** Apply an edit, dropping the plan when the order moves to another customer. */
function assignPatch(d, order, patch) {
  const previousCustomer = order.customerId;
  const previousSubscription = order.subscriptionId ?? null;
  const riderCount = order.pickup?.collectedPieces;
  const dropped = order.pickup?.dropped;
  const missed = order.delivery?.missed;
  const legs = { pickup: order.pickup, delivery: order.delivery };
  Object.assign(order, patch);
  // The rider's own count, drop at the store and missed deliveries cannot be changed by editing the order.
  if (patch.pickup && riderCount) order.pickup = { ...order.pickup, collectedPieces: riderCount };
  if (patch.pickup?.done && dropped) order.pickup = { ...order.pickup, dropped };
  if (patch.delivery && missed?.length) order.delivery = { ...order.delivery, missed };
  // Same rider: keep when they got the run and when they accepted it.
  ['pickup', 'delivery'].forEach((leg) => {
    const old = legs[leg];
    if (patch[leg]?.riderId && old?.assignedAt && old.riderId === patch[leg].riderId) {
      order[leg] = { ...order[leg], assignedAt: old.assignedAt, acceptedAt: old.acceptedAt ?? null };
    }
    if (patch[leg] && old?.rejected && !patch[leg].riderId) order[leg] = { ...order[leg], rejected: old.rejected };
  });
  const moved = order.customerId !== previousCustomer;
  if (moved && patch.subscriptionId === undefined) order.subscriptionId = null;
  if (moved || order.subscriptionId !== previousSubscription) assertSubscription(d, order);
}

const ridersOf = (order) => ({ pickup: order.pickup?.riderId, delivery: order.delivery?.riderId });

/** A new rider, date or address never changes the bill; adding or removing a run or its charge does. */
function changesBill(patch, before, order) {
  return PRICING_ORDER_FIELDS.some((field) => field in patch
    && (['pickup', 'delivery'].includes(field) ? before !== tripKey(order) : true));
}

/** Recalculate an order's bill from its items, discounts, coupon and delivery. */
export function recalc(d, order) {
  const coupon = order.couponCode ? d.coupons.find((c) => c.code === order.couponCode) : null;
  const sub = order.subscriptionId ? findById(d, 'subscriptions', order.subscriptionId) : null;
  order.totals = computeTotals(order.items, catalogOf(d), {
    express: order.express,
    discountType: order.discountType,
    discountValue: order.discountValue,
    coupon,
    extraCharge: order.extraCharge,
    plan: sub ? subscriptionUsage(sub, d.orders, order.id) : null,
    ...tripOptions(order),
  });
  order.total = order.totals.total;
}

/** Status transition with history, pickup/delivery flags, loyalty points and ready notification. */
export function setStatus(d, order, status, note = '', actorId = null) {
  if (!order || order.status === status) return order;
  if (!ORDER_STATUS_KEYS.includes(status)) throw ApiError.badRequest('Unknown order status.');
  assertFulfilmentRules(order, status);
  const from = order.status;
  order.status = status;
  order.history.push({ at: nowIso(), status, by: actorId, note: note || '' });
  releaseFromTrips(d, order);
  earnOnStatus(d, order, from);
  if (from === STATUS.SCHEDULED && order.pickup) order.pickup.done = true;
  // The plan may have been used elsewhere while this order was cancelled.
  if (from === STATUS.CANCELLED && order.subscriptionId) recalc(d, order);
  if (status === STATUS.DELIVERED || status === STATUS.COMPLETED) {
    if (order.delivery) order.delivery.done = true;
    order.rack = '';
    const customer = findById(d, 'customers', order.customerId);
    if (customer && !order.pointsAwarded) {
      customer.points = Number(customer.points || 0) + Math.floor(Number(order.total || 0) / 100) * Number(d.settings.billing.loyaltyEarnPer100 || 0);
      order.pointsAwarded = true;
    }
  }
  if (status === STATUS.OUT_FOR_DELIVERY) notifyCod(d, order, actorId);
  // The order editor saves the pickup first and this status after it, so the rider is asked here.
  if (status === STATUS.SCHEDULED) notifyAssignedRuns(d, order, actorId, ridersOf(order));
  if (status === STATUS.READY) {
    const customer = findById(d, 'customers', order.customerId);
    notify(d, {
      title: 'Order ready',
      body: `${orderCode(d, order)} for ${customer?.name ?? 'customer'} is ready${order.rack ? ` on rack ${order.rack}` : ''}.`,
      tone: 'purple',
      link: '/orders',
    });
  }
  return order;
}

function assertCustomer(d, customerId) {
  if (!findById(d, 'customers', customerId)) throw ApiError.badRequest('Choose a customer first.');
}

/* ------------------------------------------------------------------ */
/* Create                                                              */
/* ------------------------------------------------------------------ */

export function createOrder(draft, actorId) {
  return stateRepository.mutate((d) => addOrder(d, draft, actorId));
}

/** Create an order inside a write that is already running. */
export function addOrder(d, draft, actorId) {
  const customer = findById(d, 'customers', draft.customerId);
  if (!customer) throw ApiError.badRequest('Choose a customer first.');
  if (draft.id && idExists(d, 'orders', draft.id)) throw ApiError.conflict('An order with this id already exists.');

  const n = d.settings.billing.nextNumber;
  d.settings.billing.nextNumber = n + 1;
  const status = draft.status ?? STATUS.RECEIVED;
  const delivery = normalizeDeliveryLeg(draft.delivery);
  const order = buildOrderRecord({
    id: draft.id ?? uid('ord'),
    number: `${d.settings.billing.prefix}-${n}`,
    draft: { ...draft, delivery },
    actorId,
    at: nowIso(),
    status,
  });
  assertSubscription(d, order);
  recalc(d, order);
  insertFront(d, 'orders', order);
  if (status !== STATUS.SCHEDULED && order.pickup?.riderId) earnOnStatus(d, order, STATUS.SCHEDULED);

  if (draft.payment && draft.payment.amount > 0 && order.total > 0) {
    applyPayment(d, {
      id: draft.payment.id,
      orderId: order.id,
      customerId: order.customerId,
      amount: Math.min(draft.payment.amount, order.total),
      method: draft.payment.method,
      kind: 'order',
      actorId,
    });
  }
  if (order.delivery?.selfPick && balanceDue(order) > 0) {
    throw ApiError.badRequest('Self pick orders must be paid in full before pickup.');
  }
  if (status === STATUS.SCHEDULED) {
    notify(d, {
      title: 'Pickup booked',
      body: `${customer.name} · ${order.pickup?.slot ? `${formatSlot(order.pickup.slot)} on ` : ''}${order.pickup?.date ?? ''}`,
      tone: 'blue',
      link: '/orders',
    });
  } else {
    notify(d, { title: 'New order', body: `${orderCode(d, order)} for ${customer.name} · ${formatMoney(order.total)}`, tone: 'blue', link: '/orders' });
  }
  notifyAssignedRuns(d, order, actorId);
  return order;
}

/* ------------------------------------------------------------------ */
/* Edit / update                                                       */
/* ------------------------------------------------------------------ */

/** Switching a leg to self pick requires the balance to be cleared in the same update. */
function assertSelfPickSwitch(previous, next) {
  if (next.delivery?.selfPick && !previous?.selfPick && balanceDue(next) > 0) {
    throw ApiError.badRequest('Self pick orders must be paid in full before pickup.');
  }
}

/** PUT semantics: full order edit (editOrder in the store) - recalc + history entry. */
export function editOrder(id, patch, actorId) {
  return stateRepository.mutate((d) => {
    const order = findById(d, 'orders', id);
    if (!order) throw ApiError.notFound('Order not found.');
    if (patch.customerId !== undefined) assertCustomer(d, patch.customerId);
    const previousDelivery = order.delivery ? structuredClone(order.delivery) : null;
    const nextPatch = patch.delivery !== undefined ? { ...patch, delivery: normalizeDeliveryLeg(patch.delivery) } : patch;
    const riders = ridersOf(order);
    const fees = tripFees(order);
    assignPatch(d, order, nextPatch);
    recalc(d, order);
    refreshPickupEarning(d, order);
    assertSelfPickSwitch(previousDelivery, order);
    notifyAssignedRuns(d, order, actorId, riders);
    notifyChargeChanged(d, order, actorId, riders, fees);
    order.history.push({ at: nowIso(), status: order.status, by: actorId, note: 'Order details edited' });
    return order;
  });
}

/** PATCH semantics: partial update (store.update('orders', ...)) - no history entry. */
export function updateOrder(id, patch) {
  return stateRepository.mutate((d) => {
    const order = findById(d, 'orders', id);
    if (!order) throw ApiError.notFound('Order not found.');
    if (patch.customerId !== undefined) assertCustomer(d, patch.customerId);
    const previousDelivery = order.delivery ? structuredClone(order.delivery) : null;
    const nextPatch = patch.delivery !== undefined ? { ...patch, delivery: normalizeDeliveryLeg(patch.delivery) } : patch;
    const before = tripKey(order);
    const riders = ridersOf(order);
    const fees = tripFees(order);
    assignPatch(d, order, nextPatch);
    if (changesBill(nextPatch, before, order)) recalc(d, order);
    refreshPickupEarning(d, order);
    assertSelfPickSwitch(previousDelivery, order);
    notifyAssignedRuns(d, order, null, riders);
    notifyChargeChanged(d, order, null, riders, fees);
    return order;
  });
}

/* ------------------------------------------------------------------ */
/* Status / cancel                                                     */
/* ------------------------------------------------------------------ */

export function setOrderStatus(id, status, note, actorId) {
  return stateRepository.mutate((d) => {
    const order = findById(d, 'orders', id);
    if (!order) throw ApiError.notFound('Order not found.');
    setStatus(d, order, status, note, actorId);
    return order;
  });
}

export function setOrdersStatus(ids, status, note, actorId) {
  return stateRepository.mutate((d) => {
    let updated = 0;
    ids.forEach((id) => {
      const order = findById(d, 'orders', id);
      if (!order || order.status === status) return;
      setStatus(d, order, status, note, actorId);
      updated += 1;
    });
    return { updated };
  });
}

/** Orders whose pickup or delivery rider can still be chosen; mirrors canAssignRider in frontend/src/utils/constants.js. */
function canAssignRider(order, leg) {
  if (leg === 'pickup') return order.status === STATUS.SCHEDULED && Boolean(order.pickup) && !order.pickup.done;
  return ![STATUS.OUT_FOR_DELIVERY, STATUS.DELIVERED, STATUS.COMPLETED, STATUS.CANCELLED].includes(order.status);
}

/**
 * Give one rider the pickup or delivery of many orders. Orders that cannot take a rider are skipped.
 * An order without home delivery gets one, with the usual delivery charge.
 */
export function assignRiders({ ids, leg, riderId, date, slot, addresses = {} }, actorId) {
  return stateRepository.mutate((d) => {
    const rider = findById(d, 'staff', riderId);
    if (rider?.role !== 'rider' || !rider.active) throw ApiError.badRequest('Choose a rider first.');
    let updated = 0;
    ids.forEach((id) => {
      const order = findById(d, 'orders', id);
      if (!order || !canAssignRider(order, leg)) return;
      const newTime = Boolean(date) && (order[leg]?.date !== date || (order[leg]?.slot ?? '') !== slot);
      const address = leg === 'delivery' ? addresses[id] : undefined;
      if (order[leg]?.riderId === riderId && !newTime) {
        // Only the address changes: the rider keeps the work, as with an address edited on the order.
        if (address && order.delivery.address !== address) {
          order.delivery.address = address;
          updated += 1;
        }
        return;
      }
      // The same rider on another day or time is told and asked again.
      const riders = { ...ridersOf(order), ...(newTime ? { [leg]: '' } : {}) };
      const before = tripKey(order);
      if (!order[leg]) {
        order.delivery = {
          date: dateKey(order.dueAt), slot: d.settings.slots?.[0] ?? '', address: findById(d, 'customers', order.customerId)?.address ?? '',
          riderId: '', selfPick: false, done: false,
        };
      }
      order[leg].riderId = riderId;
      if (leg === 'delivery' && order.delivery.selfPick) { // the customer chose to collect, and now wants it delivered
        order.delivery.selfPick = false;
        order.delivery.address ||= findById(d, 'customers', order.customerId)?.address ?? '';
      }
      if (date) Object.assign(order[leg], { date, slot });
      if (address) order.delivery.address = address;
      if (before !== tripKey(order)) recalc(d, order);
      notifyAssignedRuns(d, order, actorId, riders);
      updated += 1;
    });
    return { updated };
  });
}

export function cancelOrder(id, reason, actorId) {
  return stateRepository.mutate((d) => {
    const order = findById(d, 'orders', id);
    if (!order) throw ApiError.notFound('Order not found.');
    if (order.status === STATUS.COMPLETED) throw ApiError.conflict('Completed orders cannot be cancelled.');
    if (order.status === STATUS.CANCELLED) return order;
    order.cancelReason = reason;
    order.rack = '';
    setStatus(d, order, STATUS.CANCELLED, reason, actorId);
    return order;
  });
}

export function cancelOrders(ids, reason, actorId) {
  return stateRepository.mutate((d) => {
    let cancelled = 0;
    ids.forEach((id) => {
      const order = findById(d, 'orders', id);
      if (!order || order.status === STATUS.COMPLETED || order.status === STATUS.CANCELLED) return;
      order.cancelReason = reason;
      order.rack = '';
      setStatus(d, order, STATUS.CANCELLED, reason, actorId);
      cancelled += 1;
    });
    return { cancelled };
  });
}

/* ------------------------------------------------------------------ */
/* Delete                                                              */
/* ------------------------------------------------------------------ */

export function deleteOrder(id) {
  return stateRepository.mutate((d) => {
    const order = findById(d, 'orders', id);
    if (!order) throw ApiError.notFound('Order not found.');
    releaseFromTrips(d, order, true);
    removeById(d, 'orders', id);
    d.payments = d.payments.filter((p) => p.orderId !== id);
    d.riderEarnings = d.riderEarnings.filter((e) => e.orderId !== id);
    return { deleted: id };
  });
}

export function listOrders() {
  return structuredClone(stateRepository.rawState().orders);
}

