import { ApiError } from '../utils/errors.js';
import { nowIso, uid } from '../utils/util.js';
import { hashPassword } from '../utils/auth.js';
import { currentUserId } from '../utils/context.js';
import { sanitizeStaff } from '../models/staffModel.js';
import { buildEmptyUserState } from '../models/stateModel.js';
import { stateRepository } from '../repositories/index.js';
import { findById, idExists, insertFront, removeById } from '../repositories/collectionRepository.js';
import { validateStaffCreate, validateStaffUpdate } from '../validators/staffValidator.js';
import { clientIdField, requireObject } from '../validators/common.js';

export function listStaff() {
  return stateRepository.rawState().staff.map(sanitizeStaff);
}

export async function createStaff(body) {
  const b = requireObject(body);
  const providedId = clientIdField(b.id);
  const fields = validateStaffCreate(b);
  const id = providedId ?? uid('stf');
  const email = fields.email;
  const password = fields.password;
  const workspace = stateRepository.rawState();

  if (providedId && idExists({ staff: workspace.staff }, 'staff', providedId)) {
    throw ApiError.conflict('A staff member with this id already exists.');
  }
  if (email) {
    if (stateRepository.findUserByEmail(email)) {
      throw ApiError.conflict('An account with this email already exists.');
    }
    if (workspace.staff.some((s) => (s.email || '').toLowerCase() === email)) {
      throw ApiError.conflict('An account with this email already exists.');
    }
  }

  // Create the login account first (its own isolated workspace) so a failure
  // cannot leave a staff card that claims to have a login.
  if (email) {
    const now = nowIso();
    const record = {
      id,
      name: fields.name,
      email,
      passwordHash: hashPassword(password),
      role: fields.role,
      active: fields.active,
      phone: fields.phone,
      homeUserId: currentUserId() || id,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await stateRepository.createUser(record, buildEmptyUserState(record));
    } catch (err) {
      if (/already exists/.test(err.message)) throw ApiError.conflict('An account with this email or id already exists.');
      throw err;
    }
  }

  try {
    return await stateRepository.mutate((d) => {
      if (providedId && idExists(d, 'staff', providedId)) {
        throw ApiError.conflict('A staff member with this id already exists.');
      }
      const { email: loginEmail, password: _password, ...profile } = fields;
      const staff = { id, ...profile };
      if (loginEmail) staff.email = loginEmail;
      insertFront(d, 'staff', staff);
      return sanitizeStaff(staff);
    });
  } catch (err) {
    if (email) {
      await stateRepository.deleteUser(id).catch(() => {});
      await stateRepository.deleteSessionsForStaff(id).catch(() => {});
    }
    throw err;
  }
}

export async function updateStaff(id, body, actorId) {
  const b = requireObject(body);
  const patch = validateStaffUpdate(b);
  const workspace = stateRepository.rawState();
  const before = workspace.staff.find((s) => s.id === id);
  if (!before) throw ApiError.notFound('Staff member not found.');

  const nextRole = patch.role ?? before.role;
  const nextActive = patch.active ?? before.active;
  if (patch.role === 'owner' && before.role !== 'owner') {
    throw ApiError.badRequest('Admin accounts are created from the sign-up screen.');
  }
  if (id === actorId && nextActive === false) throw ApiError.badRequest('You cannot deactivate your own account.');
  if (before.role === 'owner' && before.active && (nextRole !== 'owner' || !nextActive)) {
    const otherOwners = workspace.staff.filter((s) => s.id !== id && s.role === 'owner' && s.active).length;
    if (otherOwners === 0) throw ApiError.badRequest('Keep at least one owner.');
  }

  const actorWorkspace = currentUserId();
  const linked = stateRepository.findUserById(id);
  const managesLogin = Boolean(linked && linked.homeUserId === actorWorkspace);
  const password = patch.password || '';
  const emailPatch = 'email' in patch ? patch.email : undefined;

  // Decide what happens to the global login account.
  let loginAction = null; // 'create' | 'update' | 'delete'
  let desiredEmail = emailPatch !== undefined ? emailPatch : (linked?.email || before.email || '');
  if (emailPatch === '') {
    if (managesLogin) {
      if (id === actorId) throw ApiError.badRequest('You cannot remove your own login.');
      loginAction = 'delete';
    }
  } else if (managesLogin) {
    if (patch.email !== undefined && patch.email !== linked.email) {
      const clash = stateRepository.findUserByEmail(patch.email);
      if (clash && clash.id !== id) throw ApiError.conflict('An account with this email already exists.');
    }
    loginAction = 'update';
  } else if (password || (emailPatch !== undefined && emailPatch && emailPatch !== (before.email || ''))) {
    // Adding a login to a team-only staff member (email + password required together).
    if (!desiredEmail) throw ApiError.badRequest('Enter an email for this login.');
    if (!password) throw ApiError.badRequest('Enter a password for this login.');
    const clash = stateRepository.findUserByEmail(desiredEmail);
    if (clash) throw ApiError.conflict('An account with this email already exists.');
    if (linked) throw ApiError.conflict('An account with this id already exists.');
    loginAction = 'create';
  } else if (password) {
    throw ApiError.badRequest('Enter an email for this login.');
  }

  if (loginAction === 'create' && patch.email === undefined && before.email) {
    desiredEmail = before.email;
  }

  const updated = await stateRepository.mutate((d) => {
    const staff = findById(d, 'staff', id);
    if (!staff) throw ApiError.notFound('Staff member not found.');
    if (patch.role === 'owner' && staff.role !== 'owner') {
      throw ApiError.badRequest('Admin accounts are created from the sign-up screen.');
    }
    const { email: _email, password: _password, ...profile } = patch;
    Object.assign(staff, profile);
    if (emailPatch !== undefined) {
      if (emailPatch) staff.email = emailPatch;
      else delete staff.email;
    } else if (loginAction === 'create' && desiredEmail) {
      staff.email = desiredEmail;
    }
    return sanitizeStaff(staff);
  });

  // Apply the login account change globally.
  const now = nowIso();
  if (loginAction === 'delete') {
    await stateRepository.deleteUser(id);
    await stateRepository.deleteSessionsForStaff(id);
  } else if (loginAction === 'update' && linked) {
    const userPatch = {
      name: updated.name,
      phone: updated.phone ?? linked.phone,
      role: updated.role ?? linked.role,
      active: updated.active !== false,
      email: desiredEmail || linked.email,
      updatedAt: now,
    };
    if (password) userPatch.passwordHash = hashPassword(password);
    try {
      await stateRepository.updateUser(id, userPatch);
    } catch (err) {
      if (/already exists/.test(err.message)) throw ApiError.conflict('An account with this email already exists.');
      throw err;
    }
    if (userPatch.active === false) await stateRepository.deleteSessionsForStaff(id);
  } else if (loginAction === 'create') {
    const record = {
      id,
      name: updated.name,
      email: desiredEmail,
      passwordHash: hashPassword(password),
      role: updated.role ?? 'counter',
      active: updated.active !== false,
      phone: updated.phone || '',
      homeUserId: actorWorkspace || id,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await stateRepository.createUser(record, buildEmptyUserState(record));
    } catch (err) {
      if (/already exists/.test(err.message)) throw ApiError.conflict('An account with this email or id already exists.');
      throw err;
    }
  }

  if (linked && (updated.active === false || !updated.email)) {
    await stateRepository.deleteSessionsForStaff(id);
  }
  return updated;
}

export async function deleteStaff(id, actorId) {
  if (id === actorId) throw ApiError.badRequest('You cannot delete yourself.');
  const workspace = stateRepository.rawState();
  const before = workspace.staff.find((s) => s.id === id);
  if (!before) throw ApiError.notFound('Staff member not found.');
  if (before.role === 'owner' && before.active) {
    const otherOwners = workspace.staff.filter((s) => s.id !== id && s.role === 'owner' && s.active).length;
    if (otherOwners === 0) throw ApiError.badRequest('Keep at least one owner.');
  }
  const result = await stateRepository.mutate((d) => {
    const staff = findById(d, 'staff', id);
    if (!staff) throw ApiError.notFound('Staff member not found.');
    const used = d.orders.some((o) => o.createdBy === id || o.history.some((h) => h.by === id));
    if (used) throw ApiError.conflict('This staff member has order history. Deactivate them instead.');
    removeById(d, 'staff', id);
    return { deleted: id };
  });

  const linked = stateRepository.findUserById(id);
  if (linked && linked.homeUserId === currentUserId()) {
    await stateRepository.deleteUser(id);
    await stateRepository.deleteSessionsForStaff(id);
  }
  return result;
}
