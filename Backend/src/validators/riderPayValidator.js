import { ApiError } from '../utils/errors.js';
import { DEFAULT_SETTINGS } from '../models/settingsModel.js';
import { dateKeyField, enumField, optionalNumber, requireNumber, requireObject } from './common.js';

const WORKS = Object.keys(DEFAULT_SETTINGS.riderPay);
const MAX_RATE = 100_000;

function knownWorks(b) {
  const unknown = Object.keys(b).find((k) => !WORKS.includes(k));
  if (unknown) throw ApiError.badRequest(`Unknown rider work "${unknown}".`);
  return Object.entries(b);
}

export function validateRates(body) {
  return Object.fromEntries(knownWorks(requireObject(body)).map(([work, value]) => {
    const v = requireObject(value);
    return [work, {
      // Riders are paid by kg for every work.
      unit: enumField(v.unit ?? 'kg', 'unit', ['kg']),
      rate: requireNumber(v.rate, 'Rate', { min: 0, max: MAX_RATE }),
    }];
  }));
}

export function validateRiderPay(body) {
  const b = requireObject(body);
  const rates = {};
  knownWorks(requireObject(b.rates ?? {})).forEach(([work, value]) => {
    const rate = optionalNumber(value, 'Rate', { min: 0, max: MAX_RATE, fallback: null });
    if (rate !== null) rates[work] = rate; // left out = the shop's rate
  });
  return { salary: optionalNumber(b.salary, 'Monthly salary', { min: 0, max: 100_000_000, fallback: 0 }), rates };
}

export function validateRecount(body) {
  return { from: dateKeyField(requireObject(body).from, 'From', { required: true }) };
}

export function validateEarning(body) {
  const b = requireObject(body);
  return {
    qty: requireNumber(b.qty, 'Kg', { min: 0, max: 10_000 }),
    rate: requireNumber(b.rate, 'Rate', { min: 0, max: MAX_RATE }),
  };
}
