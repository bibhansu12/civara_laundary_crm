import {
  DEMO_ADMIN_EMAIL, DEMO_ADMIN_PASSWORD, hashPassword, isSecretHash,
} from '../utils/auth.js';
import { dateKey, isPlainObject, uid } from '../utils/util.js';
import { createSeed } from '../db/seed.js';
import { normalizeSettings } from './settingsModel.js';

export const COLLECTION_KEYS = [
  'customers', 'staff', 'services', 'garments', 'addons', 'coupons', 'orders', 'payments',
  'inventory', 'stockMoves', 'expenses', 'attendance', 'tasks', 'messages', 'notifications',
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
