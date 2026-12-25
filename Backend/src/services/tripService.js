import config from '../config/index.js';
import { STATUS } from '../models/orderModel.js';
import { ApiError } from '../utils/errors.js';
import { formatSlot, nowIso, uid } from '../utils/util.js';
import { orderCode } from '../utils/customerIds.js';
import { earn, orderKg } from '../utils/riderPay.js';
import { TRIP_FROM, releaseFromTrips } from '../utils/trips.js';
import { stateRepository } from '../repositories/index.js';
import { findById, insertFront } from '../repositories/collectionRepository.js';
import { setStatus } from './orderService.js';
import { needsAccept, notify, notifyRider, taskNeedsAccept } from './notificationService.js';

const PLACE = { to_warehouse: 'warehouse', to_washing: 'washing', from_washing: 'warehouse', to_store: 'store' };
const ARRIVED = { to_warehouse: STATUS.AT_WAREHOUSE, to_washing: STATUS.WASHING, from_washing: STATUS.READY, to_store: STATUS.AT_STORE };
const TASK = { to_warehouse: 'Take to warehouse', to_washing: 'Take to washing', from_washing: 'Bring from washing to warehouse', to_store: 'Bring to store' };

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const clothes = (n) => (n > 0 ? count(n, 'piece') : '');
/** Clothes in the order as counted so far; null when nobody counted them. */
const expectedPieces = (order) => Number(order.totals?.pieces || 0) || order.pickup?.collectedPieces || order.pickup?.pieces || null;
const sumPieces = (items, key) => items.reduce((a, x) => a + Number(x[key] || 0), 0);

/**
 * Give one rider many orders to carry on a day and time. Orders that are not at the right place are skipped,
 * and so are those the rider already has for that time. A new time makes a new trip, to be accepted again.
 */
export function assignTrip({ ids, direction, riderId, date, time }, actorId) {
  return stateRepository.mutate((d) => {
    const rider = findById(d, 'staff', riderId);
    if (rider?.role !== 'rider' || !rider.active) throw ApiError.badRequest('Choose a rider first.');
    const orders = ids.map((id) => findById(d, 'orders', id)).filter((order) => order && TRIP_FROM[direction].includes(order.status)
      && !d.warehouseTrips.some((t) => !t.doneAt && t.riderId === riderId && (t.date ?? '') === date && (t.time ?? '') === time && t.items.some((x) => x.orderId === order.id)));
    if (orders.length === 0) return { updated: 0, trip: null };
    // Given to another rider, or for another time: it leaves the trip it was on.
    orders.forEach((order) => releaseFromTrips(d, order, true));
    const trip = insertFront(d, 'warehouseTrips', {
      id: uid('trp'),
      direction,
      riderId,
      items: orders.map((order) => ({ orderId: order.id, customerId: order.customerId, pieces: expectedPieces(order), brought: null })),
      date,
      time,
      assignedAt: nowIso(),
      assignedBy: actorId,
      acceptedAt: null,
      doneAt: null,
      doneBy: null,
    });
    notifyRider(d, riderId, actorId, {
      title: `${TASK[direction]}: ${count(orders.length, 'order')}`,
      body: [`${date} ${formatSlot(time)}`.trim(), clothes(sumPieces(trip.items, 'pieces')), orders.map((o) => orderCode(d, o)).join(', ')].filter(Boolean).join(' · '),
      link: '/rider',
    });
    return { updated: orders.length, trip };
  });
}

/** The rider finished a task from the Tasks page. */
export function finishTask(id, actor) {
  return stateRepository.mutate((d) => {
    const task = findById(d, 'tasks', id);
    const rider = findById(d, 'staff', task?.assigneeId);
    if (rider?.role !== 'rider' || (actor.role === 'rider' && rider.id !== actor.id)) throw ApiError.notFound('This task is not assigned to you.');
    if (task.done) return task;
    if (taskNeedsAccept(task)) throw ApiError.conflict('Accept this task first.');
    task.done = true;
    task.doneAt = nowIso();
    notify(d, { title: 'Task done', body: `${rider.name} finished: ${task.title}.`, tone: 'green', link: '/tasks' });
    return task;
  });
}

/** The shop changed its mind before the clothes were dropped. */
export function cancelTrip(id) {
  return stateRepository.mutate((d) => {
    const trip = findById(d, 'warehouseTrips', id);
    if (!trip) throw ApiError.notFound('Trip not found.');
    if (trip.doneAt) throw ApiError.conflict('This trip is already done.');
    d.warehouseTrips = d.warehouseTrips.filter((t) => t.id !== id);
    return { deleted: id };
  });
}

/**
 * Only the rider answers. While login is switched off the rider portal runs as the owner, so the server
 * cannot tell them apart and lets it through.
 */
function assertRiderAnswers(actor) {
  if (actor.role !== 'rider' && !config.authDisabled) throw ApiError.forbidden('Only the rider can accept or reject this work.');
}

/**
 * The rider says yes to work given to them: trips by trip id, pickups and deliveries by order id, tasks by task id.
 * Work that is not theirs, or was accepted before, is skipped.
 */
export function acceptWork({ trips, pickups, deliveries, tasks }, actor) {
  assertRiderAnswers(actor);
  return stateRepository.mutate((d) => {
    const at = nowIso();
    const mine = (riderId) => Boolean(riderId) && (actor.role !== 'rider' || riderId === actor.id);
    const accepted = new Map(); // riderId -> { trips, orders }
    const take = (work, orders) => {
      work.acceptedAt = at;
      accepted.set(work.riderId, (accepted.get(work.riderId) ?? 0) + orders);
    };
    trips.forEach((id) => {
      const trip = findById(d, 'warehouseTrips', id);
      if (trip && mine(trip.riderId) && !trip.acceptedAt && !trip.doneAt) take(trip, trip.items.length);
    });
    [['pickup', pickups], ['delivery', deliveries]].forEach(([leg, ids]) => ids.forEach((id) => {
      const run = findById(d, 'orders', id)?.[leg];
      if (run && mine(run.riderId) && needsAccept(run)) take(run, 1);
    }));
    let total = 0;
    tasks.forEach((id) => {
      const task = findById(d, 'tasks', id);
      if (!task || !mine(task.assigneeId) || !taskNeedsAccept(task)) return;
      task.acceptedAt = at;
      total += 1;
      notify(d, { title: 'Rider accepted', body: `${findById(d, 'staff', task.assigneeId)?.name ?? 'Rider'} accepted the task: ${task.title}.`, tone: 'green', link: '/tasks' });
    });
    accepted.forEach((orders, riderId) => {
      total += orders;
      notify(d, { title: 'Rider accepted', body: `${findById(d, 'staff', riderId)?.name ?? 'Rider'} accepted ${count(orders, 'order')}.`, tone: 'green', link: '/rider' });
    });
    return { accepted: total };
  });
}

/**
 * The rider says no. The work is taken off them at once, so the shop can give it to somebody else.
 * Accepted work cannot be rejected; the shop changes the rider instead.
 */
export function rejectWork({ trips, pickups, deliveries, tasks, reason }, actor) {
  assertRiderAnswers(actor);
  return stateRepository.mutate((d) => {
    const at = nowIso();
    const mine = (riderId) => Boolean(riderId) && (actor.role !== 'rider' || riderId === actor.id);
    const nameOf = (riderId) => findById(d, 'staff', riderId)?.name ?? 'Rider';
    const rejected = new Map(); // riderId -> texts for the shop
    const note = (order, riderId, what, extra = {}) => {
      order.history.push({ at, status: order.status, by: actor.id, note: `${nameOf(riderId)} rejected: ${what}${reason ? ` · ${reason}` : ''}`, ...extra });
      rejected.set(riderId, [...(rejected.get(riderId) ?? []), `${orderCode(d, order)} (${what})`]);
    };
    trips.forEach((id) => {
      const trip = findById(d, 'warehouseTrips', id);
      if (!trip || !mine(trip.riderId) || trip.acceptedAt || trip.doneAt) return;
      trip.items.forEach((x) => {
        const order = findById(d, 'orders', x.orderId);
        // The trip itself is removed, so the order remembers it: the shop can then give it to another rider.
        if (order) note(order, trip.riderId, TASK[trip.direction].toLowerCase(), { rejectedTrip: { id: trip.id, direction: trip.direction, riderId: trip.riderId, reason } });
      });
      d.warehouseTrips = d.warehouseTrips.filter((t) => t.id !== id);
    });
    [['pickup', pickups], ['delivery', deliveries]].forEach(([leg, ids]) => ids.forEach((id) => {
      const order = findById(d, 'orders', id);
      const run = order?.[leg];
      if (!run || !mine(run.riderId) || !needsAccept(run)) return;
      note(order, run.riderId, leg);
      // Kept until another rider is chosen, so the shop sees why nobody is on it.
      run.rejected = { riderId: run.riderId, at, reason };
      run.riderId = '';
      delete run.assignedAt;
      delete run.acceptedAt;
    }));
    let total = 0;
    tasks.forEach((id) => {
      const task = findById(d, 'tasks', id);
      if (!task || !mine(task.assigneeId) || !taskNeedsAccept(task)) return;
      // Kept until somebody else is chosen, so the shop sees why nobody has it.
      task.rejected = { riderId: task.assigneeId, at, reason };
      task.assigneeId = '';
      delete task.assignedAt;
      delete task.acceptedAt;
      total += 1;
      notify(d, { title: 'Rider rejected', body: `${nameOf(task.rejected.riderId)} rejected the task: ${task.title}.${reason ? ` Reason: ${reason}.` : ''} Choose somebody else.`, tone: 'red', link: '/tasks' });
    });
    rejected.forEach((list, riderId) => {
      total += list.length;
      notify(d, { title: 'Rider rejected', body: `${nameOf(riderId)} rejected ${count(list.length, 'order')}: ${list.join(', ')}.${reason ? ` Reason: ${reason}.` : ''} Choose another rider.`, tone: 'red', link: '/rider' });
    });
    return { rejected: total };
  });
}

/**
 * The rider dropped the clothes, or the place received them from the rider, and says how many came for each order.
 * Orders not listed stay where they were and can be given to a rider again. The time is the server's.
 */
export function dropTrip(id, { items }, actor) {
  return stateRepository.mutate((d) => {
    const trip = findById(d, 'warehouseTrips', id);
    if (!trip || (actor.role === 'rider' && trip.riderId !== actor.id)) throw ApiError.notFound('This trip is not assigned to you.');
    // Pressed twice, or the first answer was lost on a weak signal.
    if (trip.doneAt) return trip;
    if (!trip.acceptedAt) throw ApiError.conflict(actor.role === 'rider' ? 'Accept this work first.' : 'The rider has not accepted this trip yet.');
    const brought = new Map(items.map((x) => [x.orderId, x]));
    if (!trip.items.some((x) => brought.has(x.orderId))) throw ApiError.badRequest('Choose at least one order you brought.');
    const at = nowIso();
    trip.doneAt = at;
    trip.doneBy = actor.id;
    const rider = findById(d, 'staff', trip.riderId)?.name ?? 'Rider';
    const place = PLACE[trip.direction];
    trip.items.forEach((item) => {
      const order = findById(d, 'orders', item.orderId);
      if (!order || !brought.has(item.orderId)) {
        item.left = true;
        return;
      }
      item.brought = brought.get(item.orderId).pieces;
      item.kg = brought.get(item.orderId).kg ?? orderKg(d, order);
      const differs = item.pieces && item.pieces !== item.brought ? ` (expected ${item.pieces})` : '';
      setStatus(d, order, ARRIVED[trip.direction], `Dropped to ${place} by ${rider} · ${clothes(item.brought)}${differs}`, actor.id);
      // Reports tell a rider's trip from a move made by the staff with this.
      order.history.at(-1).tripId = trip.id;
      earn(d, trip.direction, order, trip.riderId, { tripId: trip.id, kg: item.kg, pieces: item.brought });
    });
    const done = trip.items.filter((x) => !x.left);
    const wrong = done.some((x) => x.pieces && x.pieces !== x.brought);
    const left = trip.items.length - done.length;
    notify(d, {
      title: { to_store: 'Brought to store', to_washing: 'Dropped to washing', from_washing: 'Washed clothes back at warehouse' }[trip.direction] ?? 'Dropped to warehouse',
      body: [
        `${rider} · ${count(done.length, 'order')} · ${clothes(sumPieces(done, 'brought'))}`,
        wrong && `the count differs, expected ${sumPieces(done, 'pieces')}`,
        left > 0 && `${count(left, 'order')} not brought`,
      ].filter(Boolean).join(' · '),
      tone: wrong || left > 0 ? 'amber' : 'green',
      link: trip.direction === 'to_washing' ? '/washing' : '/warehouse',
    });
    return trip;
  });
}
