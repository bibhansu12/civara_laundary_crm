import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderCode } from '../src/utils/customerIds.js';

const customers = [
  { id: 'b', createdAt: '2026-01-02T00:00:00Z' },
  { id: 'a', createdAt: '2026-01-01T00:00:00Z' },
  { id: 'c', createdAt: '2026-01-03T00:00:00Z' },
];

test('orders of one customer share the ID, which becomes an S number with the first plan', () => {
  const d = { customers, subscriptions: [] };
  assert.equal(orderCode(d, { customerId: 'b', number: 'CIV-1' }), 'C002');
  assert.equal(orderCode(d, { customerId: 'b', number: 'CIV-2' }), 'C002');
  d.subscriptions = [{ customerId: 'b', startDate: '2026-02-01' }];
  assert.deepEqual(['a', 'b', 'c'].map((customerId) => orderCode(d, { customerId })), ['C001', 'S001', 'C003']);
  assert.equal(orderCode(d, { customerId: 'gone', number: 'CIV-3' }), 'CIV-3');
});
