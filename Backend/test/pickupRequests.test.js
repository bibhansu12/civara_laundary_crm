import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { getState, startTestServer } from './helpers.js';

let ctx;
let api;
let owner;

before(async () => {
  ctx = await startTestServer({ WEBSITE_MAX_REQUESTS: '1000' });
  api = ctx.api;
});

after(async () => {
  await ctx.close();
});

beforeEach(async () => {
  await api.post('/api/admin/reset-demo', {});
  owner = await api.login();
});

const form = (extra = {}) => ({
  name: 'Sita Shrestha', phone: '+977 980-1234567', address: 'Bafal Chowk, Kalanki', kg: '8', notes: 'after 4 PM', ...extra,
});

describe('website pickup requests', () => {
  test('the public form saves a request without sign-in and tells the shop', async () => {
    const r = await api.post('/api/public/pickup-requests', form());
    assert.equal(r.status, 201);
    assert.ok(r.data.id);

    const state = await getState(api, owner);
    const saved = state.pickupRequests.find((x) => x.id === r.data.id);
    assert.equal(saved.phone, '9801234567');
    assert.equal(saved.kg, 8);
    assert.equal(saved.status, 'new');
    assert.equal(saved.source, 'website');
    assert.ok(state.notifications.some((n) => n.title === 'Website pickup request' && n.link === '/calls'));
  });

  test('phone, name and area are required; the hidden field drops bots', async () => {
    assert.equal((await api.post('/api/public/pickup-requests', form({ phone: '12345' }))).status, 400);
    assert.equal((await api.post('/api/public/pickup-requests', form({ name: '' }))).status, 400);
    assert.equal((await api.post('/api/public/pickup-requests', form({ address: ' ' }))).status, 400);
    const bot = await api.post('/api/public/pickup-requests', form({ company: 'spam inc' }));
    assert.equal(bot.status, 201);
    const state = await getState(api, owner);
    assert.equal(state.pickupRequests.length, 0);
  });

  test('the shop marks a request assigned or closed, but cannot rewrite it', async () => {
    const { data } = await api.post('/api/public/pickup-requests', form());
    const done = await api.patch(`/api/pickupRequests/${data.id}`, { status: 'assigned', orderId: 'ord_1', name: 'Changed' }, owner);
    assert.equal(done.status, 200);
    assert.equal(done.data.status, 'assigned');
    assert.equal(done.data.orderId, 'ord_1');
    assert.equal(done.data.name, 'Sita Shrestha');
    assert.ok(done.data.handledAt);

    const reopened = await api.patch(`/api/pickupRequests/${data.id}`, { status: 'new' }, owner);
    assert.equal(reopened.data.handledAt, null);
    assert.equal((await api.patch(`/api/pickupRequests/${data.id}`, { status: 'odd' }, owner)).status, 400);
    assert.equal((await api.patch(`/api/pickupRequests/${data.id}`, { status: 'closed' })).status, 401);
  });
});
