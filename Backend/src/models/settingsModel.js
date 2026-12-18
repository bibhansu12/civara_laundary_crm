import { PERMISSION_KEYS, ROLES, isPlainObject, num, str } from '../utils/util.js';

export const DEFAULT_SETTINGS = {
  shop: {
    name: 'Civara Laundry',
    branch: 'Koramangala',
    phone: '+91 80 4567 8910',
    email: 'hello@civaralaundry.com',
    address: '42, 5th Cross, Koramangala 4th Block, Bengaluru 560034',
    gstin: '29ABCDE1234F1Z5',
    openAt: '08:00',
    closeAt: '21:00',
  },
  billing: {
    prefix: 'CIV',
    nextNumber: 1001,
    taxEnabled: true,
    taxRate: 18,
    taxLabel: 'GST',
    expressPct: 50,
    deliveryCharge: 40,
    freeDeliveryAbove: 499,
    defaultTurnaround: 2,
    loyaltyEarnPer100: 1,
    pointValue: 1,
  },
  slots: ['08:00 – 10:00', '10:00 – 12:00', '12:00 – 14:00', '16:00 – 18:00', '18:00 – 20:00'],
  templates: {
    received: 'Hi {name}, we have received your order {order} ({pieces} pcs). It will be ready by {due}. Total {total}. – {shop}',
    ready: 'Hi {name}, your order {order} is ready! Balance due {balance}. Collect from {shop} or reply for home delivery.',
    out: 'Hi {name}, your order {order} is out for delivery and will reach you shortly. – {shop}',
    delivered: 'Hi {name}, order {order} has been delivered. Thank you for choosing {shop}!',
    reminder: 'Hi {name}, a gentle reminder: {balance} is pending on order {order}. You can pay by UPI or cash. – {shop}',
  },
  receiptFooter: 'Thank you! Garments not collected within 30 days are not our responsibility.',
  permissions: {
    owner: ['*'],
    manager: ['dashboard', 'pos', 'orders', 'delivery', 'customers', 'messages', 'services', 'inventory', 'staff', 'attendance', 'tasks', 'payments', 'expenses', 'reports'],
    counter: ['dashboard', 'pos', 'orders', 'delivery', 'customers', 'messages', 'payments', 'tasks'],
    operator: ['dashboard', 'orders', 'inventory', 'tasks', 'attendance'],
    rider: ['dashboard', 'delivery', 'orders', 'tasks'],
  },
};

export const TEMPLATE_KEYS = ['received', 'ready', 'out', 'delivered', 'reminder'];

function cleanPermissions(raw) {
  const out = { owner: ['*'] };
  ROLES.filter((r) => r !== 'owner').forEach((role) => {
    const list = Array.isArray(raw?.[role]) ? raw[role] : DEFAULT_SETTINGS.permissions[role];
    const allowed = new Set(Array.isArray(list) ? list : []);
    out[role] = PERMISSION_KEYS.filter((k) => allowed.has(k));
  });
  return out;
}

/** Fill in any missing settings with defaults (used when loading files / backups). */
export function normalizeSettings(raw) {
  const base = structuredClone(DEFAULT_SETTINGS);
  if (!isPlainObject(raw)) return base;

  if (isPlainObject(raw.shop)) base.shop = { ...base.shop, ...raw.shop };
  if (isPlainObject(raw.billing)) {
    base.billing = { ...base.billing, ...raw.billing };
    base.billing.nextNumber = Math.max(1, Math.round(num(base.billing.nextNumber, 1001)));
    base.billing.taxEnabled = Boolean(base.billing.taxEnabled);
    base.billing.taxRate = num(base.billing.taxRate, 18);
    base.billing.expressPct = num(base.billing.expressPct, 50);
    base.billing.deliveryCharge = num(base.billing.deliveryCharge, 40);
    base.billing.freeDeliveryAbove = num(base.billing.freeDeliveryAbove, 499);
    base.billing.defaultTurnaround = Math.max(1, Math.round(num(base.billing.defaultTurnaround, 2)));
    base.billing.loyaltyEarnPer100 = num(base.billing.loyaltyEarnPer100, 1);
    base.billing.pointValue = num(base.billing.pointValue, 1);
    base.billing.prefix = str(base.billing.prefix, 'CIV').trim().toUpperCase() || 'CIV';
    base.billing.taxLabel = str(base.billing.taxLabel, 'GST').trim() || 'GST';
  }
  if (Array.isArray(raw.slots)) {
    const slots = raw.slots.map((s) => str(s).trim()).filter(Boolean);
    if (slots.length) base.slots = slots;
  }
  if (isPlainObject(raw.templates)) {
    const merged = { ...base.templates, ...raw.templates };
    TEMPLATE_KEYS.forEach((k) => {
      if (typeof merged[k] !== 'string' || !merged[k].trim()) merged[k] = base.templates[k];
      else merged[k] = merged[k];
    });
    base.templates = merged;
  }
  if (typeof raw.receiptFooter === 'string') base.receiptFooter = raw.receiptFooter;
  if (isPlainObject(raw.permissions)) base.permissions = cleanPermissions(raw.permissions);
  return base;
}

export { cleanPermissions };
