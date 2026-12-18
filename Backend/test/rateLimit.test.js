import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { startTestServer } from './helpers.js';

let ctx;
let api;

before(async () => {
  ctx = await startTestServer({ LOGIN_MAX_ATTEMPTS: '3', LOGIN_WINDOW_MINUTES: '10', RESET_MAX_REQUESTS: '3' });
  api = ctx.api;
});

after(async () => {
  await ctx.close();
});

describe('rate limiting', () => {
  test('repeated wrong passwords for the same email are locked out; other admins are unaffected', async () => {
    const second = await api.post('/api/auth/signup', { name: 'Second Admin', email: 'second@example.com', password: 'secret1' });
    assert.equal(second.status, 201);

    for (let i = 0; i < 3; i += 1) {
      const r = await api.post('/api/auth/login', { email: 'admin@civara.com', password: 'wrong-password' });
      assert.equal(r.status, 401);
    }
    const locked = await api.post('/api/auth/login', { email: 'admin@civara.com', password: 'admin123' });
    assert.equal(locked.status, 429);
    assert.match(locked.data.message, /Too many wrong passwords/);

    // a different admin account can still sign in
    const other = await api.post('/api/auth/login', { email: 'second@example.com', password: 'secret1' });
    assert.equal(other.status, 200);
  });

  test('a successful login resets the failure count for that email', async () => {
    assert.equal((await api.post('/api/auth/signup', { name: 'Reset Tester', email: 'reset@example.com', password: 'secret1' })).status, 201);
    const attempt = (password) => api.post('/api/auth/login', { email: 'reset@example.com', password });
    assert.equal((await attempt('bad1')).status, 401);
    assert.equal((await attempt('bad2')).status, 401);
    assert.equal((await attempt('secret1')).status, 200);
    // count restarted: two more failures are allowed, then success still works
    assert.equal((await attempt('bad1')).status, 401);
    assert.equal((await attempt('bad2')).status, 401);
    assert.equal((await attempt('secret1')).status, 200);
  });

  test('public demo reset endpoint is rate limited', async () => {
    for (let i = 0; i < 3; i += 1) {
      assert.equal((await api.post('/api/admin/reset-demo', {})).status, 200);
    }
    const blocked = await api.post('/api/admin/reset-demo', {});
    assert.equal(blocked.status, 429);
    assert.match(blocked.data.message, /Too many demo resets/);
  });
});
