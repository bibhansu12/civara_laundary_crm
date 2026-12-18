import { ApiError } from '../utils/errors.js';
import { has, requireObject, requireString } from './common.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function readEmail(value) {
  if (typeof value !== 'string') throw ApiError.badRequest('Enter a valid email address.');
  const email = value.trim().toLowerCase();
  if (email.length > 120 || !EMAIL_RE.test(email)) throw ApiError.badRequest('Enter a valid email address.');
  return email;
}

export function readPassword(value, { min = 1, label = 'Password' } = {}) {
  if (typeof value !== 'string' || !value) throw ApiError.badRequest(`Enter your ${label.toLowerCase()}.`);
  if (value.length < min) throw ApiError.badRequest(`${label} must be at least ${min} characters.`);
  if (value.length > 100) throw ApiError.badRequest(`${label} must be 100 characters or fewer.`);
  return value;
}

export function validateLogin(body) {
  const b = requireObject(body);
  return {
    email: readEmail(b.email),
    password: readPassword(b.password),
  };
}

export function validateSignup(body) {
  const b = requireObject(body);
  return {
    name: requireString(b.name, 'Full name', { min: 2, max: 80 }),
    email: readEmail(b.email),
    password: readPassword(b.password, { min: 6 }),
  };
}

export function validateAccountUpdate(body) {
  const b = requireObject(body);
  const out = {};
  if (has(b, 'name')) out.name = requireString(b.name, 'Full name', { min: 2, max: 80 });
  if (has(b, 'email')) out.email = readEmail(b.email);
  if (has(b, 'newPassword')) out.newPassword = readPassword(b.newPassword, { min: 6, label: 'New password' });
  if (has(b, 'currentPassword')) {
    if (typeof b.currentPassword !== 'string') throw ApiError.badRequest('Current password is incorrect.');
    out.currentPassword = b.currentPassword;
  }
  if (!Object.keys(out).length) throw ApiError.badRequest('Nothing to update.');
  if ((out.email !== undefined || out.newPassword !== undefined) && !out.currentPassword) {
    throw ApiError.badRequest('Enter your current password.');
  }
  return out;
}
