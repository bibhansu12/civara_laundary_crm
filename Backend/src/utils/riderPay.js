import { STATUS } from '../models/orderModel.js';
import { dateKey, nowIso, uid } from './util.js';

/**
 * What riders earn. A rider with a monthly salary earns nothing per job; every other rider earns
 * rate × kg when a job is finished, always by kg. Jobs of a salaried rider are kept too (onSalary, amount 0), for the kg they carried. The rate is saved with the job, so a new rate
 * never changes old earnings, unless the shop asks for it (recount).
 */

const findRider = (d, id) => d.staff.find((s) => s.id === id);

/** Kg of the basket, or null when not every line has a weight. */
function basketKg(order) {
  const kgOf = (x) => Number(x.weight) || Number(x.kg) || 0;
  if (order.items.length === 0 || order.items.some((x) => !(kgOf(x) > 0))) return null;
  return Math.round(order.items.reduce((a, x) => a + kgOf(x), 0) * 100) / 100;
}

/** Kg the rider carried for this order, or null when nobody weighed all of it. Same rule as orderKg in frontend/src/utils/constants.js. */
export function orderKg(d, order) {
  const known = basketKg(order);
  if (known) return known;
  // Clothes charged by piece may have no weight on the order: use what was typed when a rider last dropped them.
  const last = d.warehouseTrips
    .filter((t) => t.doneAt && t.items.some((x) => x.orderId === order.id && x.kg))
    .sort((a, b) => b.doneAt.localeCompare(a.doneAt))[0];
  return last?.items.find((x) => x.orderId === order.id).kg ?? order.pickup?.kg ?? null;
}

/** Kg of the pickup job: the basket, else what was typed for the pickup, else the weight from a later trip. */
export const pickupKg = (d, order) => basketKg(order) ?? order.pickup?.kg ?? orderKg(d, order);

const piecesOf = (order) => order.pickup?.collectedPieces || Number(order.totals?.pieces || 0) || order.pickup?.pieces || null;

/** Whole rupees, as everywhere in the app, so the rows add up to the total. */
export const earnedAmount = (e) => Math.round(Number(e.rate || 0) * Number(e.kg || 0));

const forget = (d, work, orderId) => {
  d.riderEarnings = d.riderEarnings.filter((e) => e.work !== work || e.orderId !== orderId);
};

/** Write down one finished job. work: 'pickup', 'delivery' or the direction of a trip. */
export function earn(d, work, order, riderId, { tripId = null, kg = work === 'pickup' ? pickupKg(d, order) : orderKg(d, order), pieces = piecesOf(order), at = nowIso() } = {}) {
  const pay = d.settings.riderPay[work];
  const rider = findRider(d, riderId);
  if (!pay || !rider) return;
  const onSalary = Number(rider.salary) > 0;
  const entry = {
    id: uid('ern'), work, riderId, orderId: order.id, customerId: order.customerId, tripId, at,
    unit: 'kg', rate: onSalary ? 0 : rider.riderRates?.[work] ?? pay.rate, kg, pieces, amount: 0, ...(onSalary ? { onSalary } : {}),
  };
  entry.amount = earnedAmount(entry);
  d.riderEarnings.unshift(entry);
  return entry;
}

/** Called on every status change of an order. */
export function earnOnStatus(d, order, from) {
  const { status, pickup, delivery } = order;
  const done = (s) => [STATUS.DELIVERED, STATUS.COMPLETED].includes(s);
  if (status === STATUS.CANCELLED) return; // work already done stays earned
  if (from === STATUS.SCHEDULED && pickup?.riderId) earn(d, 'pickup', order, pickup.riderId);
  if (status === STATUS.SCHEDULED) forget(d, 'pickup', order.id); // set back by hand
  if (done(status) && !done(from) && delivery?.riderId && !delivery.selfPick) earn(d, 'delivery', order, delivery.riderId);
  if (done(from) && !done(status)) forget(d, 'delivery', order.id);
}

/** The counter weighs the clothes after the rider brought them, so an edited order corrects the pickup. */
export function refreshPickupEarning(d, order) {
  const entry = d.riderEarnings.find((e) => e.work === 'pickup' && e.orderId === order.id);
  if (!entry || entry.fixed) return;
  if (order.pickup?.riderId !== entry.riderId) {
    forget(d, 'pickup', order.id);
    if (order.pickup?.riderId) earn(d, 'pickup', order, order.pickup.riderId);
    return;
  }
  entry.kg = pickupKg(d, order) ?? entry.kg;
  entry.amount = earnedAmount(entry);
}

const DONE = [STATUS.DELIVERED, STATUS.COMPLETED];

/** Every finished job of the saved trips and orders, whether it was written down or not. */
function finishedWork(d) {
  const jobs = [];
  const orders = new Map(d.orders.map((o) => [o.id, o]));
  d.warehouseTrips.filter((t) => t.doneAt).forEach((t) => t.items.filter((x) => !x.left && orders.has(x.orderId)).forEach((x) => {
    const order = orders.get(x.orderId);
    jobs.push({ work: t.direction, order, riderId: t.riderId, at: t.doneAt, tripId: t.id, kg: x.kg ?? orderKg(d, order), pieces: x.brought });
  }));
  d.orders.forEach((order) => {
    const { pickup, delivery, history, status } = order;
    const arrived = history.find((h) => ![STATUS.SCHEDULED, STATUS.CANCELLED].includes(h.status));
    if (pickup?.riderId && arrived && status !== STATUS.SCHEDULED) jobs.push({ work: 'pickup', order, riderId: pickup.riderId, at: arrived.at });
    const given = history.find((h) => DONE.includes(h.status));
    if (delivery?.riderId && !delivery.selfPick && given && DONE.includes(status)) jobs.push({ work: 'delivery', order, riderId: delivery.riderId, at: given.at });
  });
  return jobs;
}

/**
 * Count the work finished from this day on again with the rates of now: jobs never written down are added, the
 * others get the new rate. Jobs corrected by hand stay, and so does what a rider earned before going on a salary.
 */
export function recount(d, from) {
  const key = (e) => `${e.work}|${e.orderId}|${e.tripId ?? ''}`;
  const known = new Set(d.riderEarnings.map(key));
  const changed = [];
  d.riderEarnings.filter((e) => !e.fixed && dateKey(e.at) >= from).forEach((e) => {
    const rider = findRider(d, e.riderId);
    const pay = d.settings.riderPay[e.work];
    if (!rider || !pay || Number(rider.salary) > 0) return;
    const order = d.orders.find((o) => o.id === e.orderId);
    e.unit = 'kg';
    e.rate = rider.riderRates?.[e.work] ?? pay.rate;
    if (!e.kg && order) e.kg = e.work === 'pickup' ? pickupKg(d, order) : orderKg(d, order);
    delete e.onSalary;
    e.amount = earnedAmount(e);
    changed.push(e);
  });
  finishedWork(d).filter((j) => dateKey(j.at) >= from && !known.has(key({ ...j, orderId: j.order.id }))).forEach(({ work, order, riderId, ...rest }) => {
    const entry = earn(d, work, order, riderId, rest);
    if (entry) changed.push(entry);
  });
  d.riderEarnings.sort((a, b) => b.at.localeCompare(a.at));
  return { jobs: changed.length, amount: changed.reduce((a, e) => a + e.amount, 0) };
}
