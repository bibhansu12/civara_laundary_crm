// One meaning for each money word, used by every page:
//   total = the bills (orders and monthly plans, cancelled ones left out)
//   paid + due = total
//   collected = new money the shop has in hand, cancelled orders and plans left out
import { shopReceivedAt } from './constants';
import { balanceDue } from './pricing';
import { subscriptionMoney } from './subscriptions';

const NO_MONEY = { total: 0, paid: 0, due: 0 };

/** Bills of each customer: Map of customerId to { total, paid, due }. Cancelled orders and plans are left out. */
export function customerMoney(orders, subscriptions, payments) {
  const byId = new Map();
  const addBill = (id, total, due) => {
    const m = byId.get(id) ?? { ...NO_MONEY };
    byId.set(id, { total: m.total + total, paid: m.paid + total - due, due: m.due + due });
  };
  orders.forEach((o) => { if (o.status !== 'cancelled') addBill(o.customerId, Number(o.total || 0), balanceDue(o)); });
  subscriptions.forEach((s) => { if (s.status !== 'cancelled') addBill(s.customerId, Number(s.price || 0), subscriptionMoney(s, payments).due); });
  return byId;
}

export const moneyOf = (byId, customerId) => byId.get(customerId) ?? NO_MONEY;

/** Checks whether a payment was for an order or plan that is cancelled now. Such money is not counted anywhere. */
export function cancelledCheck({ orders, subscriptions }) {
  const cancelled = new Set([...orders, ...subscriptions].filter((x) => x.status === 'cancelled').map((x) => x.id));
  return (p) => cancelled.has(p.orderId) || cancelled.has(p.subscriptionId);
}

/** Money customers paid. Paying from the wallet is left out: the shop got that money at the top-up. */
export function newMoney(db) {
  const isCancelled = cancelledCheck(db);
  return db.payments.filter((p) => p.kind !== 'refund' && p.method !== 'wallet' && !isCancelled(p));
}

/** "Collected": new money the shop has in hand. Rider cash counts only after its handover, on that day (shopReceivedAt). */
export const collectedMoney = (db) => newMoney(db).filter((p) => shopReceivedAt(p));
