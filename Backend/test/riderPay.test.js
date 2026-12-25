import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { getState, startTestServer } from './helpers.js';

let ctx;
let api;
let admin;
let ram;
let ramToken;
let n = 0;

const ok = (r) => { assert.ok(r.status < 300, JSON.stringify(r.data)); return r.data; };
const wash = (weight) => [{ id: 'ln_1', serviceId: 'svc_wf', garmentId: null, name: 'Wash', qty: 10, weight, unitPrice: 0, addonIds: [] }];
const shirts = [{ id: 'ln_1', serviceId: 'svc_pc', garmentId: null, name: 'Shirt', qty: 4, weight: 0, unitPrice: 75, addonIds: [] }];
const newOrder = async (body) => ok(await api.post('/api/orders', { customerId: 'cus_1', dueAt: new Date(Date.now() + 86400000).toISOString(), ...body }, admin));
const status = async (id, value) => ok(await api.post(`/api/orders/${id}/status`, { status: value }, admin));
const carry = async (id, direction, kg) => {
  const { trip } = ok(await api.post('/api/warehouse-trips', { ids: [id], direction, riderId: ram }, admin));
  ok(await api.post('/api/rider/accept', { trips: [trip.id] }, ramToken));
  return ok(await api.post(`/api/rider/trips/${trip.id}/drop`, { items: [{ orderId: id, pieces: 10, kg }] }, admin));
};
const earned = async () => (await getState(api, admin)).riderEarnings.map((e) => [e.work, e.kg, e.amount]).reverse();
const pay = (id, body) => api.put(`/api/rider-pay/riders/${id}`, body, admin);

before(async () => { ctx = await startTestServer(); api = ctx.api; });
after(async () => { await ctx.close(); });
beforeEach(async () => {
  n += 1;
  ok(await api.post('/api/admin/reset-demo', {}));
  admin = await api.login();
  ram = ok(await api.post('/api/staff', { name: 'Ram', phone: '9800000001', role: 'rider', email: `ram${n}@pay.com`, password: 'secret1' }, admin)).id;
  ramToken = await api.login(`ram${n}@pay.com`, 'secret1');
  ok(await api.put('/api/rider-pay/rates', {
    pickup: { rate: 2 }, to_warehouse: { rate: 3 }, to_washing: { rate: 5 }, from_washing: { rate: 4 }, delivery: { rate: 10 },
  }, admin));
});

describe('rider pay', () => {
  test('every finished trip and delivery earns kg x rate, and a new rate leaves old work alone', async () => {
    const order = await newOrder({ items: wash(20), delivery: { date: '2026-12-30', slot: '', address: 'Bafal', riderId: ram } });
    await carry(order.id, 'to_warehouse');
    await carry(order.id, 'to_washing');
    ok(await api.put('/api/rider-pay/rates', { to_washing: { rate: 50 } }, admin));
    await status(order.id, 'wash_completed');
    await carry(order.id, 'from_washing');
    ok(await api.post('/api/rider/accept', { deliveries: [order.id] }, ramToken));
    await status(order.id, 'out_for_delivery');
    assert.equal((await earned()).length, 3, 'nothing is earned before the delivery is done');
    await status(order.id, 'delivered');
    await status(order.id, 'completed');
    assert.deepEqual(await earned(), [['to_warehouse', 20, 60], ['to_washing', 20, 100], ['from_washing', 20, 80], ['delivery', 20, 200]]);
    await status(order.id, 'ready');
    assert.equal((await earned()).length, 3, 'set back by hand: not delivered after all');
  });

  test('a pickup is earned at the store and corrected when the counter weighs it', async () => {
    ok(await api.put('/api/rider-pay/rates', { pickup: { rate: 10 } }, admin));
    const order = await newOrder({ status: 'scheduled', items: [], pickup: { date: '2026-12-26', slot: '', address: 'Bafal', riderId: ram } });
    ok(await api.post(`/api/rider/orders/${order.id}/picked-up`, { pieces: 9 }, await api.login(`ram${n}@pay.com`, 'secret1').then(async (t) => { ok(await api.post('/api/rider/accept', { pickups: [order.id] }, t)); return t; })));
    assert.deepEqual(await earned(), []);
    ok(await api.post(`/api/rider/orders/${order.id}/dropped`, { pieces: 9, kg: 5 }, admin));
    assert.deepEqual(await earned(), [['pickup', 5, 50]]);
    ok(await api.put(`/api/orders/${order.id}`, { items: wash(6.5) }, admin));
    assert.deepEqual(await earned(), [['pickup', 6.5, 65]]);
    const cancelled = await newOrder({ status: 'scheduled', items: [], pickup: { date: '2026-12-26', slot: '', address: 'Bafal', riderId: ram } });
    ok(await api.post(`/api/orders/${cancelled.id}/cancel`, {}, admin));
    assert.equal((await earned()).length, 1);
  });

  test('kg added to a pickup the rider already brought counts for that rider', async () => {
    const pickup = { date: '2026-12-25', slot: '', address: '', riderId: ram, done: true };
    const order = await newOrder({ items: shirts, pickup });
    assert.deepEqual(await earned(), [['pickup', null, 0]]);
    await carry(order.id, 'to_warehouse', 3);
    const edited = ok(await api.put(`/api/orders/${order.id}`, { pickup: { ...pickup, kg: 5 } }, admin));
    assert.equal(edited.total, order.total, 'the bill stays by piece');
    assert.deepEqual(await earned(), [['pickup', 5, 10], ['to_warehouse', 3, 9]]);
    await newOrder({ items: shirts, pickup: { ...pickup, kg: 4 } });
    assert.deepEqual((await earned()).at(-1), ['pickup', 4, 8], 'typed when the order is made');
  });

  test('clothes charged by piece use the kg typed at the drop, and a missing weight can be added later', async () => {
    const order = await newOrder({ items: shirts });
    await carry(order.id, 'to_warehouse');
    assert.deepEqual(await earned(), [['to_warehouse', null, 0]]);
    const { riderEarnings: [entry] } = await getState(api, admin);
    ok(await api.patch(`/api/rider-pay/earnings/${entry.id}`, { qty: 2, rate: 3 }, admin));
    assert.deepEqual(await earned(), [['to_warehouse', 2, 6]]);
    await carry(order.id, 'to_washing', 2.5);
    await status(order.id, 'wash_completed');
    await carry(order.id, 'from_washing');
    assert.deepEqual((await earned()).slice(1), [['to_washing', 2.5, 13], ['from_washing', 2.5, 10]]);
  });

  test('kg typed for clothes priced by piece is what the rider carries and never changes the bill', async () => {
    const plain = await newOrder({ items: shirts });
    const order = await newOrder({ items: [{ ...shirts[0], kg: 2.5 }] });
    assert.deepEqual([order.items[0].kg, order.totals.weight, order.total], [2.5, 0, plain.total]);
    await carry(order.id, 'to_warehouse');
    assert.deepEqual(await earned(), [['to_warehouse', 2.5, 8]]);
    const mixed = await newOrder({ items: [{ ...wash(3)[0], kg: 9 }, { ...shirts[0], id: 'ln_2', kg: 1.5 }] });
    assert.equal(mixed.items[0].kg, undefined, 'a wash by weight has only its weight');
    await carry(mixed.id, 'to_warehouse');
    assert.equal((await earned()).at(-1)[1], 4.5);
    assert.equal((await api.post('/api/orders', { customerId: 'cus_1', dueAt: order.dueAt, items: [{ ...shirts[0], kg: -1 }] }, admin)).status, 400);
  });

  test('a salary replaces pay by work, and one rider can have an own rate', async () => {
    const order = await newOrder({ items: wash(10) });
    ok(await pay(ram, { salary: 15000 }));
    await carry(order.id, 'to_warehouse');
    assert.deepEqual(await earned(), [['to_warehouse', 10, 0]], 'the kg is kept, without money');
    const { riderEarnings: [job] } = await getState(api, admin);
    ok(await api.patch(`/api/rider-pay/earnings/${job.id}`, { qty: 11, rate: 9 }, admin));
    assert.deepEqual(await earned(), [['to_warehouse', 11, 0]], 'a corrected job still earns nothing');
    ok(await pay(ram, { salary: 0, rates: { to_washing: 7, delivery: '' } }));
    await carry(order.id, 'to_washing');
    assert.deepEqual((await earned()).slice(1), [['to_washing', 10, 70]]);
  });

  test('work already done can be counted again with the rates of now', async () => {
    const order = await newOrder({ items: wash(10), delivery: { date: '2026-12-30', slot: '', address: 'Bafal', riderId: ram } });
    ok(await pay(ram, { salary: 9000 }));
    await carry(order.id, 'to_warehouse');
    ok(await pay(ram, { salary: 0 }));
    await carry(order.id, 'to_washing');
    await status(order.id, 'ready');
    ok(await api.post('/api/rider/accept', { deliveries: [order.id] }, ramToken));
    await status(order.id, 'out_for_delivery');
    await status(order.id, 'delivered');
    assert.deepEqual(await earned(), [['to_warehouse', 10, 0], ['to_washing', 10, 50], ['delivery', 10, 100]]);
    // Work from before rider pay existed was never written down.
    const backup = await api.get('/api/admin/backup', admin);
    const data = ok(backup);
    const strip = (x) => (x.riderEarnings ? { ...x, riderEarnings: x.riderEarnings.filter((e) => e.work === 'to_washing') } : { ...x, data: strip(x.data) });
    ok(await api.post('/api/admin/import', strip(data), admin));
    assert.equal((await earned()).length, 1);
    ok(await api.put('/api/rider-pay/rates', { to_washing: { rate: 6 } }, admin));
    const first = ok(await api.put('/api/rider-pay/recount', { from: '2099-01-01' }, admin));
    assert.deepEqual([first.jobs, first.amount], [0, 0]);
    ok(await api.put('/api/rider-pay/recount', { from: '2020-01-01' }, admin));
    ok(await api.put('/api/rider-pay/recount', { from: '2020-01-01' }, admin));
    const mine = (await getState(api, admin)).riderEarnings.filter((e) => e.riderId === ram).map((e) => [e.work, e.kg, e.amount]).reverse();
    assert.deepEqual(mine, [['to_warehouse', 10, 30], ['to_washing', 10, 60], ['delivery', 10, 100]], 'nothing is counted twice');
    ok(await pay(ram, { salary: 9000 }));
    ok(await api.put('/api/rider-pay/recount', { from: '2020-01-01' }, admin));
    assert.equal((await getState(api, admin)).riderEarnings.filter((e) => e.riderId === ram).reduce((a, e) => a + e.amount, 0), 190, 'money earned before a salary stays');
  });

  test('a rider sees only their own earnings and what they were paid; wrong input is refused', async () => {
    const order = await newOrder({ items: wash(10) });
    await carry(order.id, 'to_warehouse');
    const expense = { date: '2026-12-25', category: 'Salary', amount: 10, method: 'cash', staffId: ram };
    ok(await api.post('/api/expenses', { ...expense, payFor: 'rider_work' }, admin));
    ok(await api.post('/api/expenses', expense, admin));
    const mine = await getState(api, await api.login(`ram${n}@pay.com`, 'secret1'));
    assert.deepEqual([mine.riderEarnings.length, mine.expenses.length, mine.staff[0].paidByWork, mine.staff[0].salary], [1, 1, true, undefined]);
    const other = ok(await api.post('/api/staff', { name: 'Hari', phone: '9800000002', role: 'rider', email: `hari${n}@pay.com`, password: 'secret1' }, admin));
    const token = await api.login(`hari${n}@pay.com`, 'secret1');
    const his = await getState(api, token);
    assert.deepEqual([his.riderEarnings.length, his.expenses.length], [0, 0]);
    assert.equal((await api.put(`/api/rider-pay/riders/${other.id}`, { rates: { delivery: 999 } }, token)).status, 403);
    assert.equal((await api.put('/api/rider-pay/rates', { delivery: { unit: 'piece', rate: 1 } }, admin)).status, 400);
    assert.equal((await api.put('/api/rider-pay/rates', { flying: { rate: 1 } }, admin)).status, 400);
    assert.equal((await api.put('/api/rider-pay/rates', { delivery: { rate: -1 } }, admin)).status, 400);
    assert.equal((await api.put('/api/rider-pay/recount', {}, admin)).status, 400);
    assert.equal((await pay('stf_owner', { salary: 5 })).status, 404);
  });
});
