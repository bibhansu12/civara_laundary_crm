import { ApiError } from '../utils/errors.js';
import { TRIP_DIRECTIONS } from '../utils/trips.js';
import { pickupKgField, dateKeyField, enumField, isPlainObject, optionalString, requireNumber, requireObject, requireString, timeField } from './common.js';

const MAX = 500;

function readIds(value, { required = false } = {}) {
  if (value === undefined && !required) return [];
  if (!Array.isArray(value) || (required && value.length === 0)) throw ApiError.badRequest('Choose at least one order.');
  if (value.length > MAX) throw ApiError.badRequest('Too many orders selected at once.');
  return [...new Set(value.map((id) => requireString(id, 'Id', { max: 191 })))];
}

export function validateTripCreate(body) {
  const b = requireObject(body);
  const date = dateKeyField(b.date, 'Date');
  return {
    ids: readIds(b.ids, { required: true }),
    direction: enumField(b.direction, 'trip', TRIP_DIRECTIONS),
    riderId: requireString(b.riderId, 'Rider', { max: 64 }),
    // When the rider should go; empty = as soon as possible. A time alone means nothing.
    date,
    time: date ? timeField(b.time, 'Time') : '',
  };
}

export function validateAccept(body) {
  const b = requireObject(body ?? {});
  return { trips: readIds(b.trips), pickups: readIds(b.pickups), deliveries: readIds(b.deliveries), tasks: readIds(b.tasks) };
}

export function validateReject(body) {
  return { ...validateAccept(body), reason: optionalString(body?.reason, 'Reason', { max: 200 }) };
}

/** Orders a place acts on. */
export function validatePlaceOrders(body) {
  return { ids: readIds(requireObject(body).ids, { required: true }) };
}

export function validateTripDrop(body) {
  const b = requireObject(body);
  if (!Array.isArray(b.items) || b.items.length === 0) throw ApiError.badRequest('Choose at least one order you brought.');
  if (b.items.length > MAX) throw ApiError.badRequest('Too many orders selected at once.');
  return {
    items: b.items.map((x) => {
      if (!isPlainObject(x)) throw ApiError.badRequest('Invalid order.');
      return {
        orderId: requireString(x.orderId, 'Order', { max: 191 }),
        pieces: requireNumber(x.pieces, 'Number of clothes', { min: 1, max: 10_000, integer: true }),
        kg: pickupKgField(x.kg),
      };
    }),
  };
}
