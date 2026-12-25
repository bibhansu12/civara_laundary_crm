import { nowIso } from '../utils/util.js';

export const STATUS = {
  SCHEDULED: 'scheduled',
  RECEIVED: 'received',
  AT_WAREHOUSE: 'at_warehouse',
  WASHING: 'washing',
  WASH_COMPLETED: 'wash_completed',
  CANCELLED: 'cancelled',
  READY: 'ready',
  AT_STORE: 'at_store',
  DELIVERED: 'delivered',
  COMPLETED: 'completed',
  OUT_FOR_DELIVERY: 'out_for_delivery',
};

export const EDITABLE_ORDER_FIELDS = [
  'customerId', 'items', 'express', 'dueAt', 'discountType', 'discountValue', 'couponCode',
  'deliveryChargeOverride', 'extraCharge', 'extraChargeNote', 'pickup', 'delivery', 'rack', 'notes', 'subscriptionId',
];

/** Fields that change the bill, so totals must be recalculated when they change. */
export const PRICING_ORDER_FIELDS = [
  'customerId', 'items', 'express', 'discountType', 'discountValue', 'couponCode',
  'deliveryChargeOverride', 'extraCharge', 'pickup', 'delivery', 'subscriptionId',
];

/** Order shell before totals are calculated by orderService.recalc(). */
export function buildOrderRecord({ id, number, draft, actorId, at = nowIso(), status }) {
  return {
    id,
    number,
    customerId: draft.customerId,
    subscriptionId: draft.subscriptionId ?? null,
    createdAt: at,
    dueAt: draft.dueAt,
    status,
    express: Boolean(draft.express),
    items: draft.items ?? [],
    totals: null,
    total: 0,
    paid: 0,
    discountType: draft.discountType ?? 'percent',
    discountValue: Number(draft.discountValue || 0),
    couponCode: draft.couponCode ?? '',
    deliveryChargeOverride: draft.deliveryChargeOverride ?? null,
    extraCharge: Number(draft.extraCharge || 0),
    extraChargeNote: draft.extraChargeNote ?? '',
    pickup: draft.pickup ?? null,
    delivery: draft.delivery ?? null,
    rack: draft.rack ?? '',
    notes: draft.notes ?? '',
    history: [{ at, status, by: actorId, note: status === STATUS.SCHEDULED ? 'Pickup booked' : 'Order created at counter' }],
    createdBy: actorId,
    cancelReason: '',
  };
}
