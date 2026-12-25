import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { getState, startTestServer } from './helpers.js';

let ctx;
let api;
let admin;
let ram;
let store;
let wash;
let n = 0;

const ok = (r) => { assert.ok(r.status < 300, JSON.stringify(r.data)); return r.data; };
const shirts = [{ id: 'ln_1', serviceId: 'svc_pc', garmentId: null, name: 'Shirt', qty: 4, weight: 0, unitPrice: 75, addonIds: [] }];
const newOrder = async (body = {}) => ok(await api.post('/api/orders', { customerId: 'cus_1', dueAt: new Date(Date.now() + 86400000).toISOString(), items: shirts, ...body }, admin));
const setStatus = async (id, status) => ok(await api.post(`/api/orders/${id}/status`, { status }, admin));
const orderNow = async (id) => (await getState(api, admin)).orders.find((o) => o.id === id);
const login = async (role) => {
  const email = `${role}${n}@portal.com`;
  const { id } = ok(await api.post('/api/staff', { name: role, phone: '9800000001', role, email, password: 'secret1' }, admin));
  return { id, token: await api.login(email, 'secret1') };
};
const answer = (kind, body) => api.post(`/api/rider/${kind}`, body, ram.token);
const portal = (who, path, body) => api.post(`/api/portal/${path}`, body, who.token);
const brought = (id) => ({ items: [{ orderId: id, pieces: 4, kg: 2 }] });

before(async () => { ctx = await startTestServer(); api = ctx.api; });
after(async () => { await ctx.close(); });
beforeEach(async () => {
  n += 1;
  ok(await api.post('/api/admin/reset-demo', {}));
  admin = await api.login();
  [ram, store, wash] = [await login('rider'), await login('warehouse'), await login('washing')];
});

describe('portals', () => {
  test('the whole way: warehouse, washing, warehouse, customer', async () => {
    const o = await newOrder();
    const { trip: first } = ok(await api.post('/api/warehouse-trips', { ids: [o.id], direction: 'to_warehouse', riderId: ram.id }, admin));
    assert.equal((await portal(store, `warehouse/trips/${first.id}/receive`, brought(o.id))).status, 409, 'the rider has not accepted');
    ok(await answer('accept', { trips: [first.id] }));
    assert.equal((await portal(wash, `washing/trips/${first.id}/receive`, brought(o.id))).status, 404, 'not coming here');
    ok(await portal(store, `warehouse/trips/${first.id}/receive`, brought(o.id)));
    assert.equal((await orderNow(o.id)).status, 'at_warehouse');

    assert.equal((await portal(store, 'warehouse/trips', { ids: [o.id], direction: 'from_washing', riderId: ram.id })).status, 403);
    const { trip: second } = ok(await portal(store, 'warehouse/trips', { ids: [o.id], direction: 'to_washing', riderId: ram.id }));
    ok(await answer('accept', { trips: [second.id] }));
    ok(await portal(wash, `washing/trips/${second.id}/receive`, brought(o.id)));
    assert.equal(ok(await portal(wash, 'washing/ready', { ids: [o.id] })).updated, 1);
    const { trip: third } = ok(await portal(wash, 'washing/trips', { ids: [o.id], direction: 'from_washing', riderId: ram.id }));
    ok(await answer('accept', { trips: [third.id] }));
    ok(await portal(store, `warehouse/trips/${third.id}/receive`, brought(o.id)));

    ok(await portal(store, 'warehouse/delivery-rider', { ids: [o.id], leg: 'delivery', riderId: ram.id, addresses: { [o.id]: 'Bafal' } }));
    assert.equal((await portal(store, 'warehouse/send-out', { ids: [o.id] })).status, 409);
    ok(await answer('accept', { deliveries: [o.id] }));
    assert.equal(ok(await portal(store, 'warehouse/send-out', { ids: [o.id] })).updated, 1);
    assert.equal((await orderNow(o.id)).status, 'out_for_delivery');

    const history = async (who, url) => ok(await api.get(url, who.token)).filter((r) => r.orderId === o.id);
    const atWarehouse = await history(store, '/api/portal/warehouse/history');
    assert.deepEqual(atWarehouse.map((r) => [r.type, r.pieces, r.kg, r.rider]), [
      ['out_for_delivery', 4, 2, 'rider'], ['from_washing', 4, 2, 'rider'], ['to_washing', 4, 2, 'rider'], ['to_warehouse', 4, 2, 'rider'],
    ]);
    assert.deepEqual((await history(wash, '/api/portal/washing/history')).map((r) => r.type), ['from_washing', 'washed', 'to_washing']);
    assert.ok(atWarehouse.every((r) => !('phone' in r) && !('due' in r)));
    assert.deepEqual((await history(ram, '/api/rider/history')).map((r) => [r.type, r.kg]), [['from_washing', 2], ['to_washing', 2], ['to_warehouse', 2]]);
    assert.equal((await api.get('/api/portal/washing/history', store.token)).status, 403);
    assert.equal((await api.get('/api/portal/warehouse/history', ram.token)).status, 403);
  });

  test('a customer collects at the warehouse only when the order is paid', async () => {
    const o = await newOrder();
    const home = await newOrder({ delivery: { date: '2026-12-30', slot: '', address: 'Bafal', riderId: '' } });
    await setStatus(o.id, 'ready');
    await setStatus(home.id, 'ready');
    assert.equal((await portal(store, 'warehouse/hand-over', { ids: [o.id] })).status, 409);
    assert.equal((await portal(store, 'warehouse/hand-over', { ids: [home.id] })).status, 400);
    ok(await api.post('/api/payments', { orderId: o.id, customerId: 'cus_1', amount: o.total, method: 'cash' }, admin));
    ok(await portal(store, 'warehouse/hand-over', { ids: [o.id] }));
    assert.equal((await orderNow(o.id)).status, 'delivered');
    const steps = ok(await api.get('/api/portal/warehouse/history', store.token)).filter((r) => r.orderId === o.id);
    assert.deepEqual(steps.map((r) => [r.type, r.rider]), [['self_picked', ''], ['from_washing', '']], 'moved by hand: no rider');
  });

  test('each login opens only its own portal and sees only that place', async () => {
    const atStore = await newOrder();
    const waiting = await newOrder();
    const inWash = await newOrder();
    await setStatus(waiting.id, 'at_warehouse');
    await setStatus(inWash.id, 'washing');
    const [a, b] = [await getState(api, store.token), await getState(api, wash.token)];
    const ids = (s) => s.orders.map((o) => o.id);
    assert.ok(ids(a).includes(waiting.id) && !ids(a).includes(atStore.id) && !ids(a).includes(inWash.id));
    assert.ok(ids(b).includes(inWash.id) && !ids(b).includes(waiting.id));
    for (const s of [a, b]) {
      for (const key of ['payments', 'expenses', 'subscriptions', 'riderEarnings', 'notifications', 'tasks']) assert.equal(s[key].length, 0, key);
      assert.deepEqual(Object.keys(s.settings).sort(), ['shop', 'slots']);
      assert.ok(s.staff.every((x) => !('salary' in x) && (x.role === 'rider' || [store.id, wash.id].includes(x.id))));
      assert.ok(s.orders.every((o) => o.items.every((x) => !('unitPrice' in x)) && !('charge' in (o.delivery ?? {}))));
    }
    assert.ok('phone' in a.customers[0] && !('phone' in b.customers[0]) && !('total' in b.orders[0]));

    for (const token of [store.token, wash.token]) {
      for (const url of ['/api/orders', '/api/customers', '/api/payments', '/api/staff', '/api/notifications', '/api/rider/history?riderId=x', '/api/settings', '/api/activity', '/api/admin/backup']) {
        assert.equal((await api.get(url, token)).status, 403, url);
      }
    }
    assert.equal((await portal(store, 'washing/ready', { ids: [inWash.id] })).status, 403);
    assert.equal((await portal(store, 'warehouse/ready', { ids: [inWash.id] })).status, 403);
    assert.equal((await portal(wash, 'warehouse/hand-over', { ids: [waiting.id] })).status, 403);
    assert.equal((await portal(ram, 'washing/ready', { ids: [inWash.id] })).status, 403);
    assert.equal((await portal({ token: admin }, 'store/ready', { ids: [inWash.id] })).status, 404);
    assert.equal(ok(await portal({ token: admin }, 'washing/ready', { ids: [inWash.id] })).updated, 1, 'the shop may do it too');
    assert.equal((await api.post('/api/rider/accept', {}, store.token)).status, 403);
  });

  test('an order that goes back to a pickup asks its rider', async () => {
    const pickup = { date: '2026-12-30', slot: '', address: 'Bafal', riderId: ram.id };
    const o = await newOrder({ pickup: { ...pickup, done: true } });
    // The two requests of the order editor.
    ok(await api.put(`/api/orders/${o.id}`, { pickup: { ...pickup, done: false } }, admin));
    await setStatus(o.id, 'scheduled');
    const now = await orderNow(o.id);
    assert.deepEqual([now.status, now.pickup.acceptedAt], ['scheduled', null]);
    assert.ok(now.pickup.assignedAt);
    assert.ok((await getState(api, ram.token)).notifications.some((x) => x.title === 'Pickup assigned to you'));
    assert.equal(ok(await answer('reject', { pickups: [o.id] })).rejected, 1);
  });

  test('a task given to a rider is accepted or rejected, then finished', async () => {
    const task = ok(await api.post('/api/tasks', { title: 'Buy soap', assigneeId: ram.id }, admin));
    assert.equal(task.acceptedAt, null);
    assert.deepEqual((await getState(api, ram.token)).tasks.map((t) => t.id), [task.id]);
    assert.equal((await api.post(`/api/rider/tasks/${task.id}/done`, {}, ram.token)).status, 409);
    assert.equal((await api.patch(`/api/tasks/${task.id}`, { done: true }, admin)).status, 409, 'the shop cannot skip the answer');
    assert.equal(ok(await answer('accept', { tasks: [task.id] })).accepted, 1);
    const edited = ok(await api.patch(`/api/tasks/${task.id}`, { title: 'Buy soap 2' }, admin));
    assert.ok(edited.acceptedAt, 'an edit keeps the yes');
    assert.equal(ok(await api.post(`/api/rider/tasks/${task.id}/done`, {}, ram.token)).done, true);
    assert.deepEqual(ok(await api.get('/api/rider/history', ram.token)).map((r) => [r.type, r.customer]), [['task', 'Buy soap 2']]);

    const other = ok(await api.post('/api/tasks', { title: 'Fetch bags', assigneeId: ram.id }, admin));
    ok(await answer('reject', { tasks: [other.id], reason: 'Bike broken' }));
    const back = (await getState(api, admin)).tasks.find((t) => t.id === other.id);
    assert.deepEqual([back.assigneeId, back.rejected.riderId, back.rejected.reason], ['', ram.id, 'Bike broken']);
    const again = ok(await api.patch(`/api/tasks/${other.id}`, { assigneeId: ram.id }, admin));
    assert.deepEqual([again.acceptedAt, again.rejected], [null, undefined]);
    const old = ok(await api.post('/api/tasks', { title: 'Old', assigneeId: ram.id, done: true }, admin));
    const reopened = ok(await api.patch(`/api/tasks/${old.id}`, { done: false }, admin));
    assert.ok(reopened.assignedAt && !reopened.acceptedAt, 'opened again: the rider is asked');
    assert.equal(ok(await answer('accept', { tasks: [old.id] })).accepted, 1);
    const forShop = ok(await api.post('/api/tasks', { title: 'Clean', assigneeId: '' }, admin));
    assert.equal(forShop.assignedAt, undefined);
  });
});
