import { PAYMENT_METHOD_KEYS, formatINR, nowIso, uid } from '../utils/util.js';
import { balanceDue } from '../utils/pricing.js';
import { ApiError } from '../utils/errors.js';
import { stateRepository } from '../repositories/index.js';
import { findById, idExists, insertFront, removeById } from '../repositories/collectionRepository.js';

const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;

/**
 * Apply a payment inside a cloned draft state. Also used by order creation.
 * Mirrors StoreContext.applyPayment (wallet deduction for wallet payments, wallet
 * top-up for kind 'topup', order.paid increment) plus the checks the UI performs.
 */
export function applyPayment(d, { id = null, orderId = null, customerId, amount, method, note = '', kind = 'order', actorId = null }) {
  const value = Math.round(Number(amount));
  if (!Number.isFinite(value) || value <= 0) throw ApiError.badRequest('Enter an amount above zero.');
  if (!PAYMENT_METHOD_KEYS.includes(method)) throw ApiError.badRequest('Choose a valid payment method.');
  if (!['order', 'topup'].includes(kind)) throw ApiError.badRequest('Choose a valid payment type.');

  const customer = findById(d, 'customers', customerId);
  if (!customer) throw ApiError.badRequest('Choose a customer first.');

  let order = null;
  if (kind === 'order') {
    order = findById(d, 'orders', orderId);
    if (!order) throw ApiError.notFound('Order not found.');
    if (order.customerId !== customerId) throw ApiError.badRequest('That order belongs to a different customer.');
    if (order.status === 'cancelled') throw ApiError.badRequest('Cancelled orders cannot take payments.');
    const due = balanceDue(order);
    if (value > due) throw ApiError.badRequest(`Amount is more than the balance due (${formatINR(due)}).`);
  }

  if (method === 'wallet') {
    const wallet = Number(customer.wallet || 0);
    if (value > wallet) throw ApiError.badRequest(`Wallet has only ${formatINR(wallet)}.`);
    customer.wallet = round2(Math.max(0, wallet - value));
  }
  if (kind === 'topup') customer.wallet = round2(Number(customer.wallet || 0) + value);

  if (id && idExists(d, 'payments', id)) throw ApiError.conflict('A payment with this id already exists.');

  const payment = {
    id: id ?? uid('pay'),
    orderId: kind === 'order' ? orderId : null,
    customerId,
    amount: value,
    method,
    at: nowIso(),
    note,
    by: actorId,
    kind,
  };
  insertFront(d, 'payments', payment);
  if (order) order.paid = Number(order.paid || 0) + value;
  return payment;
}

export function recordPayment(payload, actorId) {
  return stateRepository.mutate((d) => applyPayment(d, { ...payload, actorId }));
}

export function deletePayment(id) {
  return stateRepository.mutate((d) => {
    const p = findById(d, 'payments', id);
    if (!p) throw ApiError.notFound('Payment not found.');
    const customer = findById(d, 'customers', p.customerId);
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

export function listPayments() {
  return structuredClone(stateRepository.rawState().payments);
}

