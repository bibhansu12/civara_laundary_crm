import { formatMoney, formatSlot, nowIso, uid } from '../utils/util.js';
import { balanceDue, tripFees } from '../utils/pricing.js';
import { orderCode } from '../utils/customerIds.js';
import { ApiError } from '../utils/errors.js';
import { stateRepository } from '../repositories/index.js';
import { findById } from '../repositories/collectionRepository.js';

const MAX_PER_READER = 60;

/** A notification with `staffId` is for that rider only; without it, it is for the shop. */
const isFor = (staffId) => (n) => (n.staffId ?? null) === staffId;
const readerOf = (actor) => (actor.role === 'rider' ? actor.id : null);

/** Push an in-app notification. The shop and each rider keep their own newest 60. */
export function notify(d, { title, body, tone = 'blue', link = '', staffId = null }) {
  d.notifications.unshift({ id: uid('ntf'), title, body, tone, link, at: nowIso(), read: false, ...(staffId ? { staffId } : {}) });
  const mine = isFor(staffId);
  let kept = 0;
  d.notifications = d.notifications.filter((n) => {
    if (!mine(n)) return true;
    kept += 1;
    return kept <= MAX_PER_READER;
  });
}

/** Tell a rider about work given to them. Nothing is sent for work they took themselves. */
export function notifyRider(d, riderId, actorId, message) {
  if (!riderId || riderId === actorId) return;
  const rider = findById(d, 'staff', riderId);
  if (rider?.role === 'rider') notify(d, { ...message, staffId: riderId });
}

/**
 * Money a rider needs to know: "pickup charge Rs 50 · service Rs 450 · collect Rs 500" or "delivery charge Rs 100 · service Rs 450 · collect Rs 550".
 * Service is left out while the clothes are not weighed yet.
 */
export function runMoney(order, leg) {
  const fee = tripFees(order)[leg];
  const trip = Number(order.totals?.delivery || 0);
  const total = Number(order.total || 0);
  const due = balanceDue(order);
  return [
    fee > 0 ? `${leg} charge ${formatMoney(fee)}` : `no ${leg} charge`,
    order.items?.length ? `service ${formatMoney(total - trip)}` : '',
    due > 0 ? `collect ${formatMoney(due)}` : (total > 0 ? 'already paid' : ''),
  ].filter(Boolean).join(' · ');
}

/** The rider was given this pickup, delivery or trip and has not said yes. Work from before this step has no assignedAt. */
export const needsAccept = (work) => Boolean(work?.riderId && work.assignedAt && !work.acceptedAt);

/** The same for a task from the Tasks page. Only tasks given to a rider have assignedAt. */
export const taskNeedsAccept = (task) => Boolean(task?.assigneeId && !task.done && task.assignedAt && !task.acceptedAt);

/** Note when a rider got this run. Work they took themselves needs no accepting. */
function stampAssigned(leg, actorId) {
  leg.assignedAt = nowIso();
  leg.acceptedAt = leg.riderId === actorId ? leg.assignedAt : null;
  delete leg.rejected;
}

const openPickup = (order) => Boolean(order.pickup && !order.pickup.done && order.status === 'scheduled');
const openDelivery = (order) => Boolean(order.delivery && !order.delivery.done && !order.delivery.selfPick
  && !['delivered', 'completed', 'cancelled'].includes(order.status));

/**
 * `before` holds the rider ids from before the change, so only a newly assigned rider is told and asked to accept.
 * A rider who was never asked is asked too, for example when an order at the store goes back to a pickup.
 */
export function notifyAssignedRuns(d, order, actorId, before = {}) {
  const { pickup, delivery } = order;
  const customer = findById(d, 'customers', order.customerId)?.name ?? 'customer';
  const send = (title, leg, kind) => {
    if (!leg.riderId) return;
    stampAssigned(leg, actorId);
    notifyRider(d, leg.riderId, actorId, {
      title,
      body: [`${orderCode(d, order)} for ${customer}`, `${leg.date ?? ''} ${formatSlot(leg.slot)}`.trim(), leg.address, runMoney(order, kind)].filter(Boolean).join(' · '),
      link: '/rider',
    });
  };
  if (openPickup(order) && (pickup.riderId !== before.pickup || !pickup.assignedAt)) send('Pickup assigned to you', pickup, 'pickup');
  if (openDelivery(order) && (delivery.riderId !== before.delivery || !delivery.assignedAt)) send('Delivery assigned to you', delivery, 'delivery');
}

/**
 * The shop changed the pickup or delivery charge: tell the rider of that open run who was
 * already on it (a newly assigned rider gets the amounts in the assignment message).
 */
export function notifyChargeChanged(d, order, actorId, before, feesBefore) {
  const customer = findById(d, 'customers', order.customerId)?.name ?? 'customer';
  const fees = tripFees(order);
  [['pickup', openPickup], ['delivery', openDelivery]].forEach(([leg, open]) => {
    const riderId = order[leg]?.riderId;
    if (!open(order) || !riderId || riderId !== before[leg] || fees[leg] === feesBefore[leg]) return;
    notifyRider(d, riderId, actorId, { title: leg === 'pickup' ? 'Pickup charge changed' : 'Delivery charge changed', body: `${orderCode(d, order)} for ${customer} · ${runMoney(order, leg)}`, tone: 'amber', link: '/rider' });
  });
}

/** The shop sent the order out with money still to pay: tell its rider what to collect, by any method. */
export function notifyCod(d, order, actorId) {
  const due = balanceDue(order);
  if (due <= 0 || !order.delivery || order.delivery.selfPick) return;
  const customer = findById(d, 'customers', order.customerId);
  notifyRider(d, order.delivery.riderId, actorId, {
    title: `COD to collect ${formatMoney(due)}`,
    body: [`${orderCode(d, order)} for ${customer?.name ?? 'customer'}`, customer?.phone, order.delivery.address, 'cash or online'].filter(Boolean).join(' · '),
    tone: 'amber',
    link: '/rider',
  });
}

/** Runs after every save of a task. `previous` is the task before the save. */
export function notifyAssignedTask(d, task, actorId, previous = null) {
  const forRider = findById(d, 'staff', task.assigneeId)?.role === 'rider';
  // Finished when it was given to the rider and now opened again: nobody has asked them yet.
  const neverAsked = forRider && previous?.done && !task.done && !previous.assignedAt;
  if (previous && task.assigneeId === previous.assigneeId && !neverAsked) {
    if (task.done && !previous.done && taskNeedsAccept(previous)) throw ApiError.conflict('The rider has not accepted this task yet.');
    // Same person: keep the rider's answer, which an edit does not send.
    ['assignedAt', 'acceptedAt', 'rejected'].forEach((key) => { if (previous[key]) task[key] = previous[key]; });
    return;
  }
  delete task.rejected;
  delete task.assignedAt;
  delete task.acceptedAt;
  if (task.done || !task.assigneeId) return;
  if (forRider) {
    task.assignedAt = nowIso();
    task.acceptedAt = null;
  }
  notifyRider(d, task.assigneeId, actorId, {
    title: 'Task assigned to you',
    body: [task.title, task.due && `due ${task.due}`, task.notes].filter(Boolean).join(' · '),
    tone: 'amber',
  });
}

export function markNotificationRead(id, actor) {
  return stateRepository.mutate((d) => {
    const n = findById(d, 'notifications', id);
    if (!n || !isFor(readerOf(actor))(n)) throw ApiError.notFound('Notification not found.');
    n.read = true;
    return n;
  });
}

export function markAllNotificationsRead(actor) {
  return stateRepository.mutate((d) => {
    let updated = 0;
    d.notifications.filter(isFor(readerOf(actor))).forEach((n) => {
      if (!n.read) {
        n.read = true;
        updated += 1;
      }
    });
    return { updated };
  });
}

export function clearNotifications(actor) {
  return stateRepository.mutate((d) => {
    const mine = isFor(readerOf(actor));
    const total = d.notifications.length;
    d.notifications = d.notifications.filter((n) => !mine(n));
    return { cleared: total - d.notifications.length };
  });
}

export function listNotifications(actor) {
  return structuredClone(stateRepository.rawState().notifications.filter(isFor(readerOf(actor))));
}

