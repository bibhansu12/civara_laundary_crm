import { ApiError } from '../utils/errors.js';
import { ORDER_STATUS_KEYS, PAYMENT_METHOD_KEYS, nowIso, round2, str, uid } from '../utils/util.js';
import {
  booleanField, clientIdField, dateKeyField, dateTimeField, enumField, has, isPlainObject, optionalNumber, optionalString,
  piecesField, pickupKgField, requireNumber, requireObject, requireString,
} from './common.js';

const readCharge = (value, label) => (value === undefined || value === null || value === '' ? null : requireNumber(value, label, { min: 0, max: 100_000 }));

/** Fields a client may change on an order. Whitelisted so totals/history cannot be forged. */
function validateLeg(raw, label) {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (!isPlainObject(raw)) throw ApiError.badRequest(`${label} must be an object or null.`);
  const date = dateKeyField(raw.date, `${label} date`, { fallback: '' });
  const slot = optionalString(raw.slot, `${label} slot`, { max: 60 });
  const address = optionalString(raw.address, `${label} address`, { max: 300 });
  const riderId = optionalString(raw.riderId, `${label} rider`, { max: 64 });
  const leg = { date, slot, address, riderId, done: booleanField(raw.done, `${label} done`, false), charge: readCharge(raw.charge, `${label} charge`) };
  if (label === 'Pickup') {
    leg.pieces = piecesField(raw.pieces);
    leg.kg = pickupKgField(raw.kg);
  }
  if (label === 'Delivery') leg.selfPick = booleanField(raw.selfPick, `${label} self pick`, false);
  return leg;
}

/** Clothes named inside a by-weight wash: [{ name, qty }]. They have no price. */
function readLineClothes(raw, n) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw ApiError.badRequest(`Item ${n} clothes must be a list.`);
  if (raw.length > 50) throw ApiError.badRequest(`Item ${n} has too many kinds of clothes.`);
  return raw.map((c) => {
    if (!isPlainObject(c)) throw ApiError.badRequest(`Item ${n} clothes are invalid.`);
    return {
      name: requireString(c.name, `Item ${n} clothes name`, { max: 60 }),
      qty: requireNumber(c.qty, `Item ${n} number of clothes`, { min: 1, max: 10_000, integer: true }),
    };
  });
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
    const clothes = weight > 0 ? readLineClothes(line.clothes, n) : [];
    // Clothes priced by piece may be weighed too. It is only a record and never changes the bill, unlike weight.
    const kg = weight > 0 ? 0 : round2(optionalNumber(line.kg, `Item ${n} kg`, { min: 0, max: 10_000, fallback: 0 }));
    return {
      id: clientIdField(line.id) ?? uid('ln'),
      serviceId,
      garmentId,
      name: str(line.name).slice(0, 120),
      // Named clothes decide the piece count, so the two cannot disagree.
      qty: clothes.length ? clothes.reduce((sum, c) => sum + c.qty, 0) : round2(qty),
      weight: round2(weight),
      ...(kg > 0 ? { kg } : {}),
      unitPrice: round2(unitPrice),
      addonIds,
      ...(clothes.length ? { clothes } : {}),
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

const readExtraCharge = (value) => Math.round(optionalNumber(value, 'Extra service charge', { min: 0, max: 1_000_000, fallback: 0 }));
const readExtraChargeNote = (value) => optionalString(value, 'Extra service charge reason', { max: 80 });

/** Plan the order is charged to; empty means a normal walk-in bill. */
const readSubscriptionId = (value) => optionalString(value, 'Subscription', { max: 64 }) || null;

/** Body for POST /api/orders (createOrder draft). */
export function validateOrderCreate(body) {
  const b = requireObject(body);
  const id = clientIdField(b.id);
  const customerId = requireString(b.customerId, 'Customer', { max: 64 });
  const items = b.items === undefined ? [] : validateOrderItems(b.items);
  const express = booleanField(b.express, 'Express', false);
  const dueAt = dateTimeField(b.dueAt, 'Due date', { required: true });
  const status = enumField(b.status ?? 'received', 'order status', ['scheduled', 'received', 'at_warehouse']);
  const discountType = enumField(b.discountType ?? 'percent', 'discount type', ['percent', 'flat']);
  const discountValue = optionalNumber(b.discountValue, 'Discount value', { min: 0, max: 1_000_000, fallback: 0 });
  const couponCode = optionalString(b.couponCode, 'Coupon code', { max: 40 }).toUpperCase();
  const deliveryChargeOverride = readDeliveryChargeOverride(b.deliveryChargeOverride);
  const extraCharge = readExtraCharge(b.extraCharge);
  const extraChargeNote = readExtraChargeNote(b.extraChargeNote);
  const pickup = validateLeg(b.pickup, 'Pickup') ?? null;
  const delivery = validateLeg(b.delivery, 'Delivery') ?? null;
  const notes = optionalString(b.notes, 'Notes', { max: 1000 });
  const rack = optionalString(b.rack, 'Rack', { max: 20 }).toUpperCase();

  const subscriptionId = readSubscriptionId(b.subscriptionId);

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
    deliveryChargeOverride, extraCharge, extraChargeNote, pickup, delivery, rack, notes, payment, subscriptionId,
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
  if (has(b, 'extraCharge')) out.extraCharge = readExtraCharge(b.extraCharge);
  if (has(b, 'extraChargeNote')) out.extraChargeNote = readExtraChargeNote(b.extraChargeNote);
  if (has(b, 'pickup')) out.pickup = validateLeg(b.pickup, 'Pickup') ?? null;
  if (has(b, 'delivery')) out.delivery = validateLeg(b.delivery, 'Delivery') ?? null;
  if (has(b, 'subscriptionId')) out.subscriptionId = readSubscriptionId(b.subscriptionId);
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

/** Delivery address per order: { orderId: address }. Orders not named keep their own; an empty address is ignored. */
function readAddresses(raw, ids) {
  if (raw === undefined || raw === null) return {};
  if (!isPlainObject(raw)) throw ApiError.badRequest('Addresses must be an object.');
  return Object.fromEntries(ids.filter((id) => Object.hasOwn(raw, id))
    .map((id) => [id, optionalString(raw[id], 'Delivery address', { max: 300 })]).filter(([, address]) => address));
}

export function validateBulkAssign(body) {
  const b = requireObject(body);
  const ids = readIds(b.ids);
  return {
    ids,
    addresses: readAddresses(b.addresses, ids), // used for deliveries only
    leg: enumField(b.leg, 'run', ['pickup', 'delivery']),
    // The day and time slot of the run; each order keeps its own when no date is given.
    date: dateKeyField(b.date, 'Date'),
    slot: b.date ? optionalString(b.slot, 'Time', { max: 60 }) : '',
    riderId: requireString(b.riderId, 'Rider', { max: 64 }),
  };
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
