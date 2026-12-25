import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { TEMPLATE_KEYS, normalizeSettings } from '../src/models/settingsModel.js';
import { latestSubscription, renewalReason, renewalsDue } from '../../frontend/src/utils/subscriptions.js';

const today = '2026-12-20';
const sub = (patch = {}) => ({
  id: 'sub_1', customerId: 'cus_1', planName: 'Basic Plan', kgLimit: 20, pickupLimit: 2,
  startDate: '2026-12-10', endDate: '2027-01-09', status: 'active', ...patch,
});
const used = (kg, subscriptionId = 'sub_1') => ({ id: 'o', subscriptionId, status: 'received', totals: { planWeight: kg, planPickup: false } });
const reason = (s, orders = [], all = [s]) => renewalReason(s, all, orders, today);

describe('plan renewals', () => {
  test('a healthy plan needs nothing; low, empty, ending and ended plans do', () => {
    assert.equal(reason(sub(), [used(10)]), null);
    assert.equal(reason(sub(), [used(17)]), 'Only 3 kg left');
    assert.equal(reason(sub(), [used(20)]), 'All kg used');
    assert.equal(reason(sub({ startDate: '2026-11-24', endDate: '2026-12-23' })), '3 days left');
    assert.equal(reason(sub({ startDate: '2026-11-20', endDate: '2026-12-19' })), 'Ended 1 day ago');
  });

  test('long lapsed, cancelled and already renewed plans are left out', () => {
    assert.equal(reason(sub({ startDate: '2026-09-01', endDate: '2026-09-30' })), null);
    assert.equal(reason(sub({ status: 'cancelled' }), [used(20)]), null);
    const old = sub({ startDate: '2026-11-20', endDate: '2026-12-19' });
    const next = sub({ id: 'sub_2', startDate: '2026-12-20', endDate: '2027-01-19' });
    assert.equal(reason(old, [], [old, next]), null);
    assert.deepEqual(renewalsDue([old, next], [], today), []);
  });

  test('the latest plan is the running one, else the last that ended', () => {
    const old = sub({ id: 'a', startDate: '2026-10-01', endDate: '2026-10-31' });
    const newer = sub({ id: 'b', startDate: '2026-11-01', endDate: '2026-11-30' });
    assert.equal(latestSubscription([old, newer], 'cus_1', today).id, 'b');
    assert.equal(latestSubscription([old, newer, sub()], 'cus_1', today).id, 'sub_1');
    assert.equal(latestSubscription([old], 'cus_2', today), null);
  });

  test('saved settings without plan messages get the defaults', () => {
    const { templates } = normalizeSettings({ templates: { ready: 'Custom' } });
    assert.equal(templates.ready, 'Custom');
    TEMPLATE_KEYS.forEach((k) => assert.ok(templates[k], k));
  });

  test('saved settings lose tax, the demo GST number and the UPI wording', () => {
    const s = normalizeSettings({
      shop: { gstin: '29ABCDE1234F1Z5' },
      billing: { taxEnabled: true, taxRate: 18, taxLabel: 'GST', deliveryCharge: 40 },
      templates: { reminder: 'Hi {name}. You can pay by UPI or cash.' },
    });
    assert.equal(s.shop.gstin, '');
    assert.equal(s.billing.deliveryCharge, 40);
    for (const key of ['taxEnabled', 'taxRate', 'taxLabel']) assert.equal(key in s.billing, false, key);
    assert.equal(s.templates.reminder, 'Hi {name}. You can pay by cash or bank transfer.');
    assert.equal(normalizeSettings({ shop: { gstin: '301234567' } }).shop.gstin, '301234567');
  });
});
