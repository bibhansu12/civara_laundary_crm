import { PAYMENT_METHOD_KEYS } from '../utils/util.js';
import {
  booleanField, clientIdField, dateKeyField, enumField, has, optionalString, requireNumber, requireObject, requireString,
} from './common.js';

export function validatePlanRecord(input) {
  return {
    name: requireString(input.name, 'Plan name', { max: 80 }),
    price: requireNumber(input.price, 'Monthly price', { min: 0, max: 10_000_000, integer: true }),
    kgLimit: requireNumber(input.kgLimit, 'Weight limit', { positive: true, max: 100_000 }),
    pickupLimit: requireNumber(input.pickupLimit, 'Pickups per month', { min: 0, max: 1000, integer: true }),
    featured: booleanField(input.featured, 'Most popular', false),
    active: booleanField(input.active, 'Active', true),
    description: optionalString(input.description, 'Description', { max: 300 }),
  };
}

export function validatePlanUpdate(body, existing) {
  const b = requireObject(body);
  const merged = { ...existing };
  ['name', 'price', 'kgLimit', 'pickupLimit', 'featured', 'active', 'description'].forEach((k) => {
    if (has(b, k)) merged[k] = b[k];
  });
  return validatePlanRecord(merged);
}

const readMoney = (value, label) => requireNumber(value, label, { min: 0, max: 10_000_000, integer: true });

export function validateSubscriptionPrice(body) {
  return { price: readMoney(requireObject(body).price, 'Plan price') };
}

export function validateSubscriptionCreate(body) {
  const b = requireObject(body);
  return {
    id: clientIdField(b.id),
    paymentId: clientIdField(b.paymentId),
    customerId: requireString(b.customerId, 'Customer', { max: 64 }),
    planId: requireString(b.planId, 'Plan', { max: 64 }),
    startDate: dateKeyField(b.startDate, 'Start date'),
    replaceCurrent: booleanField(b.replaceCurrent, 'Replace current plan', false),
    method: enumField(b.method, 'payment method', PAYMENT_METHOD_KEYS),
    note: optionalString(b.note, 'Note', { max: 300 }),
    price: has(b, 'price') ? readMoney(b.price, 'Plan price') : null,
    amount: has(b, 'amount') ? readMoney(b.amount, 'Money received') : null,
  };
}
