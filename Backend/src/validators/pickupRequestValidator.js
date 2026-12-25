import { ApiError } from '../utils/errors.js';
import {
  enumField, has, optionalNumber, optionalString, requireObject, requireString,
} from './common.js';

/** new: not handled yet · assigned: a pickup order was made from it · closed: no pickup (spam, duplicate, cancelled). */
export const PICKUP_REQUEST_STATUSES = ['new', 'assigned', 'closed'];

/** Nepal mobile number: 10 digits; a +977 / 977 prefix is dropped. */
export function mobileField(value) {
  let digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length === 13 && digits.startsWith('977')) digits = digits.slice(3);
  if (digits.length !== 10) throw ApiError.badRequest('Enter a 10-digit mobile number.');
  return digits;
}

/** A pickup request sent from the public website form. */
export function validatePickupRequest(body) {
  const b = requireObject(body);
  return {
    name: requireString(b.name, 'Name', { max: 80 }),
    phone: mobileField(b.phone),
    address: requireString(b.address, 'Pickup area', { max: 200 }),
    kg: optionalNumber(b.kg, 'Estimated weight', { min: 0.1, max: 10_000, fallback: null }),
    notes: optionalString(b.notes, 'Notes', { max: 500 }),
    plan: optionalString(b.plan, 'Plan', { max: 120 }),
    estimate: optionalString(b.estimate, 'Estimate', { max: 1500 }),
    estimateTotal: optionalNumber(b.estimateTotal, 'Estimated total', { min: 0, max: 10_000_000, fallback: null }),
    outsideRingRoad: b.outsideRingRoad === true,
  };
}

/** The shop marks a request handled; the customer's own words cannot be changed. */
export function validatePickupRequestUpdate(body, existing) {
  const b = requireObject(body);
  const out = {};
  if (has(b, 'status')) out.status = enumField(b.status, 'request status', PICKUP_REQUEST_STATUSES);
  if (has(b, 'orderId')) out.orderId = optionalString(b.orderId, 'Order', { max: 64 }) || null;
  if (has(b, 'closeNote')) out.closeNote = optionalString(b.closeNote, 'Note', { max: 300 });
  const status = out.status ?? existing.status;
  if (status === 'new') {
    out.handledAt = null;
    out.handledBy = null;
  }
  return out;
}
