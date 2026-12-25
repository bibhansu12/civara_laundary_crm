import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { customerIds } from '../src/utils/customerIds.js';
import { getState, startTestServer, useTestBilling, riderToken } from './helpers.js';

let ctx;
let api;
let token;

const dueAt = () => new Date(Date.now() + 2 * 86400000).toISOString();

// Wash & Fold 3 kg @ 80 + Fragrance 15 = 255; Dry Clean Shirt 2 pcs @ 120 = 240. Subtotal 495.
const ITEMS_495 = [
  { id: 'ln_a', serviceId: 'svc_wf', garmentId: null, name: 'Wash & Fold (per kg)', qty: 3, weight: 3, unitPrice: 80, addonIds: ['add_fragrance'] },
  { id: 'ln_b', serviceId: 'svc_dc', garmentId: 'gar_1', name: 'Shirt', qty: 2, weight: 0, unitPrice: 120, addonIds: [] },
];

const basicDraft = (overrides = {}) => ({
  customerId: 'cus_1',
  items: structuredClone(ITEMS_495),
  dueAt: dueAt(),
  ...overrides,
});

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

describe('orders', () => {
  test('createOrder computes totals, assigns the next number and prepends the order', async () => {
    const before = await getState(api, token);
    const next = before.settings.billing.nextNumber;

    const r = await api.post('/api/orders', basicDraft({ notes: 'Handle with care' }), token);
    assert.equal(r.status, 201);
    const order = r.data;
    assert.equal(order.number, `CIV-${next}`);
    assert.equal(order.status, 'received');
    assert.equal(order.createdBy, 'stf_owner');
    assert.equal(order.paid, 0);
    // subtotal 495, no delivery/pickup
    assert.equal(order.totals.subtotal, 495);
    assert.equal(order.totals.delivery, 0);
    assert.equal(order.total, 495);
    assert.equal(order.history.length, 1);
    assert.deepEqual(
      { status: order.history[0].status, by: order.history[0].by, note: order.history[0].note },
      { status: 'received', by: 'stf_owner', note: 'Order created at counter' }
    );

    const afterState = await getState(api, token);
    assert.equal(afterState.settings.billing.nextNumber, next + 1);
    assert.equal(afterState.orders[0].id, order.id);
  });

  test('delivery leg adds the delivery charge below the free threshold and draft payment is recorded', async () => {
    const draft = basicDraft({
      delivery: { date: '2026-12-20', slot: '10:00 – 12:00', address: '42, 5th Cross', riderId: '', done: false },
      payment: { amount: 200, method: 'cash' },
    });
    const r = await api.post('/api/orders', draft, token);
    assert.equal(r.status, 201);
    // amount 495 + 40 delivery = 535; total 535
    assert.equal(r.data.totals.delivery, 40);
    assert.equal(r.data.total, 535);
    assert.equal(r.data.paid, 200);

    const state = await getState(api, token);
    const payment = state.payments.find((p) => p.orderId === r.data.id);
    assert.ok(payment);
    assert.equal(payment.amount, 200);
    assert.equal(payment.kind, 'order');
    assert.equal(payment.by, 'stf_owner');
  });

  test('draft payment is capped at the order total', async () => {
    const r = await api.post('/api/orders', basicDraft({ payment: { amount: 99999, method: 'bank' } }), token);
    assert.equal(r.status, 201);
    assert.equal(r.data.paid, r.data.total);
    const state = await getState(api, token);
    assert.equal(state.payments.find((p) => p.orderId === r.data.id).amount, r.data.total);
  });

  test('express surcharge and coupon discounts are applied', async () => {
    const express = await api.post('/api/orders', basicDraft({ express: true }), token);
    // express round(495 * 50%) = 248; amount 743; total 743
    assert.equal(express.data.totals.express, 248);
    assert.equal(express.data.total, 743);

    const coupon = await api.post('/api/orders', basicDraft({ couponCode: 'welcome20' }), token);
    // code normalised to WELCOME20; 20% of 495 = 99 (max 200); amount 396; total 396
    assert.equal(coupon.data.couponCode, 'WELCOME20');
    assert.equal(coupon.data.totals.discount, 99);
    assert.equal(coupon.data.total, 396);
  });

  test('extra service charge is added after discounts, can be edited, and rejects negatives', async () => {
    const r = await api.post('/api/orders', basicDraft({ extraCharge: 120, extraChargeNote: ' Stain removal ', couponCode: 'welcome20' }), token);
    assert.equal(r.status, 201);
    // 495 - 99 coupon + 120 extra = 516
    assert.deepEqual([r.data.totals.discount, r.data.totals.extra, r.data.total, r.data.extraChargeNote], [99, 120, 516, 'Stain removal']);

    const edited = await api.patch(`/api/orders/${r.data.id}`, { extraCharge: 50 }, token);
    assert.deepEqual([edited.data.totals.extra, edited.data.total], [50, 446]);
    const cleared = await api.put(`/api/orders/${r.data.id}`, { extraCharge: 0, extraChargeNote: '' }, token);
    assert.deepEqual([cleared.data.totals.extra, cleared.data.total], [0, 396]);

    assert.equal((await api.post('/api/orders', basicDraft({ extraCharge: -1 }), token)).status, 400);
  });

  test('status lifecycle: ready notification, loyalty points awarded once, history recorded', async () => {
    const created = await api.post('/api/orders', basicDraft(), token);
    const id = created.data.id;

    const washing = await api.post(`/api/orders/${id}/status`, { status: 'washing', note: 'In machine' }, token);
    assert.equal(washing.status, 200);
    assert.equal(washing.data.status, 'washing');
    assert.equal(washing.data.history.at(-1).note, 'In machine');
    assert.equal(washing.data.history.at(-1).by, 'stf_owner');

    const washed = await api.post(`/api/orders/${id}/status`, { status: 'wash_completed', note: 'Wash completed' }, token);
    assert.equal(washed.status, 200);
    assert.equal(washed.data.status, 'wash_completed');
    assert.equal(washed.data.history.at(-1).status, 'wash_completed');
    assert.equal(washed.data.history.at(-1).note, 'Wash completed');

    const ironing = await api.post(`/api/orders/${id}/status`, { status: 'ironing' }, token);
    assert.equal(ironing.data.status, 'ironing');
    const ready = await api.post(`/api/orders/${id}/status`, { status: 'ready' }, token);
    assert.equal(ready.data.status, 'ready');

    let state = await getState(api, token);
    const ntf = state.notifications[0];
    assert.equal(ntf.title, 'Order ready');
    // Shown by the customer's ID, not by the order's own number.
    const code = customerIds(state.customers, state.subscriptions).get(ready.data.customerId);
    assert.match(code, /^[CS]\d{3}$/);
    assert.ok(ntf.body.startsWith(`${code} for Aarav Sharma is ready`), ntf.body);
    assert.equal(ntf.tone, 'purple');
    assert.equal(ntf.link, '/orders');
    assert.equal(ntf.read, false);

    const pointsBefore = state.customers.find((c) => c.id === 'cus_1').points;
    const delivered = await api.post(`/api/orders/${id}/status`, { status: 'delivered' }, token);
    assert.equal(delivered.data.status, 'delivered');
    assert.equal(delivered.data.pointsAwarded, true);
    // floor(495 / 100) * 1 = 4 points
    state = await getState(api, token);
    assert.equal(state.customers.find((c) => c.id === 'cus_1').points, pointsBefore + 4);

    const completed = await api.post(`/api/orders/${id}/status`, { status: 'completed', note: 'Handed over' }, token);
    assert.equal(completed.data.status, 'completed');
    assert.equal(completed.data.history.at(-1).note, 'Handed over');
    state = await getState(api, token);
    assert.equal(state.customers.find((c) => c.id === 'cus_1').points, pointsBefore + 4);
    assert.equal(completed.data.history.filter((h) => h.status === 'delivered').length, 1);
  });

  test('rack can be set when the order is created', async () => {
    const created = await api.post('/api/orders', basicDraft({ rack: 'a-12' }), token);
    assert.equal(created.status, 201);
    assert.equal(created.data.rack, 'A-12');
  });

  test('delivered/completed clears rack and marks delivery done', async () => {
    const created = await api.post('/api/orders', basicDraft({
      delivery: { date: '2026-12-20', slot: '10:00 – 12:00', address: '42, 5th Cross', riderId: 'stf_rdr1', done: false },
    }), token);
    const id = created.data.id;

    const rack = await api.patch(`/api/orders/${id}`, { rack: 'b-07' }, token);
    assert.equal(rack.status, 200);
    assert.equal(rack.data.rack, 'B-07');
    assert.equal(rack.data.history.length, 1); // PATCH never adds history entries

    await api.post(`/api/orders/${id}/status`, { status: 'ready' }, token);
    await api.post('/api/rider/accept', { deliveries: [id] }, await riderToken(api, token));
    const out = await api.post(`/api/orders/${id}/status`, { status: 'out_for_delivery' }, token);
    assert.equal(out.status, 200);
    const delivered = await api.post(`/api/orders/${id}/status`, { status: 'delivered' }, token);
    assert.equal(delivered.data.delivery.done, true);
    assert.equal(delivered.data.rack, '');
  });

  test('self pick requires full payment and cannot go out for delivery', async () => {
    const leg = { date: '2026-12-20', slot: '10:00 – 12:00', address: '42, 5th Cross', riderId: '', selfPick: true, done: false };
    // Unpaid or partly paid self pick orders are rejected on the server too.
    const unpaid = await api.post('/api/orders', basicDraft({ delivery: leg }), token);
    assert.equal(unpaid.status, 400);
    assert.match(unpaid.data.message, /paid in full/);
    const partial = await api.post('/api/orders', basicDraft({ delivery: leg, payment: { amount: 100, method: 'cash' } }), token);
    assert.equal(partial.status, 400);

    // Self pick with full payment (535) succeeds; rider id is cleared while self pick is active.
    const paid = await api.post('/api/orders', basicDraft({
      delivery: { ...leg, riderId: 'stf_rdr1' },
      payment: { amount: 99999, method: 'cash' },
    }), token);
    assert.equal(paid.status, 201, JSON.stringify(paid.data));
    assert.equal(paid.data.total, 535);
    assert.equal(paid.data.paid, 535);
    assert.equal(paid.data.delivery.selfPick, true);
    assert.equal(paid.data.delivery.riderId, '');

    const ofd = await api.post(`/api/orders/${paid.data.id}/status`, { status: 'out_for_delivery' }, token);
    assert.equal(ofd.status, 400);
    const delivered = await api.post(`/api/orders/${paid.data.id}/status`, { status: 'delivered' }, token);
    assert.equal(delivered.status, 200);
    assert.equal(delivered.data.delivery.done, true);
    const completed = await api.post(`/api/orders/${paid.data.id}/status`, { status: 'completed' }, token);
    assert.equal(completed.status, 200);

    // Legs created without the flag default to home delivery (self pick off).
    const legacy = await api.post('/api/orders', basicDraft({
      delivery: { date: '2026-12-20', slot: '10:00 – 12:00', address: '42, 5th Cross', riderId: '', done: false },
    }), token);
    assert.equal(legacy.status, 201);
    assert.equal(legacy.data.delivery.selfPick, false);

    // Switching an unpaid delivery order to self pick is rejected until it is paid.
    const unpaidSwitch = await api.patch(`/api/orders/${legacy.data.id}`, {
      delivery: { ...legacy.data.delivery, selfPick: true },
    }, token);
    assert.equal(unpaidSwitch.status, 400);
    assert.match(unpaidSwitch.data.message, /paid in full/);

    await api.post('/api/payments', { orderId: legacy.data.id, customerId: 'cus_1', amount: 535, method: 'cash' }, token);
    const switchToSelfPick = await api.patch(`/api/orders/${legacy.data.id}`, {
      delivery: { ...legacy.data.delivery, selfPick: true, riderId: 'stf_rdr1' },
    }, token);
    assert.equal(switchToSelfPick.status, 200);
    assert.equal(switchToSelfPick.data.delivery.selfPick, true);
    assert.equal(switchToSelfPick.data.delivery.riderId, '');

    // Assigning a rider switches the leg back to home delivery.
    const rider = await api.patch(`/api/orders/${legacy.data.id}`, {
      delivery: { ...switchToSelfPick.data.delivery, riderId: 'stf_rdr1', selfPick: false },
    }, token);
    assert.equal(rider.status, 200);
    assert.equal(rider.data.delivery.riderId, 'stf_rdr1');
    assert.equal(rider.data.delivery.selfPick, false);
  });

  test('home delivery can be added to a walk-in order later and recalculates the bill', async () => {
    const walkIn = await api.post('/api/orders', basicDraft(), token);
    assert.equal(walkIn.status, 201);
    assert.equal(walkIn.data.delivery, null);
    const baseTotal = walkIn.data.total; // 495, no delivery charge
    assert.equal(baseTotal, 495);

    const added = await api.patch(`/api/orders/${walkIn.data.id}`, {
      delivery: { date: '2026-12-20', slot: '08:00 – 10:00', address: 'Koteshwor', riderId: 'stf_rdr1', done: false },
    }, token);
    assert.equal(added.status, 200);
    assert.equal(added.data.delivery.address, 'Koteshwor');
    assert.equal(added.data.delivery.riderId, 'stf_rdr1');
    assert.equal(added.data.delivery.selfPick, false);
    // subtotal 495 + delivery 40 = 535; total 535
    assert.equal(added.data.totals.delivery, 40);
    assert.equal(added.data.total, 535);
  });

  test('rider delivery allows cash on delivery and requires a rider for dispatch', async () => {
    const created = await api.post('/api/orders', basicDraft({
      delivery: { date: '2026-12-20', slot: '10:00 – 12:00', address: '42, 5th Cross', riderId: '', done: false },
    }), token);
    assert.equal(created.status, 201);
    const id = created.data.id;
    const total = created.data.total;

    assert.equal((await api.post(`/api/orders/${id}/status`, { status: 'out_for_delivery' }, token)).status, 400);
    assert.equal((await api.post(`/api/orders/${id}/status`, { status: 'delivered' }, token)).status, 400);

    // No payment is needed at rider assignment.
    const assigned = await api.patch(`/api/orders/${id}`, {
      delivery: { ...created.data.delivery, riderId: 'stf_rdr1' },
    }, token);
    assert.equal(assigned.status, 200);
    assert.equal(assigned.data.paid, 0);
    assert.equal((await api.post(`/api/orders/${id}/status`, { status: 'out_for_delivery' }, token)).status, 409, 'the rider has to accept first');
    await api.post('/api/rider/accept', { deliveries: [id] }, await riderToken(api, token));

    const out = await api.post(`/api/orders/${id}/status`, { status: 'out_for_delivery' }, token);
    assert.equal(out.status, 200);
    const delivered = await api.post(`/api/orders/${id}/status`, { status: 'delivered' }, token);
    assert.equal(delivered.status, 200);
    assert.equal(delivered.data.paid, 0);

    // COD can be collected after delivery.
    const cod = await api.post('/api/payments', { orderId: id, customerId: 'cus_1', amount: total, method: 'cash', note: 'Cash on Delivery' }, token);
    assert.equal(cod.status, 201);
    const state = await getState(api, token);
    assert.equal(state.orders.find((o) => o.id === id).paid, total);
  });

  test('scheduled pickup is notified and marked done when received', async () => {
    const created = await api.post('/api/orders', {
      customerId: 'cus_3',
      status: 'scheduled',
      items: [],
      dueAt: dueAt(),
      pickup: { date: '2026-12-18', slot: '10:00 – 12:00', address: '12 Main', riderId: 'stf_rdr1', done: false },
      delivery: { date: '2026-12-20', slot: '10:00 – 12:00', address: '12 Main', riderId: '', done: false },
    }, token);
    assert.equal(created.status, 201);
    assert.equal(created.data.status, 'scheduled');
    assert.equal(created.data.history[0].note, 'Pickup booked');

    let state = await getState(api, token);
    assert.equal(state.notifications[0].title, 'Pickup booked');
    assert.match(state.notifications[0].body, /10:00 AM – 12:00 PM on 2026-12-18/);
    assert.equal(state.notifications[0].link, '/orders');

    const received = await api.post(`/api/orders/${created.data.id}/status`, { status: 'received', note: 'Garments counted at counter' }, token);
    assert.equal(received.data.pickup.done, true);
    assert.equal(received.data.history.at(-1).note, 'Garments counted at counter');
  });

  test('PUT edit recalculates totals, adds a history entry and ignores protected fields', async () => {
    const created = await api.post('/api/orders', basicDraft(), token);
    const id = created.data.id;

    const edited = await api.put(`/api/orders/${id}`, {
      items: [{ id: 'ln_x', serviceId: 'svc_wf', garmentId: null, name: 'Wash & Fold', qty: 5, weight: 5, unitPrice: 80, addonIds: [] }],
      couponCode: 'WELCOME20',
    }, token);
    assert.equal(edited.status, 200);
    // subtotal 400; coupon 20% = 80; amount 320; total 320
    assert.equal(edited.data.total, 320);
    assert.equal(edited.data.history.at(-1).note, 'Order details edited');
    assert.equal(edited.data.history.at(-1).by, 'stf_owner');

    const forged = await api.put(`/api/orders/${id}`, { notes: 'Updated note', paid: 1, total: 1, status: 'completed' }, token);
    assert.equal(forged.status, 200);
    assert.equal(forged.data.paid, 0);
    assert.equal(forged.data.total, 320);
    assert.equal(forged.data.status, 'received');
    assert.equal(forged.data.notes, 'Updated note');

    const nothing = await api.put(`/api/orders/${id}`, { paid: 1, status: 'cancelled' }, token);
    assert.equal(nothing.status, 400);
  });

  test('a by-weight line keeps its named clothes, which set the pieces but not the price', async () => {
    const line = { id: 'ln_k', serviceId: 'svc_wf', garmentId: null, name: 'Wash & Fold (per kg)', qty: 99, weight: 5, unitPrice: 80, addonIds: [] };
    const clothes = [{ name: 'T-shirt', qty: 3 }, { name: 'Pant', qty: 2 }];
    const created = await api.post('/api/orders', basicDraft({ items: [{ ...line, clothes }] }), token);
    assert.equal(created.status, 201);
    assert.deepEqual(created.data.items[0].clothes, clothes);
    assert.equal(created.data.totals.pieces, 5);
    assert.equal(created.data.total, 400);

    const edited = await api.put(`/api/orders/${created.data.id}`, { items: [{ ...line, clothes: [{ name: 'Frock', qty: 4 }] }] }, token);
    assert.equal(edited.data.totals.pieces, 4);
    assert.equal(edited.data.total, 400);

    const bad = await api.put(`/api/orders/${created.data.id}`, { items: [{ ...line, clothes: [{ name: '', qty: 1 }] }] }, token);
    assert.equal(bad.status, 400);
  });

  test('cancel sets reason, clears rack and refuses completed orders', async () => {
    const created = await api.post('/api/orders', basicDraft(), token);
    const id = created.data.id;
    await api.patch(`/api/orders/${id}`, { rack: 'C-03' }, token);

    const cancelled = await api.post(`/api/orders/${id}/cancel`, { reason: 'Customer changed plans' }, token);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.data.status, 'cancelled');
    assert.equal(cancelled.data.cancelReason, 'Customer changed plans');
    assert.equal(cancelled.data.rack, '');
    assert.equal(cancelled.data.history.at(-1).status, 'cancelled');
    assert.equal(cancelled.data.history.at(-1).note, 'Customer changed plans');

    const done = await api.post('/api/orders', basicDraft(), token);
    await api.post(`/api/orders/${done.data.id}/status`, { status: 'delivered' }, token);
    await api.post(`/api/orders/${done.data.id}/status`, { status: 'completed' }, token);
    const refused = await api.post(`/api/orders/${done.data.id}/cancel`, { reason: 'Too late' }, token);
    assert.equal(refused.status, 409);
  });

  test('bulk wash completed keeps orders open and records history', async () => {
    const a = await api.post('/api/orders', basicDraft(), token);
    const b = await api.post('/api/orders', basicDraft(), token);
    const bulk = await api.post('/api/orders/bulk-status', {
      ids: [a.data.id, b.data.id],
      status: 'wash_completed',
      note: 'Wash completed',
    }, token);
    assert.equal(bulk.status, 200);
    assert.equal(bulk.data.updated, 2);

    const state = await getState(api, token);
    for (const id of [a.data.id, b.data.id]) {
      const order = state.orders.find((o) => o.id === id);
      assert.equal(order.status, 'wash_completed');
      assert.equal(order.history.at(-1).status, 'wash_completed');
      assert.equal(order.history.at(-1).note, 'Wash completed');
      assert.equal(order.pointsAwarded, undefined);
      assert.equal(order.delivery, null);
    }
  });

  test('bulk status and bulk cancel respect eligible orders', async () => {
    const pointsBefore = (await getState(api, token)).customers.find((x) => x.id === 'cus_1').points;
    const a = await api.post('/api/orders', basicDraft(), token);
    const b = await api.post('/api/orders', basicDraft(), token);
    const c = await api.post('/api/orders', basicDraft(), token);

    const bulk = await api.post('/api/orders/bulk-status', { ids: [a.data.id, b.data.id], status: 'completed', note: 'Marked as completed' }, token);
    assert.equal(bulk.status, 200);
    assert.equal(bulk.data.updated, 2);

    let state = await getState(api, token);
    for (const id of [a.data.id, b.data.id]) {
      const order = state.orders.find((o) => o.id === id);
      assert.equal(order.status, 'completed');
      assert.equal(order.history.at(-1).note, 'Marked as completed');
      assert.equal(order.pointsAwarded, true);
    }
    assert.equal(state.customers.find((x) => x.id === 'cus_1').points, pointsBefore + Math.floor(a.data.total / 100) * 2);

    const bulkCancel = await api.post('/api/orders/bulk-cancel', { ids: [a.data.id, b.data.id, c.data.id], reason: 'Duplicate bookings' }, token);
    assert.equal(bulkCancel.status, 200);
    assert.equal(bulkCancel.data.cancelled, 1);

    state = await getState(api, token);
    assert.equal(state.orders.find((o) => o.id === c.data.id).status, 'cancelled');
    assert.equal(state.orders.find((o) => o.id === c.data.id).cancelReason, 'Duplicate bookings');
    assert.equal(state.orders.find((o) => o.id === a.data.id).status, 'completed');
    assert.equal(state.orders.find((o) => o.id === b.data.id).status, 'completed');
  });

  test('delete order also removes its payments', async () => {
    const created = await api.post('/api/orders', basicDraft({ payment: { amount: 100, method: 'cash' } }), token);
    assert.equal(created.status, 201);
    const del = await api.del(`/api/orders/${created.data.id}`, token);
    assert.equal(del.status, 200);
    assert.deepEqual(del.data, { deleted: created.data.id });
    const state = await getState(api, token);
    assert.equal(state.orders.some((o) => o.id === created.data.id), false);
    assert.equal(state.payments.some((p) => p.orderId === created.data.id), false);
  });

  test('client generated order id is accepted and clashes are rejected', async () => {
    const first = await api.post('/api/orders', basicDraft({ id: 'ord_client_1' }), token);
    assert.equal(first.status, 201);
    assert.equal(first.data.id, 'ord_client_1');
    const clash = await api.post('/api/orders', basicDraft({ id: 'ord_client_1' }), token);
    assert.equal(clash.status, 409);
  });

  test('validation errors are clear', async () => {
    assert.equal((await api.post('/api/orders', basicDraft({ customerId: undefined }), token)).status, 400);
    const missing = await api.post('/api/orders', basicDraft({ customerId: 'cus_missing' }), token);
    assert.equal(missing.status, 400);
    assert.equal(missing.data.message, 'Choose a customer first.');
    const negative = await api.post('/api/orders', basicDraft({
      items: [{ serviceId: 'svc_wf', qty: 1, weight: -2, unitPrice: 80 }],
    }), token);
    assert.equal(negative.status, 400);
    assert.equal((await api.post('/api/orders', basicDraft({ status: 'completed' }), token)).status, 400);
    assert.equal((await api.post('/api/orders', basicDraft({ dueAt: 'not-a-date' }), token)).status, 400);
    assert.equal((await api.post('/api/orders/ord_missing/status', { status: 'washing' }, token)).status, 404);
    assert.equal((await api.patch('/api/orders/ord_missing', { notes: 'x' }, token)).status, 404);
    assert.equal((await api.put('/api/orders/ord_missing', { notes: 'x' }, token)).status, 404);
    assert.equal((await api.del('/api/orders/ord_missing', token)).status, 404);
    assert.equal((await api.post('/api/orders/bulk-status', { ids: [], status: 'washing' }, token)).status, 400);
    assert.equal((await api.post('/api/orders/bulk-cancel', { ids: [], reason: 'x' }, token)).status, 400);
  });
});
