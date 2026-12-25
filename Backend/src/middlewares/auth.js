import { ApiError } from '../utils/errors.js';
import { PLACE_ROLES, hasPermission } from '../utils/util.js';
import { runWithUser } from '../utils/context.js';
import { stateRepository } from '../repositories/index.js';

/** Extract "Bearer <token>" from the Authorization header. */
export function bearerToken(req) {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

/**
 * Riders, warehouse and washing staff work in the shop that created their login. Everyone else has their own workspace.
 */
export function workspaceIdOf(user) {
  const home = user.homeUserId;
  return (user.role === 'rider' || PLACE_ROLES.includes(user.role)) && home && stateRepository.rawStateFor(home) ? home : user.id;
}

/**
 * Require a valid session; attaches req.staff (global user record) and req.sessionToken.
 * Riders, warehouse and washing staff are let through, so only use this on routes that limit what a rider can see or do.
 */
export async function authenticateAny(req, _res, next) {
  try {
    const token = bearerToken(req);
    if (!token) return next(ApiError.unauthorized('Please sign in to continue.'));
    const session = await stateRepository.findSession(token);
    if (!session) return next(ApiError.unauthorized('Your session has expired. Please sign in again.'));
    const staff = stateRepository.findUserById(session.staffId);
    if (!staff || !staff.active) return next(ApiError.unauthorized('This account is no longer active.'));
    req.staff = staff;
    req.sessionToken = token;
    // Every downstream service call is scoped to this workspace.
    return runWithUser(workspaceIdOf(staff), () => next(), { id: staff.id, name: staff.name, role: staff.role });
  } catch (err) {
    return next(err);
  }
}

/** Default guard: a valid session that is not of a portal: riders use only /auth, /state, /rider and /notifications, warehouse and washing staff /auth, /state and /portal. */
export function authenticate(req, res, next) {
  return authenticateAny(req, res, (err) => {
    if (err) return next(err);
    if (req.staff.role === 'rider') return next(ApiError.forbidden('Riders can only use the rider page.'));
    if (PLACE_ROLES.includes(req.staff.role)) return next(ApiError.forbidden('This login can only use its own portal.'));
    return next();
  });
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

/** Warehouse and washing staff act for their own place only; the shop (`orders` permission) for both. */
export function requirePlace(req, res, next) {
  const { place } = req.params;
  if (!PLACE_ROLES.includes(place)) return next(ApiError.notFound('Unknown portal.'));
  if (PLACE_ROLES.includes(req.staff.role)) {
    return req.staff.role === place ? next() : next(ApiError.forbidden('This login can only use its own portal.'));
  }
  if (req.staff.role === 'rider') return next(ApiError.forbidden('Riders can only use the rider page.'));
  return requirePermission('orders')(req, res, next);
}

/** Owner-only guard (used for backup/import/clear all). */
export function requireOwner(req, _res, next) {
  if (!req.staff) return next(ApiError.unauthorized());
  if (req.staff.role !== 'owner') return next(ApiError.forbidden('Only the owner can do that.'));
  return next();
}
