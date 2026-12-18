import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { getState, queryDb, readTable, startTestServer } from './helpers.js';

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
  await api.post('/api/admin/reset-demo', {});
  owner = await api.login();
});

describe('inventory stock moves', () => {
  test('stock in/out adjusts quantity, logs moves and clamps at zero', async () => {
    const state = await getState(api, owner);
    const item = state.inventory.find((i) => i.id === 'inv_1') || state.inventory[0];
    const startQty = Number(item.qty || 0);

    const inn = await api.post(`/api/inventory/${item.id}/stock-moves`, { qty: 5, reason: 'Delivery arrived' }, owner);
    assert.equal(inn.status, 200);
    assert.equal(inn.data.item.qty, startQty + 5);
    assert.equal(inn.data.move.qty, 5);
    assert.equal(inn.data.move.kind, 'in');
    assert.equal(inn.data.move.reason, 'Delivery arrived');
    assert.equal(inn.data.move.by, 'stf_owner');
    assert.equal(inn.data.move.itemId, item.id);
    assert.match(inn.data.move.id, /^stk_/);

    const afterMove = await getState(api, owner);
    assert.equal(afterMove.stockMoves[0].id, inn.data.move.id);

    const out = await api.post(`/api/inventory/${item.id}/stock-moves`, { qty: -100000, reason: 'Stock take' }, owner);
    assert.equal(out.status, 200);
    assert.equal(out.data.item.qty, 0);
    assert.equal(out.data.move.kind, 'out');
    assert.equal(out.data.move.qty, -100000);
  });

  test('crossing the reorder level raises one low-stock notification', async () => {
    const created = await api.post('/api/inventory', { name: 'Starch Spray', unit: 'can', qty: 10, reorderLevel: 4 }, owner);
    assert.equal(created.status, 201);
    const id = created.data.id;
    const starchAlerts = async () => (await getState(api, owner)).notifications.filter((n) => n.body.includes('Starch Spray'));

    // 10 -> 6 stays above 4: no alert
    await api.post(`/api/inventory/${id}/stock-moves`, { qty: -4, reason: 'Used' }, owner);
    assert.equal((await starchAlerts()).length, 0);

    // 6 -> 3 crosses downwards: alert
    const low = await api.post(`/api/inventory/${id}/stock-moves`, { qty: -3, reason: 'Used' }, owner);
    assert.equal(low.status, 200);
    const alerts = await starchAlerts();
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].title, 'Stock running low');
    assert.match(alerts[0].body, /Starch Spray is down to 3 can/);
    assert.equal(alerts[0].tone, 'amber');
    assert.equal(alerts[0].link, '/inventory');
    assert.equal(alerts[0].read, false);

    // Another out move while already low: no duplicate alert
    await api.post(`/api/inventory/${id}/stock-moves`, { qty: -1, reason: 'Used' }, owner);
    assert.equal((await starchAlerts()).length, 1);
  });

  test('stock move validation', async () => {
    assert.equal((await api.post('/api/inventory/inv_missing/stock-moves', { qty: 5 }, owner)).status, 404);
    assert.equal((await api.post('/api/inventory/inv_1/stock-moves', { qty: 0 }, owner)).status, 400);
    assert.equal((await api.post('/api/inventory/inv_1/stock-moves', {}, owner)).status, 400);
    assert.equal((await api.post('/api/inventory/inv_1/stock-moves', { qty: 'many' }, owner)).status, 400);
  });
});

describe('attendance', () => {
  test('upserts by staff + date and returns the list', async () => {
    const first = await api.put('/api/attendance', { staffId: 'stf_cnt1', date: '2024-01-05', patch: { status: 'present', in: '09:05' } }, owner);
    assert.equal(first.status, 200);
    assert.equal(first.data.staffId, 'stf_cnt1');
    assert.equal(first.data.status, 'present');
    assert.equal(first.data.in, '09:05');
    assert.equal(first.data.out, '');
    assert.match(first.data.id, /^att_/);

    const second = await api.put('/api/attendance', { staffId: 'stf_cnt1', date: '2024-01-05', patch: { status: 'half', out: '14:00' } }, owner);
    assert.equal(second.status, 200);
    assert.equal(second.data.id, first.data.id);
    assert.equal(second.data.status, 'half');
    assert.equal(second.data.in, '09:05');
    assert.equal(second.data.out, '14:00');

    const raw = await api.put('/api/attendance', { staffId: 'stf_op1', date: '2024-01-05', status: 'leave' }, owner);
    assert.equal(raw.status, 200);
    assert.equal(raw.data.status, 'leave');

    const list = await api.get('/api/attendance', owner);
    assert.equal(list.status, 200);
    assert.equal(list.data.filter((a) => a.staffId === 'stf_cnt1' && a.date === '2024-01-05').length, 1);
    assert.equal(list.data.some((a) => a.staffId === 'stf_op1' && a.status === 'leave'), true);
  });

  test('attendance validation', async () => {
    assert.equal((await api.put('/api/attendance', { staffId: 'stf_cnt1', date: 'bad-date' }, owner)).status, 400);
    assert.equal((await api.put('/api/attendance', { staffId: 'stf_cnt1', date: '2026-12-17', patch: { status: 'holiday' } }, owner)).status, 400);
    assert.equal((await api.put('/api/attendance', { staffId: 'stf_cnt1', date: '2026-12-17', patch: { in: '25:99' } }, owner)).status, 400);
    assert.equal((await api.put('/api/attendance', { staffId: 'stf_missing', date: '2026-12-17' }, owner)).status, 404);
  });
});

describe('messages and notifications', () => {
  test('outgoing messages are read, incoming are unread until the thread is opened', async () => {
    const out = await api.post('/api/messages', { customerId: 'cus_1', text: 'Your order is ready', channel: 'whatsapp' }, owner);
    assert.equal(out.status, 201);
    assert.equal(out.data.direction, 'out');
    assert.equal(out.data.read, true);
    assert.equal(out.data.channel, 'whatsapp');
    assert.match(out.data.id, /^msg_/);

    const incoming = await api.post('/api/messages', { customerId: 'cus_1', text: 'Coming at 6', direction: 'in', channel: 'sms' }, owner);
    assert.equal(incoming.status, 201);
    assert.equal(incoming.data.read, false);
    assert.equal(incoming.data.direction, 'in');
    assert.equal(incoming.data.channel, 'sms');

    const read = await api.post('/api/messages/read-thread', { customerId: 'cus_1' }, owner);
    assert.equal(read.status, 200);
    assert.equal(read.data.updated >= 1, true);

    const list = await api.get('/api/messages', owner);
    assert.equal(list.status, 200);
    assert.equal(list.data.filter((m) => m.customerId === 'cus_1' && !m.read).length, 0);
    assert.equal(list.data.at(-1).id, incoming.data.id);

    const readAgain = await api.post('/api/messages/read-thread', { customerId: 'cus_1' }, owner);
    assert.equal(readAgain.data.updated, 0);
  });

  test('message validation', async () => {
    assert.equal((await api.post('/api/messages', { customerId: 'cus_1', text: '' }, owner)).status, 400);
    assert.equal((await api.post('/api/messages', { customerId: 'cus_1', text: 'Hi', channel: 'email' }, owner)).status, 400);
    assert.equal((await api.post('/api/messages', { customerId: 'cus_1', text: 'Hi', direction: 'sideways' }, owner)).status, 400);
    assert.equal((await api.post('/api/messages', { customerId: 'cus_missing', text: 'Hi' }, owner)).status, 404);
    assert.equal((await api.post('/api/messages/read-thread', { customerId: 'cus_missing' }, owner)).status, 404);
  });

  test('notifications can be marked read, all read and cleared', async () => {
    const order = await api.post('/api/orders', {
      customerId: 'cus_2', items: [], dueAt: new Date(Date.now() + 86400000).toISOString(), status: 'scheduled',
      pickup: { date: '2026-12-18', slot: '10:00 – 12:00', address: 'x', riderId: '', done: false },
      delivery: { date: '2026-12-20', slot: '10:00 – 12:00', address: 'x', riderId: '', done: false },
    }, owner);
    assert.equal(order.status, 201);

    let state = await getState(api, owner);
    const ntf = state.notifications[0];
    assert.equal(ntf.title, 'Pickup booked');
    assert.equal(ntf.read, false);

    const one = await api.post(`/api/notifications/${ntf.id}/read`, {}, owner);
    assert.equal(one.status, 200);
    assert.equal(one.data.read, true);
    assert.equal((await api.post('/api/notifications/ntf_missing/read', {}, owner)).status, 404);

    // create another unread notification
    await api.post(`/api/orders/${order.data.id}/cancel`, { reason: 'no show' }, owner);
    const readyOrder = await api.post('/api/orders', {
      customerId: 'cus_2', items: [], dueAt: new Date(Date.now() + 86400000).toISOString(),
    }, owner);
    await api.post(`/api/orders/${readyOrder.data.id}/status`, { status: 'ready' }, owner);
    state = await getState(api, owner);
    assert.equal(state.notifications[0].read, false);

    const all = await api.post('/api/notifications/read-all', {}, owner);
    assert.equal(all.status, 200);
    assert.equal(all.data.updated >= 1, true);
    state = await getState(api, owner);
    assert.equal(state.notifications.every((n) => n.read), true);

    const cleared = await api.del('/api/notifications', owner);
    assert.equal(cleared.status, 200);
    assert.equal(cleared.data.cleared, state.notifications.length);
    state = await getState(api, owner);
    assert.deepEqual(state.notifications, []);
  });
});

describe('settings', () => {
  test('patch shop and billing sections, including tax toggles', async () => {
    const shop = await api.patch('/api/settings', { section: 'shop', patch: { branch: 'Indiranagar', openAt: '08:30' } }, owner);
    assert.equal(shop.status, 200);
    assert.equal(shop.data.shop.branch, 'Indiranagar');
    assert.equal(shop.data.shop.openAt, '08:30');
    assert.equal(shop.data.shop.name, 'Civara Laundry');

    const billing = await api.patch('/api/settings', { section: 'billing', patch: { prefix: 'civ', taxEnabled: false, taxRate: 5, deliveryCharge: 60, freeDeliveryAbove: 1000 } }, owner);
    assert.equal(billing.status, 200);
    assert.equal(billing.data.billing.prefix, 'CIV');
    assert.equal(billing.data.billing.taxEnabled, false);
    assert.equal(billing.data.billing.taxRate, 5);
    assert.equal(billing.data.billing.nextNumber >= 1001, true);

    const order = await api.post('/api/orders', {
      customerId: 'cus_1', dueAt: new Date(Date.now() + 86400000).toISOString(),
      items: [{ id: 'ln_1', serviceId: 'svc_wf', garmentId: null, name: 'Wash & Fold', qty: 3, weight: 3, unitPrice: 80, addonIds: [] }],
      delivery: { date: '2026-12-20', slot: '10:00 – 12:00', address: 'x', riderId: '', done: false },
    }, owner);
    assert.equal(order.status, 201);
    assert.match(order.data.number, /^CIV-\d+$/);
    // tax disabled: subtotal 240 + delivery 60 = 300, no tax
    assert.equal(order.data.totals.delivery, 60);
    assert.equal(order.data.totals.tax, 0);
    assert.equal(order.data.total, 300);
  });

  test('slots replace, templates merge, permissions and receipt footer', async () => {
    const slots = await api.patch('/api/settings', { section: 'slots', patch: ['09:00 – 11:00', '17:00 – 19:00'] }, owner);
    assert.equal(slots.status, 200);
    assert.deepEqual(slots.data.slots, ['09:00 – 11:00', '17:00 – 19:00']);

    const template = await api.patch('/api/settings', { section: 'templates', patch: { ready: 'Hi {{name}}, {{number}} is ready!' } }, owner);
    assert.equal(template.status, 200);
    assert.equal(template.data.templates.ready, 'Hi {{name}}, {{number}} is ready!');
    assert.ok(template.data.templates.received);

    const perms = await api.patch('/api/settings', {
      section: 'permissions',
      patch: { counter: ['dashboard', 'orders'], owner: [] }, // owner is ignored and stays '*'
    }, owner);
    assert.equal(perms.status, 200);
    assert.deepEqual(perms.data.permissions.counter, ['dashboard', 'orders']);
    assert.deepEqual(perms.data.permissions.owner, ['*']);

    const footer = await api.patch('/api/settings', { section: null, patch: { receiptFooter: ' Thank you, visit again! ' } }, owner);
    assert.equal(footer.status, 200);
    assert.equal(footer.data.receiptFooter, 'Thank you, visit again!');

    const get = await api.get('/api/settings', owner);
    assert.equal(get.status, 200);
    assert.equal(get.data.receiptFooter, 'Thank you, visit again!');
  });

  test('settings validation', async () => {
    const patch = (body) => api.patch('/api/settings', body, owner);
    assert.equal((await patch({ section: 'nope', patch: {} })).status, 400);
    assert.equal((await patch({ section: 'slots', patch: [] })).status, 400);
    assert.equal((await patch({ section: 'slots', patch: ['A', 'A'] })).status, 400);
    assert.equal((await patch({ section: 'slots', patch: [''] })).status, 400);
    assert.equal((await patch({ section: 'slots', patch: 'morning' })).status, 400);
    assert.equal((await patch({ section: 'shop', patch: { name: '   ' } })).status, 400);
    assert.equal((await patch({ section: 'shop', patch: { pinHash: 'x' } })).status, 400);
    assert.equal((await patch({ section: 'billing', patch: { taxRate: 150 } })).status, 400);
    assert.equal((await patch({ section: 'billing', patch: { nextNumber: 0 } })).status, 400);
    assert.equal((await patch({ section: 'billing', patch: { taxEnabled: 'yes' } })).status, 400);
    assert.equal((await patch({ section: 'billing', patch: { prefix: '' } })).status, 400);
    assert.equal((await patch({ section: 'templates', patch: { ready: '' } })).status, 400);
    assert.equal((await patch({ section: 'templates', patch: { unknown: 'x' } })).status, 400);
    assert.equal((await patch({ section: null, patch: { name: 'Hack' } })).status, 400);
    assert.equal((await patch({ section: null, patch: {} })).status, 400);
    assert.equal((await patch({ section: 'permissions', patch: { wizard: ['orders'] } })).status, 400);
    assert.equal((await patch({ section: 'permissions', patch: { counter: 'all' } })).status, 400);
  });
});

describe('admin: backup, import, clear, reset', () => {
  test('backup never contains login secrets and import restores workspace data', async () => {
    const backup = await api.get('/api/admin/backup', owner);
    assert.equal(backup.status, 200);
    const data = backup.data;
    assert.equal(data.version, 2);
    assert.ok(data.staff.every((s) => !('password' in s) && !('passwordHash' in s) && !('pin' in s) && !('pinHash' in s)));
    assert.ok(data.orders.length > 0);

    // Make changes after the backup
    await api.patch('/api/settings', { section: 'shop', patch: { name: 'Changed Shop' } }, owner);
    await api.post('/api/customers', { id: 'cus_after_backup', name: 'After Backup', phone: '9111122222' }, owner);
    const changed = await api.patch('/api/auth/account', { currentPassword: 'admin123', newPassword: 'newpass99' }, owner);
    assert.equal(changed.status, 200);

    const imp = await api.post('/api/admin/import', data, owner);
    assert.equal(imp.status, 200);
    assert.deepEqual(imp.data, { ok: true });

    const state = await getState(api, owner);
    assert.equal(state.settings.shop.name, 'Civara Laundry');
    assert.equal(state.customers.some((c) => c.id === 'cus_after_backup'), false);
    assert.equal(state.orders.length, data.orders.length);

    // Login accounts are global and are not part of a workspace backup restore.
    assert.equal((await api.post('/api/auth/login', { email: 'admin@civara.com', password: 'admin123' })).status, 401);
    assert.equal((await api.post('/api/auth/login', { email: 'admin@civara.com', password: 'newpass99' })).status, 200);
    // owner session token still valid (sessions are not part of the backup)
    assert.equal((await api.get('/api/state', owner)).status, 200);
  });

  test('import accepts a legacy snapshot (plain pin fields) and strips secrets', async () => {
    const backup = (await api.get('/api/admin/backup', owner)).data;
    const legacy = structuredClone(backup);
    legacy.staff = legacy.staff.map(({ email: _email, ...s }) => ({ ...s, pin: '0000' }));
    legacy.staff[0].pin = '4321';
    legacy.settings.shop.name = 'Legacy Shop';

    const imp = await api.post('/api/admin/import', legacy, owner);
    assert.equal(imp.status, 200);
    const state = await getState(api, owner);
    assert.equal(state.settings.shop.name, 'Legacy Shop');
    assert.ok(state.staff.every((s) => !('pin' in s) && !('pinHash' in s) && !('password' in s) && !('passwordHash' in s)));

    // stored workspace rows never hold login secrets
    const storedStaff = await readTable('staff');
    assert.ok(storedStaff.every((s) => !('pin' in s) && !('password' in s) && !('pinHash' in s) && !('passwordHash' in s)));
    const storedAdmin = storedStaff.find((s) => s.role === 'owner');
    assert.equal('passwordHash' in storedAdmin, false);

    // global login account keeps working after importing workspace data
    assert.equal((await api.post('/api/auth/login', { email: 'admin@civara.com', password: 'admin123' })).status, 200);
  });

  test('imported backup with plain password on a staff record strips it and keeps global logins unchanged', async () => {
    const backup = (await api.get('/api/admin/backup', owner)).data;
    const custom = structuredClone(backup);
    custom.staff = custom.staff.map((s) => {
      if (s.role !== 'owner') return s;
      return { ...s, email: 'newadmin@example.com', password: 'brandnew1' };
    });
    const imp = await api.post('/api/admin/import', custom, owner);
    assert.equal(imp.status, 200);
    const storedStaff = await readTable('staff');
    assert.equal(JSON.stringify(storedStaff).includes('brandnew1'), false);
    assert.ok(storedStaff.every((s) => !('password' in s) && !('passwordHash' in s)));
    assert.equal((await api.post('/api/auth/login', { email: 'newadmin@example.com', password: 'brandnew1' })).status, 401);
    assert.equal((await api.post('/api/auth/login', { email: 'admin@civara.com', password: 'admin123' })).status, 200);
  });

  test('invalid backups are rejected with 400 and leave data untouched', async () => {
    const bad = [
      {},
      { version: 1, orders: [], settings: {} },
      { version: 2, settings: {} },
      { version: 2, orders: [], settings: {}, customers: 'nope' },
      [],
      'not-an-object',
    ];
    for (const body of bad) {
      const r = await api.post('/api/admin/import', body, owner);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.match(r.data.message, /Civara backup|not valid JSON/);
    }
    const state = await getState(api, owner);
    assert.equal(state.orders.length >= 1, true);
  });

  test('clear-all keeps staff, catalogue, inventory and settings but wipes business data', async () => {
    const before = await getState(api, owner);
    const res = await api.post('/api/admin/clear-all', {}, owner);
    assert.equal(res.status, 200);
    assert.deepEqual(res.data, { ok: true });

    const after = await getState(api, owner);
    for (const key of ['customers', 'orders', 'payments', 'stockMoves', 'expenses', 'attendance', 'tasks', 'messages', 'notifications']) {
      assert.deepEqual(after[key], [], `${key} should be cleared`);
    }
    assert.equal(after.staff.length, before.staff.length);
    assert.equal(after.services.length, before.services.length);
    assert.equal(after.garments.length, before.garments.length);
    assert.equal(after.addons.length, before.addons.length);
    assert.equal(after.coupons.length, before.coupons.length);
    assert.equal(after.inventory.length, before.inventory.length);
    assert.equal(after.settings.billing.nextNumber, 1001);

    // a new order after clearing starts from 1001 with a fresh customer
    await api.post('/api/customers', { id: 'cus_fresh', name: 'Fresh', phone: '9000099999' }, owner);
    const order = await api.post('/api/orders', {
      customerId: 'cus_fresh', items: [], dueAt: new Date(Date.now() + 86400000).toISOString(),
    }, owner);
    assert.equal(order.status, 201);
    assert.equal(order.data.number, 'CIV-1001');
    // admin login keeps working after clearing business data
    assert.equal((await api.post('/api/auth/login', { email: 'admin@civara.com', password: 'admin123' })).status, 200);
  });

  test('reset-demo is public and restores fresh demo data', async () => {
    await api.post('/api/admin/clear-all', {}, owner);
    assert.equal((await getState(api, owner)).orders.length, 0);

    const reset = await api.post('/api/admin/reset-demo', {});
    assert.equal(reset.status, 200);
    const state = await getState(api, owner);
    assert.ok(state.orders.length > 0);
    assert.ok(state.customers.length > 0);
    assert.equal(state.settings.billing.nextNumber > 1001, true);
    assert.equal(state.settings.shop.name, 'Civara Laundry');
    assert.equal((await api.post('/api/auth/login', { email: 'admin@civara.com', password: 'admin123' })).status, 200);
    assert.deepEqual((await api.get('/api/auth/bootstrap')).data.demo, { email: 'admin@civara.com', password: 'admin123' });
  });
});

describe('persistence', () => {
  test('MySQL tables hold per-user state + hashed sessions and never plain secrets', async () => {
    const settingsRows = await queryDb(`SELECT data FROM settings WHERE user_id = 'stf_owner'`);
    assert.equal(settingsRows.length, 1);
    const settings = JSON.parse(settingsRows[0].data);
    assert.equal(settings.shop.name, 'Civara Laundry');
    const sessionRows = await queryDb('SELECT token_hash, staff_id, expires_at FROM sessions');
    assert.ok(sessionRows.length >= 1);
    assert.ok(sessionRows.every((s) => typeof s.token_hash === 'string' && s.token_hash.length === 64));
    assert.equal(sessionRows.some((s) => s.token_hash === owner), false);
    const orderRows = await queryDb(`SELECT user_id, data FROM orders WHERE user_id = 'stf_owner'`);
    assert.ok(orderRows.length > 0);
    const staffRows = await readTable('staff');
    const admin = staffRows.find((s) => s.id === 'stf_owner');
    assert.equal(admin.email, 'admin@civara.com');
    assert.ok(staffRows.every((s) => !('pin' in s) && !('password' in s) && !('pinHash' in s) && !('passwordHash' in s)));
    // the login table exists with real columns and hashed passwords only
    const userRows = await queryDb('SELECT id, name, email, role, active, password_hash, home_user_id FROM users');
    assert.ok(userRows.length >= 1);
    const adminUser = userRows.find((u) => u.id === 'stf_owner');
    assert.equal(adminUser.email, 'admin@civara.com');
    assert.equal(adminUser.role, 'owner');
    assert.equal(adminUser.active, 1);
    assert.equal(adminUser.home_user_id, 'stf_owner');
    assert.ok(adminUser.password_hash.startsWith('scrypt$'));
    assert.equal(userRows.some((u) => u.id === 'stf_cnt1'), false);

    // a rejected mutation must roll back completely (no partial state, no nextNumber bump)
    const beforeState = await getState(api, owner);
    const target = beforeState.orders[0];
    const failed = await api.put(`/api/orders/${target.id}`, { paid: 5, total: 1 }, owner);
    assert.equal(failed.status, 400);
    const afterState = await getState(api, owner);
    assert.deepEqual(afterState.orders.find((o) => o.id === target.id), target);
    assert.equal(afterState.settings.billing.nextNumber, beforeState.settings.billing.nextNumber);

    // a failed draft-payment order (wallet has too little) must not consume an order number
    const customer = beforeState.customers.find((c) => Number(c.wallet || 0) < 1);
    if (customer) {
      const failedOrder = await api.post('/api/orders', {
        customerId: customer.id,
        items: [{ id: 'ln_1', serviceId: 'svc_wf', garmentId: null, name: 'Wash & Fold', qty: 2, weight: 2, unitPrice: 80, addonIds: [] }],
        dueAt: new Date(Date.now() + 86400000).toISOString(),
        payment: { amount: 10, method: 'wallet' },
      }, owner);
      assert.equal(failedOrder.status, 400);
      const rolled = await getState(api, owner);
      assert.equal(rolled.orders.length, beforeState.orders.length);
      assert.equal(rolled.settings.billing.nextNumber, beforeState.settings.billing.nextNumber);
    }
  });
});
