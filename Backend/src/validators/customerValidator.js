import { ApiError } from '../utils/errors.js';
import { digitsOnly } from '../utils/util.js';
import { dateKeyField, has, optionalNumber, optionalString, requireObject, requireString } from './common.js';

const EMAIL_RE = /^\S+@\S+\.\S+$/;

function validateTags(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw ApiError.badRequest('Tags must be a list.');
  if (value.length > 20) throw ApiError.badRequest('Too many tags.');
  return [...new Set(value.map((tag) => {
    if (typeof tag !== 'string') throw ApiError.badRequest('Tags must be text.');
    const t = tag.trim();
    if (t.length > 40) throw ApiError.badRequest('A tag is too long.');
    return t;
  }).filter(Boolean))];
}

/** Results a call to a customer can have (Calls page). Keep in step with CALL_OUTCOMES in the frontend. */
export const CALL_OUTCOMES = ['order_confirmed', 'confirmed', 'booked', 'interested', 'call_back', 'no_answer', 'unreachable', 'complaint', 'not_interested', 'stop_calling', 'wrong_number'];
const MAX_CALLS = 100;

/** Call log, newest first: `{ id, at, outcome, note, followUp, pickupDate, pickupSlot, by }`. Pickup day and time come with a confirmed pickup. */
function validateCalls(value) {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw ApiError.badRequest('Calls must be a list.');
  return value.slice(0, MAX_CALLS).map((call) => {
    if (!call || typeof call !== 'object' || Array.isArray(call)) throw ApiError.badRequest('Each call must be an object.');
    if (!CALL_OUTCOMES.includes(call.outcome)) throw ApiError.badRequest('Choose a call result.');
    const at = requireString(call.at, 'Call time', { max: 40 });
    if (Number.isNaN(new Date(at).getTime())) throw ApiError.badRequest('Call time is not a valid date.');
    const pickupDate = dateKeyField(call.pickupDate, 'Pickup date');
    const pickupSlot = optionalString(call.pickupSlot, 'Pickup time', { max: 60 });
    return {
      id: requireString(call.id, 'Call id', { max: 60 }),
      at,
      outcome: call.outcome,
      note: optionalString(call.note, 'Call note', { max: 300 }),
      followUp: dateKeyField(call.followUp, 'Follow-up date'),
      ...(pickupDate ? { pickupDate, pickupSlot } : {}),
      by: optionalString(call.by, 'Called by', { max: 60, fallback: null }) || null,
    };
  });
}

/** Optional, because some customers are only known by name. */
function readPhone(value) {
  const raw = optionalString(value, 'Mobile number', { max: 20 });
  const phone = digitsOnly(raw);
  if (raw && !phone) throw ApiError.badRequest('Enter a 10-digit mobile number.');
  if (phone && phone.length !== 10) throw ApiError.badRequest('Enter a 10-digit mobile number.');
  return phone;
}

function readEmail(value) {
  const email = optionalString(value, 'Email', { max: 120 });
  if (email && !EMAIL_RE.test(email)) throw ApiError.badRequest('This email looks wrong.');
  return email;
}

/** Full customer record fields (createdAt/id are managed by the service). */
export function validateCustomerRecord(input) {
  return {
    name: requireString(input.name, 'Name', { max: 80 }),
    phone: readPhone(input.phone),
    email: readEmail(input.email),
    address: optionalString(input.address, 'Address', { max: 300 }),
    area: optionalString(input.area, 'Area', { max: 80 }),
    notes: optionalString(input.notes, 'Notes', { max: 500 }),
    tags: validateTags(input.tags),
    wallet: has(input, 'wallet') ? optionalNumber(input.wallet, 'Wallet balance', { min: 0, fallback: 0 }) : undefined,
    points: has(input, 'points') ? optionalNumber(input.points, 'Loyalty points', { min: 0, fallback: 0 }) : undefined,
    calls: validateCalls(input.calls),
  };
}

export function validateCustomerCreate(body) {
  const b = requireObject(body);
  const record = validateCustomerRecord(b);
  if (record.calls === undefined) delete record.calls;
  return { ...record, wallet: record.wallet ?? 0, points: record.points ?? 0 };
}

/** Partial update: merges the sent fields over the existing customer, then re-validates. */
export function validateCustomerUpdate(body, existing) {
  const b = requireObject(body);
  const merged = { ...existing };
  if (has(b, 'name')) merged.name = b.name;
  if (has(b, 'phone')) merged.phone = b.phone;
  if (has(b, 'email')) merged.email = b.email;
  if (has(b, 'address')) merged.address = b.address;
  if (has(b, 'area')) merged.area = b.area;
  if (has(b, 'notes')) merged.notes = b.notes;
  if (has(b, 'tags')) merged.tags = b.tags;
  if (has(b, 'wallet')) merged.wallet = b.wallet;
  if (has(b, 'points')) merged.points = b.points;
  if (has(b, 'calls')) merged.calls = b.calls;
  const record = validateCustomerRecord(merged);
  if (record.calls === undefined) delete record.calls;
  return 'wallet' in record ? { ...record, wallet: record.wallet ?? 0 } : record;
}
