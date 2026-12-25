import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Point the backend at a throwaway data file BEFORE importing src/app.js. */
export function prepareEnv(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'civara-backend-test-'));
  process.env.DATA_FILE = path.join(dir, 'civara-data.json');
  process.env.CORS_ORIGIN = '*';
  process.env.LOGIN_MAX_ATTEMPTS = '5';
  process.env.LOGIN_WINDOW_MINUTES = '10';
  process.env.RESET_MAX_REQUESTS = '1000';
  process.env.NODE_ENV = 'test';
  process.env.AUTH_DISABLED = 'false';
  Object.assign(process.env, env);
  // Each test process gets its own throwaway MySQL database (dropped on close).
  process.env.DB_NAME = process.env.DB_NAME || `civara_laundry_test_${process.pid}_${Date.now().toString(36)}`;
  return { dir, dataFile: process.env.DATA_FILE, dbName: process.env.DB_NAME };
}

function makeClient(base) {
  async function request(method, url, { token, body } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(base + url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    return { status: res.status, data };
  }

  return {
    raw: request,
    get: (url, token) => request('GET', url, { token }),
    post: (url, body, token) => request('POST', url, { body, token }),
    put: (url, body, token) => request('PUT', url, { body, token }),
    patch: (url, body, token) => request('PATCH', url, { body, token }),
    del: (url, token) => request('DELETE', url, { token }),
    async login(email = 'admin@civara.com', password = 'admin123') {
      const r = await request('POST', '/api/auth/login', { body: { email, password } });
      if (r.status !== 200) throw new Error(`login failed for ${email}: ${r.status} ${JSON.stringify(r.data)}`);
      return r.data.token;
    },
    async signup(body) {
      const r = await request('POST', '/api/auth/signup', { body });
      if (r.status !== 201) throw new Error(`signup failed: ${r.status} ${JSON.stringify(r.data)}`);
      return r.data;
    },
  };
}

/**
 * Start the API on an ephemeral localhost port with a temp data file.
 * Call from inside before() (not at module top-level) so env vars are set before import.
 */
export async function startTestServer(env = {}) {
  const paths = prepareEnv(env);
  const { createApp } = await import('../src/app.js');
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  const api = makeClient(base);
  return {
    ...paths,
    base,
    api,
    server,
    close: async () => {
      await new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      });
      const database = (await import('../src/db/index.js')).default;
      await database.close({ dropDatabase: process.env.NODE_ENV === 'test' });
    },
  };
}

/** Run a raw SQL query against this test process's MySQL database. */
export async function queryDb(sql, params = []) {
  const mysql = (await import('mysql2/promise')).default;
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME,
  });
  try {
    const [rows] = await conn.query(sql, params);
    return rows;
  } finally {
    await conn.end();
  }
}

/** Read a collection table as an array of stored records, in list order. */
export async function readTable(table) {
  const rows = await queryDb(`SELECT data FROM \`${table}\` ORDER BY position ASC, id ASC`);
  return rows.map((r) => JSON.parse(r.data));
}

/** Fixed billing used by the bill arithmetic tests, independent of the shop's default rates. */
export async function useTestBilling(api, token) {
  const r = await api.patch('/api/settings', {
    section: 'billing',
    patch: { deliveryCharge: 40, deliveryRule: 'amount', freeDeliveryAbove: 499 },
  }, token);
  if (r.status !== 200) throw new Error(`billing setup failed: ${r.status} ${JSON.stringify(r.data)}`);
}

/** Fetch the whole snapshot with a token (handy for assertions). */
export async function getState(api, token) {
  const r = await api.get('/api/state', token);
  if (r.status !== 200) throw new Error(`GET /api/state failed: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

/** Give a demo rider a login and sign in: only the rider can accept work. */
export async function riderToken(api, admin, id = 'stf_rdr1') {
  const email = `${id}@rider.com`;
  await api.patch(`/api/staff/${id}`, { email, password: 'secret1' }, admin);
  return api.login(email, 'secret1');
}
