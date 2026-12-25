import { PAYMENT_METHOD_KEYS, formatMoney, nowIso, uid } from '../utils/util.js';
import { balanceDue } from '../utils/pricing.js';
import { subscriptionMoney } from '../utils/subscriptions.js';
import { orderCode } from '../utils/customerIds.js';
import { ApiError } from '../utils/errors.js';
import { stateRepository } from '../repositories/index.js';
import { findById, idExists, insertFront, removeById } from '../repositories/collectionRepository.js';
import { notify } from './notificationService.js';

const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;

/**
 * Apply a payment inside a cloned draft state. Also used by order creation.
 * Mirrors StoreContext.applyPayment (wallet deduction for wallet payments, wallet
 * top-up for kind 'topup', order.paid increment) plus the checks the UI performs.
 */
export function applyPayment(d, { id = null, orderId = null, subscriptionId = null, customerId, amount, method, note = '', kind = 'order', installment = false, actorId = null, heldBy = null }) {
  const value = Math.round(Number(amount));
  if (!Number.isFinite(value) || value <= 0) throw ApiError.badRequest('Enter an amount above zero.');
  if (!PAYMENT_METHOD_KEYS.includes(method)) throw ApiError.badRequest('Choose a valid payment method.');
  if (!['order', 'topup', 'subscription'].includes(kind)) throw ApiError.badRequest('Choose a valid payment type.');

  const customer = findById(d, 'customers', customerId);
  if (!customer) throw ApiError.badRequest('Choose a customer first.');

  let order = null;
  if (kind === 'order') {
    order = findById(d, 'orders', orderId);
    if (!order) throw ApiError.notFound('Order not found.');
    if (order.customerId !== customerId) throw ApiError.badRequest('That order belongs to a different customer.');
    if (order.status === 'cancelled') throw ApiError.badRequest('Cancelled orders cannot take payments.');
    const due = balanceDue(order);
    if (value > due) throw ApiError.badRequest(`Amount is more than the balance due (${formatMoney(due)}).`);
  }

  if (kind === 'subscription') {
    const sub = findById(d, 'subscriptions', subscriptionId);
    if (!sub) throw ApiError.notFound('Subscription not found.');
    if (sub.customerId !== customerId) throw ApiError.badRequest('That plan belongs to a different customer.');
    if (sub.status === 'cancelled') throw ApiError.badRequest('Cancelled plans cannot take payments.');
    const { due } = subscriptionMoney(sub, d.payments);
    if (value > due) throw ApiError.badRequest(`Amount is more than the plan balance due (${formatMoney(due)}).`);
  }

  if (method === 'wallet') {
    const wallet = Number(customer.wallet || 0);
    if (value > wallet) throw ApiError.badRequest(`Wallet has only ${formatMoney(wallet)}.`);
    customer.wallet = round2(Math.max(0, wallet - value));
  }
  if (kind === 'topup') customer.wallet = round2(Number(customer.wallet || 0) + value);

  if (id && idExists(d, 'payments', id)) throw ApiError.conflict('A payment with this id already exists.');

  const payment = {
    id: id ?? uid('pay'),
    orderId: kind === 'order' ? orderId : null,
    ...(kind === 'subscription' ? { subscriptionId, ...(installment ? { installment: true } : {}) } : {}),
    customerId,
    amount: value,
    method,
    at: nowIso(),
    note,
    by: actorId,
    kind,
    ...(heldBy ? { heldBy } : {}), // rider who has this cash until the shop receives it
  };
  insertFront(d, 'payments', payment);
  if (order) order.paid = Number(order.paid || 0) + value;
  // Paying from the wallet brings in no new money: the top-up was already reported.
  if (method !== 'wallet') {
    const purpose = { order: order && orderCode(d, order), subscription: 'plan', topup: 'wallet top-up' }[kind];
    const holder = heldBy ? findById(d, 'staff', heldBy)?.name ?? 'rider' : '';
    notify(d, {
      title: 'Money received',
      body: `${formatMoney(value)} from ${customer.name} for ${purpose} · ${method}${holder ? ` · with ${holder}` : ''}`,
      tone: 'green',
      link: '/payments',
    });
  }
  return payment;
}

/**
 * Cash on Delivery taken by the order's rider stays with that rider until the shop
 * receives it. Only the rider assigned to the delivery can hold it, and only cash.
 */
function checkHolder(d, { heldBy, kind, method, orderId }) {
  if (!heldBy) return null;
  const order = kind === 'order' ? findById(d, 'orders', orderId) : null;
  // A rider can only have the cash once the clothes went out with them.
  if (order && !['out_for_delivery', 'delivered', 'completed'].includes(order.status)) {
    throw ApiError.badRequest('The rider has not gone out with this order yet, so the cash is at the shop.');
  }
  if (method !== 'cash' || !order?.delivery || order.delivery.selfPick || order.delivery.riderId !== heldBy) {
    throw ApiError.badRequest('Only cash on a delivery can stay with the rider who delivers it.');
  }
  const rider = findById(d, 'staff', heldBy);
  if (rider?.role !== 'rider') throw ApiError.badRequest('Choose a rider first.');
  return heldBy;
}

export function recordPayment(payload, actorId) {
  return stateRepository.mutate((d) => applyPayment(d, {
    ...payload,
    heldBy: checkHolder(d, payload),
    installment: payload.kind === 'subscription',
    actorId,
  }));
}

export function deletePayment(id) {
  return stateRepository.mutate((d) => {
    const p = findById(d, 'payments', id);
    if (!p) throw ApiError.notFound('Payment not found.');
    const customer = findById(d, 'customers', p.customerId);
    // Voiding money paid after the sale only puts that balance back on the plan. Voiding the sale undoes the plan.
    const undoesPlan = p.kind === 'subscription' && !p.installment
      && !d.payments.some((x) => x.id !== p.id && x.kind === 'subscription' && x.subscriptionId === p.subscriptionId);
    if (undoesPlan) {
      if (d.orders.some((o) => o.subscriptionId === p.subscriptionId && o.status !== 'cancelled')) {
        throw ApiError.conflict('This plan is already used on orders. Take the plan off those orders first.');
      }
      const sub = findById(d, 'subscriptions', p.subscriptionId);
      if (sub) sub.status = 'cancelled';
      // Undo an early renewal: the plan it replaced runs again.
      d.subscriptions.filter((s) => s.endedBy === p.subscriptionId).forEach((s) => {
        s.status = 'active';
        delete s.endedBy;
      });
    }
    if (p.orderId) {
      const order = findById(d, 'orders', p.orderId);
      if (order) order.paid = Math.max(0, Number(order.paid || 0) - Number(p.amount || 0));
    }
    if (customer && p.method === 'wallet') customer.wallet = round2(Number(customer.wallet || 0) + Number(p.amount || 0));
    if (customer && p.kind === 'topup') customer.wallet = round2(Math.max(0, Number(customer.wallet || 0) - Number(p.amount || 0)));
    removeById(d, 'payments', id);
    return { deleted: id };
  });
}

/**
 * The shop received cash a rider was holding. The caller names the payments it counted,
 * so cash collected in the meantime stays with the rider.
 */
export function receiveRiderCash({ riderId, paymentIds }, actorId) {
  return stateRepository.mutate((d) => {
    const held = d.payments.filter((p) => p.heldBy === riderId && !p.handover && paymentIds.includes(p.id));
    if (held.length !== paymentIds.length) throw ApiError.conflict('This rider cash has changed. Check the amount and try again.');
    const handover = { at: nowIso(), by: actorId };
    held.forEach((p) => { p.handover = { ...handover }; });
    return { riderId, count: held.length, amount: held.reduce((a, p) => a + p.amount, 0) };
  });
}

/**
 * The shop enters the money a rider gives it, as one amount per order. Cash the rider already
 * recorded on the order is handed over first; the rest is a new payment of the customer, which
 * the shop has at once. All orders are saved together or not at all.
 */
export function receiveFromRider({ riderId, method, orders }, actorId) {
  return stateRepository.mutate((d) => {
    const rider = findById(d, 'staff', riderId);
    if (rider?.role !== 'rider') throw ApiError.badRequest('Choose a rider first.');
    const handover = { at: nowIso(), by: actorId };
    for (const { orderId, amount } of orders) {
      const order = findById(d, 'orders', orderId);
      if (!order) throw ApiError.notFound('Order not found.');
      const held = d.payments.filter((p) => p.kind === 'order' && p.orderId === orderId && p.heldBy === riderId && !p.handover);
      const delivers = order.delivery && !order.delivery.selfPick && order.delivery.riderId === riderId;
      if (!delivers && held.length === 0) throw ApiError.badRequest(`${orderCode(d, order)} is not a delivery of ${rider.name}.`);
      const due = delivers && order.status !== 'scheduled' ? balanceDue(order) : 0;
      const most = due + held.reduce((a, p) => a + p.amount, 0);
      if (amount > most) throw ApiError.conflict(`Only ${formatMoney(most)} is left on ${orderCode(d, order)}. Check the amount and try again.`);

      let left = amount;
      for (const p of held) {
        if (left <= 0) break;
        // Only a part was given: the rest stays with the rider as its own payment.
        if (left < p.amount) {
          insertFront(d, 'payments', { ...p, id: uid('pay'), amount: p.amount - left });
          p.amount = left;
        }
        p.handover = { ...handover };
        left -= p.amount;
      }
      if (left > 0) {
        const payment = applyPayment(d, { orderId, customerId: order.customerId, amount: left, method, note: `Received from ${rider.name}`, actorId });
        // Kept as rider cash that is already handed over, so it counts in the rider's own figures.
        if (method === 'cash' && ['out_for_delivery', 'delivered', 'completed'].includes(order.status)) {
          payment.heldBy = riderId;
          payment.handover = { ...handover };
        }
      }
    }
    return { riderId, count: orders.length, amount: orders.reduce((a, o) => a + o.amount, 0) };
  });
}

export function listPayments() {
  return structuredClone(stateRepository.rawState().payments);
}

