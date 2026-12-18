import { ApiError } from '../utils/errors.js';
import { PERMISSION_KEYS, ROLES } from '../utils/util.js';
import { isPlainObject, requireObject } from './common.js';

export const SETTINGS_SECTIONS = ['shop', 'billing', 'slots', 'templates', 'permissions'];

const SHOP_TEXT_FIELDS = ['name', 'branch', 'phone', 'email', 'address', 'gstin', 'openAt', 'closeAt'];
const BILLING_NUMBER_FIELDS = {
  nextNumber: { min: 1, integer: true },
  taxRate: { min: 0, max: 100 },
  expressPct: { min: 0, max: 100 },
  deliveryCharge: { min: 0 },
  freeDeliveryAbove: { min: 0 },
  defaultTurnaround: { min: 1, max: 60, integer: true },
  loyaltyEarnPer100: { min: 0 },
  pointValue: { min: 0 },
};
const TEMPLATE_KEYS = ['received', 'ready', 'out', 'delivered', 'reminder'];

function checkFiniteNumber(value, label, { min, max, integer }) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw ApiError.badRequest(`${label} must be a number.`);
  if (value < min) throw ApiError.badRequest(`${label} must be at least ${min}.`);
  if (max !== undefined && value > max) throw ApiError.badRequest(`${label} must be at most ${max}.`);
  if (integer && !Number.isInteger(value)) throw ApiError.badRequest(`${label} must be a whole number.`);
  return value;
}

/**
 * Body: { section, patch }
 *  - section 'slots'       -> patch is an array of slot labels
 *  - section 'permissions' -> patch is { role: [permission keys] }
 *  - section 'shop' | 'billing' | 'templates' -> patch is a partial object
 *  - section null          -> patch may contain receiptFooter
 */
export function validateSettingsUpdate(body) {
  const b = requireObject(body);
  const section = b.section === undefined ? null : b.section;
  if (section !== null && !SETTINGS_SECTIONS.includes(section)) throw ApiError.badRequest('Unknown settings section.');
  const patch = b.patch;
  if (section === 'slots') {
    if (!Array.isArray(patch)) throw ApiError.badRequest('Pickup slots must be a list.');
    if (patch.length === 0) throw ApiError.badRequest('Add at least one pickup slot.');
    if (patch.length > 30) throw ApiError.badRequest('Too many pickup slots.');
    const slots = patch.map((slot) => {
      if (typeof slot !== 'string') throw ApiError.badRequest('Pickup slots must be text.');
      const t = slot.trim();
      if (!t) throw ApiError.badRequest('Pickup slots cannot be empty.');
      if (t.length > 60) throw ApiError.badRequest('Each pickup slot must be 60 characters or fewer.');
      return t;
    });
    if (new Set(slots).size !== slots.length) throw ApiError.badRequest('Pickup slots must be unique.');
    return { section, patch: slots };
  }
  if (!isPlainObject(patch)) throw ApiError.badRequest('Settings patch must be an object.');

  if (section === 'permissions') {
    const clean = {};
    for (const [role, list] of Object.entries(patch)) {
      if (role === 'owner') continue; // owners always have every permission
      if (!ROLES.includes(role)) throw ApiError.badRequest('Unknown role in permissions.');
      if (!Array.isArray(list)) throw ApiError.badRequest('Permissions must be a list.');
      clean[role] = [...new Set(list.filter((k) => PERMISSION_KEYS.includes(k)))];
    }
    return { section, patch: clean };
  }

  if (section === null) {
    const keys = Object.keys(patch);
    if (!keys.length) throw ApiError.badRequest('Nothing to update.');
    const clean = {};
    for (const key of keys) {
      if (key !== 'receiptFooter') throw ApiError.badRequest(`Unknown setting "${key}".`);
      if (typeof patch[key] !== 'string') throw ApiError.badRequest('Receipt footer must be text.');
      if (patch[key].length > 500) throw ApiError.badRequest('Receipt footer must be 500 characters or fewer.');
      clean.receiptFooter = patch[key].trim();
    }
    return { section, patch: clean };
  }

  if (section === 'shop') {
    const clean = {};
    for (const [key, value] of Object.entries(patch)) {
      if (!SHOP_TEXT_FIELDS.includes(key)) throw ApiError.badRequest(`Unknown shop setting "${key}".`);
      if (typeof value !== 'string') throw ApiError.badRequest(`${key} must be text.`);
      if (value.trim().length > 300) throw ApiError.badRequest(`${key} is too long.`);
      clean[key] = value.trim();
    }
    if ('name' in clean && !clean.name) throw ApiError.badRequest('Shop name is required.');
    return { section, patch: clean };
  }

  if (section === 'billing') {
    const clean = {};
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'taxEnabled') {
        if (typeof value !== 'boolean') throw ApiError.badRequest('taxEnabled must be true or false.');
        clean.taxEnabled = value;
      } else if (key === 'prefix') {
        if (typeof value !== 'string' || !value.trim()) throw ApiError.badRequest('Invoice prefix is required.');
        clean.prefix = value.trim().toUpperCase().slice(0, 10);
      } else if (key === 'taxLabel') {
        if (typeof value !== 'string' || !value.trim()) throw ApiError.badRequest('Tax label is required.');
        clean.taxLabel = value.trim().slice(0, 20);
      } else if (key in BILLING_NUMBER_FIELDS) {
        clean[key] = checkFiniteNumber(value, key, BILLING_NUMBER_FIELDS[key]);
      } else {
        throw ApiError.badRequest(`Unknown billing setting "${key}".`);
      }
    }
    return { section, patch: clean };
  }

  // templates
  const clean = {};
  for (const [key, value] of Object.entries(patch)) {
    if (!TEMPLATE_KEYS.includes(key)) throw ApiError.badRequest(`Unknown message template "${key}".`);
    if (typeof value !== 'string' || !value.trim()) throw ApiError.badRequest('Message templates cannot be empty.');
    if (value.length > 1000) throw ApiError.badRequest('Message templates must be 1000 characters or fewer.');
    clean[key] = value.trim();
  }
  return { section, patch: clean };
}
