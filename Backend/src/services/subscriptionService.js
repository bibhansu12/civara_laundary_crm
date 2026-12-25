import { formatMoney, nowIso, uid } from '../utils/util.js';
import { ApiError } from '../utils/errors.js';
import { planEndDate, shiftDateKey, shopToday, subscriptionMoney, subscriptionState } from '../utils/subscriptions.js';
import { stateRepository } from '../repositories/index.js';
import { findById, idExists, insertFront } from '../repositories/collectionRepository.js';
import { applyPayment } from './paymentService.js';
import { notify } from './notificationService.js';

export function listSubscriptions() {
  return structuredClone(stateRepository.rawState().subscriptions);
}

/**
 * Sell or renew a plan. `price` is what was agreed with this customer (default: the plan's price) and
 * `amount` is the money received now (default: all of it). The rest stays due on the plan.
 */
export function createSubscription({ id, paymentId, customerId, planId, startDate, replaceCurrent, method, note, price = null, amount = null }, actorId) {
  return stateRepository.mutate((d) => {
    const customer = findById(d, 'customers', customerId);
    if (!customer) throw ApiError.badRequest('Choose a customer first.');
    const plan = findById(d, 'plans', planId);
    if (!plan || !plan.active) throw ApiError.badRequest('Choose an available plan.');
    if (id && idExists(d, 'subscriptions', id)) throw ApiError.conflict('A subscription with this id already exists.');

    const agreed = price ?? plan.price;
    const received = amount ?? agreed;
    if (received > agreed) throw ApiError.badRequest('Money received is more than the plan price.');

    const today = shopToday();
    const running = d.subscriptions.filter((s) => s.customerId === customerId && s.status === 'active' && s.endDate >= today);
    const lastEnd = running.map((s) => s.endDate).sort().at(-1);
    const start = startDate || (lastEnd && !replaceCurrent ? shiftDateKey(lastEnd, 1) : today);
    const end = planEndDate(start);
    if (end < today) throw ApiError.badRequest('That start date is more than a month old.');

    const overlapping = running.filter((s) => s.startDate <= end && s.endDate >= start);
    if (overlapping.length && !replaceCurrent) {
      throw ApiError.conflict(`${customer.name} already has a plan until ${lastEnd}.`);
    }
    const subId = id ?? uid('sub');
    overlapping.forEach((s) => {
      s.status = 'ended';
      s.endedBy = subId;
    });

    // Plan terms are copied so later price changes never alter a plan that was already sold.
    const subscription = {
      id: subId,
      customerId,
      planId: plan.id,
      planName: plan.name,
      price: agreed,
      kgLimit: plan.kgLimit,
      pickupLimit: plan.pickupLimit,
      startDate: start,
      endDate: end,
      status: 'active',
      note,
      createdAt: nowIso(),
      createdBy: actorId,
    };
    insertFront(d, 'subscriptions', subscription);
    notify(d, { title: 'New subscription', body: `${customer.name} · ${plan.name} · ${formatMoney(agreed)} · ${start} to ${end}`, tone: 'purple', link: '/subscriptions' });
    if (received > 0) {
      applyPayment(d, {
        id: paymentId, subscriptionId: subId, customerId, amount: received, method, note: plan.name, kind: 'subscription', actorId,
      });
    }
    return subscription;
  });
}

/** Change the agreed price of one sold plan. Never below what the customer already paid. */
export function updateSubscriptionPrice(id, price) {
  return stateRepository.mutate((d) => {
    const sub = findById(d, 'subscriptions', id);
    if (!sub) throw ApiError.notFound('Subscription not found.');
    if (sub.status === 'cancelled') throw ApiError.conflict('This plan is cancelled.');
    const { paid } = subscriptionMoney(sub, d.payments);
    if (price < paid) throw ApiError.badRequest(`${formatMoney(paid)} is already paid on this plan. Void a payment first to go lower.`);
    sub.price = price;
    return sub;
  });
}

/** Stops a plan. Money is not returned here: voiding its payment does that. */
export function cancelSubscription(id, reason) {
  return stateRepository.mutate((d) => {
    const sub = findById(d, 'subscriptions', id);
    if (!sub) throw ApiError.notFound('Subscription not found.');
    if (!['active', 'upcoming'].includes(subscriptionState(sub))) {
      throw ApiError.conflict('Only a running or upcoming plan can be cancelled.');
    }
    sub.status = 'cancelled';
    sub.cancelReason = reason;
    return sub;
  });
}
