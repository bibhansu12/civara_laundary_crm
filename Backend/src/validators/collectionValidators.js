import { ApiError } from '../utils/errors.js';
import {
  ATTENDANCE_STATUS_KEYS, EXPENSE_CATEGORIES, GARMENT_CATEGORIES, PAYMENT_METHOD_KEYS, SERVICE_TONES, TASK_PRIORITY_KEYS,
} from '../utils/util.js';
import {
  booleanField, dateKeyField, dateTimeField, enumField, has, isPlainObject, optionalNumber, optionalString, requireNumber,
  requireObject, requireString, timeField,
} from './common.js';

/* ------------------------------------------------------------------ */
/* Services                                                            */
/* ------------------------------------------------------------------ */

export function validateServiceRecord(input) {
  return {
    name: requireString(input.name, 'Service name', { max: 80 }),
    code: optionalString(input.code, 'Short code', { max: 10 }).toUpperCase(),
    unit: enumField(input.unit ?? 'piece', 'unit', ['kg', 'piece']),
    rate: optionalNumber(input.rate, 'Rate', { min: 0, fallback: 0 }),
    turnaround: Math.round(optionalNumber(input.turnaround, 'Turnaround', { min: 1, max: 60, fallback: 1 })),
    tone: enumField(input.tone ?? 'blue', 'colour', SERVICE_TONES),
    active: booleanField(input.active, 'Active', true),
    description: optionalString(input.description, 'Description', { max: 300 }),
    normalWash: booleanField(input.normalWash, 'Normal wash', false),
    flatDelivery: booleanField(input.flatDelivery, 'Always charge delivery', false),
  };
}

export function validateServiceUpdate(body, existing) {
  const b = requireObject(body);
  const merged = { ...existing };
  ['name', 'code', 'unit', 'rate', 'turnaround', 'tone', 'active', 'description', 'normalWash', 'flatDelivery'].forEach((k) => {
    if (has(b, k)) merged[k] = b[k];
  });
  return validateServiceRecord(merged);
}

/* ------------------------------------------------------------------ */
/* Garments                                                            */
/* ------------------------------------------------------------------ */

function readPrices(value) {
  if (value === undefined || value === null) return {};
  if (!isPlainObject(value)) throw ApiError.badRequest('Prices must be an object of serviceId: price.');
  const out = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!key || key.length > 64) throw ApiError.badRequest('Invalid service price key.');
    if (raw === undefined || raw === null || raw === '') continue;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) throw ApiError.badRequest('Prices must be numbers zero or above.');
    out[key] = Math.round(n * 100) / 100;
  }
  return out;
}

export function validateGarmentRecord(input) {
  return {
    name: requireString(input.name, 'Garment name', { max: 80 }),
    category: enumField(input.category, 'category', GARMENT_CATEGORIES),
    active: booleanField(input.active, 'Active', true),
    prices: readPrices(input.prices),
  };
}

export function validateGarmentUpdate(body, existing) {
  const b = requireObject(body);
  const merged = { ...existing };
  ['name', 'category', 'active', 'prices'].forEach((k) => {
    if (has(b, k)) merged[k] = b[k];
  });
  return validateGarmentRecord(merged);
}

/* ------------------------------------------------------------------ */
/* Add-ons                                                             */
/* ------------------------------------------------------------------ */

export function validateAddonRecord(input) {
  return {
    name: requireString(input.name, 'Add-on name', { max: 80 }),
    price: optionalNumber(input.price, 'Price', { min: 0, fallback: 0 }),
    active: booleanField(input.active, 'Active', true),
  };
}

export function validateAddonUpdate(body, existing) {
  const b = requireObject(body);
  const merged = { ...existing };
  ['name', 'price', 'active'].forEach((k) => {
    if (has(b, k)) merged[k] = b[k];
  });
  return validateAddonRecord(merged);
}

/* ------------------------------------------------------------------ */
/* Coupons                                                             */
/* ------------------------------------------------------------------ */

export function validateCouponRecord(input) {
  const code = requireString(input.code, 'Coupon code', { max: 24 }).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{1,23}$/.test(code)) throw ApiError.badRequest('Coupon code must be 2-24 letters, numbers, - or _.');
  const type = enumField(input.type ?? 'percent', 'coupon type', ['percent', 'flat']);
  const value = requireNumber(input.value, 'Discount value', { positive: true, max: 1_000_000 });
  if (type === 'percent' && value > 100) throw ApiError.badRequest('Percentage must be 100 or less.');
  return {
    code,
    type,
    value,
    maxDiscount: type === 'percent' ? optionalNumber(input.maxDiscount, 'Maximum discount', { min: 0, fallback: 0 }) : 0,
    minOrder: optionalNumber(input.minOrder, 'Minimum order', { min: 0, fallback: 0 }),
    expiresOn: dateKeyField(input.expiresOn, 'Expiry date', { fallback: '' }),
    active: booleanField(input.active, 'Active', true),
    description: optionalString(input.description, 'Description', { max: 200 }),
  };
}

export function validateCouponUpdate(body, existing) {
  const b = requireObject(body);
  const merged = { ...existing };
  ['code', 'type', 'value', 'maxDiscount', 'minOrder', 'expiresOn', 'active', 'description'].forEach((k) => {
    if (has(b, k)) merged[k] = b[k];
  });
  return validateCouponRecord(merged);
}

/* ------------------------------------------------------------------ */
/* Inventory                                                           */
/* ------------------------------------------------------------------ */

export function validateInventoryRecord(input) {
  return {
    name: requireString(input.name, 'Item name', { max: 80 }),
    unit: requireString(input.unit, 'Unit', { max: 20 }),
    qty: optionalNumber(input.qty, 'Quantity', { min: 0, fallback: 0 }),
    reorderLevel: optionalNumber(input.reorderLevel, 'Low stock value alert', { min: 0, fallback: 0 }),
    costPerUnit: optionalNumber(input.costPerUnit, 'Cost per unit', { min: 0, fallback: 0 }),
    supplier: optionalString(input.supplier, 'Supplier', { max: 120 }),
  };
}

export function validateInventoryUpdate(body, existing) {
  const b = requireObject(body);
  const merged = { ...existing };
  ['name', 'unit', 'qty', 'reorderLevel', 'costPerUnit', 'supplier'].forEach((k) => {
    if (has(b, k)) merged[k] = b[k];
  });
  return validateInventoryRecord(merged);
}

export function validateStockMove(body) {
  const b = requireObject(body);
  const qty = requireNumber(b.qty, 'Quantity', { min: -1_000_000, max: 1_000_000 });
  if (qty === 0) throw ApiError.badRequest('Quantity cannot be zero.');
  const reason = optionalString(b.reason, 'Reason', { max: 120, fallback: 'Adjustment' }) || 'Adjustment';
  return { qty: Math.round(qty * 100) / 100, reason };
}

/* ------------------------------------------------------------------ */
/* Expenses                                                            */
/* ------------------------------------------------------------------ */

export function validateExpenseRecord(input) {
  return {
    date: dateKeyField(input.date, 'Date', { required: true }),
    category: enumField(input.category ?? 'Miscellaneous', 'expense category', EXPENSE_CATEGORIES),
    amount: requireNumber(input.amount, 'Amount', { positive: true, max: 100_000_000 }),
    method: enumField(input.method ?? 'cash', 'payment method', PAYMENT_METHOD_KEYS),
    paidTo: optionalString(input.paidTo, 'Paid to', { max: 120 }),
    note: optionalString(input.note, 'Note', { max: 500 }),
    staffId: optionalString(input.staffId, 'Staff member', { max: 64 }),
    // Money paid to a rider for finished jobs, apart from a salary.
    ...(input.payFor === 'rider_work' ? { payFor: 'rider_work' } : {}),
  };
}

export function validateExpenseUpdate(body, existing) {
  const b = requireObject(body);
  const merged = { ...existing };
  ['date', 'category', 'amount', 'method', 'paidTo', 'note', 'staffId', 'payFor'].forEach((k) => {
    if (has(b, k)) merged[k] = b[k];
  });
  return validateExpenseRecord(merged);
}

/* ------------------------------------------------------------------ */
/* Tasks                                                               */
/* ------------------------------------------------------------------ */

export function validateTaskRecord(input) {
  let doneAt = null;
  if (input.doneAt !== undefined && input.doneAt !== null && input.doneAt !== '') {
    doneAt = dateTimeField(input.doneAt, 'Done at');
  }
  return {
    title: requireString(input.title, 'Task title', { max: 160 }),
    assigneeId: optionalString(input.assigneeId, 'Assignee', { max: 64 }),
    due: dateKeyField(input.due, 'Due date', { fallback: '' }),
    priority: enumField(input.priority ?? 'medium', 'priority', TASK_PRIORITY_KEYS),
    done: booleanField(input.done, 'Done', false),
    doneAt,
    notes: optionalString(input.notes, 'Details', { max: 1000 }),
  };
}

export function validateTaskUpdate(body, existing) {
  const b = requireObject(body);
  const merged = { ...existing };
  ['title', 'assigneeId', 'due', 'priority', 'done', 'doneAt', 'notes'].forEach((k) => {
    if (has(b, k)) merged[k] = b[k];
  });
  return validateTaskRecord(merged);
}

/* ------------------------------------------------------------------ */
/* Attendance                                                          */
/* ------------------------------------------------------------------ */

export function validateAttendance(body) {
  const b = requireObject(body);
  const staffId = requireString(b.staffId, 'Staff member', { max: 64 });
  const date = dateKeyField(b.date, 'Date', { required: true });
  const raw = b.patch === undefined ? b : b.patch;
  if (!isPlainObject(raw)) throw ApiError.badRequest('Attendance update must be an object.');
  const patch = {};
  if (has(raw, 'status')) patch.status = enumField(raw.status, 'attendance status', ATTENDANCE_STATUS_KEYS);
  if (has(raw, 'in')) patch.in = timeField(raw.in, 'Check-in time');
  if (has(raw, 'out')) patch.out = timeField(raw.out, 'Check-out time');
  return { staffId, date, patch };
}
