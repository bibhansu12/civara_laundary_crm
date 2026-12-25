import config from '../config/index.js';
import {
  DEMO_ADMIN_EMAIL, DEMO_ADMIN_PASSWORD, hashPassword, isDemoAdmin, verifyPassword,
} from '../utils/auth.js';
import { ApiError } from '../utils/errors.js';
import { dateKey, nowIso, uid } from '../utils/util.js';
import { sanitizeStaff } from '../models/staffModel.js';
import { buildEmptyUserState } from '../models/stateModel.js';
import { DEFAULT_SETTINGS } from '../models/settingsModel.js';
import { stateRepository } from '../repositories/index.js';

const publicUser = (user) => sanitizeStaff(user);

/** Pre-login data: default shop branding + demo credentials only while they are still unchanged. */
export function getBootstrap() {
  const demo = stateRepository.listUsers()
    .find((u) => u.active && u.role === 'owner' && isDemoAdmin(u.email, u.passwordHash));
  return {
    shop: structuredClone(DEFAULT_SETTINGS.shop),
    demo: demo ? { email: DEMO_ADMIN_EMAIL, password: DEMO_ADMIN_PASSWORD } : null,
    authDisabled: config.authDisabled,
  };
}

async function startSession(user) {
  const session = await stateRepository.createSession(user.id, config.sessionTtlHours);
  return { token: session.token, expiresAt: session.expiresAt, user: publicUser(user) };
}

export async function signup({ name, email, password }) {
  const cleanEmail = String(email).trim().toLowerCase();
  if (stateRepository.findUserByEmail(cleanEmail)) {
    throw ApiError.conflict('An account with this email already exists.');
  }
  const now = nowIso();
  const record = {
    id: uid('stf'),
    name,
    email: cleanEmail,
    role: 'owner',
    phone: '',
    active: true,
    homeUserId: null, // filled with its own id below
    passwordHash: hashPassword(password),
    createdAt: now,
    updatedAt: now,
  };
  record.homeUserId = record.id;
  const workspace = buildEmptyUserState(record);
  let user;
  try {
    user = await stateRepository.createUser(record, workspace);
  } catch (err) {
    if (/already exists/.test(err.message)) throw ApiError.conflict(err.message);
    throw err;
  }
  return startSession(user);
}

export async function login({ email, password }) {
  const user = stateRepository.findUserByEmail(email);
  if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
    throw new ApiError(401, 'Wrong email or password.');
  }
  if (!user.active) throw new ApiError(403, 'This account is not active.');
  return startSession(user);
}

/** Passwordless session for the oldest active owner; only available while AUTH_DISABLED=true. */
export async function autoLogin() {
  if (!config.authDisabled) throw ApiError.forbidden('Please sign in to continue.');
  const owner = stateRepository.listUsers()
    .filter((u) => u.active && u.role === 'owner')
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))[0];
  if (!owner) throw ApiError.notFound('No active owner account found.');
  return startSession(owner);
}

export async function logout(token) {
  await stateRepository.deleteSession(token);
  return { ok: true };
}

export function getCurrentUser(userId) {
  const user = stateRepository.findUserById(userId);
  if (!user || !user.active) throw ApiError.unauthorized();
  return publicUser(user);
}

export async function updateAccount(userId, { name, email, currentPassword, newPassword }) {
  const current = stateRepository.findUserById(userId);
  if (!current) throw ApiError.unauthorized();
  const cleanEmail = email !== undefined ? String(email).trim().toLowerCase() : undefined;
  if (cleanEmail !== undefined && cleanEmail !== current.email) {
    const clash = stateRepository.findUserByEmail(cleanEmail);
    if (clash && clash.id !== userId) throw ApiError.conflict('An account with this email already exists.');
  }
  const wantsCredentialChange = cleanEmail !== undefined || newPassword !== undefined;
  if (wantsCredentialChange) {
    if (!currentPassword || !verifyPassword(currentPassword, current.passwordHash)) {
      throw ApiError.badRequest('Current password is incorrect.');
    }
  }
  const patch = {};
  if (cleanEmail !== undefined) patch.email = cleanEmail;
  if (newPassword !== undefined) patch.passwordHash = hashPassword(newPassword);
  if (name !== undefined) patch.name = name;
  patch.updatedAt = nowIso();
  let updated;
  try {
    updated = await stateRepository.updateUser(userId, patch);
  } catch (err) {
    if (/already exists/.test(err.message)) throw ApiError.conflict(err.message);
    throw err;
  }
  if (!updated) throw ApiError.unauthorized();

  // Keep the user's own staff card in their workspace in sync (name / email / role).
  const workspace = stateRepository.rawState();
  if (workspace?.staff?.some((s) => s.id === userId || (s.email && s.email === current.email))) {
    await stateRepository.mutate((d) => {
      const card = d.staff.find((s) => s.id === userId) || d.staff.find((s) => s.email && s.email === current.email);
      if (!card) return;
      card.name = updated.name;
      card.role = updated.role;
      if (updated.email) card.email = updated.email;
      else delete card.email;
    });
  }
  return { user: publicUser(updated) };
}
