import { ApiError } from '../utils/errors.js';
import { PAYMENT_METHOD_KEYS } from '../utils/util.js';
import { clientIdField, enumField, optionalString, requireNumber, requireObject, requireString } from './common.js';

export const PAYMENT_KINDS = ['order', 'topup'];

export function validatePaymentCreate(body) {
  const b = requireObject(body);
  const kind = enumField(b.kind ?? 'order', 'payment type', PAYMENT_KINDS);
  const method = enumField(b.method, 'payment method', PAYMENT_METHOD_KEYS);
  if (kind === 'topup' && method === 'wallet') throw ApiError.badRequest('Choose a different payment method to top up.');
  let orderId = null;
  if (kind === 'order') orderId = requireString(b.orderId, 'Order', { max: 64 });
  else if (b.orderId) throw ApiError.badRequest('A wallet top-up cannot be linked to an order.');
  return {
    id: clientIdField(b.id),
    orderId,
    customerId: requireString(b.customerId, 'Customer', { max: 64 }),
    kind,
    method,
    amount: Math.round(requireNumber(b.amount, 'Amount', { positive: true, max: 100_000_000 })),
    note: optionalString(b.note, 'Note', { max: 300 }),
  };
}
