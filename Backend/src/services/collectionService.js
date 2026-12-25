import { ApiError } from '../utils/errors.js';
import { nowIso, uid } from '../utils/util.js';
import { clientIdField, requireObject } from '../validators/common.js';
import {
  validateAddonRecord, validateAddonUpdate, validateCouponRecord, validateCouponUpdate, validateExpenseRecord,
  validateExpenseUpdate, validateGarmentRecord, validateGarmentUpdate, validateInventoryRecord, validateInventoryUpdate,
  validateServiceRecord, validateServiceUpdate, validateTaskRecord, validateTaskUpdate,
} from '../validators/collectionValidators.js';
import { validateCustomerCreate, validateCustomerUpdate } from '../validators/customerValidator.js';
import { validatePlanRecord, validatePlanUpdate } from '../validators/subscriptionValidator.js';
import { validatePickupRequest, validatePickupRequestUpdate } from '../validators/pickupRequestValidator.js';
import { shopToday } from '../utils/subscriptions.js';
import { notifyAssignedTask } from './notificationService.js';
import { stateRepository } from '../repositories/index.js';
import { findById, idExists, insertFront, removeById } from '../repositories/collectionRepository.js';

function assertUniquePhone(d, phone, exceptId) {
  if (!phone) return;
  const clash = d.customers.find((c) => c.phone === phone && c.id !== exceptId);
  if (clash) throw ApiError.conflict('Another customer already uses this number.');
}

function assertUniqueCoupon(d, code, exceptId) {
  const clash = d.coupons.find((c) => c.code === code && c.id !== exceptId);
  if (clash) throw ApiError.conflict('A coupon with this code already exists.');
}

/**
 * Per-collection rules. `create`/`update` validate and return the fields to store;
 * `saved` runs after the record is stored; `remove` can cascade (customers also drop their messages).
 */
const DEFS = {
  customers: {
    label: 'Customer',
    prefix: 'cus',
    create: (b, d, _actor, now) => {
      const rec = validateCustomerCreate(b);
      assertUniquePhone(d, rec.phone, null);
      return { ...rec, createdAt: now };
    },
    update: (b, existing, d) => {
      const rec = validateCustomerUpdate(b, existing);
      assertUniquePhone(d, rec.phone, existing.id);
      return rec;
    },
    remove: (d, existing) => {
      // Cancelled orders do not block the delete (the Customers list does not count them);
      // they are removed with the customer unless money was recorded on them.
      const own = d.orders.filter((o) => o.customerId === existing.id);
      if (own.some((o) => o.status !== 'cancelled')) {
        throw ApiError.conflict('Customers with orders cannot be deleted. Cancel or remove their orders first.');
      }
      const ownIds = new Set(own.map((o) => o.id));
      if (d.payments.some((p) => ownIds.has(p.orderId))) {
        throw ApiError.conflict('This customer has payments on cancelled orders, so it cannot be deleted.');
      }
      d.orders = d.orders.filter((o) => !ownIds.has(o.id));
      if (d.subscriptions.some((s) => s.customerId === existing.id && s.status === 'active' && s.endDate >= shopToday())) {
        throw ApiError.conflict('This customer has a running plan. Cancel the plan first.');
      }
      d.subscriptions = d.subscriptions.filter((s) => s.customerId !== existing.id);
      d.messages = d.messages.filter((m) => m.customerId !== existing.id);
    },
  },
  plans: {
    label: 'Plan',
    prefix: 'pln',
    create: (b) => validatePlanRecord(b),
    update: (b, existing) => validatePlanUpdate(b, existing),
  },
  services: {
    label: 'Service',
    prefix: 'svc',
    create: (b) => validateServiceRecord(b),
    update: (b, existing) => validateServiceUpdate(b, existing),
  },
  garments: {
    label: 'Garment',
    prefix: 'gar',
    create: (b) => validateGarmentRecord(b),
    update: (b, existing) => validateGarmentUpdate(b, existing),
  },
  addons: {
    label: 'Add-on',
    prefix: 'add',
    create: (b) => validateAddonRecord(b),
    update: (b, existing) => validateAddonUpdate(b, existing),
  },
  coupons: {
    label: 'Coupon',
    prefix: 'cpn',
    create: (b, d) => {
      const rec = validateCouponRecord(b);
      assertUniqueCoupon(d, rec.code, null);
      return rec;
    },
    update: (b, existing, d) => {
      const rec = validateCouponUpdate(b, existing);
      assertUniqueCoupon(d, rec.code, existing.id);
      return rec;
    },
  },
  inventory: {
    label: 'Inventory item',
    prefix: 'inv',
    create: (b) => validateInventoryRecord(b),
    update: (b, existing) => validateInventoryUpdate(b, existing),
  },
  expenses: {
    label: 'Expense',
    prefix: 'exp',
    create: (b) => validateExpenseRecord(b),
    update: (b, existing) => validateExpenseUpdate(b, existing),
  },
  tasks: {
    label: 'Task',
    prefix: 'tsk',
    create: (b, _d, actorId, now) => ({ ...validateTaskRecord(b), createdAt: now, createdBy: actorId }),
    update: (b, existing) => validateTaskUpdate(b, existing),
    saved: (d, task, actorId, previous) => notifyAssignedTask(d, task, actorId, previous),
  },
  // Pickup requests from the website (POST /api/public/pickup-requests); the shop marks them handled here.
  pickupRequests: {
    label: 'Pickup request',
    prefix: 'wpr',
    create: (b, _d, actorId, now) => ({
      ...validatePickupRequest(b), source: 'manual', status: 'new', at: now, orderId: null, handledAt: null, handledBy: null, createdBy: actorId,
    }),
    update: (b, existing, _d, actorId) => {
      const fields = validatePickupRequestUpdate(b, existing);
      if (fields.status && fields.status !== 'new' && fields.status !== existing.status) {
        fields.handledAt = nowIso();
        fields.handledBy = actorId;
      }
      return fields;
    },
  },
};

export const COLLECTIONS = Object.keys(DEFS);

export function isSupportedCollection(collection) {
  return Object.prototype.hasOwnProperty.call(DEFS, collection);
}

function defOf(collection) {
  if (!isSupportedCollection(collection)) throw ApiError.notFound('Unknown collection.');
  return DEFS[collection];
}

export function listRecords(collection) {
  defOf(collection);
  return structuredClone(stateRepository.rawState()[collection]);
}

export function createRecord(collection, body, actorId) {
  const def = defOf(collection);
  const b = requireObject(body);
  const providedId = clientIdField(b.id);
  return stateRepository.mutate((d) => {
    const now = nowIso();
    const fields = def.create(b, d, actorId, now);
    if (providedId && idExists(d, collection, providedId)) throw ApiError.conflict(`${def.label} with this id already exists.`);
    const item = { id: providedId ?? uid(def.prefix), ...fields };
    insertFront(d, collection, item);
    def.saved?.(d, item, actorId, null);
    return item;
  });
}

export function updateRecord(collection, id, body, actorId) {
  const def = defOf(collection);
  const b = requireObject(body);
  return stateRepository.mutate((d) => {
    const existing = findById(d, collection, id);
    if (!existing) throw ApiError.notFound(`${def.label} not found.`);
    const fields = def.update(b, existing, d, actorId);
    const previous = { ...existing };
    Object.assign(existing, fields);
    def.saved?.(d, existing, actorId, previous);
    return existing;
  });
}

export function deleteRecord(collection, id, actorId) {
  const def = defOf(collection);
  return stateRepository.mutate((d) => {
    const existing = findById(d, collection, id);
    if (!existing) throw ApiError.notFound(`${def.label} not found.`);
    def.remove?.(d, existing);
    removeById(d, collection, id);
    return { deleted: id };
  });
}
