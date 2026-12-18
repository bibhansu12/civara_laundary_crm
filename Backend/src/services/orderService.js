import { nowIso, uid } from '../utils/util.js';
import { balanceDue, computeTotals } from '../utils/pricing.js';
import { ApiError } from '../utils/errors.js';
import { STATUS, PRICING_ORDER_FIELDS, buildOrderRecord } from '../models/orderModel.js';
import { stateRepository } from '../repositories/index.js';
import { findById, idExists, insertFront, removeById } from '../repositories/collectionRepository.js';
import { ORDER_STATUS_KEYS } from '../utils/util.js';
import { applyPayment } from './paymentService.js';
import { notify } from './notificationService.js';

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
  }
  if (status === STATUS.DELIVERED || status === STATUS.COMPLETED) {
    if (delivery && !delivery.selfPick && !delivery.riderId) {
      throw ApiError.badRequest('Assign a rider or choose Self pick before handing over this order.');
    }
    if (delivery?.selfPick && balanceDue(order) > 0) {
      throw ApiError.badRequest('Self pick orders must be paid in full before handover.');
    }
  }
}

/** Recalculate an order's bill from its items, discounts, coupon and delivery. */
export function recalc(d, order) {
  const coupon = order.couponCode ? d.coupons.find((c) => c.code === order.couponCode) : null;
  order.totals = computeTotals(order.items, catalogOf(d), {
    express: order.express,
    discountType: order.discountType,
    discountValue: order.discountValue,
    coupon,
    deliveryChargeOverride: order.deliveryChargeOverride,
    hasDelivery: Boolean(order.delivery || order.pickup),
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
  if (from === STATUS.SCHEDULED && order.pickup) order.pickup.done = true;
  if (status === STATUS.DELIVERED || status === STATUS.COMPLETED) {
    if (order.delivery) order.delivery.done = true;
    order.rack = '';
    const customer = findById(d, 'customers', order.customerId);
    if (customer && !order.pointsAwarded) {
      customer.points = Number(customer.points || 0) + Math.floor(Number(order.total || 0) / 100) * Number(d.settings.billing.loyaltyEarnPer100 || 0);
      order.pointsAwarded = true;
    }
  }
  if (status === STATUS.READY) {
    const customer = findById(d, 'customers', order.customerId);
    notify(d, {
      title: 'Order ready',
      body: `${order.number} for ${customer?.name ?? 'customer'} is ready${order.rack ? ` on rack ${order.rack}` : ''}.`,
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
  return stateRepository.mutate((d) => {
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
    recalc(d, order);
    insertFront(d, 'orders', order);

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
        body: `${customer.name} · ${order.pickup?.slot ?? ''} on ${order.pickup?.date ?? ''}`,
        tone: 'blue',
        link: '/delivery',
      });
    }
    return order;
  });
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
    Object.assign(order, nextPatch);
    recalc(d, order);
    assertSelfPickSwitch(previousDelivery, order);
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
    Object.assign(order, nextPatch);
    if (PRICING_ORDER_FIELDS.some((field) => field in nextPatch)) recalc(d, order);
    assertSelfPickSwitch(previousDelivery, order);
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
    removeById(d, 'orders', id);
    d.payments = d.payments.filter((p) => p.orderId !== id);
    return { deleted: id };
  });
}

export function listOrders() {
  return structuredClone(stateRepository.rawState().orders);
}

