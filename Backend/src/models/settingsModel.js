import { PERMISSION_KEYS, PLACE_ROLES, ROLES, isPlainObject, num, str } from '../utils/util.js';

export const DEFAULT_SETTINGS = {
  shop: {
    name: 'Civara Laundry Express',
    branch: 'Kalanki, Bafal',
    phone: '+977 971-2078120',
    email: '',
    address: 'Kalanki, Bafal, Kathmandu, Nepal',
    gstin: '',
    openAt: '08:00',
    closeAt: '21:00',
  },
  billing: {
    prefix: 'CIV',
    nextNumber: 1001,
    expressPct: 50,
    deliveryCharge: 150,
    deliveryRule: 'weight',
    freeDeliveryAboveKg: 10,
    freeDeliveryAbove: 1500,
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
    reminder: 'Hi {name}, a gentle reminder: {balance} is pending on order {order}. You can pay by cash or bank transfer. – {shop}',
    planReceived: 'Hi {name}, we have received your order {order} ({pieces} pcs, {order_kg} kg on your {plan}). Ready by {due}. Plan balance: {plan_left} kg and {plan_pickups} pickups until {plan_end}. To pay: {balance}. – {shop}',
    planStatus: 'Hi {name}, your {plan} runs until {plan_end}. You have {plan_left} kg and {plan_pickups} pickups left. – {shop}',
    planRenew: 'Hi {name}, it is time to renew your {plan}. It has {plan_left} kg left and its end date is {plan_end}. Reply or visit us to renew. – {shop}',
  },
  // What a rider without a monthly salary earns for each finished job. 0 = nothing.
  riderPay: {
    pickup: { unit: 'kg', rate: 0 },
    to_warehouse: { unit: 'kg', rate: 0 },
    to_washing: { unit: 'kg', rate: 0 },
    from_washing: { unit: 'kg', rate: 0 },
    delivery: { unit: 'kg', rate: 0 },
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

// Demo GST number that older versions saved in every new workspace.
const DEMO_GSTIN = '29ABCDE1234F1Z5';

export const DELIVERY_RULES = ['weight', 'amount'];
export const TEMPLATE_KEYS = ['received', 'ready', 'out', 'delivered', 'reminder', 'planReceived', 'planStatus', 'planRenew'];

function cleanPermissions(raw) {
  const out = { owner: ['*'] };
  ROLES.filter((r) => r !== 'owner' && !PLACE_ROLES.includes(r)).forEach((role) => {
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

  if (isPlainObject(raw.shop)) {
    base.shop = { ...base.shop, ...raw.shop };
    if (base.shop.gstin === DEMO_GSTIN) base.shop.gstin = '';
  }
  if (isPlainObject(raw.billing)) {
    // Workspaces saved before weight-based delivery keep their order-amount rule.
    base.billing = { ...base.billing, deliveryRule: 'amount', ...raw.billing };
    if (!DELIVERY_RULES.includes(base.billing.deliveryRule)) base.billing.deliveryRule = 'amount';
    base.billing.freeDeliveryAboveKg = num(base.billing.freeDeliveryAboveKg, 10);
    base.billing.nextNumber = Math.max(1, Math.round(num(base.billing.nextNumber, 1001)));
    // Tax was removed from the CRM; drop what older workspaces and backups still carry.
    ['taxEnabled', 'taxRate', 'taxLabel'].forEach((key) => { delete base.billing[key]; });
    base.billing.expressPct = num(base.billing.expressPct, 50);
    base.billing.deliveryCharge = num(base.billing.deliveryCharge, 150);
    base.billing.freeDeliveryAbove = num(base.billing.freeDeliveryAbove, 1500);
    base.billing.defaultTurnaround = Math.max(1, Math.round(num(base.billing.defaultTurnaround, 2)));
    base.billing.loyaltyEarnPer100 = num(base.billing.loyaltyEarnPer100, 1);
    base.billing.pointValue = num(base.billing.pointValue, 1);
    base.billing.prefix = str(base.billing.prefix, 'CIV').trim().toUpperCase() || 'CIV';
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
    merged.reminder = merged.reminder.replace('pay by UPI or cash', 'pay by cash or bank transfer');
    base.templates = merged;
  }
  if (isPlainObject(raw.riderPay)) {
    Object.keys(base.riderPay).forEach((work) => {
      const { rate } = raw.riderPay[work] ?? {};
      base.riderPay[work] = { unit: 'kg', rate: Math.max(0, num(rate, 0)) };
    });
  }
  if (typeof raw.receiptFooter === 'string') base.receiptFooter = raw.receiptFooter;
  if (isPlainObject(raw.permissions)) base.permissions = cleanPermissions(raw.permissions);
  return base;
}

export { cleanPermissions };
