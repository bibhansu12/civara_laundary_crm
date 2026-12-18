import { ApiError } from '../utils/errors.js';
import { ROLES, digitsOnly, dateKey } from '../utils/util.js';
import { booleanField, dateKeyField, has, optionalNumber, optionalString, requireObject, requireString } from './common.js';
import { readEmail, readPassword } from './authValidator.js';

/**
 * Staff records are team members. A staff member can optionally be given a
 * login (email + password) so they can sign in — their role decides which
 * interface and modules they get. Without a login they are team-only.
 */
function readLoginCreate(body) {
  const rawEmail = optionalString(body.email, 'Login email', { max: 120 });
  const rawPassword = body.password === undefined || body.password === null ? '' : body.password;
  if (typeof rawPassword !== 'string') throw ApiError.badRequest('Password must be text.');
  if (!rawEmail && !rawPassword) return {};
  if (!rawEmail) throw ApiError.badRequest('Enter an email for this login.');
  if (!rawPassword) throw ApiError.badRequest('Enter a password for this login.');
  return { email: readEmail(rawEmail), password: readPassword(rawPassword, { min: 6 }) };
}

export function validateStaffCreate(body) {
  const b = requireObject(body);
  const name = requireString(b.name, 'Full name', { min: 2, max: 80 });
  const phone = digitsOnly(optionalString(b.phone, 'Mobile number', { max: 20 }));
  if (phone.length !== 10) throw ApiError.badRequest('Enter a 10-digit mobile number.');
  const role = requireString(b.role ?? 'counter', 'Role', { max: 20 });
  if (!ROLES.includes(role)) throw ApiError.badRequest('Choose a valid role.');
  if (role === 'owner') throw ApiError.badRequest('Admin accounts are created from the sign-up screen.');
  const salary = optionalNumber(b.salary, 'Monthly salary', { min: 0, fallback: 0 });
  const joinedOn = dateKeyField(b.joinedOn, 'Joined on', { fallback: dateKey() });
  const active = booleanField(b.active, 'Active', true);
  return { name, phone, role, salary, joinedOn, active, ...readLoginCreate(b) };
}

/** Only fields that were sent are returned. */
export function validateStaffUpdate(body) {
  const b = requireObject(body);
  const out = {};
  if (has(b, 'name')) out.name = requireString(b.name, 'Full name', { min: 2, max: 80 });
  if (has(b, 'phone')) {
    const phone = digitsOnly(optionalString(b.phone, 'Mobile number', { max: 20 }));
    if (phone.length !== 10) throw ApiError.badRequest('Enter a 10-digit mobile number.');
    out.phone = phone;
  }
  if (has(b, 'role')) {
    const role = requireString(b.role, 'Role', { max: 20 });
    if (!ROLES.includes(role)) throw ApiError.badRequest('Choose a valid role.');
    out.role = role;
  }
  if (has(b, 'salary')) out.salary = optionalNumber(b.salary, 'Monthly salary', { min: 0, fallback: 0 });
  if (has(b, 'joinedOn')) out.joinedOn = dateKeyField(b.joinedOn, 'Joined on', { fallback: '' });
  if (has(b, 'active')) out.active = booleanField(b.active, 'Active');

  if (has(b, 'email')) {
    if (b.email === null || b.email === '') out.email = ''; // removes the login
    else if (typeof b.email !== 'string') throw ApiError.badRequest('Enter a valid email address.');
    else out.email = b.email.trim() ? readEmail(b.email) : '';
  }
  if (has(b, 'password')) {
    if (b.password === null || b.password === '') {
      // blank = keep the current password (or no login yet)
    } else {
      out.password = readPassword(b.password, { min: 6 });
    }
  }
  return out;
}
