import {
  DEMO_ADMIN_EMAIL, DEMO_ADMIN_PASSWORD, hashPassword, isSecretHash,
} from '../utils/auth.js';
import { dateKey, isPlainObject, uid } from '../utils/util.js';
import { customerIds as displayIds } from '../utils/customerIds.js';
import { createSeed } from '../db/seed.js';
import { normalizeSettings } from './settingsModel.js';

export const COLLECTION_KEYS = [
  'customers', 'staff', 'services', 'garments', 'addons', 'coupons', 'orders', 'payments',
  'inventory', 'stockMoves', 'expenses', 'attendance', 'tasks', 'messages', 'notifications',
  'plans', 'subscriptions', 'pickupRequests', 'warehouseTrips', 'riderEarnings',
];

const isRecord = (v) => isPlainObject(v) && typeof v.id === 'string' && v.id.length > 0;

/**
 * Workspace staff records never store login secrets. Logins live in the global
 * `users` table; a staff record only keeps an email as contact/login reference.
 */
function normalizeStaffRecord(staff) {
  const { pin, pinHash, password, passwordHash, ...rest } = staff;
  if (typeof rest.email === 'string') {
    rest.email = rest.email.trim().toLowerCase();
    if (!rest.email) delete rest.email;
  } else {
    delete rest.email;
  }
  return rest;
}

/** Login emails are unique inside a workspace too: first staff keeps the email. */
function dedupeStaffEmails(staff) {
  const seen = new Set();
  staff.forEach((s) => {
    if (!s.email) return;
    if (seen.has(s.email)) delete s.email;
    else seen.add(s.email);
  });
  return staff;
}

/**
 * Make any loaded/imported workspace state safe and complete:
 * arrays for every collection, defaults for settings, no secrets in staff.
 */
export function ensureStateShape(state) {
  if (!isPlainObject(state)) throw new Error('Data must be a JSON object.');
  const out = {
    version: 2,
    settings: normalizeSettings(state.settings),
  };
  COLLECTION_KEYS.forEach((key) => {
    out[key] = Array.isArray(state[key]) ? state[key].filter(isRecord) : [];
  });
  out.staff = out.staff.map((s) => normalizeStaffRecord(s)).filter((s) => s.name && s.role);
  out.staff = dedupeStaffEmails(out.staff);
  out.orders = out.orders.map((o) => ({
    ...o,
    items: Array.isArray(o.items) ? o.items : [],
    history: Array.isArray(o.history) ? o.history : [],
  }));
  return out;
}

/** Fresh demo workspace data (the demo login lives in the global `users` table). */
export function buildSeedState() {
  const seed = createSeed();
  seed.version = 2;
  return ensureStateShape(seed);
}

/** Login accounts that come with the demo seed (still hashed before hitting the database). */
export function buildSeedUsers() {
  const seed = createSeed();
  const now = new Date().toISOString();
  return seed.staff
    .filter((s) => s && s.email && (s.password || isSecretHash(s.passwordHash)))
    .map((s) => ({
      id: String(s.id),
      name: String(s.name || 'Admin'),
      email: String(s.email).trim().toLowerCase(),
      passwordHash: s.password ? hashPassword(s.password) : s.passwordHash,
      role: String(s.role || 'owner'),
      active: s.active !== false,
      phone: String(s.phone || ''),
      homeUserId: String(s.id),
      createdAt: now,
      updatedAt: now,
    }));
}

/** Pull login accounts out of a legacy state whose staff records still carried password hashes. */
export function usersFromLegacyStaff(staff) {
  const now = new Date().toISOString();
  const seen = new Set();
  const out = [];
  for (const s of Array.isArray(staff) ? staff : []) {
    if (!s || !s.email || !isSecretHash(s.passwordHash)) continue;
    const email = String(s.email).trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    out.push({
      id: String(s.id),
      name: String(s.name || 'Admin'),
      email,
      passwordHash: s.passwordHash,
      role: String(s.role || 'owner'),
      active: s.active !== false,
      phone: String(s.phone || ''),
      homeUserId: String(s.id),
      createdAt: s.createdAt || now,
      updatedAt: s.updatedAt || now,
    });
  }
  return out;
}

/**
 * A brand-new isolated workspace for a newly created user: default settings and
 * starter catalogue, no orders/customers/payments from anybody else, and only
 * the user themselves on the team.
 */
export function buildEmptyUserState(user = {}) {
  const seed = createSeed();
  return ensureStateShape({
    version: 2,
    services: seed.services,
    garments: seed.garments,
    addons: seed.addons,
    coupons: seed.coupons,
    plans: seed.plans,
    inventory: seed.inventory,
    staff: user && user.id
      ? [{
        id: String(user.id),
        name: String(user.name || 'User'),
        role: String(user.role || 'owner'),
        phone: String(user.phone || ''),
        ...(user.email ? { email: String(user.email) } : {}),
        salary: 0,
        joinedOn: dateKey(),
        active: true,
      }]
      : [],
  });
}

/** Full snapshot for authenticated clients: never exposes password hashes or secrets. */
export function publicState(state) {
  const out = structuredClone(state);
  out.version = 2;
  out.staff = out.staff.map((s) => {
    const { pinHash, pin, passwordHash, password, ...rest } = s;
    return rest;
  });
  return out;
}

const RIDER_HISTORY_DAYS = 7;

/** Cut a public snapshot down to one rider: own open and recent runs, own collections, no other shop data. */
export function riderState(state, riderId) {
  const since = new Date(Date.now() - RIDER_HISTORY_DAYS * 86400000).toISOString();
  const mine = (leg) => leg?.riderId === riderId && !leg.selfPick;
  const warehouseTrips = state.warehouseTrips.filter((t) => t.riderId === riderId && (!t.doneAt || t.doneAt >= since));
  const onTrip = new Set(warehouseTrips.flatMap((t) => t.items.map((x) => x.orderId)));
  const orders = state.orders.filter((o) => (mine(o.pickup) || mine(o.delivery) || onTrip.has(o.id)) && o.status !== 'cancelled'
    && (!['delivered', 'completed'].includes(o.status) || Number(o.total || 0) > Number(o.paid || 0) || onTrip.has(o.id) || (o.history.at(-1)?.at ?? '') >= since));
  const customerIds = new Set(orders.map((o) => o.customerId));
  // Worked out here: the rider gets only some customers, so their phone cannot number them.
  const codes = displayIds(state.customers, state.subscriptions);
  const empty = Object.fromEntries(COLLECTION_KEYS.map((key) => [key, []]));
  return {
    ...empty,
    version: state.version,
    settings: state.settings,
    services: state.services.map(({ id, name, code, unit, tone }) => ({ id, name, code, unit, tone })),
    customers: state.customers.filter((c) => customerIds.has(c.id))
      .map(({ id, name, phone, address, area }) => ({ id, name, phone, address, area, displayId: codes.get(id) })),
    staff: state.staff.filter((s) => s.id === riderId).map(({ salary, ...rest }) => ({ ...rest, paidByWork: !(Number(salary) > 0) })),
    orders,
    warehouseTrips,
    riderEarnings: state.riderEarnings.filter((e) => e.riderId === riderId),
    // Only what the shop paid this rider for work.
    expenses: state.expenses.filter((e) => e.payFor === 'rider_work' && e.staffId === riderId),
    notifications: state.notifications.filter((n) => n.staffId === riderId),
    tasks: state.tasks.filter((t) => t.assigneeId === riderId && (!t.done || (t.doneAt ?? '') >= since)),
    // The rider's own payments, plus cash the shop recorded as being with this rider.
    payments: state.payments.filter((p) => (p.by === riderId || p.heldBy === riderId) && (p.at >= since || (p.heldBy === riderId && !p.handover))),
  };
}

/** Order statuses at each place; the same as WAREHOUSE_STATUSES and WASHING_STATUSES in frontend/src/utils/constants.js. */
const AT_PLACE = { warehouse: ['at_warehouse', 'ready'], washing: ['washing', 'wash_completed', 'ironing'] };
const TRIPS_OF = { warehouse: ['to_warehouse', 'to_washing', 'from_washing', 'to_store'], washing: ['to_washing', 'from_washing'] };

/**
 * Cut a public snapshot down to one place: clothes there, clothes on the way in or out, and recent work.
 * No prices, payments or plans. The warehouse also hands clothes over, so it gets phone, address and what is still to pay.
 */
export function placeState(state, place, staffId) {
  const since = new Date(Date.now() - RIDER_HISTORY_DAYS * 86400000).toISOString();
  const warehouse = place === 'warehouse';
  const warehouseTrips = state.warehouseTrips.filter((t) => TRIPS_OF[place].includes(t.direction) && (!t.doneAt || t.doneAt >= since));
  const onTrip = new Set(warehouseTrips.flatMap((t) => t.items.map((x) => x.orderId)));
  const wentOut = (o) => warehouse && o.history.some((h) => h.at >= since && ['out_for_delivery', 'delivered'].includes(h.status));
  const leg = (run) => {
    if (!run) return run;
    const { charge, ...rest } = run;
    return rest;
  };
  const orders = state.orders.filter((o) => AT_PLACE[place].includes(o.status) || onTrip.has(o.id) || wentOut(o)).map((o) => ({
    id: o.id, number: o.number, customerId: o.customerId, status: o.status, createdAt: o.createdAt, dueAt: o.dueAt,
    express: o.express, notes: o.notes, rack: o.rack, history: o.history, pickup: leg(o.pickup), delivery: leg(o.delivery),
    items: o.items.map(({ id, serviceId, garmentId, name, qty, weight, kg, clothes }) => ({ id, serviceId, garmentId, name, qty, weight, kg, clothes })),
    totals: { pieces: o.totals?.pieces, weight: o.totals?.weight },
    ...(warehouse ? { total: o.total, paid: o.paid } : {}),
  }));
  const customerIds = new Set(orders.map((o) => o.customerId));
  const codes = displayIds(state.customers, state.subscriptions);
  return {
    ...Object.fromEntries(COLLECTION_KEYS.map((key) => [key, []])),
    version: state.version,
    settings: { shop: state.settings.shop, slots: state.settings.slots },
    services: state.services.map(({ id, name, code, unit, tone }) => ({ id, name, code, unit, tone })),
    customers: state.customers.filter((c) => customerIds.has(c.id))
      .map(({ id, name, phone, address, area }) => ({ id, name, displayId: codes.get(id), ...(warehouse ? { phone, address, area } : {}) })),
    staff: state.staff.filter((s) => s.role === 'rider' || s.id === staffId)
      .map(({ id, name, role, active, email, phone }) => ({ id, name, role, active, phone, ...(id === staffId ? { email } : {}) })),
    orders,
    warehouseTrips,
  };
}

/** Backup snapshot for one workspace: never contains login secrets. */
export function backupState(state) {
  const out = structuredClone(state);
  out.version = 2;
  out.staff = out.staff.map((s) => {
    const { pin, pinHash, password, passwordHash, ...rest } = s;
    return rest;
  });
  return out;
}

export { DEMO_ADMIN_EMAIL, DEMO_ADMIN_PASSWORD, uid };
