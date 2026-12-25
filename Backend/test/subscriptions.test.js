import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { getState, startTestServer } from './helpers.js';
import { planEndDate, shiftDateKey, shopToday, subscriptionUsage } from '../src/utils/subscriptions.js';

let ctx;
let api;
let token;

const wash = (weight, id = 'ln_w') => ({ id, serviceId: 'svc_wf', garmentId: null, name: 'Normal Wash', qty: 5, weight, unitPrice: 150, addonIds: [] });
const piece = (serviceId, unitPrice, qty = 1) => ({ id: `ln_${serviceId}`, serviceId, garmentId: null, name: serviceId, qty, weight: 0, unitPrice, addonIds: [] });
const leg = { date: '2026-12-20', slot: '10:00 – 12:00', address: 'Bafal', riderId: '', done: false };

const order = (body) => api.post('/api/orders', {
  customerId: 'cus_1', dueAt: new Date(Date.now() + 2 * 86400000).toISOString(), items: [], ...body,
}, token);
const subscribe = (body = {}) => api.post('/api/subscriptions', { customerId: 'cus_1', planId: 'plan_basic', method: 'cash', ...body }, token);
const usage = async (id) => {
  const state = await getState(api, token);
  return subscriptionUsage(state.subscriptions.find((s) => s.id === id), state.orders);
};

before(async () => {
  ctx = await startTestServer();
  api = ctx.api;
});

after(async () => {
  await ctx.close();
});

beforeEach(async () => {
  await api.post('/api/admin/reset-demo', {});
  token = await api.login();
});

describe('website price list', () => {
  test('default catalogue carries the published plans and rates', async () => {
    const state = await getState(api, token);
    assert.deepEqual(state.plans.map((p) => [p.name, p.price, p.kgLimit, p.pickupLimit]), [
      ['Basic Plan', 2000, 20, 2], ['Standard Plan', 3500, 40, 4], ['Premium Plan', 6000, 80, 6],
    ]);
    assert.equal(state.services.find((s) => s.id === 'svc_wf').rate, 150);
    const price = (name) => Object.values(state.garments.find((g) => g.name === name).prices)[0];
    assert.deepEqual(
      ['Coat', 'Hoodie', 'Small Blanket', 'Large Blanket', 'Extra Large Blanket', 'Thulo Pardha', 'Bed Sheet', 'Carpet Big'].map(price),
      [350, 200, 400, 800, 900, 600, 35, 1700],
    );
    // Every item can be sold: its service exists, is switched on and is priced per piece.
    state.garments.forEach((g) => Object.keys(g.prices).forEach((id) => {
      const svc = state.services.find((s) => s.id === id);
      assert.ok(svc?.active && svc.unit === 'piece', g.name);
    }));
    assert.equal(new Set(state.garments.map((g) => g.id)).size, state.garments.length);
  });

  test('walk-in delivery: free only above 10 kg of normal wash, blankets always pay', async () => {
    const fee = async (items) => (await order({ items, delivery: leg })).data.totals.delivery;
    assert.equal(await fee([wash(10)]), 150);
    assert.equal(await fee([wash(10.5)]), 0);
    assert.equal(await fee([piece('svc_dc', 350, 10)]), 150);
    assert.equal(await fee([wash(12), piece('svc_dc', 350)]), 0);
    assert.equal(await fee([wash(12), piece('svc_bl', 600)]), 150);
  });

  test('a manual delivery charge wins over the rule', async () => {
    assert.equal((await order({ items: [wash(3)], delivery: leg, deliveryChargeOverride: 250 })).data.totals.delivery, 250);
    assert.equal((await order({ items: [wash(3)], delivery: leg, deliveryChargeOverride: 0 })).data.totals.delivery, 0);
  });

  test('loading website prices switches custom services off and keeps old orders intact', async () => {
    const svc = (await api.post('/api/services', { name: 'Carpet', code: 'CP', unit: 'kg', rate: 90 }, token)).data;
    const old = (await order({ items: [{ ...wash(2), serviceId: svc.id, unitPrice: 90 }] })).data;
    await api.patch('/api/services/svc_wf', { rate: 80 }, token);
    assert.equal((await api.post('/api/admin/website-prices', {}, token)).status, 200);
    const state = await getState(api, token);
    assert.equal(state.services.find((s) => s.id === 'svc_wf').rate, 150);
    assert.equal(state.services.find((s) => s.id === svc.id).active, false);
    assert.deepEqual(state.orders.find((o) => o.id === old.id), old);
  });
});

describe('subscriptions', () => {
  test('plan months end the day before the same date next month', () => {
    assert.equal(planEndDate('2026-01-15'), '2026-02-14');
    assert.equal(planEndDate('2026-01-31'), '2026-02-28');
    assert.equal(planEndDate('2026-12-01'), '2026-12-31');
    assert.equal(planEndDate('2026-12-31'), '2027-01-30');
  });

  test('selling a plan records the payment and the plan terms', async () => {
    const r = await subscribe();
    assert.equal(r.status, 201);
    assert.equal(r.data.startDate, shopToday());
    assert.equal(r.data.endDate, planEndDate(shopToday()));
    await api.patch('/api/plans/plan_basic', { price: 9999, kgLimit: 1 }, token);
    const state = await getState(api, token);
    const pay = state.payments.find((p) => p.subscriptionId === r.data.id);
    assert.deepEqual([pay.kind, pay.amount, pay.method, pay.orderId], ['subscription', 2000, 'cash', null]);
    const sub = state.subscriptions.find((s) => s.id === r.data.id);
    assert.deepEqual([sub.price, sub.kgLimit, sub.pickupLimit], [2000, 20, 2]);
  });

  test('plan covers wash and pickup; overage, other services and express are billed', async () => {
    const sub = (await subscribe()).data;
    const first = (await order({ subscriptionId: sub.id, items: [wash(15), piece('svc_dc', 350)], pickup: leg, delivery: leg })).data;
    assert.equal(first.totals.planWeight, 15);
    assert.equal(first.totals.planDiscount, 2250);
    assert.equal(first.totals.delivery, 0);
    assert.equal(first.total, 350);
    assert.deepEqual(await usage(sub.id), { kgUsed: 15, kgLeft: 5, pickupsUsed: 1, pickupsLeft: 1 });

    // 5 kg left: 3 of the 8 kg are billed. Express is 50% of the full 1200.
    const second = (await order({ subscriptionId: sub.id, items: [wash(8)], express: true, pickup: leg })).data;
    assert.equal(second.totals.planWeight, 5);
    assert.equal(second.total, 450 + 600);

    // Pickups are used up, so the normal delivery rule is back.
    const third = (await order({ subscriptionId: sub.id, items: [wash(2)], pickup: leg })).data;
    assert.equal(third.totals.planPickup, false);
    assert.equal(third.total, 300 + 150);
  });

  test('a customer with a plan can still be billed as walk-in', async () => {
    const sub = (await subscribe()).data;
    assert.equal((await order({ items: [wash(4)] })).data.total, 600);
    assert.equal((await usage(sub.id)).kgUsed, 0);
  });

  test('editing, cancelling and deleting orders keeps usage right', async () => {
    const sub = (await subscribe()).data;
    const a = (await order({ subscriptionId: sub.id, items: [wash(12)], pickup: leg })).data;
    const edited = (await api.put(`/api/orders/${a.id}`, { items: [wash(18)] }, token)).data;
    assert.equal(edited.total, 0);
    assert.equal((await usage(sub.id)).kgLeft, 2);

    await api.post(`/api/orders/${a.id}/cancel`, { reason: 'x' }, token);
    assert.deepEqual(await usage(sub.id), { kgUsed: 0, kgLeft: 20, pickupsUsed: 0, pickupsLeft: 2 });

    // The kg is used elsewhere, then the cancelled order is reopened: it must not exceed the plan.
    const b = (await order({ subscriptionId: sub.id, items: [wash(15)] })).data;
    const reopened = (await api.post(`/api/orders/${a.id}/status`, { status: 'received' }, token)).data;
    assert.equal(reopened.totals.planWeight, 5);
    assert.equal(reopened.total, 13 * 150);
    await api.del(`/api/orders/${b.id}`, token);
    assert.equal((await usage(sub.id)).kgUsed, 5);

    const off = (await api.patch(`/api/orders/${a.id}`, { subscriptionId: null }, token)).data;
    assert.equal(off.total, 18 * 150 + 0 + off.totals.delivery);
    assert.equal((await usage(sub.id)).kgUsed, 0);
  });

  test('a plan only works for its own customer while active', async () => {
    const sub = (await subscribe()).data;
    assert.equal((await order({ customerId: 'cus_3', subscriptionId: sub.id, items: [wash(2)] })).status, 400);
    assert.equal((await order({ subscriptionId: 'sub_missing', items: [wash(2)] })).status, 400);

    const o = (await order({ subscriptionId: sub.id, items: [wash(2)] })).data;
    const moved = (await api.patch(`/api/orders/${o.id}`, { customerId: 'cus_3' }, token)).data;
    assert.equal(moved.subscriptionId, null);
    assert.equal(moved.total, 300);

    assert.equal((await api.post(`/api/subscriptions/${sub.id}/cancel`, {}, token)).status, 200);
    assert.equal((await order({ subscriptionId: sub.id, items: [wash(2)] })).status, 400);
    assert.equal((await api.post(`/api/subscriptions/${sub.id}/cancel`, {}, token)).status, 409);
  });

  test('renewals queue after the current plan, or replace it', async () => {
    const first = (await subscribe()).data;
    assert.equal((await subscribe({ startDate: shopToday() })).status, 409);
    const queued = (await subscribe({ planId: 'plan_standard' })).data;
    assert.equal(queued.startDate, shiftDateKey(first.endDate, 1));
    assert.equal((await order({ subscriptionId: queued.id, items: [wash(2)] })).status, 400);

    const other = (await subscribe({ customerId: 'cus_3' })).data;
    const now = (await subscribe({ customerId: 'cus_3', planId: 'plan_premium', replaceCurrent: true })).data;
    assert.equal(now.startDate, shopToday());
    let state = await getState(api, token);
    assert.equal(state.subscriptions.find((s) => s.id === other.id).status, 'ended');

    // Voiding the replacement's payment brings the first plan back.
    const pay = state.payments.find((p) => p.subscriptionId === now.id);
    assert.equal((await api.del(`/api/payments/${pay.id}`, token)).status, 200);
    state = await getState(api, token);
    assert.equal(state.subscriptions.find((s) => s.id === now.id).status, 'cancelled');
    assert.equal(state.subscriptions.find((s) => s.id === other.id).status, 'active');
  });

  test('a used plan payment cannot be voided; wallet payment is checked and refunded', async () => {
    assert.equal((await subscribe({ customerId: 'cus_3', method: 'wallet' })).status, 400);
    assert.equal((await getState(api, token)).subscriptions.some((s) => s.customerId === 'cus_3'), false);

    await api.patch('/api/customers/cus_1', { wallet: 2500 }, token);
    const sub = (await subscribe({ method: 'wallet' })).data;
    let state = await getState(api, token);
    assert.equal(state.customers.find((c) => c.id === 'cus_1').wallet, 500);
    const pay = state.payments.find((p) => p.subscriptionId === sub.id);

    const o = (await order({ subscriptionId: sub.id, items: [wash(2)] })).data;
    assert.equal((await api.del(`/api/payments/${pay.id}`, token)).status, 409);
    await api.del(`/api/orders/${o.id}`, token);
    assert.equal((await api.del(`/api/payments/${pay.id}`, token)).status, 200);
    state = await getState(api, token);
    assert.equal(state.customers.find((c) => c.id === 'cus_1').wallet, 2500);
  });

  test('validation, customer deletion and older backups', async () => {
    assert.equal((await subscribe({ planId: 'nope' })).status, 400);
    assert.equal((await subscribe({ method: 'bitcoin' })).status, 400);
    assert.equal((await subscribe({ startDate: '2020-01-01' })).status, 400);
    assert.equal((await api.post('/api/plans', { name: 'X', price: 100, kgLimit: 0, pickupLimit: 1 }, token)).status, 400);

    const c = (await api.post('/api/customers', { name: 'New Person', phone: '9800000001' }, token)).data;
    const sub = (await subscribe({ customerId: c.id })).data;
    assert.equal((await api.del(`/api/customers/${c.id}`, token)).status, 409);
    await api.post(`/api/subscriptions/${sub.id}/cancel`, {}, token);
    assert.equal((await api.del(`/api/customers/${c.id}`, token)).status, 200);

    const { plans: _p, subscriptions: _s, ...old } = (await api.get('/api/admin/backup', token)).data;
    delete old.settings.billing.deliveryRule;
    assert.equal((await api.post('/api/admin/import', old, token)).status, 200);
    const state = await getState(api, token);
    assert.deepEqual(state.plans, []);
    assert.equal(state.settings.billing.deliveryRule, 'amount');
  });
});
