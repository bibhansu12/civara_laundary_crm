import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { getState, startTestServer } from './helpers.js';

let ctx;
let api;
let admin;

const shirts = [{ id: 'ln_1', serviceId: 'svc_pc', garmentId: null, name: 'Shirt', qty: 4, weight: 0, unitPrice: 75, addonIds: [] }];
const newOrder = async () => {
  const r = await api.post('/api/orders', { customerId: 'cus_1', dueAt: new Date(Date.now() + 86400000).toISOString(), items: shirts }, admin);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data;
};
const list = async (query = '') => (await api.get(`/api/activity${query}`, admin)).data;
const detail = async (id) => (await api.get(`/api/activity/${id}`, admin)).data;
const field = (activity, label) => activity.changes.flatMap((c) => c.fields).find((f) => f.label === label);

before(async () => {
  ctx = await startTestServer();
  api = ctx.api;
  admin = await api.login();
});
after(async () => { await ctx.close(); });

describe('activity log', () => {
  test('an order, its status and its payment are logged with who did it and the old and new values', async () => {
    const order = await newOrder();
    let [top] = (await list()).rows;
    const customer = (await getState(api, admin)).customers.find((c) => c.id === 'cus_1');
    assert.equal(top.title, 'New order');
    assert.equal(top.customer.name, customer.name);
    assert.equal(top.orderId, order.id);
    assert.ok(top.actorName);
    assert.equal(top.changes, undefined, 'the list has no details');
    assert.match(field(await detail(top.id), 'Items').to, /Shirt × 4/);

    await api.post(`/api/orders/${order.id}/status`, { status: 'at_warehouse' }, admin);
    [top] = (await list()).rows;
    assert.equal(top.title, 'Order moved: At warehouse, not washed');
    assert.deepEqual(field(await detail(top.id), 'Status'), { label: 'Status', from: 'At store, not washed', to: 'At warehouse, not washed' });

    const paid = await api.post('/api/payments', { customerId: 'cus_1', orderId: order.id, amount: 100, method: 'cash' }, admin);
    assert.equal(paid.status, 201, JSON.stringify(paid.data));
    [top] = (await list()).rows;
    assert.equal(top.title, 'Money received');
    assert.deepEqual(top.kinds, ['money'], 'the paid amount of the order is a side effect');
    const full = await detail(top.id);
    assert.equal(field(full, 'Amount').to, 'Rs 100');
    assert.equal(field(full, 'Paid').to, 'Rs 100');
  });

  test('a price change keeps the old price, and a refused save leaves no entry', async () => {
    const garment = (await getState(api, admin)).garments[0];
    const [serviceId, price] = Object.entries(garment.prices)[0];
    const r = await api.put(`/api/garments/${garment.id}`, { ...garment, prices: { ...garment.prices, [serviceId]: price + 5 } }, admin);
    const saved = r.status === 200 ? r : await api.patch(`/api/garments/${garment.id}`, { prices: { ...garment.prices, [serviceId]: price + 5 } }, admin);
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    const { rows: [top], total } = await list('?kind=prices');
    assert.equal(top.title, 'Garment changed');
    const [change] = (await detail(top.id)).changes;
    assert.deepEqual(change.fields.map((f) => [f.from, f.to]), [[`Rs ${price.toLocaleString('en-IN')}`, `Rs ${(price + 5).toLocaleString('en-IN')}`]]);

    const before = (await list()).total;
    assert.equal((await api.post('/api/orders', { customerId: 'nobody', items: shirts }, admin)).status >= 400, true);
    assert.equal((await list()).total, before);
    assert.ok(total >= 1);
  });

  test('filters, search and wrong input', async () => {
    const all = await list('?limit=500');
    assert.equal((await list('?limit=1')).rows.length, 1);
    assert.equal((await list('?limit=1')).total, all.total);
    assert.ok((await list('?kind=orders')).rows.every((a) => a.kinds.includes('orders')));
    assert.ok((await list('?q=money%20received')).rows.every((a) => /money received/i.test(a.title)));
    assert.equal((await list('?q=%25')).total, 0, 'a percent sign is not a wildcard');
    assert.equal((await list('?actor=nobody')).total, 0);
    assert.equal((await list('?to=2020-01-01T00:00:00.000Z')).total, 0);
    assert.equal((await api.get('/api/activity?kind=wrong', admin)).status, 400);
    assert.equal((await api.get('/api/activity?from=wrong', admin)).status, 400);
    assert.equal((await api.get('/api/activity/nothing', admin)).status, 404);
  });

  test('a website request shows as Website', async () => {
    const r = await api.post('/api/public/pickup-requests', { name: 'Sita', phone: '9800000077', address: 'Kalanki' });
    assert.ok(r.status < 300, JSON.stringify(r.data));
    const [top] = (await list('?actor=website')).rows;
    assert.deepEqual([top.title, top.actorName], ['Website pickup request', 'Website']);
    assert.ok((await list()).people.some((p) => p.id === 'website'));
  });

  test('only staff with the reports permission, and only their own shop', async () => {
    const make = async (role) => {
      const email = `${role}@activity.com`;
      await api.post('/api/staff', { name: role, phone: '9800000001', role, email, password: 'secret1' }, admin);
      return api.login(email, 'secret1');
    };
    assert.equal((await api.get('/api/activity')).status, 401);
    assert.equal((await api.get('/api/activity', await make('rider'))).status, 403);
    assert.equal((await api.get('/api/activity', await make('operator'))).status, 403);
    const other = await api.signup({ name: 'Other Shop', email: 'other@activity.com', password: 'secret1', phone: '9800000002' });
    const seen = await api.get('/api/activity', other.token);
    assert.equal(seen.status, 200);
    assert.ok(seen.data.rows.every((a) => a.actorName === 'Other Shop'));
  });

  test('passwords are never in the log, and a restore is one entry', async () => {
    const texts = await Promise.all((await list('?limit=500')).rows.map(async (a) => JSON.stringify(await detail(a.id))));
    assert.ok(texts.every((t) => !/secret1|passwordHash/i.test(t)));
    const backup = (await api.get('/api/admin/backup', admin)).data;
    backup.expenses = [];
    const r = await api.post('/api/admin/import', backup, admin);
    assert.ok(r.status < 300, JSON.stringify(r.data).slice(0, 300));
    assert.equal((await list()).rows[0].title, 'Backup restored');
  });
});
