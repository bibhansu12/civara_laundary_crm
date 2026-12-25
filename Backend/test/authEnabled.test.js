import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTestServer } from './helpers.js';

let ctx;
before(async () => { ctx = await startTestServer(); });
after(async () => { await ctx?.close(); });

test('auto-login is refused while authentication is on', async () => {
  assert.equal((await ctx.api.get('/api/auth/bootstrap')).data.authDisabled, false);
  assert.equal((await ctx.api.post('/api/auth/auto-login', {})).status, 403);
});
