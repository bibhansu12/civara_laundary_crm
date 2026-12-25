import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { getState, startTestServer } from './helpers.js';

let ctx;
let api;
let admin;
let ram;
let hari;
let n = 0;

const shirts = [{ id: 'ln_1', serviceId: 'svc_pc', garmentId: null, name: 'Shirt', qty: 4, weight: 0, unitPrice: 75, addonIds: [] }];
const newOrder = async (body = {}) => {
  const r = await api.post('/api/orders', { customerId: 'cus_1', dueAt: new Date(Date.now() + 86400000).toISOString(), items: shirts, ...body }, admin);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data;
};
const status = (id, value) => api.post(`/api/orders/${id}/status`, { status: value }, admin);
const assign = (ids, direction, riderId = ram.id) => api.post('/api/warehouse-trips', { ids, direction, riderId }, admin);
const drop = (id, items, token = ram.token) => api.post(`/api/rider/trips/${id}/drop`, { items }, token);
const orderNow = async (id) => (await getState(api, admin)).orders.find((o) => o.id === id);
const newRider = async (name, i) => {
  const email = `${name}${n}@civara.com`;
  const r = await api.post('/api/staff', { name, phone: `980000000${i}`, role: 'rider', email, password: 'secret1' }, admin);
  return { id: r.data.id, token: await api.login(email, 'secret1') };
};

before(async () => {
  ctx = await startTestServer();
  api = ctx.api;
});
after(async () => { await ctx.close(); });
beforeEach(async () => {
  n += 1;
  await api.post('/api/admin/reset-demo', {});
  admin = await api.login();
  ram = await newRider('Ram', 1);
  hari = await newRider('Hari', 2);
});

describe('warehouse trips', () => {
  test('a rider takes many orders to the warehouse: assigned, accepted, dropped', async () => {
    const a = await newOrder();
    const b = await newOrder({ customerId: 'cus_2' });
    const washed = await newOrder();
    await status(washed.id, 'ready');
    const made = await assign([a.id, b.id, washed.id], 'to_warehouse');
    assert.equal(made.status, 201);
    assert.equal(made.data.updated, 2, 'an order already at the warehouse is skipped');
    const { trip } = made.data;

    let mine = await getState(api, ram.token);
    assert.deepEqual(mine.orders.map((o) => o.id).sort(), [a.id, b.id].sort());
    assert.deepEqual([mine.warehouseTrips.length, mine.warehouseTrips[0].items[0].pieces, mine.warehouseTrips[0].acceptedAt], [1, 4, null]);
    assert.match(mine.notifications[0].title, /Take to warehouse: 2 orders/);
    assert.equal((await getState(api, hari.token)).warehouseTrips.length, 0);

    assert.equal((await api.post('/api/rider/accept', { trips: [trip.id] }, hari.token)).data.accepted, 0);
    assert.equal((await api.post('/api/rider/accept', { trips: [trip.id] }, ram.token)).data.accepted, 2);
    mine = await getState(api, ram.token);
    assert.ok(mine.warehouseTrips[0].acceptedAt);
    assert.equal((await orderNow(a.id)).status, 'received', 'accepting does not move the clothes');

    const items = [{ orderId: a.id, pieces: 4 }, { orderId: b.id, pieces: 4 }];
    assert.equal((await api.post('/api/rider/reject', { trips: [trip.id] }, ram.token)).data.rejected, 0, 'accepted work cannot be rejected');
    assert.equal((await drop(trip.id, items, hari.token)).status, 404);
    const done = await drop(trip.id, items);
    assert.equal(done.status, 200);
    assert.ok(done.data.assignedAt <= done.data.acceptedAt && done.data.acceptedAt <= done.data.doneAt);
    assert.equal((await drop(trip.id, items)).data.doneAt, done.data.doneAt, 'pressing twice changes nothing');
    const moved = await orderNow(a.id);
    assert.deepEqual([moved.status, moved.history.at(-1).tripId, moved.history.at(-1).by], ['at_warehouse', trip.id, ram.id]);
  });

  test('washed clothes come back to the store, with a wrong count and one order left behind', async () => {
    const a = await newOrder();
    const b = await newOrder();
    for (const o of [a, b]) await status(o.id, 'ready');
    const { trip } = (await assign([a.id, b.id], 'to_store')).data;
    assert.equal((await drop(trip.id, [{ orderId: a.id, pieces: 3 }])).status, 409, 'accept first');
    await api.post('/api/rider/accept', { trips: [trip.id] }, ram.token);
    assert.equal((await drop(trip.id, [])).status, 400);
    assert.equal((await drop(trip.id, [{ orderId: a.id, pieces: 0 }])).status, 400);
    const done = await drop(trip.id, [{ orderId: a.id, pieces: 3 }]);
    assert.deepEqual(done.data.items.map((x) => [x.brought, Boolean(x.left)]), [[3, false], [null, true]]);
    const state = await getState(api, admin);
    assert.equal(state.orders.find((o) => o.id === a.id).status, 'at_store');
    assert.equal(state.orders.find((o) => o.id === b.id).status, 'ready');
    const told = state.notifications.find((x) => x.title === 'Brought to store');
    assert.match(told.body, /Ram · 1 order · 3 pieces · the count differs, expected 4 · 1 order not brought/);
    assert.equal((await assign([b.id], 'to_store')).data.updated, 1, 'the order left behind can go on the next trip');
  });

  test('an order is on one open trip only, and leaves it when it moves another way', async () => {
    const a = await newOrder();
    const b = await newOrder();
    await assign([a.id, b.id], 'to_warehouse');
    assert.equal((await assign([a.id], 'to_warehouse')).data.updated, 0);
    assert.equal((await assign([a.id], 'to_warehouse', hari.id)).data.updated, 1);
    let trips = (await getState(api, admin)).warehouseTrips;
    assert.deepEqual(trips.map((t) => [t.riderId, t.items.map((x) => x.orderId)]), [[hari.id, [a.id]], [ram.id, [b.id]]]);
    await status(b.id, 'at_warehouse');
    await api.del(`/api/orders/${a.id}`, admin);
    trips = (await getState(api, admin)).warehouseTrips;
    assert.equal(trips.length, 0);

    const c = await newOrder();
    const { trip } = (await assign([c.id], 'to_warehouse')).data;
    assert.equal((await api.del(`/api/warehouse-trips/${trip.id}`, ram.token)).status, 403);
    assert.equal((await api.del(`/api/warehouse-trips/${trip.id}`, admin)).status, 200);
    assert.equal((await drop(trip.id, [{ orderId: c.id, pieces: 4 }])).status, 404);
  });

  test('store, warehouse, washing, ready, back to the warehouse, out for delivery', async () => {
    const leg = { date: '2026-12-25', slot: '', address: 'Bafal', riderId: '', done: false };
    const orders = [await newOrder({ delivery: leg }), await newOrder({ delivery: leg })];
    const ids = orders.map((o) => o.id);
    const carry = async (direction, expected) => {
      const { updated, trip } = (await assign(ids, direction)).data;
      assert.equal(updated, 2, direction);
      await api.post('/api/rider/accept', { trips: [trip.id] }, ram.token);
      const r = await drop(trip.id, ids.map((orderId) => ({ orderId, pieces: 4 })));
      assert.equal(r.status, 200, JSON.stringify(r.data));
      for (const id of ids) assert.equal((await orderNow(id)).status, expected);
    };
    assert.equal((await assign(ids, 'to_washing')).data.updated, 0, 'not at the warehouse yet');
    await carry('to_warehouse', 'at_warehouse');
    await carry('to_washing', 'washing');
    assert.equal((await assign(ids, 'from_washing')).data.updated, 0, 'not ready yet');
    assert.equal((await api.post('/api/orders/bulk-status', { ids, status: 'wash_completed' }, admin)).status, 200);
    await api.post('/api/orders/bulk-assign', { ids, leg: 'delivery', riderId: ram.id }, admin);
    await api.post('/api/rider/accept', { deliveries: ids }, ram.token);
    assert.equal((await api.post(`/api/rider/orders/${ids[0]}/start`, {}, ram.token)).status, 409, 'still at washing');
    await carry('from_washing', 'ready');
    assert.equal((await api.post(`/api/rider/orders/${ids[0]}/start`, {}, ram.token)).status, 200);
  });

  test('the shop cannot accept or confirm for the rider', async () => {
    const o = await newOrder();
    await status(o.id, 'wash_completed');
    const { trip } = (await assign([o.id], 'from_washing')).data;
    const items = [{ orderId: o.id, pieces: 4 }];
    assert.equal((await drop(trip.id, items)).status, 409, 'the rider has to accept first');
    assert.equal((await drop(trip.id, items, admin)).status, 409);
    for (const answer of ['accept', 'reject']) assert.equal((await api.post(`/api/rider/${answer}`, { trips: [trip.id] }, admin)).status, 403);
    await api.post('/api/rider/accept', { trips: [trip.id] }, ram.token);
    assert.equal((await drop(trip.id, items, admin)).status, 200);
    assert.equal((await orderNow(o.id)).status, 'ready');
  });

  test('the shop chooses the day and time; a new time has to be accepted again', async () => {
    const o = await newOrder();
    const send = (when) => api.post('/api/warehouse-trips', { ids: [o.id], direction: 'to_warehouse', riderId: ram.id, ...when }, admin);
    assert.equal((await send({ date: 'tomorrow' })).status, 400);
    assert.equal((await send({ date: '2026-12-25', time: '25:00' })).status, 400);
    const { trip } = (await send({ date: '2026-12-25', time: '16:30' })).data;
    const mine = await getState(api, ram.token);
    assert.deepEqual([mine.warehouseTrips[0].date, mine.warehouseTrips[0].time], ['2026-12-25', '16:30']);
    assert.match(mine.notifications[0].body, /^2026-12-25 4:30 PM · 4 pieces/);
    await api.post('/api/rider/accept', { trips: [trip.id] }, ram.token);
    assert.equal((await send({ date: '2026-12-25', time: '16:30' })).data.updated, 0, 'same rider, same time');
    const moved = (await send({ date: '2026-12-26', time: '10:00' })).data;
    assert.deepEqual([moved.updated, moved.trip.acceptedAt], [1, null]);
    assert.deepEqual((await getState(api, admin)).warehouseTrips.map((t) => t.id), [moved.trip.id]);
    assert.equal((await orderNow(o.id)).status, 'received');
  });

  test('pickups and deliveries are accepted too, and a new rider has to accept again', async () => {
    const leg = { date: '2026-12-20', slot: '', address: 'Bafal', riderId: ram.id, done: false };
    const o = await newOrder({ delivery: leg });
    assert.ok(o.delivery.assignedAt);
    assert.equal(o.delivery.acceptedAt, null);
    assert.equal((await api.post('/api/rider/accept', { deliveries: [o.id] }, ram.token)).data.accepted, 1);
    const edited = await api.patch(`/api/orders/${o.id}`, { delivery: { ...leg, address: 'Kalanki' } }, admin);
    assert.ok(edited.data.delivery.acceptedAt, 'changing the address keeps the yes');
    const other = await api.patch(`/api/orders/${o.id}`, { delivery: { ...leg, riderId: hari.id } }, admin);
    assert.equal(other.data.delivery.acceptedAt, null);
    await status(o.id, 'at_store');
    assert.equal((await api.post(`/api/rider/orders/${o.id}/start`, {}, hari.token)).status, 409);
    assert.equal((await status(o.id, 'out_for_delivery')).status, 409, 'the shop cannot send it either');
    await api.post('/api/rider/accept', { deliveries: [o.id] }, hari.token);
    assert.equal((await api.post(`/api/rider/orders/${o.id}/start`, {}, hari.token)).status, 200);
    const back = await api.post(`/api/rider/orders/${o.id}/not-delivered`, { reason: 'Nobody home' }, hari.token);
    assert.equal(back.data.status, 'at_store');
  });

  test('a rider can reject: the work comes off them and the shop chooses again', async () => {
    const leg = { date: '2026-12-20', slot: '', address: 'Bafal', riderId: ram.id, done: false };
    const run = await newOrder({ delivery: leg });
    const carry = await newOrder();
    const { trip } = (await assign([carry.id], 'to_warehouse')).data;
    const body = { trips: [trip.id], deliveries: [run.id], reason: 'Bike broken' };
    assert.equal((await api.post('/api/rider/reject', body, hari.token)).data.rejected, 0);
    assert.equal((await api.post('/api/rider/reject', body, ram.token)).data.rejected, 2);
    const mine = await getState(api, ram.token);
    assert.deepEqual([mine.orders.length, mine.warehouseTrips.length], [0, 0]);
    const state = await getState(api, admin);
    const o = state.orders.find((x) => x.id === run.id);
    assert.deepEqual([o.delivery.riderId, o.delivery.rejected.riderId, o.delivery.rejected.reason], ['', ram.id, 'Bike broken']);
    const left = state.orders.find((x) => x.id === carry.id).history.at(-1).rejectedTrip;
    assert.deepEqual(left, { id: trip.id, direction: 'to_warehouse', riderId: ram.id, reason: 'Bike broken' });
    assert.match(state.notifications.find((x) => x.title === 'Rider rejected').body, /Ram rejected 2 orders/);
    const again = await api.patch(`/api/orders/${run.id}`, { delivery: { ...leg, riderId: hari.id } }, admin);
    assert.equal(again.data.delivery.rejected, undefined);
  });

  test('cash cannot be with the rider before the clothes go out', async () => {
    const leg = { date: '2026-12-20', slot: '', address: 'Bafal', riderId: ram.id, done: false };
    const o = await newOrder({ delivery: leg });
    const pay = (heldBy) => api.post('/api/payments', { kind: 'order', orderId: o.id, customerId: o.customerId, amount: 40, method: 'cash', heldBy }, admin);
    assert.equal((await pay(ram.id)).status, 400);
    assert.equal((await pay()).status, 201);
    await status(o.id, 'ready');
    await api.post('/api/rider/accept', { deliveries: [o.id] }, ram.token);
    await api.post(`/api/rider/orders/${o.id}/start`, {}, ram.token);
    assert.equal((await pay(ram.id)).status, 201);
  });

  test('a backup from before warehouse trips can still be restored', async () => {
    const { data } = await api.get('/api/admin/backup', admin);
    delete data.warehouseTrips;
    assert.equal((await api.post('/api/admin/import', data, admin)).status, 200);
    assert.deepEqual((await getState(api, admin)).warehouseTrips, []);
  });
});
