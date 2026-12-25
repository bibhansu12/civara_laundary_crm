import { ApiError } from '../utils/errors.js';
import { validateCustomerCreate } from './customerValidator.js';
import {
  booleanField, clientIdField, dateKeyField, enumField, optionalNumber, optionalString, piecesField, pickupKgField, requireNumber, requireObject, requireString,
} from './common.js';

// Riders take money in hand; spending a customer's wallet stays with the counter.
export const RIDER_PAYMENT_METHODS = ['cash', 'esewa', 'khalti', 'bank'];

export function validateRiderPayment(body) {
  const b = requireObject(body);
  return {
    id: clientIdField(b.id),
    amount: requireNumber(b.amount, 'Amount', { positive: true, integer: true, max: 100_000_000 }),
    method: enumField(b.method ?? 'cash', 'payment method', RIDER_PAYMENT_METHODS),
    note: optionalString(b.note, 'Note', { max: 300 }),
  };
}

export function validateRiderPickup(body) {
  return { pieces: piecesField(requireObject(body ?? {}).pieces) };
}

export function validateRiderDropPickup(body) {
  const b = requireObject(body ?? {});
  const pieces = piecesField(b.pieces);
  if (!pieces) throw ApiError.badRequest('Enter the number of clothes.');
  return { pieces, kg: pickupKgField(b.kg), note: optionalString(b.note, 'Details', { max: 300 }) };
}

/** A pickup the customer arranged with the rider. Nobody knows the weight yet, only the number of clothes. */
export function validateRiderNewPickup(body) {
  const b = requireObject(body);
  const customer = validateCustomerCreate({ name: b.name, phone: b.phone, address: b.address });
  if (!customer.phone) throw ApiError.badRequest('Enter a 10-digit mobile number.');
  const collected = booleanField(b.collected, 'Collected', true);
  const pieces = piecesField(b.pieces);
  if (collected && !pieces) throw ApiError.badRequest('Enter the number of clothes.');
  return {
    id: clientIdField(b.id),
    riderId: optionalString(b.riderId, 'Rider', { max: 64 }),
    customer,
    collected,
    pieces,
    kg: pickupKgField(b.kg),
    // Charge the shop agreed for this pickup, apart from the delivery charge.
    charge: optionalNumber(b.charge, 'Pickup charge', { min: 0, max: 100_000, fallback: null }),
    date: dateKeyField(b.date, 'Pickup date', { required: true }),
    slot: optionalString(b.slot, 'Pickup slot', { max: 60 }),
    deliverBack: booleanField(b.deliverBack, 'Deliver back', true),
    notes: optionalString(b.notes, 'Notes', { max: 1000 }),
  };
}

export function validateRiderNewDelivery(body) {
  const b = requireObject(body);
  return {
    number: requireString(b.number, 'Order number', { max: 40 }),
    riderId: optionalString(b.riderId, 'Rider', { max: 64 }),
  };
}

export function validateRiderMissed(body) {
  const b = requireObject(body ?? {});
  return {
    reason: requireString(b.reason, 'Reason', { max: 200 }),
    date: dateKeyField(b.date, 'Next try date'),
  };
}

export function validateRiderDelivery(body) {
  const b = requireObject(body ?? {});
  return { payment: b.payment ? validateRiderPayment(b.payment) : null };
}
