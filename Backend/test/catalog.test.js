import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { getState, readTable, startTestServer } from './helpers.js';

let ctx;
let api;
let owner;
let counter;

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
  counter = owner;
});

describe('customers', () => {
  test('create, list, update and validation', async () => {
    const created = await api.post('/api/customers', {
      id: 'cus_client_1', name: '  Test Person ', phone: '98765 43210', email: 'test@example.com', tags: ['VIP', 'VIP', 'Corporate'],
    }, counter);
    assert.equal(created.status, 201);
    assert.equal(created.data.id, 'cus_client_1');
    assert.equal(created.data.name, 'Test Person');
    assert.equal(created.data.phone, '9876543210');
    assert.equal(created.data.wallet, 0);
    assert.equal(created.data.points, 0);
    assert.ok(created.data.createdAt);
    assert.deepEqual(created.data.tags, ['VIP', 'Corporate']);

    const list = await api.get('/api/customers', counter);
    assert.equal(list.status, 200);
    assert.ok(list.data.some((c) => c.id === 'cus_client_1'));

    // duplicate phone
    const dupPhone = await api.post('/api/customers', { name: 'Other', phone: '9876543210' }, counter);
    assert.equal(dupPhone.status, 409);
    assert.equal(dupPhone.data.message, 'Another customer already uses this number.');
    // duplicate client id
    assert.equal((await api.post('/api/customers', { id: 'cus_client_1', name: 'Other', phone: '9876543211' }, counter)).status, 409);
    // validation
    assert.equal((await api.post('/api/customers', { name: '', phone: '9876543212' }, counter)).status, 400);
    assert.equal((await api.post('/api/customers', { name: 'Bad', phone: '12345' }, counter)).status, 400);
    assert.equal((await api.post('/api/customers', { name: 'Bad', phone: '9876543212', email: 'nope' }, counter)).status, 400);

    // partial update keeps other fields
    const upd = await api.patch('/api/customers/cus_client_1', { notes: 'Prefers morning', wallet: 250, points: 5 }, counter);
    assert.equal(upd.status, 200);
    assert.equal(upd.data.name, 'Test Person');
    assert.equal(upd.data.phone, '9876543210');
    assert.equal(upd.data.wallet, 250);
    assert.equal(upd.data.points, 5);

    // call log: validated, kept on later updates, bad results refused
    const call = { id: 'cal_1', at: '2026-12-21T10:00:00.000Z', outcome: 'call_back', note: ' Busy ', followUp: '2026-12-24' };
    const logged = await api.patch('/api/customers/cus_client_1', { calls: [call] }, counter);
    assert.equal(logged.status, 200);
    assert.deepEqual(logged.data.calls, [{ ...call, note: 'Busy', by: null }]);
    assert.equal((await api.patch('/api/customers/cus_client_1', { notes: 'x' }, counter)).data.calls.length, 1);
    assert.equal((await api.patch('/api/customers/cus_client_1', { calls: [{ ...call, outcome: 'maybe' }] }, counter)).status, 400);
    assert.equal((await api.patch('/api/customers/cus_client_1', { calls: [{ ...call, followUp: '24-12-2026' }] }, counter)).status, 400);
    // an order confirmed without a pickup
    const ordered = await api.patch('/api/customers/cus_client_1', { calls: [{ ...call, outcome: 'order_confirmed' }] }, counter);
    assert.deepEqual([ordered.status, ordered.data.calls[0].outcome], [200, 'order_confirmed']);
    // a confirmed pickup keeps its day and time
    const confirmed = { ...call, id: 'cal_2', outcome: 'confirmed', pickupDate: '2026-12-22', pickupSlot: '08:00 - 10:00' };
    assert.deepEqual((await api.patch('/api/customers/cus_client_1', { calls: [confirmed] }, counter)).data.calls[0], { ...confirmed, note: 'Busy', by: null });
    assert.equal((await api.patch('/api/customers/cus_client_1', { calls: [{ ...confirmed, pickupDate: 'soon' }] }, counter)).status, 400);
    assert.equal(upd.data.notes, 'Prefers morning');
    assert.equal((await api.patch('/api/customers/cus_client_1', { phone: '123' }, counter)).status, 400);
    assert.equal((await api.patch('/api/customers/cus_missing', { notes: 'x' }, counter)).status, 404);
  });

  test('phone is optional, and customers without one do not clash', async () => {
    const first = await api.post('/api/customers', { id: 'cus_nophone_1', name: 'Sandip' }, counter);
    assert.equal(first.status, 201);
    assert.equal(first.data.phone, '');
    assert.equal((await api.post('/api/customers', { name: 'Mala', phone: '' }, counter)).status, 201);
    assert.equal((await api.post('/api/customers', { name: 'Bad', phone: 'abc' }, counter)).status, 400);

    assert.equal((await api.patch('/api/customers/cus_nophone_1', { notes: 'Regular' }, counter)).status, 200);
    const withPhone = await api.patch('/api/customers/cus_nophone_1', { phone: '9876501234' }, counter);
    assert.equal(withPhone.data.phone, '9876501234');
  });

  test('delete customer cascades messages and is blocked when orders exist', async () => {
    await api.post('/api/customers', { id: 'cus_del_1', name: 'Delete Me', phone: '9000011111' }, counter);
    const msg = await api.post('/api/messages', { customerId: 'cus_del_1', text: 'Hello', channel: 'sms' }, counter);
    assert.equal(msg.status, 201);

    const del = await api.del('/api/customers/cus_del_1', owner);
    assert.equal(del.status, 200);
    const state = await getState(api, owner);
    assert.equal(state.customers.some((c) => c.id === 'cus_del_1'), false);
    assert.equal(state.messages.some((m) => m.customerId === 'cus_del_1'), false);

    // cus_1 has seed orders
    const blocked = await api.del('/api/customers/cus_1', owner);
    assert.equal(blocked.status, 409);
    assert.match(blocked.data.message, /cannot be deleted/);
    assert.equal((await api.del('/api/customers/cus_missing', owner)).status, 404);
  });

  test('a customer whose only orders are cancelled can be deleted, unless money was recorded on them', async () => {
    const draft = (customerId) => ({
      customerId,
      items: [{ id: 'ln_a', serviceId: 'svc_dc', garmentId: 'gar_1', name: 'Shirt', qty: 1, weight: 0, unitPrice: 120, addonIds: [] }],
      dueAt: new Date(Date.now() + 2 * 86400000).toISOString(),
    });

    await api.post('/api/customers', { id: 'cus_del_2', name: 'Cancelled Only', phone: '9000022222' }, counter);
    const order = await api.post('/api/orders', draft('cus_del_2'), counter);
    assert.equal(order.status, 201);
    const open = await api.del('/api/customers/cus_del_2', owner);
    assert.equal(open.status, 409);
    assert.match(open.data.message, /Cancel or remove their orders/);

    assert.equal((await api.post(`/api/orders/${order.data.id}/cancel`, { reason: 'Duplicate' }, counter)).status, 200);
    assert.equal((await api.del('/api/customers/cus_del_2', owner)).status, 200);
    const state = await getState(api, owner);
    assert.equal(state.customers.some((c) => c.id === 'cus_del_2'), false);
    assert.equal(state.orders.some((o) => o.id === order.data.id), false);

    await api.post('/api/customers', { id: 'cus_del_3', name: 'Paid Then Cancelled', phone: '9000033333' }, counter);
    const paidOrder = await api.post('/api/orders', draft('cus_del_3'), counter);
    assert.equal(paidOrder.status, 201);
    const pay = await api.post('/api/payments', { orderId: paidOrder.data.id, customerId: 'cus_del_3', amount: 50, method: 'cash' }, counter);
    assert.equal(pay.status, 201);
    await api.post(`/api/orders/${paidOrder.data.id}/cancel`, { reason: 'Changed mind' }, counter);
    const blocked = await api.del('/api/customers/cus_del_3', owner);
    assert.equal(blocked.status, 409);
    assert.match(blocked.data.message, /payments on cancelled orders/);
  });
});

describe('catalogue: services, garments, add-ons, coupons', () => {
  test('services CRUD and validation', async () => {
    const created = await api.post('/api/services', { name: 'Blanket Wash', code: 'bw', unit: 'kg', rate: 90, turnaround: 2, tone: 'teal', description: 'Heavy wash' }, owner);
    assert.equal(created.status, 201);
    assert.equal(created.data.code, 'BW');
    assert.equal(created.data.active, true);
    assert.match(created.data.id, /^svc_/);

    assert.equal((await api.post('/api/services', { name: 'Bad', unit: 'litre' }, owner)).status, 400);
    assert.equal((await api.post('/api/services', { name: 'Bad', unit: 'kg', tone: 'pink' }, owner)).status, 400);
    assert.equal((await api.post('/api/services', { name: 'Bad', unit: 'kg', rate: -5 }, owner)).status, 400);
    assert.equal((await api.post('/api/services', { unit: 'kg' }, owner)).status, 400);

    const upd = await api.patch(`/api/services/${created.data.id}`, { active: false }, owner);
    assert.equal(upd.status, 200);
    assert.equal(upd.data.active, false);
    assert.equal(upd.data.name, 'Blanket Wash');

    assert.equal((await api.del(`/api/services/${created.data.id}`, owner)).status, 200);
    assert.equal((await api.del(`/api/services/${created.data.id}`, owner)).status, 404);
  });

  test('garments validate category and price map', async () => {
    const created = await api.post('/api/garments', { name: 'Test Coat', category: 'Men', prices: { svc_dc: 111 } }, owner);
    assert.equal(created.status, 201);
    assert.equal(created.data.active, true);
    assert.equal((await api.post('/api/garments', { name: 'X', category: 'Aliens' }, owner)).status, 400);
    assert.equal((await api.post('/api/garments', { name: 'X', category: 'Men', prices: { svc_dc: -1 } }, owner)).status, 400);
    const upd = await api.patch(`/api/garments/${created.data.id}`, { prices: { svc_dc: 125, svc_pl: 50 } }, owner);
    assert.equal(upd.status, 200);
    assert.deepEqual(upd.data.prices, { svc_dc: 125, svc_pl: 50 });
    assert.equal(upd.data.category, 'Men');
  });

  test('add-ons and coupons', async () => {
    const addon = await api.post('/api/addons', { name: 'Perfume', price: 25 }, owner);
    assert.equal(addon.status, 201);
    assert.equal(addon.data.active, true);
    assert.equal((await api.post('/api/addons', { name: 'Bad', price: -2 }, owner)).status, 400);

    const coupon = await api.post('/api/coupons', { code: 'save10', type: 'percent', value: 10, minOrder: 200, maxDiscount: 50, expiresOn: '2027-01-31' }, owner);
    assert.equal(coupon.status, 201);
    assert.equal(coupon.data.code, 'SAVE10');
    assert.equal((await api.post('/api/coupons', { code: 'SAVE10', type: 'flat', value: 20 }, owner)).status, 409);
    assert.equal((await api.post('/api/coupons', { code: 'BAD', type: 'percent', value: 120 }, owner)).status, 400);
    assert.equal((await api.post('/api/coupons', { code: 'BAD', type: 'flat', value: -5 }, owner)).status, 400);
    assert.equal((await api.post('/api/coupons', { code: 'BAD', type: 'flat', value: 20, expiresOn: '31-01-2027' }, owner)).status, 400);

    const upd = await api.patch(`/api/coupons/${coupon.data.id}`, { active: false }, owner);
    assert.equal(upd.status, 200);
    assert.equal(upd.data.active, false);
    assert.equal(upd.data.code, 'SAVE10');
    const flat = await api.patch(`/api/coupons/${coupon.data.id}`, { type: 'flat', value: 40 }, owner);
    assert.equal(flat.status, 200);
    assert.equal(flat.data.maxDiscount, 0);
  });
});

describe('inventory, expenses, tasks', () => {
  test('inventory item CRUD', async () => {
    const created = await api.post('/api/inventory', { name: 'Bleach', unit: 'L', qty: 5, reorderLevel: 2, costPerUnit: 100, supplier: 'CleanCo' }, owner);
    assert.equal(created.status, 201);
    assert.match(created.data.id, /^inv_/);
    assert.equal(created.data.qty, 5);
    assert.equal((await api.post('/api/inventory', { name: 'Bad', unit: 'L', qty: -1 }, owner)).status, 400);
    const upd = await api.patch(`/api/inventory/${created.data.id}`, { qty: 8 }, owner);
    assert.equal(upd.status, 200);
    assert.equal(upd.data.qty, 8);
    assert.equal(upd.data.name, 'Bleach');
    assert.equal((await api.del(`/api/inventory/${created.data.id}`, owner)).status, 200);
    const list = await api.get('/api/inventory', owner);
    assert.equal(list.data.some((i) => i.id === created.data.id), false);
  });

  test('expenses validation and partial updates', async () => {
    const created = await api.post('/api/expenses', { date: '2026-12-17', category: 'Supplies', amount: 250, method: 'cash', paidTo: 'Shop', note: 'Detergent' }, owner);
    assert.equal(created.status, 201);
    assert.match(created.data.id, /^exp_/);
    assert.equal(created.data.amount, 250);
    assert.equal((await api.post('/api/expenses', { date: '2026-12-17', category: 'Aliens', amount: 10 }, owner)).status, 400);
    assert.equal((await api.post('/api/expenses', { date: '2026-12-17', amount: 0 }, owner)).status, 400);
    assert.equal((await api.post('/api/expenses', { date: 'today', amount: 10 }, owner)).status, 400);
    const upd = await api.patch(`/api/expenses/${created.data.id}`, { amount: 300 }, owner);
    assert.equal(upd.status, 200);
    assert.equal(upd.data.amount, 300);
    assert.equal(upd.data.category, 'Supplies');
  });

  test('tasks: create sets audit fields, toggle done, validation', async () => {
    const created = await api.post('/api/tasks', { title: 'Call customer', assigneeId: 'stf_cnt1', due: '2026-12-18', priority: 'high', createdAt: '1999-01-01', createdBy: 'hacker' }, owner);
    assert.equal(created.status, 201);
    assert.equal(created.data.done, false);
    assert.equal(created.data.doneAt, null);
    assert.equal(created.data.createdBy, 'stf_owner');
    assert.notEqual(created.data.createdAt, '1999-01-01');

    const doneAt = new Date().toISOString();
    const done = await api.patch(`/api/tasks/${created.data.id}`, { done: true, doneAt }, counter);
    assert.equal(done.status, 200);
    assert.equal(done.data.done, true);
    assert.equal(done.data.doneAt, doneAt);
    assert.equal(done.data.createdBy, 'stf_owner');

    const reopened = await api.patch(`/api/tasks/${created.data.id}`, { done: false, doneAt: null }, counter);
    assert.equal(reopened.data.done, false);
    assert.equal(reopened.data.doneAt, null);
    assert.equal((await api.post('/api/tasks', { title: 'Bad', priority: 'urgent' }, owner)).status, 400);
    assert.equal((await api.post('/api/tasks', { title: '' }, owner)).status, 400);
  });

  test('unknown collection paths return JSON 404', async () => {
    const r = await api.get('/api/bogus', owner);
    assert.equal(r.status, 404);
    assert.match(r.data.message, /No API route/);
  });
});

describe('staff', () => {
  test('create stores a team member (no login credentials) and ignores stray pin fields', async () => {
    const created = await api.post('/api/staff', { id: 'stf_new_1', name: 'New Person', phone: '9123456780', role: 'counter', pin: '2468', salary: 15000, joinedOn: '2026-12-01' }, owner);
    assert.equal(created.status, 201);
    assert.equal(created.data.id, 'stf_new_1');
    assert.equal(created.data.active, true);
    for (const key of ['pin', 'pinHash', 'password', 'passwordHash', 'email']) {
      assert.equal(key in created.data, false, key);
    }
    assert.equal(created.data.salary, 15000);

    const stored = (await readTable('staff')).find((s) => s.id === 'stf_new_1');
    assert.ok(stored);
    assert.equal('pin' in stored, false);
    assert.equal('pinHash' in stored, false);
    assert.equal('passwordHash' in stored, false);

    // staff are not a login side
    assert.equal((await api.post('/api/auth/login', { staffId: 'stf_new_1', pin: '2468' })).status, 400);
    assert.equal((await api.post('/api/auth/login', { email: 'new@example.com', password: '2468' })).status, 401);
  });

  test('staff validation and owner safeguards', async () => {
    assert.equal((await api.post('/api/staff', { name: 'A', phone: '9123456780', role: 'counter' }, owner)).status, 400);
    assert.equal((await api.post('/api/staff', { name: 'Valid Name', phone: '9123456780', role: 'wizard' }, owner)).status, 400);
    assert.equal((await api.post('/api/staff', { name: 'Valid Name', phone: '123', role: 'counter' }, owner)).status, 400);
    assert.equal((await api.post('/api/staff', { id: 'stf_owner', name: 'Dup Id', phone: '9123456780', role: 'counter' }, owner)).status, 409);

    const selfDeactivate = await api.patch('/api/staff/stf_owner', { active: false }, owner);
    assert.equal(selfDeactivate.status, 400);
    assert.equal(selfDeactivate.data.message, 'You cannot deactivate your own account.');
    const demote = await api.patch('/api/staff/stf_owner', { role: 'manager' }, owner);
    assert.equal(demote.status, 400);
    assert.equal(demote.data.message, 'Keep at least one owner.');
    const selfDelete = await api.del('/api/staff/stf_owner', owner);
    assert.equal(selfDelete.status, 400);
    assert.equal(selfDelete.data.message, 'You cannot delete yourself.');
  });

  test('staff update and deleting staff with order history', async () => {
    const created = await api.post('/api/staff', { id: 'stf_new_2', name: 'Temp Person', phone: '9123456781', role: 'counter' }, owner);
    assert.equal(created.status, 201);

    const renamed = await api.patch('/api/staff/stf_new_2', { name: 'Renamed Person', role: 'manager', salary: 22000 }, owner);
    assert.equal(renamed.status, 200);
    assert.equal(renamed.data.name, 'Renamed Person');
    assert.equal(renamed.data.role, 'manager');
    assert.equal(renamed.data.salary, 22000);
    assert.equal(renamed.data.phone, '9123456781');
    assert.equal((await api.patch('/api/staff/stf_new_2', { phone: '12' }, owner)).status, 400);
    assert.equal((await api.patch('/api/staff/stf_missing', { name: 'Ghost' }, owner)).status, 404);

    // staff page owner can deactivate / reactivate
    const off = await api.patch('/api/staff/stf_new_2', { active: false }, owner);
    assert.equal(off.status, 200);
    assert.equal(off.data.active, false);

    // stf_cnt1 has seed order history -> must be deactivated instead
    const blocked = await api.del('/api/staff/stf_cnt1', owner);
    assert.equal(blocked.status, 409);
    assert.match(blocked.data.message, /order history/);

    const removed = await api.del('/api/staff/stf_new_2', owner);
    assert.equal(removed.status, 200);
    assert.equal((await api.del('/api/staff/stf_new_2', owner)).status, 404);
  });

  test('staff list is available to the signed-in admin', async () => {
    const list = await api.get('/api/staff', owner);
    assert.equal(list.status, 200);
    assert.ok(list.data.length >= 9);
    for (const s of list.data) {
      for (const key of ['pin', 'pinHash', 'password', 'passwordHash']) assert.equal(key in s, false, key);
    }
  });
});
