import { str } from '../utils/util.js';

export const STAFF_ROLES = ['owner', 'manager', 'counter', 'operator', 'rider', 'warehouse', 'washing'];
export const STAFF_DEFAULTS = {
  role: 'counter',
  phone: '',
  salary: 0,
  joinedOn: '',
  active: true,
};

/** Shape a staff record is allowed to expose over the API (never passwords or hashes). */
export function sanitizeStaff(staff) {
  if (!staff) return null;
  const { pinHash, pin, passwordHash, password, homeUserId, ...rest } = staff;
  return rest;
}

export function staffDisplayName(staff) {
  return str(staff?.name, 'staff');
}
