import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Backend/ root folder (src/config -> ../..). */
export const ROOT_DIR = path.resolve(__dirname, '../..');

// Load Backend/.env when it exists. Real environment variables always win.
try {
  process.loadEnvFile?.(path.join(ROOT_DIR, '.env'));
} catch {
  // No .env file: defaults + process.env are used.
}

const toInt = (value, fallback, min = 0) => {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n >= min ? n : fallback;
};

const toPositiveNumber = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export function createConfig(env = process.env) {
  const cors = String(env.CORS_ORIGIN ?? '*').trim();
  return {
    rootDir: ROOT_DIR,
    env: env.NODE_ENV || 'development',
    port: toInt(env.PORT, 5000, 0),
    host: env.HOST || '0.0.0.0',
    // Legacy JSON file: imported into MySQL the first time an empty database is opened.
    dataFile: path.resolve(ROOT_DIR, env.DATA_FILE || './data/civara-data.json'),
    db: {
      host: env.DB_HOST || '127.0.0.1',
      port: toInt(env.DB_PORT, 3306, 1),
      user: env.DB_USER || 'root',
      password: env.DB_PASSWORD ?? '',
      name: env.DB_NAME || 'civara_laundry',
    },
    corsOrigins: cors === '' || cors === '*' ? '*' : cors.split(',').map((s) => s.trim()).filter(Boolean),
    sessionTtlHours: toPositiveNumber(env.SESSION_TTL_HOURS, 168),
    // Temporary switch: the app opens without a login screen, signed in as the first owner account.
    // On by default while sign-in is built separately; set AUTH_DISABLED=false to require a login.
    authDisabled: String(env.AUTH_DISABLED ?? 'true').trim().toLowerCase() !== 'false',
    // Shop that receives website pickup requests (login email); empty means the oldest active owner.
    websiteOwnerEmail: String(env.WEBSITE_OWNER_EMAIL ?? '').trim().toLowerCase(),
    websiteMaxRequests: toInt(env.WEBSITE_MAX_REQUESTS, 5, 1),
    loginMaxAttempts: toInt(env.LOGIN_MAX_ATTEMPTS, 10, 1),
    loginWindowMs: toInt(env.LOGIN_WINDOW_MINUTES, 10, 1) * 60 * 1000,
    resetMaxRequests: toInt(env.RESET_MAX_REQUESTS, 5, 1),
    jsonLimit: env.JSON_LIMIT || '25mb',
    // Built frontend (frontend/dist) is served by the API server when present.
    frontendDist: path.resolve(ROOT_DIR, '../frontend/dist'),
  };
}

const config = createConfig();
export default config;
