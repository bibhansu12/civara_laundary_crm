import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTestServer } from './helpers.js';

let ctx;
before(async () => { ctx = await startTestServer({ AUTH_DISABLED: 'true' }); });
after(async () => { await ctx?.close(); });

test('AUTH_DISABLED=true issues an owner session without credentials', async () => {
  const boot = await ctx.api.get('/api/auth/bootstrap');
  assert.equal(boot.data.authDisabled, true);
  const r = await ctx.api.post('/api/auth/auto-login', {});
  assert.equal(r.status, 200);
  assert.equal(r.data.user.role, 'owner');
  assert.equal(r.data.user.passwordHash, undefined);
  assert.equal((await ctx.api.get('/api/state', r.data.token)).status, 200);
});
