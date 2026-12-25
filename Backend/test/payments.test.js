import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { getState, startTestServer, useTestBilling } from './helpers.js';

let ctx;
let api;
let token;

const dueAt = () => new Date(Date.now() + 2 * 86400000).toISOString();
const DRAFT = {
  customerId: 'cus_1',
  items: [{ id: 'ln_1', serviceId: 'svc_wf', garmentId: null, name: 'Wash & Fold', qty: 3, weight: 3, unitPrice: 80, addonIds: [] }],
  dueAt: dueAt(),
};

async function newOrder(overrides = {}) {
  const r = await api.post('/api/orders', { ...DRAFT, dueAt: dueAt(), ...overrides }, token);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data;
}

async function walletOf(customerId = 'cus_1') {
  return (await getState(api, token)).customers.find((c) => c.id === customerId).wallet;
}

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
  await useTestBilling(api, token);
});

describe('payments', () => {
  test('online methods eSewa and Khalti are accepted, unknown ones are not', async () => {
    for (const method of ['esewa', 'khalti']) {
      const r = await api.post('/api/payments', { customerId: 'cus_1', kind: 'topup', method, amount: 10 }, token);
      assert.equal(r.status, 201);
      assert.equal(r.data.method, method);
    }
    assert.equal((await api.post('/api/payments', { customerId: 'cus_1', kind: 'topup', method: 'paypal', amount: 10 }, token)).status, 400);
  });

  test('wallet top-up adds balance and appears in the ledger', async () => {
    const before = await walletOf('cus_1');
    const r = await api.post('/api/payments', { customerId: 'cus_1', kind: 'topup', method: 'bank', amount: 500, note: 'Prepaid' }, token);
    assert.equal(r.status, 201);
    assert.equal(r.data.kind, 'topup');
    assert.equal(r.data.orderId, null);
    assert.equal(r.data.amount, 500);
    assert.equal(r.data.method, 'bank');
    assert.equal(r.data.by, 'stf_owner');
    assert.match(r.data.id, /^pay_/);
    assert.equal(await walletOf('cus_1'), before + 500);

    const state = await getState(api, token);
    assert.equal(state.payments[0].id, r.data.id);
    const list = await api.get('/api/payments', token);
    assert.equal(list.status, 200);
    assert.ok(list.data.some((p) => p.id === r.data.id));
  });

  test('part payments accumulate, overpayment is rejected', async () => {
    const order = await newOrder(); // total 240
    assert.equal(order.total, 240);
    const p1 = await api.post('/api/payments', { orderId: order.id, customerId: 'cus_1', amount: 100, method: 'cash' }, token);
    assert.equal(p1.status, 201);
    assert.equal(p1.data.kind, 'order');
    const p2 = await api.post('/api/payments', { orderId: order.id, customerId: 'cus_1', amount: 140, method: 'bank' }, token);
    assert.equal(p2.status, 201);

    let state = await getState(api, token);
    let stored = state.orders.find((o) => o.id === order.id);
    assert.equal(stored.paid, 240);

    const over = await api.post('/api/payments', { orderId: order.id, customerId: 'cus_1', amount: 1, method: 'cash' }, token);
    assert.equal(over.status, 400);
    assert.match(over.data.message, /more than the balance due/);

    state = await getState(api, token);
    stored = state.orders.find((o) => o.id === order.id);
    assert.equal(stored.paid, 240);
  });

  test('wallet payment deducts balance and deleting it refunds the wallet and order', async () => {
    const start = await walletOf('cus_1');
    await api.post('/api/payments', { customerId: 'cus_1', kind: 'topup', method: 'cash', amount: 500 }, token);
    assert.equal(await walletOf('cus_1'), start + 500);

    const order = await newOrder(); // 240
    const paid = await api.post('/api/payments', { orderId: order.id, customerId: 'cus_1', amount: 200, method: 'wallet' }, token);
    assert.equal(paid.status, 201);
    assert.equal(await walletOf('cus_1'), start + 300);

    const del = await api.del(`/api/payments/${paid.data.id}`, token);
    assert.equal(del.status, 200);
    assert.deepEqual(del.data, { deleted: paid.data.id });
    assert.equal(await walletOf('cus_1'), start + 500);

    const state = await getState(api, token);
    assert.equal(state.orders.find((o) => o.id === order.id).paid, 0);
    assert.equal(state.payments.some((p) => p.id === paid.data.id), false);
  });

  test('deleting a top-up takes the balance back (never below zero)', async () => {
    const start = await walletOf('cus_2');
    const topup = await api.post('/api/payments', { customerId: 'cus_2', kind: 'topup', method: 'bank', amount: 300 }, token);
    assert.equal(topup.status, 201);
    assert.equal(await walletOf('cus_2'), start + 300);
    await api.del(`/api/payments/${topup.data.id}`, token);
    assert.equal(await walletOf('cus_2'), start);
  });

  test('wallet payment fails when the balance is too low', async () => {
    await api.post('/api/payments', { customerId: 'cus_2', kind: 'topup', method: 'bank', amount: 50 }, token);
    const order = await newOrder({ customerId: 'cus_2' });
    const r = await api.post('/api/payments', { orderId: order.id, customerId: 'cus_2', amount: 100, method: 'wallet' }, token);
    assert.equal(r.status, 400);
    assert.match(r.data.message, /Wallet has only/);
  });

  test('payment validation errors', async () => {
    const order = await newOrder();
    assert.equal((await api.post('/api/payments', { customerId: 'cus_1', kind: 'topup', method: 'wallet', amount: 100 }, token)).status, 400);
    assert.equal((await api.post('/api/payments', { customerId: 'cus_1', kind: 'topup', method: 'bank', amount: 0 }, token)).status, 400);
    assert.equal((await api.post('/api/payments', { customerId: 'cus_1', kind: 'topup', method: 'bitcoin', amount: 100 }, token)).status, 400);
    for (const method of ['upi', 'card']) {
      assert.equal((await api.post('/api/payments', { customerId: 'cus_1', kind: 'topup', method, amount: 100 }, token)).status, 400, method);
    }
    assert.equal((await api.post('/api/payments', { customerId: 'cus_1', kind: 'order', method: 'cash', amount: 10 }, token)).status, 400);
    assert.equal((await api.post('/api/payments', { orderId: order.id, customerId: 'cus_1', amount: 10, method: 'cash', kind: 'topup' }, token)).status, 400);
    assert.equal((await api.post('/api/payments', { orderId: order.id, customerId: 'cus_2', amount: 10, method: 'cash' }, token)).status, 400);
    assert.equal((await api.post('/api/payments', { orderId: order.id, customerId: 'cus_missing', amount: 10, method: 'cash' }, token)).status, 400);
    assert.equal((await api.post('/api/payments', { orderId: 'ord_missing', customerId: 'cus_1', amount: 10, method: 'cash' }, token)).status, 404);

    await api.post(`/api/orders/${order.id}/cancel`, { reason: 'Test' }, token);
    const onCancelled = await api.post('/api/payments', { orderId: order.id, customerId: 'cus_1', amount: 10, method: 'cash' }, token);
    assert.equal(onCancelled.status, 400);
    assert.match(onCancelled.data.message, /Cancelled orders/);

    assert.equal((await api.del('/api/payments/pay_missing', token)).status, 404);
  });

  test('client payment id is accepted and duplicates are rejected', async () => {
    const order = await newOrder();
    const first = await api.post('/api/payments', { id: 'pay_client_1', orderId: order.id, customerId: 'cus_1', amount: 50, method: 'cash' }, token);
    assert.equal(first.status, 201);
    assert.equal(first.data.id, 'pay_client_1');
    const clash = await api.post('/api/payments', { id: 'pay_client_1', orderId: order.id, customerId: 'cus_1', amount: 50, method: 'cash' }, token);
    assert.equal(clash.status, 409);
  });
});
