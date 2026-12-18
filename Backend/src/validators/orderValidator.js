import { ApiError } from '../utils/errors.js';
import { ORDER_STATUS_KEYS, PAYMENT_METHOD_KEYS, nowIso, round2, str, uid } from '../utils/util.js';
import {
  booleanField, clientIdField, dateKeyField, dateTimeField, enumField, has, isPlainObject, optionalNumber, optionalString,
  requireNumber, requireObject, requireString,
} from './common.js';

/** Fields a client may change on an order. Whitelisted so totals/history cannot be forged. */
function validateLeg(raw, label) {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (!isPlainObject(raw)) throw ApiError.badRequest(`${label} must be an object or null.`);
  const date = dateKeyField(raw.date, `${label} date`, { fallback: '' });
  const slot = optionalString(raw.slot, `${label} slot`, { max: 60 });
  const address = optionalString(raw.address, `${label} address`, { max: 300 });
  const riderId = optionalString(raw.riderId, `${label} rider`, { max: 64 });
  const leg = { date, slot, address, riderId, done: booleanField(raw.done, `${label} done`, false) };
  if (label === 'Delivery') leg.selfPick = booleanField(raw.selfPick, `${label} self pick`, false);
  return leg;
}

export function validateOrderItems(raw) {
  if (!Array.isArray(raw)) throw ApiError.badRequest('Items must be a list.');
  if (raw.length > 200) throw ApiError.badRequest('Too many items in one order.');
  return raw.map((line, i) => {
    const n = i + 1;
    if (!isPlainObject(line)) throw ApiError.badRequest(`Item ${n} is invalid.`);
    const qty = requireNumber(line.qty ?? 0, `Item ${n} quantity`, { min: 0, max: 100_000 });
    const weight = requireNumber(line.weight ?? 0, `Item ${n} weight`, { min: 0, max: 100_000 });
    const unitPrice = requireNumber(line.unitPrice ?? 0, `Item ${n} price`, { min: 0, max: 10_000_000 });
    const serviceId = requireString(line.serviceId, `Item ${n} service`, { max: 64 });
    const garmentId = line.garmentId === undefined || line.garmentId === null || line.garmentId === '' ? null : requireString(line.garmentId, `Item ${n} garment`, { max: 64 });
    if (line.addonIds !== undefined && line.addonIds !== null && !Array.isArray(line.addonIds)) {
      throw ApiError.badRequest(`Item ${n} add-ons must be a list.`);
    }
    const addonIds = [...new Set((line.addonIds ?? []).filter((id) => typeof id === 'string' && id.length > 0))];
    return {
      id: clientIdField(line.id) ?? uid('ln'),
      serviceId,
      garmentId,
      name: str(line.name).slice(0, 120),
      qty: round2(qty),
      weight: round2(weight),
      unitPrice: round2(unitPrice),
      addonIds,
      color: optionalString(line.color, `Item ${n} colour`, { max: 40 }),
      brand: optionalString(line.brand, `Item ${n} brand`, { max: 60 }),
      notes: optionalString(line.notes, `Item ${n} notes`, { max: 300 }),
    };
  });
}

function readDeliveryChargeOverride(value) {
  if (value === undefined || value === null || value === '') return null;
  return requireNumber(value, 'Delivery charge', { min: 0, max: 100_000 });
}

/** Body for POST /api/orders (createOrder draft). */
export function validateOrderCreate(body) {
  const b = requireObject(body);
  const id = clientIdField(b.id);
  const customerId = requireString(b.customerId, 'Customer', { max: 64 });
  const items = b.items === undefined ? [] : validateOrderItems(b.items);
  const express = booleanField(b.express, 'Express', false);
  const dueAt = dateTimeField(b.dueAt, 'Due date', { required: true });
  const status = enumField(b.status ?? 'received', 'order status', ['scheduled', 'received']);
  const discountType = enumField(b.discountType ?? 'percent', 'discount type', ['percent', 'flat']);
  const discountValue = optionalNumber(b.discountValue, 'Discount value', { min: 0, max: 1_000_000, fallback: 0 });
  const couponCode = optionalString(b.couponCode, 'Coupon code', { max: 40 }).toUpperCase();
  const deliveryChargeOverride = readDeliveryChargeOverride(b.deliveryChargeOverride);
  const pickup = validateLeg(b.pickup, 'Pickup') ?? null;
  const delivery = validateLeg(b.delivery, 'Delivery') ?? null;
  const notes = optionalString(b.notes, 'Notes', { max: 1000 });

  let payment = null;
  if (isPlainObject(b.payment)) {
    const amount = Number(b.payment.amount);
    if (Number.isFinite(amount) && amount > 0) {
      payment = {
        id: clientIdField(b.payment.id),
        amount: Math.round(amount),
        method: enumField(b.payment.method ?? 'cash', 'payment method', PAYMENT_METHOD_KEYS),
      };
    }
  }
  return {
    id, customerId, items, express, dueAt, status, discountType, discountValue, couponCode,
    deliveryChargeOverride, pickup, delivery, notes, payment,
  };
}

/** Body for PATCH/PUT /api/orders/:id. Only editable fields are read. */
export function validateOrderPatch(body) {
  const b = requireObject(body);
  const out = {};
  if (has(b, 'customerId')) out.customerId = requireString(b.customerId, 'Customer', { max: 64 });
  if (has(b, 'items')) out.items = validateOrderItems(b.items);
  if (has(b, 'express')) out.express = booleanField(b.express, 'Express');
  if (has(b, 'dueAt')) out.dueAt = dateTimeField(b.dueAt, 'Due date', { required: true });
  if (has(b, 'discountType')) out.discountType = enumField(b.discountType, 'discount type', ['percent', 'flat']);
  if (has(b, 'discountValue')) out.discountValue = requireNumber(b.discountValue, 'Discount value', { min: 0, max: 1_000_000 });
  if (has(b, 'couponCode')) out.couponCode = optionalString(b.couponCode, 'Coupon code', { max: 40 }).toUpperCase();
  if (has(b, 'deliveryChargeOverride')) out.deliveryChargeOverride = readDeliveryChargeOverride(b.deliveryChargeOverride);
  if (has(b, 'pickup')) out.pickup = validateLeg(b.pickup, 'Pickup') ?? null;
  if (has(b, 'delivery')) out.delivery = validateLeg(b.delivery, 'Delivery') ?? null;
  if (has(b, 'rack')) out.rack = optionalString(b.rack, 'Rack', { max: 20 }).toUpperCase();
  if (has(b, 'notes')) out.notes = optionalString(b.notes, 'Notes', { max: 1000 });
  return out;
}

export function validateOrderEdit(body) {
  const patch = validateOrderPatch(body);
  if (!Object.keys(patch).length) throw ApiError.badRequest('Nothing to update.');
  return patch;
}

function readIds(value) {
  if (!Array.isArray(value) || value.length === 0) throw ApiError.badRequest('Choose at least one order.');
  if (value.length > 500) throw ApiError.badRequest('Too many orders selected at once.');
  return [...new Set(value.map((id) => {
    if (typeof id !== 'string' || !id) throw ApiError.badRequest('Invalid order id.');
    return id;
  }))];
}

export function validateOrderStatus(body) {
  const b = requireObject(body);
  return {
    status: enumField(b.status, 'order status', ORDER_STATUS_KEYS),
    note: optionalString(b.note, 'Note', { max: 300 }),
  };
}

export function validateBulkStatus(body) {
  const b = requireObject(body);
  const { status, note } = validateOrderStatus(b);
  return { ids: readIds(b.ids), status, note };
}

export function validateCancel(body) {
  const b = requireObject(body ?? {});
  return { reason: optionalString(b.reason, 'Reason', { max: 300 }) };
}

export function validateBulkCancel(body) {
  const b = requireObject(body);
  return { ids: readIds(b.ids), reason: optionalString(b.reason, 'Reason', { max: 300 }) };
}

export { nowIso };
