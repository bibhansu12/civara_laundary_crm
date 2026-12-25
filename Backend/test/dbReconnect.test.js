import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { queryDb, startTestServer } from './helpers.js';

let ctx;

before(async () => { ctx = await startTestServer({ AUTH_DISABLED: 'true' }); });
after(async () => { await ctx.close(); });

test('the API reconnects after MySQL drops its connection', async () => {
  const connections = await queryDb(
    'SELECT id FROM information_schema.processlist WHERE db = ? AND id <> CONNECTION_ID()',
    [ctx.dbName]
  );
  assert.ok(connections.length > 0);
  for (const { id } of connections) await queryDb(`KILL ${Number(id)}`);

  const signedIn = await ctx.api.post('/api/auth/auto-login', {});
  assert.equal(signedIn.status, 200);
  const state = await ctx.api.get('/api/state', signedIn.data.token);
  assert.equal(state.status, 200);
});
