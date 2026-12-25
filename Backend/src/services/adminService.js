import {
  DEMO_ADMIN_EMAIL, DEMO_ADMIN_PASSWORD, hashPassword,
} from '../utils/auth.js';
import { nowIso } from '../utils/util.js';
import { WEBSITE_BILLING, WEBSITE_GARMENTS, WEBSITE_PLANS, WEBSITE_SERVICES } from '../models/websiteCatalogue.js';
import { buildSeedState } from '../models/stateModel.js';
import { stateRepository } from '../repositories/index.js';

const CLEARED_COLLECTIONS = [
  'customers', 'subscriptions', 'orders', 'payments', 'stockMoves', 'expenses', 'attendance', 'tasks', 'messages', 'notifications', 'warehouseTrips', 'riderEarnings',
];

/**
 * Replace the target user's workspace with fresh demo data. A public reset
 * (no signed-in user) targets the demo owner and restores their demo login too.
 */
export async function resetDemo(targetUserId = null, { resetCredentials = false } = {}) {
  let target = targetUserId;
  if (!target) {
    const users = stateRepository.listUsers();
    target = stateRepository.findUserByEmail(DEMO_ADMIN_EMAIL)?.id
      || users.find((u) => u.role === 'owner' && u.active)?.id
      || users[0]?.id
      || null;
  }
  if (!target || !stateRepository.findUserById(target)) throw new Error('No user account available for demo reset.');

  if (resetCredentials) {
    try {
      await stateRepository.updateUser(target, {
        name: 'Ritika Civara',
        email: DEMO_ADMIN_EMAIL,
        role: 'owner',
        active: true,
        passwordHash: hashPassword(DEMO_ADMIN_PASSWORD),
        updatedAt: nowIso(),
      });
    } catch (err) {
      // If another account already holds the demo email, keep the target's credentials.
      if (!/already exists/.test(err.message)) throw err;
    }
  }
  await stateRepository.replaceFor(target, buildSeedState());
  return { ok: true };
}

/** Erase business data but keep staff, catalogue, inventory and settings in this workspace. */
export async function clearAll() {
  await stateRepository.mutate((d) => {
    d.settings.billing.nextNumber = 1001;
    CLEARED_COLLECTIONS.forEach((key) => {
      d[key] = [];
    });
  });
  return { ok: true };
}

/**
 * Load the published rate card into an existing workspace. Other services, garments and plans
 * are switched off instead of deleted, so past orders keep their names and totals.
 */
export async function applyWebsitePrices() {
  await stateRepository.mutate((d) => {
    const load = (key, published) => {
      const ids = new Set(published.map((x) => x.id));
      d[key] = [...structuredClone(published), ...d[key].filter((x) => !ids.has(x.id)).map((x) => ({ ...x, active: false }))];
    };
    load('services', WEBSITE_SERVICES);
    load('garments', WEBSITE_GARMENTS);
    load('plans', WEBSITE_PLANS);
    Object.assign(d.settings.billing, WEBSITE_BILLING);
  });
  return { ok: true };
}

/** Restore a validated backup (version 2) into the signed-in user's workspace. */
export async function importData(data) {
  await stateRepository.replace(structuredClone(data));
  return { ok: true };
}
