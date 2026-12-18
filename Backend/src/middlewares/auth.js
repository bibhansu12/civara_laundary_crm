import { ApiError } from '../utils/errors.js';
import { hasPermission } from '../utils/util.js';
import { runWithUser } from '../utils/context.js';
import { stateRepository } from '../repositories/index.js';

/** Extract "Bearer <token>" from the Authorization header. */
export function bearerToken(req) {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

/** Require a valid session; attaches req.staff (global user record) and req.sessionToken. */
export async function authenticate(req, _res, next) {
  try {
    const token = bearerToken(req);
    if (!token) return next(ApiError.unauthorized('Please sign in to continue.'));
    const session = await stateRepository.findSession(token);
    if (!session) return next(ApiError.unauthorized('Your session has expired. Please sign in again.'));
    const staff = stateRepository.findUserById(session.staffId);
    if (!staff || !staff.active) return next(ApiError.unauthorized('This account is no longer active.'));
    req.staff = staff;
    req.sessionToken = token;
    // Every downstream service call is scoped to this user's isolated workspace.
    return runWithUser(staff.id, () => next());
  } catch (err) {
    return next(err);
  }
}

/** Require the signed-in staff member's role to include the given permission key. */
export function requirePermission(key) {
  return (req, _res, next) => {
    if (!req.staff) return next(ApiError.unauthorized());
    const settings = stateRepository.rawState().settings;
    if (!hasPermission(req.staff, settings, key)) {
      return next(ApiError.forbidden(`Your role does not have access to ${key}.`));
    }
    return next();
  };
}

/** Owner-only guard (used for backup/import/clear all). */
export function requireOwner(req, _res, next) {
  if (!req.staff) return next(ApiError.unauthorized());
  if (req.staff.role !== 'owner') return next(ApiError.forbidden('Only the owner can do that.'));
  return next();
}
