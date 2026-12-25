import { ApiError } from '../utils/errors.js';
import { isPlainObject } from '../utils/util.js';

export { isPlainObject };

export function requireObject(body) {
  if (!isPlainObject(body)) throw ApiError.badRequest('Request body must be a JSON object.');
  return body;
}

/** True when the key was sent with a value (undefined means "not sent"). */
export function has(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined;
}

export function requireString(value, label, { min = 1, max = 200 } = {}) {
  if (typeof value !== 'string') throw ApiError.badRequest(`${label} is required.`);
  const s = value.trim();
  if (s.length < min) throw ApiError.badRequest(min <= 1 ? `${label} is required.` : `${label} must be at least ${min} characters.`);
  if (s.length > max) throw ApiError.badRequest(`${label} must be ${max} characters or fewer.`);
  return s;
}

export function optionalString(value, label, { max = 500, fallback = '', allowEmpty = true } = {}) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string') throw ApiError.badRequest(`${label} must be text.`);
  const s = value.trim();
  if (s.length > max) throw ApiError.badRequest(`${label} must be ${max} characters or fewer.`);
  if (!allowEmpty && !s) throw ApiError.badRequest(`${label} is required.`);
  return s;
}

const toNumber = (value) => {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return NaN;
};

export function requireNumber(value, label, { min = -Infinity, max = Infinity, positive = false, integer = false } = {}) {
  const n = toNumber(value);
  if (!Number.isFinite(n)) throw ApiError.badRequest(`${label} must be a number.`);
  if (positive && n <= 0) throw ApiError.badRequest(`${label} must be greater than zero.`);
  else if (n < min) throw ApiError.badRequest(`${label} must be at least ${min}.`);
  if (n > max) throw ApiError.badRequest(`${label} must be at most ${max}.`);
  if (integer && !Number.isInteger(n)) throw ApiError.badRequest(`${label} must be a whole number.`);
  return n;
}

export function optionalNumber(value, label, { min = -Infinity, max = Infinity, positive = false, integer = false, fallback = 0 } = {}) {
  if (value === undefined || value === null || value === '') return fallback;
  return requireNumber(value, label, { min, max, positive, integer });
}

/** Number of clothes; empty means nobody counted them. */
export function piecesField(value) {
  return optionalNumber(value, 'Number of clothes', { min: 1, max: 10_000, integer: true, fallback: null });
}

/** Weight the customer gave when booking a pickup, in kg; empty means not known. Never billed. */
export function pickupKgField(value) {
  return optionalNumber(value, 'Weight (kg)', { min: 0.1, max: 10_000, fallback: null });
}

export function booleanField(value, label, fallback = false) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'boolean') {
    if (value === 'true') return true;
    if (value === 'false') return false;
    throw ApiError.badRequest(`${label} must be true or false.`);
  }
  return value;
}

export function isDateKeyString(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T12:00:00`);
  return !Number.isNaN(d.getTime()) && value === `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function dateKeyField(value, label, { required = false, fallback = '' } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw ApiError.badRequest(`${label} is required.`);
    return fallback;
  }
  if (!isDateKeyString(value)) throw ApiError.badRequest(`${label} must be a date like 2026-12-17.`);
  return value;
}

export function dateTimeField(value, label, { required = false, fallback = null } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw ApiError.badRequest(`${label} is required.`);
    return fallback;
  }
  if (typeof value !== 'string' && typeof value !== 'number') throw ApiError.badRequest(`${label} must be a valid date.`);
  const t = Date.parse(value);
  if (Number.isNaN(t)) throw ApiError.badRequest(`${label} must be a valid date.`);
  return new Date(t).toISOString();
}

export function timeField(value, label, { fallback = '' } = {}) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value !== 'string') throw ApiError.badRequest(`${label} must be a time like 09:30.`);
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) throw ApiError.badRequest(`${label} must be a time like 09:30.`);
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh > 23 || mm > 59) throw ApiError.badRequest(`${label} must be a time like 09:30.`);
  return `${String(hh).padStart(2, '0')}:${match[2]}`;
}

/** Optional client-generated id (so optimistic UI can reference the new record right away). */
export function clientIdField(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value)) {
    throw ApiError.badRequest('Invalid id.');
  }
  return value;
}

export function oneOf(value, label, allowed, fallback) {
  if ((value === undefined || value === null || value === '') && fallback !== undefined) return fallback;
  if (!allowed.includes(value)) throw ApiError.badRequest(`Choose a valid ${label}.`);
  return value;
}

export function enumField(value, label, allowed) {
  if (!allowed.includes(value)) throw ApiError.badRequest(`Choose a valid ${label}.`);
  return value;
}
