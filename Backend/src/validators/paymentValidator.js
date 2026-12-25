import { ApiError } from '../utils/errors.js';
import { PAYMENT_METHOD_KEYS } from '../utils/util.js';
import { clientIdField, enumField, optionalString, requireNumber, requireObject, requireString } from './common.js';

export const PAYMENT_KINDS = ['order', 'topup', 'subscription'];

export function validatePaymentCreate(body) {
  const b = requireObject(body);
  const kind = enumField(b.kind ?? 'order', 'payment type', PAYMENT_KINDS);
  const method = enumField(b.method, 'payment method', PAYMENT_METHOD_KEYS);
  if (kind === 'topup' && method === 'wallet') throw ApiError.badRequest('Choose a different payment method to top up.');
  let orderId = null;
  if (kind === 'order') orderId = requireString(b.orderId, 'Order', { max: 64 });
  else if (b.orderId) throw ApiError.badRequest('Only order payments can be linked to an order.');
  const subscriptionId = kind === 'subscription' ? requireString(b.subscriptionId, 'Subscription', { max: 64 }) : null;
  return {
    id: clientIdField(b.id),
    orderId,
    subscriptionId,
    customerId: requireString(b.customerId, 'Customer', { max: 64 }),
    kind,
    method,
    amount: Math.round(requireNumber(b.amount, 'Amount', { positive: true, max: 100_000_000 })),
    note: optionalString(b.note, 'Note', { max: 300 }),
    heldBy: b.heldBy ? requireString(b.heldBy, 'Rider', { max: 64 }) : null,
  };
}

export function validateHandover(body) {
  const b = requireObject(body);
  if (!Array.isArray(b.paymentIds) || b.paymentIds.length === 0) throw ApiError.badRequest('Choose the payments you received.');
  return {
    riderId: requireString(b.riderId, 'Rider', { max: 64 }),
    paymentIds: [...new Set(b.paymentIds.map((id) => requireString(id, 'Payment', { max: 64 })))],
  };
}

export function validateFromRider(body) {
  const b = requireObject(body);
  if (!Array.isArray(b.orders) || b.orders.length === 0) throw ApiError.badRequest('Enter the money you received.');
  if (b.orders.length > 500) throw ApiError.badRequest('Too many orders at once.');
  const method = enumField(b.method ?? 'cash', 'payment method', PAYMENT_METHOD_KEYS);
  if (method === 'wallet') throw ApiError.badRequest('A rider cannot bring wallet money.');
  const orders = b.orders.map((row) => {
    const { orderId, amount } = requireObject(row);
    const value = requireNumber(amount, 'Amount', { positive: true, max: 100_000_000 });
    if (!Number.isInteger(value)) throw ApiError.badRequest('Enter whole amounts.');
    return { orderId: requireString(orderId, 'Order', { max: 64 }), amount: value };
  });
  if (new Set(orders.map((o) => o.orderId)).size !== orders.length) throw ApiError.badRequest('An order is listed twice.');
  return { riderId: requireString(b.riderId, 'Rider', { max: 64 }), method, orders };
}
