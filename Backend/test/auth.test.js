import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { getState, queryDb, startTestServer } from './helpers.js';

let ctx;
let api;
let owner;

before(async () => {
  ctx = await startTestServer();
  api = ctx.api;
});

after(async () => {
  await ctx.close();
});

beforeEach(async () => {
  const r = await api.post('/api/admin/reset-demo', {});
  assert.equal(r.status, 200);
  owner = await api.login();
});

describe('admin email auth', () => {
  test('health check is public', async () => {
    const r = await api.get('/api/health');
    assert.equal(r.status, 200);
    assert.equal(r.data.ok, true);
  });

  test('bootstrap returns shop and the demo admin credentials only while unchanged', async () => {
    const r = await api.get('/api/auth/bootstrap');
    assert.equal(r.status, 200);
    assert.equal(r.data.shop.name, 'Civara Laundry Express');
    assert.deepEqual(r.data.demo, { email: 'admin@civara.com', password: 'admin123' });
    assert.equal('staff' in r.data, false);

    await api.patch('/api/auth/account', { currentPassword: 'admin123', newPassword: 'newsecret1' }, owner);
    const again = await api.get('/api/auth/bootstrap');
    assert.equal(again.data.demo, null);
  });

  test('admin can sign in with email + password; response never leaks secrets', async () => {
    const r = await api.post('/api/auth/login', { email: 'ADMIN@Civara.com ', password: 'admin123' });
    assert.equal(r.status, 200);
    assert.ok(r.data.token.length >= 32);
    assert.equal(r.data.user.id, 'stf_owner');
    assert.equal(r.data.user.role, 'owner');
    assert.equal(r.data.user.email, 'admin@civara.com');
    for (const key of ['pin', 'pinHash', 'password', 'passwordHash']) {
      assert.equal(key in r.data.user, false);
    }
    assert.ok(r.data.expiresAt);
  });

  test('wrong password, unknown email and validation errors are rejected', async () => {
    const wrong = await api.post('/api/auth/login', { email: 'admin@civara.com', password: 'nope' });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.data.message, 'Wrong email or password.');
    const unknown = await api.post('/api/auth/login', { email: 'ghost@example.com', password: 'whatever' });
    assert.equal(unknown.status, 401);
    assert.equal(unknown.data.message, 'Wrong email or password.');
    assert.equal((await api.post('/api/auth/login', { email: 'not-an-email', password: 'x' })).status, 400);
    assert.equal((await api.post('/api/auth/login', { email: 'admin@civara.com', password: '' })).status, 400);
    assert.equal((await api.post('/api/auth/login', {})).status, 400);
  });

  test('staff without a login cannot sign in (old PIN fields rejected)', async () => {
    // Team-only staff have no email/password; old staff PIN fields are not accepted either.
    const pin = await api.post('/api/auth/login', { staffId: 'stf_cnt1', pin: '0000' });
    assert.equal(pin.status, 400);
    const manager = await api.post('/api/auth/login', { email: 'manager@example.com', password: '0000' });
    assert.equal(manager.status, 401);
    const state = await getState(api, owner);
    const noLogin = state.staff.find((s) => s.id === 'stf_cnt1');
    assert.equal('email' in noLogin, false);
    assert.equal('passwordHash' in noLogin, false);
    assert.equal('pinHash' in noLogin, false);
  });

  test('owner can give a staff member a login; they get a role-based account and a users row', async () => {
    const created = await api.post('/api/staff', {
      name: 'Counter Login', phone: '9000000011', role: 'counter', email: 'Counter@Civara.com', password: 'counter1',
    }, owner);
    assert.equal(created.status, 201);
    assert.equal(created.data.email, 'counter@civara.com');
    for (const key of ['password', 'passwordHash', 'pin', 'pinHash']) assert.equal(key in created.data, false, key);

    // `users` table holds the login with a hashed password, never the plain password
    const rows = await queryDb('SELECT id, name, email, role, active, password_hash FROM users WHERE id = ?', [created.data.id]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].email, 'counter@civara.com');
    assert.equal(rows[0].role, 'counter');
    assert.equal(rows[0].active, 1);
    assert.ok(rows[0].password_hash.startsWith('scrypt$'));
    assert.equal(rows[0].password_hash.includes('counter1'), false);

    // login works and returns the non-owner role
    const login = await api.post('/api/auth/login', { email: 'counter@civara.com', password: 'counter1' });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.id, created.data.id);
    assert.equal(login.data.user.role, 'counter');
    assert.equal(login.data.user.email, 'counter@civara.com');
    for (const key of ['password', 'passwordHash']) assert.equal(key in login.data.user, false, key);
    const token = login.data.token;
    assert.equal((await api.get('/api/auth/me', token)).data.user.role, 'counter');

    // counter permissions: can create customers, cannot manage staff, settings or backups
    assert.equal((await api.post('/api/customers', { name: 'Counter Customer', phone: '9876500011' }, token)).status, 201);
    assert.equal((await api.post('/api/staff', { name: 'Nope', phone: '9123456789', role: 'counter' }, token)).status, 403);
    assert.equal((await api.patch('/api/settings', { section: 'shop', patch: { branch: 'Kalanki, Bafal' } }, token)).status, 403);
    assert.equal((await api.get('/api/admin/backup', token)).status, 403);

    // duplicate login email is rejected (staff + signup)
    assert.equal((await api.post('/api/staff', { name: 'Copy Cat', phone: '9000000012', role: 'rider', email: 'counter@civara.com', password: 'secret1' }, owner)).status, 409);
    assert.equal((await api.post('/api/auth/signup', { name: 'Copy Admin', email: 'counter@civara.com', password: 'secret1' })).status, 409);
  });

  test('password reset, email change and removing a staff login', async () => {
    const created = await api.post('/api/staff', {
      name: 'Rider Login', phone: '9000000013', role: 'rider', email: 'rider@civara.com', password: 'rider123',
    }, owner);
    assert.equal(created.status, 201);
    const first = await api.login('rider@civara.com', 'rider123');
    const staffId = created.data.id;

    // new password (email unchanged)
    const reset = await api.patch(`/api/staff/${staffId}`, { password: 'newpass99' }, owner);
    assert.equal(reset.status, 200);
    assert.equal((await api.post('/api/auth/login', { email: 'rider@civara.com', password: 'rider123' })).status, 401);
    assert.equal((await api.post('/api/auth/login', { email: 'rider@civara.com', password: 'newpass99' })).status, 200);

    // changing the email keeps the password working
    const moved = await api.patch(`/api/staff/${staffId}`, { email: 'rider2@civara.com' }, owner);
    assert.equal(moved.status, 200);
    assert.equal(moved.data.email, 'rider2@civara.com');
    assert.equal((await api.post('/api/auth/login', { email: 'rider@civara.com', password: 'newpass99' })).status, 401);
    const relog = await api.post('/api/auth/login', { email: 'rider2@civara.com', password: 'newpass99' });
    assert.equal(relog.status, 200);
    const second = relog.data.token;

    // clearing the email removes the login and revokes existing sessions
    const removed = await api.patch(`/api/staff/${staffId}`, { email: '' }, owner);
    assert.equal(removed.status, 200);
    assert.equal('email' in removed.data, false);
    assert.equal((await api.post('/api/auth/login', { email: 'rider2@civara.com', password: 'newpass99' })).status, 401);
    assert.equal((await api.get('/api/state', first)).status, 401);
    assert.equal((await api.get('/api/state', second)).status, 401);
    assert.equal((await queryDb('SELECT id FROM users WHERE id = ?', [staffId])).length, 0);
  });

  test('staff login validation', async () => {
    const base = { name: 'Valid Person', phone: '9000000014', role: 'counter' };
    // email without password / password without email / short password / bad email
    assert.equal((await api.post('/api/staff', { ...base, email: 'a@b.com' }, owner)).status, 400);
    assert.equal((await api.post('/api/staff', { ...base, password: 'secret1' }, owner)).status, 400);
    assert.equal((await api.post('/api/staff', { ...base, email: 'a@b.com', password: '123' }, owner)).status, 400);
    assert.equal((await api.post('/api/staff', { ...base, email: 'nope', password: 'secret1' }, owner)).status, 400);
    // adding a login to a team-only staff member needs a password
    const teamOnly = await api.post('/api/staff', base, owner);
    assert.equal(teamOnly.status, 201);
    assert.equal((await api.patch(`/api/staff/${teamOnly.data.id}`, { email: 'late@civara.com' }, owner)).status, 400);
    assert.equal((await api.patch(`/api/staff/${teamOnly.data.id}`, { email: 'late@civara.com', password: 'secret1' }, owner)).status, 200);
    assert.equal((await api.post('/api/auth/login', { email: 'late@civara.com', password: 'secret1' })).status, 200);
  });

  test('state requires a valid bearer token and never exposes secrets', async () => {
    const anon = await api.get('/api/state');
    assert.equal(anon.status, 401);
    const bad = await api.get('/api/state', 'not-a-real-token');
    assert.equal(bad.status, 401);

    const state = await getState(api, owner);
    assert.equal(state.version, 2);
    assert.ok(Array.isArray(state.orders) && state.orders.length > 0);
    for (const s of state.staff) {
      for (const key of ['pin', 'pinHash', 'password', 'passwordHash']) {
        assert.equal(key in s, false);
      }
    }
    assert.ok(state.settings.permissions.owner.includes('*'));
  });

  test('me reflects the session user', async () => {
    const r = await api.get('/api/auth/me', owner);
    assert.equal(r.status, 200);
    assert.equal(r.data.user.id, 'stf_owner');
  });

  test('logout invalidates the session token', async () => {
    const token = await api.login();
    assert.equal((await api.get('/api/state', token)).status, 200);
    const out = await api.post('/api/auth/logout', {}, token);
    assert.equal(out.status, 200);
    assert.equal((await api.get('/api/state', token)).status, 401);
  });

  test('signup creates a new admin account that can sign in, with unique email', async () => {
    const r = await api.post('/api/auth/signup', { name: 'Second Admin', email: 'Boss@Example.com', password: 'secret1' });
    assert.equal(r.status, 201);
    assert.ok(r.data.token.length >= 32);
    assert.equal(r.data.user.name, 'Second Admin');
    assert.equal(r.data.user.role, 'owner');
    assert.equal(r.data.user.email, 'boss@example.com');
    for (const key of ['pin', 'pinHash', 'password', 'passwordHash']) {
      assert.equal(key in r.data.user, false);
    }
    // signup token works immediately
    assert.equal((await api.get('/api/state', r.data.token)).status, 200);

    // duplicate email (case-insensitive) is rejected
    const dup = await api.post('/api/auth/signup', { name: 'Copy', email: 'boss@example.com', password: 'secret2' });
    assert.equal(dup.status, 409);
    assert.equal(dup.data.message, 'An account with this email already exists.');

    // can sign in with the new account
    const login = await api.post('/api/auth/login', { email: 'boss@example.com', password: 'secret1' });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.id, r.data.user.id);

    // New accounts get their own isolated workspace: no shared orders/customers/team.
    const newState = await getState(api, r.data.token);
    assert.equal(newState.orders.length, 0);
    assert.equal(newState.customers.length, 0);
    assert.equal(newState.payments.length, 0);
    assert.equal(newState.staff.length, 1);
    assert.equal(newState.staff[0].id, r.data.user.id);
    // The existing owner workspace is untouched.
    const state = await getState(api, owner);
    assert.equal(state.staff.filter((s) => s.role === 'owner').length, 1);
    assert.ok(state.staff.every((s) => !('passwordHash' in s)));
  });

  test('signup validation', async () => {
    const base = { name: 'Valid Name', email: 'valid@example.com', password: 'secret1' };
    assert.equal((await api.post('/api/auth/signup', { ...base, name: 'A' })).status, 400);
    assert.equal((await api.post('/api/auth/signup', { ...base, email: 'nope' })).status, 400);
    assert.equal((await api.post('/api/auth/signup', { ...base, password: '123' })).status, 400);
    assert.equal((await api.post('/api/auth/signup', { ...base, password: '' })).status, 400);
    assert.equal((await api.post('/api/auth/signup', {})).status, 400);
  });

  test('account update changes name, email and password after confirming the current password', async () => {
    const noCurrent = await api.patch('/api/auth/account', { newPassword: 'freshpass1' }, owner);
    assert.equal(noCurrent.status, 400);
    const wrongCurrent = await api.patch('/api/auth/account', { currentPassword: 'bad', newPassword: 'freshpass1' }, owner);
    assert.equal(wrongCurrent.status, 400);
    assert.equal(wrongCurrent.data.message, 'Current password is incorrect.');

    const updated = await api.patch('/api/auth/account', {
      name: 'Ritika C.', email: 'owner@civara.com', currentPassword: 'admin123', newPassword: 'freshpass1',
    }, owner);
    assert.equal(updated.status, 200);
    assert.equal(updated.data.user.name, 'Ritika C.');
    assert.equal(updated.data.user.email, 'owner@civara.com');

    assert.equal((await api.post('/api/auth/login', { email: 'admin@civara.com', password: 'admin123' })).status, 401);
    assert.equal((await api.post('/api/auth/login', { email: 'owner@civara.com', password: 'freshpass1' })).status, 200);

    // email must stay unique
    await api.post('/api/auth/signup', { name: 'Other Admin', email: 'other@civara.com', password: 'secret9' });
    const clash = await api.patch('/api/auth/account', { email: 'other@civara.com', currentPassword: 'freshpass1' }, owner);
    assert.equal(clash.status, 409);

    // name-only update needs no password
    const rename = await api.patch('/api/auth/account', { name: 'Ritika Civara' }, owner);
    assert.equal(rename.status, 200);
    assert.equal(rename.data.user.name, 'Ritika Civara');
    // bootstrap demo hint is gone after credential change
    assert.equal((await api.get('/api/auth/bootstrap')).data.demo, null);
  });

  test('deactivated user cannot sign in and existing session stops working', async () => {
    const created = await api.post('/api/staff', {
      name: 'Second User', phone: '9000000020', role: 'counter', email: 'second@example.com', password: 'secret1',
    }, owner);
    assert.equal(created.status, 201);
    const token = await api.login('second@example.com', 'secret1');
    assert.equal((await api.get('/api/state', token)).status, 200);

    const deact = await api.patch(`/api/staff/${created.data.id}`, { active: false }, owner);
    assert.equal(deact.status, 200);
    assert.equal((await api.get('/api/state', token)).status, 401);
    const login = await api.post('/api/auth/login', { email: 'second@example.com', password: 'secret1' });
    assert.equal(login.status, 403);
    assert.equal(login.data.message, 'This account is not active.');

    // deactivating yourself is blocked
    const self = await api.patch('/api/staff/stf_owner', { active: false }, owner);
    assert.equal(self.status, 400);
  });

  test('malformed JSON gets a 400 with a message', async () => {
    const res = await fetch(`${ctx.base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json',
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.message, 'Request body is not valid JSON.');
  });

  test('unknown API routes return JSON 404', async () => {
    const r = await api.get('/api/nope', owner);
    assert.equal(r.status, 404);
    assert.match(r.data.message, /No API route/);
  });
});
