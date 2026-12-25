import crypto from 'node:crypto';

/* ------------------------------------------------------------------ */
/* Constants (mirrors frontend/src/utils/constants.js)                  */
/* ------------------------------------------------------------------ */

export const ORDER_STATUS_KEYS = [
  'scheduled', 'received', 'at_warehouse', 'washing', 'wash_completed', 'ironing', 'ready', 'at_store', 'out_for_delivery', 'delivered', 'completed', 'cancelled',
];

export const PAYMENT_METHOD_KEYS = ['cash', 'esewa', 'khalti', 'bank', 'wallet'];

export const ROLES = ['owner', 'manager', 'counter', 'operator', 'rider', 'warehouse', 'washing'];
/** Logins that open only the portal of their place, inside the shop's workspace. They never get CRM permissions. */
export const PLACE_ROLES = ['warehouse', 'washing'];

export const GARMENT_CATEGORIES = ['Men', 'Women', 'Kids', 'Household', 'Shoes & bags', 'Hotel'];

export const EXPENSE_CATEGORIES = [
  'Rent', 'Electricity', 'Water', 'Salary', 'Supplies', 'Maintenance', 'Fuel & transport', 'Marketing', 'Miscellaneous',
];

export const ATTENDANCE_STATUS_KEYS = ['present', 'half', 'leave', 'absent'];

export const TASK_PRIORITY_KEYS = ['high', 'medium', 'low'];

export const SERVICE_TONES = ['blue', 'teal', 'purple', 'amber', 'green', 'orange', 'red', 'gray'];

export const PERMISSION_KEYS = [
  'dashboard', 'pos', 'orders', 'delivery', 'customers', 'messages', 'services', 'inventory',
  'staff', 'attendance', 'tasks', 'payments', 'expenses', 'reports', 'settings',
];

/* ------------------------------------------------------------------ */
/* Small helpers                                                        */
/* ------------------------------------------------------------------ */

export const nowIso = () => new Date().toISOString();

export function uid(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;

export const formatMoney = (value) => `Rs ${Math.round(Number(value) || 0).toLocaleString('en-IN')}`;

export function dateKey(value = new Date()) {
  const d = value instanceof Date ? value : new Date(value);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function addDays(value, days) {
  const d = new Date(value instanceof Date ? value.getTime() : new Date(value).getTime());
  d.setDate(d.getDate() + days);
  return d;
}

export const digitsOnly = (value = '') => String(value ?? '').replace(/\D/g, '');

/** Accepts a PIN from older data ("0000", 0 -> "0000"). Kept for legacy migration helpers. */
export function normalizePinInput(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(Math.trunc(value)).padStart(4, '0');
  return String(value ?? '').trim();
}

export const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export const str = (v, fallback = '') => (typeof v === 'string' ? v : v == null ? fallback : String(v));

export const num = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export const toBool = (v, fallback = false) => (typeof v === 'boolean' ? v : v === undefined || v === null ? fallback : Boolean(v));

export function isDateKey(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function isTimeValue(value) {
  return typeof value === 'string' && /^\d{2}:\d{2}$/.test(value);
}

export function hasPermission(staff, settings, key) {
  if (!staff) return false;
  if (staff.role === 'owner') return true;
  if (PLACE_ROLES.includes(staff.role)) return false;
  const perms = settings?.permissions?.[staff.role] ?? [];
  return perms.includes('*') || perms.includes(key);
}

export function hasAnyPermission(staff, settings, keys) {
  return keys.some((k) => hasPermission(staff, settings, k));
}

/**
 * A time slot as shown to people: 24-hour times get AM / PM ("08:00 – 10:00" reads "8:00 AM – 10:00 AM").
 * Only for display: orders and settings keep the slot text as saved.
 */
export function formatSlot(slot) {
  if (!slot) return slot ?? '';
  return String(slot).replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b(?!\s*[ap]\.?\s*m)/gi, (_, h, m) => {
    const hour = Number(h);
    return `${hour % 12 || 12}:${m} ${hour < 12 ? 'AM' : 'PM'}`;
  });
}
