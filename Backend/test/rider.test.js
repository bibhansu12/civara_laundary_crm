import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { customerIds } from '../src/utils/customerIds.js';
import { getState, riderToken, startTestServer } from './helpers.js';

let ctx;
let api;
let admin;
let rider;
let riderId;

const leg = (patch = {}) => ({ date: '2026-12-20', slot: '10:00 – 12:00', address: 'Bafal', riderId, done: false, ...patch });
const shirts = [{ id: 'ln_1', serviceId: 'svc_pc', garmentId: null, name: 'Shirt', qty: 4, weight: 0, unitPrice: 75, addonIds: [] }];
const order = async (body = {}) => {
  const r = await api.post('/api/orders', {
    customerId: 'cus_1', dueAt: new Date(Date.now() + 86400000).toISOString(), items: shirts, delivery: leg(), ...body,
  }, admin);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data;
};
const run = (id, action, body = {}, token = rider) => api.post(`/api/rider/orders/${id}/${action}`, body, token);
const accept = (body, token = rider) => api.post('/api/rider/accept', body, token);
const outForDelivery = async () => {
  const o = await order();
  await api.post(`/api/orders/${o.id}/status`, { status: 'ready' }, admin);
  await accept({ deliveries: [o.id] });
  assert.equal((await run(o.id, 'start')).status, 200);
  return o;
};

before(async () => {
  ctx = await startTestServer();
  api = ctx.api;
});

after(async () => {
  await ctx.close();
});

let n = 0;
beforeEach(async () => {
  n += 1;
  await api.post('/api/admin/reset-demo', {});
  admin = await api.login();
  const r = await api.post('/api/staff', { name: 'Ram', phone: '9800000001', role: 'rider', email: `ram${n}@civara.com`, password: 'secret1' }, admin);
  riderId = r.data.id;
  rider = await api.login(`ram${n}@civara.com`, 'secret1');
});

describe('rider side', () => {
  test('a rider sees only their own runs and those customers', async () => {
    const mine = await order();
    await order({ customerId: 'cus_2', delivery: leg({ riderId: '' }) });
    const state = await getState(api, rider);
    assert.deepEqual(state.orders.map((o) => o.id), [mine.id]);
    assert.deepEqual(state.customers.map((c) => c.id), ['cus_1']);
    assert.equal('wallet' in state.customers[0], false);
    // The rider sees the same customer ID as the shop, although they get only some customers.
    const shop = await getState(api, admin);
    assert.equal(state.customers[0].displayId, customerIds(shop.customers, shop.subscriptions).get('cus_1'));
    assert.deepEqual(state.staff.map((s) => s.id), [riderId]);
    assert.equal('salary' in state.staff[0], false);
    for (const key of ['payments', 'expenses', 'subscriptions', 'messages', 'inventory']) assert.equal(state[key].length, 0, key);
  });

  test('every other shop route is closed to riders', async () => {
    const o = await order();
    for (const url of ['/api/orders', '/api/customers', '/api/payments', '/api/staff', '/api/expenses', '/api/subscriptions', '/api/settings', '/api/admin/backup']) {
      assert.equal((await api.get(url, rider)).status, 403, url);
    }
    assert.equal((await api.del(`/api/orders/${o.id}`, rider)).status, 403);
    assert.equal((await api.patch(`/api/orders/${o.id}`, { notes: 'x' }, rider)).status, 403);
    assert.equal((await api.get('/api/auth/me', rider)).status, 200);
  });

  test('Cash on Delivery is recorded with the delivery', async () => {
    const o = await outForDelivery();
    const payment = { id: 'pay_cod', amount: o.total, method: 'cash' };
    assert.equal((await run(o.id, 'deliver', { payment: { ...payment, amount: o.total + 1 } })).status, 400);
    assert.equal((await run(o.id, 'deliver', { payment: { ...payment, method: 'wallet' } })).status, 400);
    const done = await run(o.id, 'deliver', { payment });
    assert.equal(done.status, 200, JSON.stringify(done.data));
    assert.equal(done.data.status, 'delivered');
    assert.equal(done.data.paid, o.total);
    assert.equal((await run(o.id, 'deliver', { payment })).status, 409);
    const state = await getState(api, admin);
    assert.deepEqual(state.payments.filter((p) => p.orderId === o.id).map((p) => [p.by, p.amount]), [[riderId, o.total]]);
  });

  test('rider cash stays with the rider until the shop receives it', async () => {
    const o = await outForDelivery();
    await run(o.id, 'deliver', { payment: { id: 'pay_a', amount: 100, method: 'cash' } });
    await run(o.id, 'collect', { id: 'pay_b', amount: 50, method: 'cash' });
    await run(o.id, 'collect', { id: 'pay_c', amount: 25, method: 'bank' });
    const receive = (paymentIds, token = admin, who = riderId) => api.post('/api/payments/handover', { riderId: who, paymentIds }, token);
    const held = async (token) => (await getState(api, token)).payments.filter((p) => p.heldBy === riderId && !p.handover).map((p) => p.id).sort();

    assert.deepEqual(await held(admin), ['pay_a', 'pay_b']);
    assert.deepEqual(await held(rider), ['pay_a', 'pay_b']);
    assert.equal((await receive(['pay_a'], rider)).status, 403);
    assert.equal((await receive([])).status, 400);
    assert.equal((await receive(['pay_a', 'pay_c'])).status, 409);
    assert.equal((await receive(['pay_a'], admin, 'stf_rdr1')).status, 409);
    assert.deepEqual(await held(admin), ['pay_a', 'pay_b']);

    const done = await receive(['pay_a']);
    assert.equal(done.status, 200, JSON.stringify(done.data));
    assert.deepEqual([done.data.count, done.data.amount], [1, 100]);
    assert.deepEqual(await held(admin), ['pay_b']);
    assert.equal((await receive(['pay_a'])).status, 409);
    // The customer's balance is not affected by the handover.
    assert.equal((await getState(api, admin)).orders.find((x) => x.id === o.id).paid, 175);
  });

  test('the shop enters the money a rider gives for several orders at once', async () => {
    const a = await outForDelivery();
    const b = await order(); // not out yet
    const gone = await order({ delivery: leg({ riderId: '' }) });
    await run(a.id, 'deliver', { payment: { id: 'pay_h', amount: 100, method: 'cash' } });
    const give = (orders, extra = {}, token = admin) => api.post('/api/payments/from-rider', { riderId, orders, ...extra }, token);
    const paymentsOf = async (id) => (await getState(api, admin)).payments.filter((p) => p.orderId === id);

    assert.equal((await give([{ orderId: a.id, amount: 10 }], {}, rider)).status, 403);
    assert.equal((await give([])).status, 400);
    assert.equal((await give([{ orderId: a.id, amount: 1.5 }])).status, 400);
    assert.equal((await give([{ orderId: a.id, amount: 10 }], { method: 'wallet' })).status, 400);
    assert.equal((await give([{ orderId: gone.id, amount: 10 }])).status, 400);
    // One wrong amount saves nothing.
    assert.equal((await give([{ orderId: a.id, amount: 60 }, { orderId: b.id, amount: b.total + 1 }])).status, 409);
    assert.equal((await paymentsOf(a.id)).length, 1);

    // Part of the cash the rider holds: the rest stays with the rider, the customer's paid money does not change.
    assert.equal((await give([{ orderId: a.id, amount: 60 }])).status, 200);
    let list = await paymentsOf(a.id);
    assert.deepEqual(list.map((p) => [p.amount, Boolean(p.handover)]).sort((x, y) => x[0] - y[0]), [[40, false], [60, true]]);
    assert.equal((await getState(api, admin)).orders.find((o) => o.id === a.id).paid, 100);

    // The held cash first, then the balance; an order that is not out yet is a normal payment to the shop.
    const done = await give([{ orderId: a.id, amount: 40 + a.total - 100 }, { orderId: b.id, amount: 50 }]);
    assert.equal(done.status, 200, JSON.stringify(done.data));
    list = await paymentsOf(a.id);
    assert.equal(list.every((p) => p.heldBy === riderId && p.handover), true);
    assert.equal(list.reduce((s, p) => s + p.amount, 0), a.total);
    assert.equal((await getState(api, admin)).orders.find((o) => o.id === a.id).paid, a.total);
    assert.deepEqual((await paymentsOf(b.id)).map((p) => [p.amount, 'heldBy' in p]), [[50, false]]);
  });

  test('cash the shop records for a rider run stays with that rider', async () => {
    const o = await outForDelivery();
    await run(o.id, 'deliver', { payment: { amount: o.total, method: 'cash' } }, admin);
    const payment = (await getState(api, admin)).payments.find((p) => p.orderId === o.id);
    assert.equal(payment.heldBy, riderId);
    assert.equal(payment.handover, undefined);
    assert.ok((await getState(api, rider)).payments.some((p) => p.id === payment.id));
  });

  test('a Cash on Delivery payment from the counter can stay with the delivery rider', async () => {
    const o = await outForDelivery();
    const pay = (body) => api.post('/api/payments', { kind: 'order', orderId: o.id, customerId: o.customerId, amount: 40, method: 'cash', ...body }, admin);
    assert.equal((await pay({ heldBy: riderId, method: 'bank' })).status, 400);
    assert.equal((await pay({ heldBy: 'stf_rdr1' })).status, 400);
    const held = await pay({ heldBy: riderId });
    assert.equal(held.status, 201, JSON.stringify(held.data));
    assert.equal(held.data.heldBy, riderId);
    const shop = await pay({});
    assert.equal('heldBy' in shop.data, false);
  });

  test('delivery can finish with payment pending and be collected later', async () => {
    const o = await outForDelivery();
    const done = await run(o.id, 'deliver');
    assert.equal(done.data.status, 'delivered');
    assert.equal(done.data.paid, 0);
    assert.equal((await run(o.id, 'collect', { amount: 100, method: 'cash' })).data.paid, 100);
    assert.equal((await run(o.id, 'collect', { amount: o.total, method: 'cash' })).status, 400);
  });

  test('pickup is marked by its rider and still waits for the counter', async () => {
    const o = await order({ status: 'scheduled', items: [], pickup: leg(), delivery: null });
    assert.equal((await run(o.id, 'picked-up')).status, 409, 'accept first');
    await accept({ pickups: [o.id] });
    const r = await run(o.id, 'picked-up');
    assert.equal(r.data.status, 'scheduled');
    assert.equal(r.data.pickup.done, true);
  });

  test('clothes are counted at booking and by the rider, without changing the bill', async () => {
    const o = await order({ status: 'scheduled', items: [], pickup: leg({ pieces: 12 }), delivery: null });
    assert.equal(o.pickup.pieces, 12);
    for (const pieces of [0, 2.5, 'x']) assert.equal((await run(o.id, 'picked-up', { pieces })).status, 400, String(pieces));
    await accept({ pickups: [o.id] });
    const r = await run(o.id, 'picked-up', { pieces: 11 });
    assert.deepEqual([r.data.pickup.pieces, r.data.pickup.collectedPieces, r.data.total], [12, 11, o.total]);
    // The counter edits the order; the rider's count survives even if the edit tries to replace it.
    const edited = await api.put(`/api/orders/${o.id}`, { items: shirts, pickup: leg({ pieces: 12, done: true, collectedPieces: 99 }) }, admin);
    assert.equal(edited.status, 200, JSON.stringify(edited.data));
    assert.deepEqual([edited.data.pickup.riderId, edited.data.pickup.collectedPieces], [riderId, 11]);
  });

  test('a rider adds a pickup with only the number of clothes', async () => {
    const add = (body = {}, token = rider) => api.post('/api/rider/pickups', {
      id: 'ord_call', name: 'Sita', phone: '9811111111', address: 'Kalimati', date: '2026-12-20', slot: '2:30 PM', pieces: 9, ...body,
    }, token);
    assert.equal((await add({ pieces: '' })).status, 400);
    assert.equal((await add({ phone: '' })).status, 400);
    const r = await add({ riderId: 'stf_rdr1' });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.deepEqual(
      [r.data.status, r.data.items.length, r.data.pickup.riderId, r.data.pickup.done, r.data.pickup.collectedPieces, r.data.delivery.riderId],
      ['scheduled', 0, riderId, true, 9, riderId],
    );
    // A retry after a lost answer does not book it twice, and a known number reuses the customer.
    assert.equal((await add()).data.number, r.data.number);
    const later = (await add({ id: 'ord_later', name: 'Other', address: '', collected: false, pieces: '', deliverBack: false })).data;
    assert.deepEqual([later.customerId, later.pickup.address, later.pickup.done, later.delivery], [r.data.customerId, 'Kalimati', false, null]);
    const state = await getState(api, admin);
    assert.equal(state.orders.filter((o) => o.id === 'ord_call').length, 1);
    assert.equal(state.customers.filter((c) => c.phone === '9811111111').length, 1);
    assert.equal((await add({ id: 'ord_shop' }, admin)).status, 400);
    assert.equal((await add({ id: 'ord_shop', riderId }, admin)).data.pickup.riderId, riderId);
    // The shop can note the customer's kg (never billed) and agree a pickup charge.
    assert.equal((await add({ id: 'ord_bad', riderId, kg: -1 }, admin)).status, 400);
    const priced = (await add({ id: 'ord_priced', riderId, collected: false, kg: 5.5, charge: 150 }, admin)).data;
    assert.deepEqual([priced.pickup.kg, priced.pickup.charge, priced.totals.pickupCharge, priced.totals.deliveryCharge, priced.total, priced.delivery.riderId], [5.5, 150, 150, 150, 300, '']);
  });

  test('a rider can take only a washed delivery that has no rider', async () => {
    const take = (number) => api.post('/api/rider/deliveries', { number }, rider);
    const free = await order({ delivery: leg({ riderId: '' }) });
    const other = await order({ delivery: leg({ riderId: 'stf_rdr1' }) });
    assert.equal((await take(free.number)).status, 404);
    for (const o of [free, other]) await api.post(`/api/orders/${o.id}/status`, { status: 'ready' }, admin);
    assert.equal((await take(other.number)).status, 404);
    const r = await take(free.number.toLowerCase());
    assert.deepEqual([r.status, r.data.delivery.riderId, r.data.total], [200, riderId, free.total]);
    assert.equal((await run(free.id, 'start')).status, 200);
  });

  test('dropping the picked up clothes at the store makes the pickup arrive', async () => {
    const o = await order({ status: 'scheduled', items: [], pickup: leg({ pieces: 5 }), delivery: null });
    const body = { pieces: 6, kg: 3.5, note: '2 bags' };
    await accept({ pickups: [o.id] });
    assert.equal((await run(o.id, 'dropped', body)).status, 409, 'not picked up yet');
    await run(o.id, 'picked-up', { pieces: 6 });
    assert.equal((await run(o.id, 'dropped', { kg: 3 })).status, 400);
    const r = await run(o.id, 'dropped', body);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const { pickup } = r.data;
    assert.deepEqual([r.data.status, pickup.collectedPieces, pickup.kg, pickup.dropped.note, pickup.dropped.by], ['received', 6, 3.5, '2 bags', riderId]);
    assert.equal((await run(o.id, 'dropped', body)).status, 409);
    const shop = (await getState(api, admin)).notifications[0];
    assert.equal(shop.title, 'Pickup arrived');
    assert.match(shop.body, /6 clothes · about 3.5 kg · 2 bags/);
    // Weighing the clothes keeps the rider's drop.
    const edited = (await api.put(`/api/orders/${o.id}`, { items: shirts, pickup: leg({ done: true, dropped: null }) }, admin)).data;
    assert.deepEqual(edited.pickup.dropped, pickup.dropped);
  });

  test('history lists finished runs of that rider only', async () => {
    const pickup = await order({ status: 'scheduled', items: [], pickup: leg(), delivery: null });
    const cancelled = await order({ status: 'scheduled', items: [], pickup: leg(), delivery: null });
    await accept({ pickups: [pickup.id] });
    await run(pickup.id, 'picked-up', { pieces: 7 });
    assert.equal((await api.post(`/api/orders/${cancelled.id}/cancel`, { reason: 'No one home' }, admin)).status, 200);
    const o = await outForDelivery();
    await run(o.id, 'deliver', { payment: { amount: 100, method: 'cash' } });
    const history = async (id, token) => (await api.get(`/api/rider/history?riderId=${id}`, token)).data;
    const rows = await history('stf_rdr1', rider); // a rider always gets their own
    assert.deepEqual(
      rows.map((r) => [r.type, r.orderId, r.pieces, r.collected, r.due]),
      [['delivery', o.id, 4, 100, o.total - 100], ['pickup', pickup.id, 7, 0, 0]],
    );
    assert.match(rows[0].code, /^[CS]\d{3}$/);
    assert.deepEqual(await history(riderId, admin), rows);
    assert.equal((await api.get('/api/rider/history', admin)).status, 400);
  });

  test("a rider cannot touch someone else's run", async () => {
    const o = await order({ delivery: leg({ riderId: 'stf_rdr1' }) });
    await api.post(`/api/orders/${o.id}/status`, { status: 'ready' }, admin);
    assert.equal((await run(o.id, 'start')).status, 404);
    assert.equal((await accept({ deliveries: [o.id] }, admin)).status, 403, 'only the rider answers');
    assert.equal((await run(o.id, 'start', {}, admin)).status, 409);
    await accept({ deliveries: [o.id] }, await riderToken(api, admin));
    assert.equal((await run(o.id, 'start', {}, admin)).status, 200);
  });

  test('a missed delivery goes back to ready for another try, and the miss is kept', async () => {
    const o = await outForDelivery();
    assert.equal((await run(o.id, 'not-delivered', {})).status, 400);
    const missed = await run(o.id, 'not-delivered', { reason: 'Nobody home', date: '2026-12-30' });
    assert.equal(missed.status, 200, JSON.stringify(missed.data));
    assert.deepEqual([missed.data.status, missed.data.delivery.date, missed.data.delivery.missed.length, missed.data.delivery.missed[0].reason], ['ready', '2026-12-30', 1, 'Nobody home']);
    assert.equal((await run(o.id, 'not-delivered', { reason: 'Again' })).status, 409);
    // Editing the order keeps the miss; the next try can be delivered as usual.
    const edited = (await api.patch(`/api/orders/${o.id}`, { delivery: { ...missed.data.delivery, missed: [], address: 'Bafal 2' } }, admin)).data;
    assert.equal(edited.delivery.missed.length, 1);
    await run(o.id, 'start');
    assert.equal((await run(o.id, 'deliver', { payment: { amount: o.total, method: 'cash' } })).data.status, 'delivered');
  });

  test('assigning a rider never changes the bill, adding delivery does', async () => {
    const o = await order({ delivery: null });
    await api.patch('/api/settings', { section: 'billing', patch: { deliveryRule: 'weight', deliveryCharge: 90 } }, admin);
    const added = (await api.patch(`/api/orders/${o.id}`, { delivery: leg({ riderId: '' }) }, admin)).data;
    assert.equal(added.totals.delivery, 90);
    await api.patch('/api/settings', { section: 'billing', patch: { deliveryCharge: 500 } }, admin);
    const assigned = (await api.patch(`/api/orders/${o.id}`, { delivery: leg() }, admin)).data;
    assert.equal(assigned.total, added.total);
  });
});

describe('notifications', () => {
  const list = async (token) => (await getState(api, token)).notifications;
  const titles = async (token) => (await list(token)).map((x) => x.title);

  test('one rider can be given many orders at once', async () => {
    const booked = { items: [], status: 'scheduled', delivery: null, pickup: leg({ riderId: '' }) };
    const a = await order(booked);
    const b = await order({ ...booked, customerId: 'cus_2' });
    const counter = await order({ delivery: null });
    const selfPick = await order({ delivery: leg({ riderId: '', selfPick: true }), payment: { amount: 100000, method: 'cash' } });
    const ids = [a.id, b.id, counter.id, selfPick.id];
    const assign = (body, token = admin) => api.post('/api/orders/bulk-assign', { ids, riderId, ...body }, token);

    assert.deepEqual((await assign({ leg: 'pickup' })).data, { updated: 2 });
    let orders = (await getState(api, admin)).orders;
    const find = (o) => orders.find((x) => x.id === o.id);
    assert.equal(find(a).pickup.riderId, riderId);
    assert.equal(find(a).status, 'scheduled');
    assert.equal(find(counter).pickup, null);

    assert.deepEqual((await assign({ leg: 'delivery', ids: [counter.id, selfPick.id] })).data, { updated: 2 });
    orders = (await getState(api, admin)).orders;
    assert.equal(find(counter).delivery.riderId, riderId);
    assert.ok(find(counter).total > counter.total, 'home delivery adds its charge');
    assert.deepEqual([find(selfPick).delivery.riderId, find(selfPick).delivery.selfPick], [riderId, false], 'the customer now wants it delivered');

    const evening = { leg: 'delivery', ids: [counter.id], date: '2026-12-30', slot: '18:00 – 20:00' };
    assert.deepEqual((await assign(evening)).data, { updated: 1 }, 'same rider, new day');
    assert.deepEqual((await assign(evening)).data, { updated: 0 });
    orders = (await getState(api, admin)).orders;
    assert.deepEqual([find(counter).delivery.date, find(counter).delivery.slot, find(counter).delivery.acceptedAt], ['2026-12-30', '18:00 – 20:00', null]);
    assert.equal((await assign({ ...evening, date: 'soon' })).status, 400);

    // Each order can go to its own address; with the same rider and time only the address changes.
    const moved = { ...evening, ids: [counter.id, selfPick.id], addresses: { [counter.id]: ' New Baneshwor ', [a.id]: 'Not in this list' } };
    const kept = find(selfPick).delivery.address;
    assert.deepEqual((await assign(moved)).data, { updated: 2 });
    orders = (await getState(api, admin)).orders;
    assert.deepEqual([find(counter).delivery.address, find(selfPick).delivery.address, find(a).delivery], ['New Baneshwor', kept, null]);
    assert.equal((await assign({ ...moved, addresses: 'Baneshwor' })).status, 400);

    assert.equal((await assign({ leg: 'pickup', riderId: 'nobody' })).status, 400);
    assert.equal((await assign({ leg: 'other' })).status, 400);
    assert.equal((await assign({ leg: 'pickup' }, rider)).status, 403);
  });

  test('a rider is told once about work the shop assigns, and only they see it', async () => {
    const o = await order({ status: 'scheduled', items: [], pickup: leg(), delivery: leg({ riderId: '' }) });
    assert.deepEqual(await titles(rider), ['Pickup assigned to you']);
    await api.patch(`/api/orders/${o.id}`, { delivery: leg() }, admin);
    await api.patch(`/api/orders/${o.id}`, { delivery: leg({ address: 'Kalimati' }) }, admin);
    await api.put(`/api/orders/${o.id}`, { notes: 'x' }, admin);
    const task = (await api.post('/api/tasks', { title: 'Buy fuel', assigneeId: riderId }, admin)).data;
    await api.patch(`/api/tasks/${task.id}`, { notes: 'Today' }, admin);
    assert.deepEqual(await titles(rider), ['Task assigned to you', 'Delivery assigned to you', 'Pickup assigned to you']);
    assert.equal((await titles(admin)).some((t) => t.endsWith('assigned to you')), false);
  });

  test('work a rider takes alone is not announced to them', async () => {
    const free = await order({ delivery: leg({ riderId: '' }) });
    await api.post(`/api/orders/${free.id}/status`, { status: 'ready' }, admin);
    await api.post('/api/rider/deliveries', { number: free.number }, rider);
    await api.post('/api/rider/pickups', { name: 'Sita', phone: '9811111111', date: '2026-12-20', pieces: 9 }, rider);
    assert.deepEqual(await titles(rider), []);
    // Already collected, so only the delivery back is new work.
    await api.post('/api/rider/pickups', { riderId, name: 'Gita', phone: '9822222222', date: '2026-12-20', pieces: 9 }, admin);
    assert.deepEqual(await titles(rider), ['Delivery assigned to you']);
  });

  test('the rider is told the delivery charge, and told again when the shop changes it', async () => {
    const o = await order({ status: 'scheduled', items: [], pickup: leg(), deliveryChargeOverride: 120 });
    const [assigned] = await list(rider);
    assert.match(assigned.body, /delivery charge Rs 120/);
    await api.patch(`/api/orders/${o.id}`, { deliveryChargeOverride: 80 }, admin);
    const [changed] = await list(rider);
    assert.equal(changed.title, 'Delivery charge changed');
    assert.match(changed.body, /delivery charge Rs 80 · collect Rs 80/);
    // Same charge again: nothing new.
    await api.patch(`/api/orders/${o.id}`, { deliveryChargeOverride: 80 }, admin);
    // One rider on both legs gets one message.
    assert.deepEqual(await titles(rider), ['Delivery charge changed', 'Delivery assigned to you', 'Pickup assigned to you']);
  });

  test('the rider is told the money to collect when the shop sends the order out', async () => {
    const send = async (body) => {
      const o = await order(body);
      await api.post(`/api/orders/${o.id}/status`, { status: 'ready' }, admin);
      await accept({ deliveries: [o.id] });
      await api.del('/api/notifications', rider);
      assert.equal((await api.post('/api/orders/bulk-status', { ids: [o.id], status: 'out_for_delivery' }, admin)).status, 200);
      return o;
    };
    const o = await send({ payment: { amount: 100, method: 'cash' } });
    const [cod, ...rest] = await list(rider);
    assert.equal(rest.length, 0);
    assert.match(cod.title, new RegExp(`^COD to collect Rs ${o.total - 100}$`));
    assert.match(cod.body, /Bafal/);
    assert.equal((await titles(admin)).some((t) => t.startsWith('COD')), false);
    // Nothing left to pay: nothing to tell.
    await send({ payment: { amount: o.total, method: 'cash' } });
    assert.deepEqual(await titles(rider), []);
  });

  test('pickup and delivery have their own rider and charge', async () => {
    const booked = await order({ status: 'scheduled', items: [], pickup: leg({ riderId: '', charge: 50 }), delivery: leg({ riderId: '', charge: 90 }) });
    assert.deepEqual([booked.totals.pickupCharge, booked.totals.deliveryCharge, booked.total], [50, 90, 140]);
    // Nobody is told, and no rider sees the order, until the shop assigns it.
    assert.deepEqual(await titles(rider), []);
    assert.equal((await getState(api, rider)).orders.length, 0);

    const pickup = (await api.patch(`/api/orders/${booked.id}`, { pickup: leg({ charge: 50 }) }, admin)).data;
    assert.deepEqual([pickup.pickup.riderId, pickup.delivery.riderId, pickup.total], [riderId, '', 140]);
    assert.match((await list(rider))[0].body, /pickup charge Rs 50/);

    // Another rider keeps the charge; a new delivery charge leaves the pickup alone.
    const moved = (await api.patch(`/api/orders/${booked.id}`, { pickup: leg({ riderId: 'stf_rdr1', charge: 50 }) }, admin)).data;
    assert.equal(moved.total, 140);
    const changed = (await api.patch(`/api/orders/${booked.id}`, { delivery: leg({ riderId: '', charge: 120 }) }, admin)).data;
    assert.deepEqual([changed.totals.pickupCharge, changed.totals.deliveryCharge, changed.total], [50, 120, 170]);
    // Empty: the usual charge is taken once, on the delivery.
    const usual = (await api.patch(`/api/orders/${booked.id}`, { pickup: leg(), delivery: leg({ riderId: '' }) }, admin)).data;
    assert.deepEqual([usual.totals.pickupCharge, usual.totals.deliveryCharge], [0, 150]);
    assert.equal((await api.patch(`/api/orders/${booked.id}`, { pickup: leg({ charge: -1 }) }, admin)).status, 400);
  });

  test('an order can go to the warehouse before and after washing', async () => {
    const o = await order({ status: 'at_warehouse', delivery: leg({ riderId: '' }) });
    assert.equal(o.status, 'at_warehouse');
    for (const status of ['washing', 'wash_completed', 'ready']) assert.equal((await api.post(`/api/orders/${o.id}/status`, { status }, admin)).status, 200);
    const r = await api.post('/api/orders/bulk-assign', { ids: [o.id], leg: 'delivery', riderId }, admin);
    assert.deepEqual(r.data, { updated: 1 });
    await accept({ deliveries: [o.id] });
    assert.equal((await run(o.id, 'start')).data.status, 'out_for_delivery');
  });

  test('the shop and the rider read and clear separate lists', async () => {
    await order();
    const [shopItem] = await list(admin);
    const [riderItem] = await list(rider);
    assert.equal((await api.post(`/api/notifications/${shopItem.id}/read`, {}, rider)).status, 404);
    assert.equal((await api.post(`/api/notifications/${riderItem.id}/read`, {}, admin)).status, 404);
    await api.post('/api/notifications/read-all', {}, admin);
    assert.equal((await api.get('/api/notifications', rider)).data[0].read, false);
    assert.equal((await api.post(`/api/notifications/${riderItem.id}/read`, {}, rider)).data.read, true);
    assert.equal((await api.del('/api/notifications', rider)).data.cleared, 1);
    assert.equal((await list(admin)).some((x) => x.id === shopItem.id), true);
  });

  test('the shop is told about new orders, subscriptions and money received', async () => {
    await api.del('/api/notifications', admin);
    const o = await order({ payment: { amount: 100, method: 'cash' } });
    assert.deepEqual((await titles(admin)).sort(), ['Money received', 'New order']);
    await api.del('/api/notifications', admin);
    await api.post('/api/subscriptions', { customerId: 'cus_1', planId: 'plan_basic', method: 'bank' }, admin);
    assert.deepEqual(await titles(admin), ['Money received', 'New subscription']);
    await api.post('/api/payments', { kind: 'topup', customerId: 'cus_1', amount: 500, method: 'cash' }, admin);
    await api.post('/api/payments', { orderId: o.id, customerId: 'cus_1', amount: 50, method: 'wallet' }, admin);
    assert.deepEqual(await titles(admin), ['Money received', 'Money received', 'New subscription']);
    await api.post(`/api/orders/${o.id}/status`, { status: 'ready' }, admin);
    await accept({ deliveries: [o.id] });
    await api.del('/api/notifications', admin);
    await run(o.id, 'start');
    await run(o.id, 'deliver', { payment: { amount: 25, method: 'cash' } });
    assert.match((await list(admin)).find((x) => x.title === 'Money received').body, /Rs 25 from .* · cash · with Ram/);
  });
});

describe('plan money', () => {
  const sell = (body = {}) => api.post('/api/subscriptions', { customerId: 'cus_1', planId: 'plan_basic', method: 'cash', ...body }, admin);
  const pay = (subscriptionId, amount) => api.post('/api/payments', { kind: 'subscription', customerId: 'cus_1', subscriptionId, amount, method: 'cash' }, admin);

  test('a plan can be sold at an agreed price and paid in parts', async () => {
    assert.equal((await sell({ price: 1800, amount: 1900 })).status, 400);
    const sub = (await sell({ price: 1800, amount: 500 })).data;
    assert.equal(sub.price, 1800);
    assert.equal((await pay(sub.id, 1301)).status, 400);
    const second = await pay(sub.id, 1300);
    assert.equal(second.status, 201, JSON.stringify(second.data));
    assert.equal((await pay(sub.id, 1)).status, 400);
    // Voiding the later money only reopens the balance.
    assert.equal((await api.del(`/api/payments/${second.data.id}`, admin)).status, 200);
    assert.equal((await getState(api, admin)).subscriptions.find((s) => s.id === sub.id).status, 'active');
    assert.equal((await pay(sub.id, 1300)).status, 201);
  });

  test('a plan can start unpaid; its price can change but not below what was paid', async () => {
    const sub = (await sell({ amount: 0 })).data;
    assert.equal((await getState(api, admin)).payments.some((p) => p.subscriptionId === sub.id), false);
    await pay(sub.id, 700);
    const price = (value) => api.patch(`/api/subscriptions/${sub.id}`, { price: value }, admin);
    assert.equal((await price(600)).status, 400);
    assert.equal((await price(1500)).data.price, 1500);
    assert.equal((await pay(sub.id, 801)).status, 400);
    assert.equal((await pay(sub.id, 800)).status, 201);
  });
});
