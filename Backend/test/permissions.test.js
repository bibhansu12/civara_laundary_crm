import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { getState, queryDb, startTestServer } from './helpers.js';

let ctx;
let api;
let admin;

before(async () => {
  ctx = await startTestServer();
  api = ctx.api;
});

after(async () => {
  await ctx.close();
});

beforeEach(async () => {
  await api.post('/api/admin/reset-demo', {});
  admin = await api.login();
});

describe('admin-only access', () => {
  test('only email/password accounts can sign in; old staff PIN login is rejected', async () => {
    const attempts = [
      { staffId: 'stf_owner', pin: '1234' },
      { staffId: 'stf_mgr', pin: '0000' },
      { staffId: 'stf_cnt1', pin: '0000' },
      { staffId: 'stf_op1', pin: '0000' },
      { staffId: 'stf_rdr1', pin: '0000' },
      { email: 'stf_mgr', password: '0000' },
      { email: 'neha@example.com', password: '0000' },
    ];
    for (const body of attempts) {
      const r = await api.post('/api/auth/login', body);
      assert.ok([400, 401].includes(r.status), JSON.stringify({ body, status: r.status }));
    }
    assert.equal((await api.post('/api/auth/login', { email: 'admin@civara.com', password: 'admin123' })).status, 200);
  });

  test('the signed-in admin (owner) has full permissions across every module', async () => {
    const state = await getState(api, admin);
    assert.deepEqual(state.settings.permissions.owner, ['*']);
    // admin can create everything
    assert.equal((await api.post('/api/customers', { name: 'Test Customer', phone: '9876543210' }, admin)).status, 201);
    assert.equal((await api.post('/api/orders', {
      customerId: 'cus_1', items: [], dueAt: new Date(Date.now() + 86400000).toISOString(),
    }, admin)).status, 201);
    assert.equal((await api.post('/api/payments', { customerId: 'cus_1', kind: 'topup', method: 'cash', amount: 100 }, admin)).status, 201);
    assert.equal((await api.post('/api/inventory/inv_1/stock-moves', { qty: 2, reason: 'Purchase' }, admin)).status, 200);
    assert.equal((await api.put('/api/attendance', { staffId: 'stf_op1', date: '2026-01-05', patch: { status: 'present', in: '09:00' } }, admin)).status, 200);
    assert.equal((await api.post('/api/messages', { customerId: 'cus_1', text: 'Hello there', channel: 'whatsapp' }, admin)).status, 201);
    assert.equal((await api.patch('/api/settings', { section: 'shop', patch: { branch: 'Kalanki, Bafal' } }, admin)).status, 200);
    assert.equal((await api.post('/api/staff', { name: 'New Counter', phone: '9000000000', role: 'counter' }, admin)).status, 201);
    assert.equal((await api.get('/api/admin/backup', admin)).status, 200);
    assert.equal((await api.post('/api/admin/clear-all', {}, admin)).status, 200);
  });

  test('a second admin created via signup gets full owner access in their own isolated workspace', async () => {
    const signup = await api.post('/api/auth/signup', { name: 'Boss Two', email: 'two@civara.com', password: 'secret1' });
    assert.equal(signup.status, 201);
    const token = signup.data.token;
    const state = await getState(api, token);
    assert.equal(state.settings.permissions.owner[0], '*');
    // Does not see the original admin's shop data.
    assert.equal(state.orders.length, 0);
    assert.equal(state.customers.length, 0);
    assert.equal((await api.get('/api/admin/backup', token)).status, 200);
    assert.equal((await api.post('/api/admin/clear-all', {}, token)).status, 200);
    // Original admin still has their orders.
    assert.ok((await getState(api, admin)).orders.length > 0);
  });

  test('settings permissions map can be configured per role by the owner', async () => {
    const state = await getState(api, admin);
    const current = state.settings.permissions.counter;
    const grant = await api.patch('/api/settings', {
      section: 'permissions',
      patch: { ...state.settings.permissions, counter: [...current, 'settings'] },
    }, admin);
    assert.equal(grant.status, 200);
    assert.ok(grant.data.permissions.counter.includes('settings'));
    // owner remains '*'
    assert.deepEqual(grant.data.permissions.owner, ['*']);
  });

  test('each role gets its own interface: API permissions follow the role', async () => {
    const makeUser = async (role, email) => {
      const r = await api.post('/api/staff', {
        name: `${role} user`, phone: '9000000100', role, email, password: 'secret1',
      }, admin);
      assert.equal(r.status, 201, JSON.stringify(r.data));
      return r.data;
    };
    await makeUser('counter', 'counter-role@civara.com');
    await makeUser('rider', 'rider-role@civara.com');
    await makeUser('operator', 'operator-role@civara.com');
    await makeUser('manager', 'manager-role@civara.com');

    const counter = await api.login('counter-role@civara.com', 'secret1');
    const rider = await api.login('rider-role@civara.com', 'secret1');
    const operator = await api.login('operator-role@civara.com', 'secret1');
    const manager = await api.login('manager-role@civara.com', 'secret1');

    // every role starts without the owner's customers/orders; riders share the shop but only see their own runs
    for (const token of [counter, rider, operator, manager]) {
      const ws = await getState(api, token);
      assert.equal(ws.customers.length, 0);
      assert.equal(ws.orders.length, 0);
    }

    // counter: counter work yes, staff/settings/backup no
    const counterCustomer = await api.post('/api/customers', { name: 'Role Test', phone: '9876500100' }, counter);
    assert.equal(counterCustomer.status, 201);
    assert.equal((await api.post('/api/payments', { customerId: counterCustomer.data.id, kind: 'topup', method: 'cash', amount: 50 }, counter)).status, 201);
    assert.equal((await api.post('/api/staff', { name: 'Nope', phone: '9000000101', role: 'counter' }, counter)).status, 403);
    assert.equal((await api.patch('/api/settings', { section: 'shop', patch: { branch: 'Kalanki, Bafal' } }, counter)).status, 403);
    // the owner's workspace does not see the counter's new customer
    assert.equal((await getState(api, admin)).customers.some((c) => c.phone === '9876500100'), false);

    // rider: only the rider page — no orders list, customers, payments, inventory, staff or settings
    assert.equal((await api.get('/api/orders', rider)).status, 403);
    assert.equal((await api.post('/api/customers', { name: 'Nope', phone: '9876500101' }, rider)).status, 403);
    assert.equal((await api.post('/api/staff', { name: 'Nope', phone: '9000000104', role: 'counter' }, rider)).status, 403);
    assert.equal((await api.post('/api/payments', { customerId: 'cus_1', kind: 'topup', method: 'cash', amount: 50 }, rider)).status, 403);
    assert.equal((await api.post('/api/inventory/inv_1/stock-moves', { qty: 1, reason: 'Purchase' }, rider)).status, 403);

    // operator: can update order status + inventory, cannot take payments or manage customers
    assert.equal((await api.post('/api/inventory/inv_1/stock-moves', { qty: 2, reason: 'Purchase' }, operator)).status, 200);
    assert.equal((await api.post('/api/customers', { name: 'Nope', phone: '9876500102' }, operator)).status, 403);
    assert.equal((await api.post('/api/payments', { customerId: 'cus_1', kind: 'topup', method: 'cash', amount: 50 }, operator)).status, 403);
    assert.equal((await api.get('/api/admin/backup', operator)).status, 403);

    // manager: runs the shop (staff, orders, reports) but has no settings / backup access
    assert.equal((await api.post('/api/staff', { name: 'Manager Hire', phone: '9000000103', role: 'counter' }, manager)).status, 201);
    assert.equal((await api.get('/api/admin/backup', manager)).status, 403);
    assert.equal((await api.patch('/api/settings', { section: 'shop', patch: { branch: 'Kalanki, Bafal' } }, manager)).status, 403);
  });

  test('changing a user role updates their interface and permissions without losing login', async () => {
    const created = await api.post('/api/staff', {
      name: 'Role Switch', phone: '9000000102', role: 'counter', email: 'switch@civara.com', password: 'secret1',
    }, admin);
    assert.equal(created.status, 201);
    const token = await api.login('switch@civara.com', 'secret1');
    const ownCustomer = await api.post('/api/customers', { name: 'Switch Customer', phone: '9876500102' }, token);
    assert.equal(ownCustomer.status, 201);
    assert.equal((await api.post('/api/payments', { customerId: ownCustomer.data.id, kind: 'topup', method: 'cash', amount: 25 }, token)).status, 201);

    // change to rider: payments are no longer allowed on the same session, login stays
    const changed = await api.patch(`/api/staff/${created.data.id}`, { role: 'rider' }, admin);
    assert.equal(changed.status, 200);
    assert.equal(changed.data.email, 'switch@civara.com');
    assert.equal((await api.post('/api/payments', { customerId: ownCustomer.data.id, kind: 'topup', method: 'cash', amount: 25 }, token)).status, 403);
    assert.equal((await api.get('/api/auth/me', token)).data.user.role, 'rider');
    const login = await api.post('/api/auth/login', { email: 'switch@civara.com', password: 'secret1' });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.role, 'rider');
    const rows = await queryDb('SELECT role FROM users WHERE id = ?', [created.data.id]);
    assert.equal(rows[0].role, 'rider');
  });

  test('deactivating a user revokes their session and blocks sign-in', async () => {
    const created = await api.post('/api/staff', {
      name: 'Temp User', phone: '9000000105', role: 'counter', email: 'temp@civara.com', password: 'secret1',
    }, admin);
    assert.equal(created.status, 201);
    const id = created.data.id;
    const token = await api.login('temp@civara.com', 'secret1');
    assert.equal((await api.get('/api/state', token)).status, 200);

    const off = await api.patch(`/api/staff/${id}`, { active: false }, admin);
    assert.equal(off.status, 200);
    assert.equal((await api.get('/api/state', token)).status, 401);
    assert.equal((await api.post('/api/auth/login', { email: 'temp@civara.com', password: 'secret1' })).status, 403);
  });

  test('each account has its own isolated workspace in memory and in MySQL', async () => {
    const created = await api.post('/api/staff', {
      name: 'Iso User', phone: '9000000106', role: 'counter', email: 'iso@civara.com', password: 'secret1',
    }, admin);
    assert.equal(created.status, 201);
    const iso = await api.login('iso@civara.com', 'secret1');
    const isoStart = await getState(api, iso);
    assert.equal(isoStart.orders.length, 0);
    assert.equal(isoStart.customers.length, 0);
    assert.equal(isoStart.payments.length, 0);
    assert.equal(isoStart.staff.length, 1);
    assert.equal(isoStart.staff[0].id, created.data.id);

    const isoCustomer = await api.post('/api/customers', { name: 'Iso Customer', phone: '9876500300' }, iso);
    assert.equal(isoCustomer.status, 201);
    const adminCustomer = await api.post('/api/customers', { name: 'Admin Customer', phone: '9876500301' }, admin);
    assert.equal(adminCustomer.status, 201);

    assert.equal((await getState(api, iso)).customers.some((c) => c.phone === '9876500301'), false);
    assert.equal((await getState(api, admin)).customers.some((c) => c.phone === '9876500300'), false);

    // MySQL rows are scoped by user_id (same customer id can exist in both workspaces)
    const isoRows = await queryDb('SELECT user_id, id FROM customers WHERE user_id = ?', [created.data.id]);
    const adminRows = await queryDb(`SELECT user_id, id FROM customers WHERE user_id = 'stf_owner'`);
    assert.equal(isoRows.some((r) => r.id === isoCustomer.data.id), true);
    assert.equal(adminRows.some((r) => r.id === adminCustomer.data.id), true);
    assert.equal(isoRows.some((r) => r.user_id !== created.data.id), false);
    const settingsRows = await queryDb('SELECT user_id FROM settings WHERE user_id IN (?, ?)', ['stf_owner', created.data.id]);
    assert.equal(settingsRows.length, 2);
  });

  test('owner safeguards: cannot deactivate yourself or remove the last owner', async () => {
    const selfDeactivate = await api.patch('/api/staff/stf_owner', { active: false }, admin);
    assert.equal(selfDeactivate.status, 400);
    assert.equal(selfDeactivate.data.message, 'You cannot deactivate your own account.');
    const demote = await api.patch('/api/staff/stf_owner', { role: 'manager' }, admin);
    assert.equal(demote.status, 400);
    assert.equal(demote.data.message, 'Keep at least one owner.');
    const selfDelete = await api.del('/api/staff/stf_owner', admin);
    assert.equal(selfDelete.status, 400);
    assert.equal(selfDelete.data.message, 'You cannot delete yourself.');
  });
});
