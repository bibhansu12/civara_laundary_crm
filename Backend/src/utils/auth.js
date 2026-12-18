import crypto from 'node:crypto';

const SCRYPT_KEYLEN = 32;
export const HASH_PREFIX = 'scrypt';

export const DEMO_ADMIN_EMAIL = 'admin@civara.com';
export const DEMO_ADMIN_PASSWORD = 'admin123';

/** Hash a secret with a random salt. Format: scrypt$<saltHex>$<hashHex> */
export function hashSecret(secret) {
  const value = String(secret ?? '');
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(value, salt, SCRYPT_KEYLEN);
  return `${HASH_PREFIX}$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function isSecretHash(value) {
  return typeof value === 'string' && /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/.test(value);
}

export function verifySecret(secret, storedHash) {
  if (!isSecretHash(storedHash)) return false;
  const [, saltHex, hashHex] = storedHash.split('$');
  const expected = Buffer.from(hashHex, 'hex');
  let actual;
  try {
    actual = crypto.scryptSync(String(secret ?? ''), Buffer.from(saltHex, 'hex'), SCRYPT_KEYLEN);
  } catch {
    return false;
  }
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

/* Passwords (admin email login) */

export function hashPassword(password) {
  return hashSecret(String(password ?? ''));
}

export function verifyPassword(password, storedHash) {
  return verifySecret(String(password ?? ''), storedHash);
}

/** True when this admin account still uses the public demo credentials. */
export function isDemoAdmin(email, passwordHash) {
  return String(email || '').toLowerCase() === DEMO_ADMIN_EMAIL && verifyPassword(DEMO_ADMIN_PASSWORD, passwordHash);
}

