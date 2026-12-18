import { ApiError } from '../utils/errors.js';
import { digitsOnly } from '../utils/util.js';
import { has, optionalNumber, optionalString, requireObject, requireString } from './common.js';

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

function readPhone(value) {
  const phone = digitsOnly(optionalString(value, 'Mobile number', { max: 20 }));
  if (phone.length !== 10) throw ApiError.badRequest('Enter a 10-digit mobile number.');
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
  };
}

export function validateCustomerCreate(body) {
  const b = requireObject(body);
  const record = validateCustomerRecord(b);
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
  const record = validateCustomerRecord(merged);
  return 'wallet' in record ? { ...record, wallet: record.wallet ?? 0 } : record;
}
