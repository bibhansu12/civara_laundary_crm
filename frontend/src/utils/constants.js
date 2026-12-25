import { balanceDue, paymentStatus } from './pricing';
import { formatShortDate, formatSlot } from './format';

// Order lifecycle, in workflow order. `tone` maps to .tone-* classes in CSS.
export const ORDER_STATUSES = [
  { key: 'scheduled', label: 'Pickup scheduled', short: 'Scheduled', tone: 'gray' },
  { key: 'received', label: 'At store, not washed', short: 'At store', tone: 'gray' },
  { key: 'at_warehouse', label: 'At warehouse, not washed', short: 'Warehouse', tone: 'blue' },
  { key: 'washing', label: 'Washing', short: 'Washing', tone: 'amber' },
  { key: 'wash_completed', label: 'Ready, at washing', short: 'Ready, at washing', tone: 'blue' },
  { key: 'ironing', label: 'Ironing & pressing', short: 'Ironing', tone: 'orange' },
  { key: 'ready', label: 'Ready, at warehouse', short: 'Warehouse', tone: 'purple' },
  { key: 'at_store', label: 'Ready, at store', short: 'At store', tone: 'purple' },
  { key: 'out_for_delivery', label: 'Out for delivery', short: 'Out', tone: 'teal' },
  { key: 'delivered', label: 'Delivered', short: 'Delivered', tone: 'green' },
  { key: 'completed', label: 'Completed', short: 'Completed', tone: 'teal' },
  { key: 'cancelled', label: 'Cancelled', short: 'Cancelled', tone: 'red' },
];

export const ORDER_STATUS_META = Object.fromEntries(ORDER_STATUSES.map((s) => [s.key, s]));

/** The clothes are washed and still with the shop. */
const WASHED = ['wash_completed', 'ironing', 'ready', 'at_store'];

/** Orders listed on the Warehouse page and on the Washing page. */
export const WAREHOUSE_STATUSES = ['at_warehouse', 'ready'];
export const WASHING_STATUSES = ['washing', 'wash_completed', 'ironing'];
export const isWashed = (o) => WASHED.includes(o.status);

/** Order statuses that can be put on a warehouse trip; mirrors TRIP_FROM in Backend/src/utils/trips.js. */
export const TRIP_FROM = {
  to_warehouse: ['received'],
  to_washing: ['at_warehouse'],
  from_washing: ['wash_completed', 'ironing'],
  to_store: ['ready'],
};
export const TRIP_META = {
  to_warehouse: { task: 'Take to warehouse', done: 'Dropped to warehouse', from: 'store', place: 'warehouse', at: 'the warehouse', tone: 'blue' },
  to_washing: { task: 'Take to washing', done: 'Dropped to washing', from: 'warehouse', place: 'washing', at: 'washing', tone: 'amber' },
  from_washing: { task: 'Bring from washing to warehouse', done: 'Dropped to warehouse', from: 'washing', place: 'warehouse', at: 'the warehouse', tone: 'green' },
  to_store: { task: 'Bring to store', done: 'Dropped to store', from: 'warehouse', place: 'store', at: 'the store', tone: 'purple' },
};
/** Work a rider is paid for; the rates are in settings.riderPay. Trips are always paid by kg. */
export const RIDER_WORK = {
  pickup: { label: 'Pickup from customer' },
  to_warehouse: { label: 'Store to warehouse' },
  to_washing: { label: 'Warehouse to washing' },
  from_washing: { label: 'Washing to warehouse (washed clothes)' },
  delivery: { label: 'Delivery to customer' },
};
/** Kg of the clothes in an order as shown in lists: washed by weight, plus what was typed for clothes priced by piece. Never used for the bill. */
export const shownKg = (order) => Math.round((Number(order?.totals?.weight || 0) + (order?.items ?? []).reduce((a, x) => a + Number(x.weight > 0 ? 0 : x.kg || 0), 0)) * 100) / 100;
/** Kg a rider carries for this order, or null when not all of it was weighed. Same rule as orderKg in Backend/src/utils/riderPay.js. */
export function orderKg(trips, order) {
  const kgOf = (x) => Number(x.weight) || Number(x.kg) || 0;
  if (order.items.length > 0 && order.items.every((x) => kgOf(x) > 0)) return Math.round(order.items.reduce((a, x) => a + kgOf(x), 0) * 100) / 100;
  const last = trips.filter((t) => t.doneAt && t.items.some((x) => x.orderId === order.id && x.kg)).sort((a, b) => b.doneAt.localeCompare(a.doneAt))[0];
  return last?.items.find((x) => x.orderId === order.id).kg ?? order.pickup?.kg ?? null;
}
/** The trip this order needs next, or null. Washed clothes at the warehouse go to the customer, not back to the store. */
export const nextTrip = (o) => ['to_warehouse', 'to_washing', 'from_washing'].find((direction) => TRIP_FROM[direction].includes(o.status)) ?? null;
/** The trip an order is waiting on or travelling with, if any. */
export const openTripOf = (trips = [], o) => trips.find((t) => !t.doneAt && TRIP_FROM[t.direction].includes(o.status) && t.items.some((x) => x.orderId === o.id));
/** The warehouse trip a rider rejected for this order, while nobody else has been given it: { id, direction, riderId, reason, at }, or null. */
export function rejectedTripOf(trips = [], o) {
  const entry = o.history?.findLast((h) => h.rejectedTrip); // New order asks for the status of an order that is not saved yet
  if (!entry || !TRIP_FROM[entry.rejectedTrip.direction]?.includes(o.status)) return null;
  const givenAgain = trips.some((t) => t.assignedAt > entry.at && t.items.some((x) => x.orderId === o.id));
  return givenAgain || openTripOf(trips, o) ? null : { ...entry.rejectedTrip, at: entry.at };
}
/** The status words for an order a rider rejected; shown beside its normal status. */
export const REJECTED_LABEL = 'Rejected by rider';
/** Work on this order that a rider rejected, until somebody else is chosen: { riderId, work, reason, at }, or null. */
export function rejectedWork(trips = [], o) {
  const trip = rejectedTripOf(trips, o);
  if (trip) return { ...trip, work: `trip to ${TRIP_META[trip.direction].place}` };
  const leg = ['pickup', 'delivery'].find((l) => o[l]?.rejected && !o[l].riderId && !o[l].selfPick && canAssignRider(o, l));
  return leg ? { ...o[leg].rejected, work: leg } : null;
}
/** Day and time the rider was asked to go: "24 Dec, 4:00 PM". Empty for trips without one. */
export const tripWhen = (trip) => (trip.date ? [formatShortDate(trip.date), formatSlot(trip.time)].filter(Boolean).join(', ') : '');
/** Orders the rider really carried: those left behind at the drop are out. */
export const tripOrders = (trip) => trip.items.filter((x) => !x.left);
export const tripClothes = (trip) => tripOrders(trip).reduce((a, x) => a + Number(x.brought ?? x.pieces ?? 0), 0);

/** The rider was given this pickup, delivery or trip and has not said yes. Work from before this step has no assignedAt. */
export const needsAccept = (work) => Boolean(work?.riderId && work.assignedAt && !work.acceptedAt);
/** The same for a task; only tasks given to a rider have assignedAt. */
export const taskNeedsAccept = (task) => Boolean(task?.assigneeId && !task.done && task.assignedAt && !task.acceptedAt);

/** The customer collects from the shop: self pick was chosen, or no home delivery was asked for. */
export const collectsFromShop = (o) => !o.delivery || Boolean(o.delivery.selfPick);

/** Washed and back from washing, so a rider can take it to the customer. */
export const DISPATCHABLE_STATUSES = ['ready', 'at_store'];

/** Ready to go out, wants home delivery, and nobody was given it yet. */
export const needsDeliveryRider = (o) => DISPATCHABLE_STATUSES.includes(o.status) && !collectsFromShop(o) && !o.delivery.riderId;

/** Orders whose pickup or delivery rider can still be chosen; mirrors canAssignRider in Backend/src/services/orderService.js. */
export function canAssignRider(o, leg) {
  if (leg === 'pickup') return o.status === 'scheduled' && Boolean(o.pickup) && !o.pickup.done;
  return !['out_for_delivery', 'delivered', 'completed', 'cancelled'].includes(o.status);
}

/**
 * How far the clothes are, for the Riders page: washed or not and where, or how the customer got them.
 * Unlike listStatus it never names the rider's work, so "Ready" stays visible once a rider is chosen.
 */
export function clothesStatus(o) {
  const self = collectsFromShop(o);
  const ready = (place) => ({ label: 'Ready', tone: 'purple', place: self ? `${place} · customer collects (self pick)` : place });
  switch (o.status) {
    case 'scheduled': return o.pickup?.done ? { label: 'With rider', tone: 'blue', place: 'Coming to store' } : { label: 'Not arrived', tone: 'gray', place: 'With customer' };
    case 'received': return { label: 'Not washed', tone: 'amber', place: 'At store' };
    case 'at_warehouse': return { label: 'Not washed', tone: 'amber', place: 'At warehouse' };
    case 'washing': return { label: 'Washing', tone: 'amber', place: 'At washing' };
    case 'wash_completed':
    case 'ironing': return ready('At washing');
    case 'ready': return ready('At warehouse');
    case 'at_store': return ready('At store');
    case 'out_for_delivery': return { label: 'Out for delivery', tone: 'teal', place: '' };
    case 'cancelled': return { label: 'Cancelled', tone: 'red', place: '' };
    default: return self ? { label: 'Self picked up', tone: 'green', place: 'Customer took it' } : { label: 'Delivered', tone: 'green', place: '' };
  }
}

/**
 * Where an order is, for the Orders list, the order drawer, PDFs and Reports:
 * label and tone (the badge), place (where the clothes are), next (what is still to happen)
 * and warn (true when someone must choose a rider). staffNames maps staff id to name;
 * trips (db.warehouseTrips) adds who carries the clothes between store and warehouse.
 * rejected is set while a rider's "no" waits for another rider: "Ram rejected the delivery: Bike broken".
 */
export function listStatus(o, staffNames = {}, trips = []) {
  const no = rejectedWork(trips, o);
  const rejected = no ? `${staffNames[no.riderId] ?? 'Rider'} rejected the ${no.work}${no.reason ? `: ${no.reason}` : ''}` : '';
  return { ...stepStatus(o, staffNames, trips), rejected };
}

function stepStatus(o, staffNames, trips) {
  const s = o.status;
  const rider = (leg) => staffNames[leg?.riderId] ?? 'rider';
  // A rider who said no, until somebody else is chosen.
  const nobody = (leg, text) => (leg?.rejected ? 'Choose another rider' : text);
  const day = (leg) => (leg?.date ? ` · ${formatShortDate(leg.date)}` : '');
  if (s === 'cancelled') return { label: 'Cancelled', tone: 'red', place: '', next: '' };
  if (s === 'delivered' || s === 'completed') {
    // One status for both; how the customer got the clothes stands beside it.
    return { label: 'Delivered', tone: 'green', place: collectsFromShop(o) ? 'Self picked up' : o.delivery.riderId ? `By ${rider(o.delivery)}` : '', next: '' };
  }
  if (s === 'out_for_delivery') return { label: 'Out for delivery', tone: 'teal', place: `With ${rider(o.delivery)}`, next: '' };
  if (s === 'scheduled') {
    if (!o.pickup) return { label: 'Waiting for clothes', tone: 'gray', place: 'With customer', next: 'Customer brings them' };
    if (o.pickup.done) return { label: 'Picked up', tone: 'blue', place: o.pickup.riderId ? `With ${rider(o.pickup)}` : 'On the way', next: 'Coming to store' };
    if (needsAccept(o.pickup)) return { label: 'Waiting for rider (clothes not arrived)', tone: 'amber', place: 'With customer', next: `${rider(o.pickup)} has not accepted the pickup` };
    if (o.pickup.riderId) return { label: 'Pickup rider assigned (clothes not arrived)', tone: 'blue', place: 'With customer', next: `${rider(o.pickup)} collects${day(o.pickup)}` };
    return { label: 'Pickup asked', tone: 'amber', place: `With customer${day(o.pickup)}`, next: nobody(o.pickup, 'No rider assigned'), warn: true };
  }
  const trip = openTripOf(trips, o);
  if (trip) {
    const { place: to, from } = TRIP_META[trip.direction];
    return {
      label: `Assigned to ${to}`, tone: 'blue',
      place: [rider(trip), tripWhen(trip)].filter(Boolean).join(' · '),
      next: trip.acceptedAt ? `Rider accepted · not at ${to} yet` : `Still at ${from}`,
    };
  }
  const back = collectsFromShop(o) ? 'Self pick · customer collects'
    : o.delivery.riderId ? `${rider(o.delivery)} delivers${day(o.delivery)}` : nobody(o.delivery, 'Home delivery · no rider yet');
  // A rider dropped the customer's clothes at the store.
  if (s === 'received' && o.pickup?.dropped) return { label: 'Pickup arrived', tone: 'blue', place: 'At store', next: o.items.length ? 'Not washed' : 'Add weight' };
  if (s === 'received') return { label: 'Not washed', tone: 'amber', place: '', next: '' };
  if (s === 'at_warehouse') return { label: 'Not washed', tone: 'amber', place: 'At warehouse', next: 'Not sent to washing yet' };
  if (s === 'washing') return { label: 'Washing', tone: 'amber', place: 'At washing', next: '' };
  if (s === 'wash_completed' || s === 'ironing') return { label: 'Ready', tone: 'blue', place: 'At washing', next: 'Not sent back yet' };
  const place = s === 'ready' ? 'Ready · at warehouse' : 'Ready · at store';
  if (!collectsFromShop(o) && o.delivery.riderId) return { label: 'Delivery rider assigned', tone: 'purple', place, next: back };
  return { label: 'Ready', tone: 'purple', place: s === 'ready' ? 'At warehouse' : 'At store', next: back, warn: needsDeliveryRider(o) };
}

/**
 * The "Who takes it" column of the Warehouse and Washing pages: who takes the clothes next, and what they do.
 * { name, task, when, warn }; warn = somebody still has to be chosen.
 */
export function riderInfo(o, staffNames = {}, trips = []) {
  const trip = openTripOf(trips, o);
  if (trip) return { name: staffNames[trip.riderId] ?? 'Rider', task: `Takes to ${TRIP_META[trip.direction].place}`, when: tripWhen(trip) };
  if (o.status === 'washing') return { name: '', task: '', when: '' };
  if (o.status === 'ready') {
    if (collectsFromShop(o)) return { name: 'Self pickup', task: 'Customer collects', when: '' };
    const { riderId, date, slot, rejected } = o.delivery;
    if (riderId) return { name: staffNames[riderId] ?? 'Rider', task: 'Delivers to customer', when: [date && formatShortDate(date), slot && formatSlot(slot)].filter(Boolean).join(', ') };
    return { name: 'No rider yet', task: rejected ? `${staffNames[rejected.riderId] ?? 'Rider'} rejected` : 'For delivery', when: '', warn: true };
  }
  const next = nextTrip(o);
  const no = rejectedTripOf(trips, o);
  if (no) return { name: 'No rider yet', task: `${staffNames[no.riderId] ?? 'Rider'} rejected`, when: '', warn: true };
  return { name: 'No rider yet', task: next ? `To take to ${TRIP_META[next].place}` : '', when: '', warn: true };
}

/** listStatus in one line, for PDFs. */
export const statusText = (o, staffNames, trips) => {
  const { label, rejected, place, next } = listStatus(o, staffNames, trips);
  return [label, rejected, place, next].filter(Boolean).join(' · ');
};

/** Where a rider goes for this order now: the pickup address until collected, then the delivery address, else the customer's. */
export function orderAddress(o, customer) {
  const leg = o.status === 'scheduled' ? o.pickup : collectsFromShop(o) ? null : o.delivery;
  return leg?.address || customer?.address || customer?.area || '';
}

/** Clothes expected from a pickup: the rider's count, else what the customer said. */
export const pickupPieces = (o) => o.pickup?.collectedPieces ?? o.pickup?.pieces ?? null;

/**
 * What an order holds, grouped by service: "Normal Wash: T-shirt × 3 · Dry Clean: Coat × 2, Saree × 1".
 * The weight is left out: the Orders page shows it in its own Kg column.
 * serviceNames maps service id to name.
 */
export function describeOrderItems(order, serviceNames) {
  return orderItemLines(order, serviceNames).join(' · ');
}

/** Same as describeOrderItems, one string per service, for a table cell that stacks them. */
export function orderItemLines(order, serviceNames) {
  return orderItemGroups(order, serviceNames).map(({ service, clothes }) => [service, clothes.join(', ')].filter(Boolean).join(': '));
}

/** Clothes named on a by-weight line: ['T-shirt × 3', ...]. Empty when nobody listed them. */
export const lineClothes = (line) => (line.clothes ?? []).map((c) => `${c.name} × ${c.qty}`);

/** Pieces in a by-weight line's clothes list. */
export const clothesCount = (clothes = []) => clothes.reduce((sum, c) => sum + Number(c.qty || 0), 0);

/**
 * Every piece in a line with its own tag number (order ID, line, piece): [{ name, tag: 'C004-1.3' }].
 * A line without a piece count still gets one tag. `name` is empty when a by-weight wash's clothes were not named.
 */
export function lineTags(line, lineIndex, code) {
  const count = Math.max(1, Math.ceil(Number(line.qty || 1)));
  const names = (line.clothes ?? []).flatMap((c) => Array(c.qty).fill(c.name));
  return Array.from({ length: count }, (_, i) => ({
    name: names[i] ?? (line.weight > 0 ? '' : line.name),
    tag: `${code}-${lineIndex + 1}.${i + 1}`,
  }));
}

/** Whether a search text is a tag number, like "C004-1.3". */
export const isTagSearch = (text) => /-\d+\.\d+$/.test(text.trim());

/** Whether the order has the piece with this tag number. `code` is the order's shown ID. */
export function hasTag(order, code, text) {
  const tag = text.trim().toLowerCase();
  return tag.startsWith(`${code.toLowerCase()}-`)
    && order.items.some((line, i) => lineTags(line, i, code).some((t) => t.tag.toLowerCase() === tag));
}

/** The order's services with their clothes: [{ service, clothes: ['Coat × 2', ...] }]. By-weight washes list clothes only when they were named. */
export function orderItemGroups(order, serviceNames) {
  const groups = new Map();
  for (const line of order.items ?? []) {
    if (line.weight > 0) {
      groups.set(`kg:${line.id}`, { service: line.name.replace(' (per kg)', ''), clothes: lineClothes(line) });
      continue;
    }
    const key = line.serviceId || '';
    if (!groups.has(key)) groups.set(key, { service: serviceNames[key] ?? '', clothes: [] });
    groups.get(key).clothes.push(`${line.name} × ${line.qty}`);
  }
  return [...groups.values()];
}

/** How much of each service the order has: [{ service, amount: '5 kg' }]. Washes by weight show kg, the rest pieces. */
export function orderServiceAmounts(order, serviceNames) {
  const groups = new Map();
  for (const line of order.items ?? []) {
    const byWeight = line.weight > 0;
    const service = serviceNames[line.serviceId] ?? (byWeight ? line.name.replace(' (per kg)', '') : 'Other');
    const key = `${byWeight ? 'kg' : 'pcs'}:${service}`;
    const group = groups.get(key) ?? { service, byWeight, total: 0 };
    group.total += Number((byWeight ? line.weight : line.qty) || 0);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ service, byWeight, total }) => ({
    service, amount: byWeight ? `${Math.round(total * 100) / 100} kg` : `${total} pc${total === 1 ? '' : 's'}`,
  }));
}

/** Cash a rider collected that the shop has not received yet. */
export const isHeldByRider = (p) => Boolean(p.heldBy) && !p.handover;
/** When the shop got the money: rider cash counts from its handover, and not at all while the rider still has it. */
export const shopReceivedAt = (p) => (p.heldBy ? p.handover?.at ?? null : p.at);

// Orders still with the shop (not finished, not cancelled).
export const OPEN_STATUSES = ['scheduled', 'received', 'at_warehouse', 'washing', 'wash_completed', 'ironing', 'ready', 'at_store', 'out_for_delivery'];

/** Clothes are washed, so a rider can take them out. Ironing is optional. */

/** Customer collects the order from the shop instead of a rider delivery. */
export const isSelfPick = (order) => Boolean(order?.delivery?.selfPick);

/** Home delivery with a rider assigned — balance is collected as Cash on Delivery. */
export const isCashOnDelivery = (order) => Boolean(order?.delivery && !order.delivery.selfPick && order.delivery.riderId);

/** The rider went out with the clothes, so the customer's cash can be with them. Before that all money is the shop's. */
export const canHoldCash = (order) => isCashOnDelivery(order) && ['out_for_delivery', 'delivered', 'completed'].includes(order.status);

/** Order cash a rider took that the shop has not received yet ("Received from rider" not pressed). */
export const heldOrderCash = (payments, orderId, riderId = null) => payments
  .filter((p) => p.kind === 'order' && p.orderId === orderId && isHeldByRider(p) && (!riderId || p.heldBy === riderId))
  .reduce((a, p) => a + Number(p.amount || 0), 0);

/**
 * Cash on Delivery the shop does not have yet, for one rider or (without riderId) for all of them:
 * balances on orders sent out for delivery (not before), plus cash a rider collected but has not handed over.
 * acceptedOnly leaves out deliveries the rider has not accepted yet (the rider's own login).
 */
export function codToCollect(orders, riderId = null, payments = [], acceptedOnly = false) {
  const held = new Map();
  for (const p of payments) {
    if (p.kind !== 'order' || !p.orderId || !isHeldByRider(p) || (riderId && p.heldBy !== riderId)) continue;
    held.set(p.orderId, (held.get(p.orderId) ?? 0) + Number(p.amount || 0));
  }
  const due = orders.filter((o) => canHoldCash(o) && (!riderId || (o.delivery.riderId === riderId && !(acceptedOnly && needsAccept(o.delivery))))
    && balanceDue(o) > 0);
  const sum = (list) => list.reduce((a, o) => a + balanceDue(o), 0);
  const delivered = sum(due.filter((o) => ['delivered', 'completed'].includes(o.status)));
  const toCollect = sum(due);
  const withRider = [...held.values()].reduce((a, v) => a + v, 0);
  const count = new Set([...due.map((o) => o.id), ...held.keys()]).size;
  // One row per order, for lists: what is still to collect on it and what a rider holds.
  const owed = new Map(due.map((o) => [o.id, balanceDue(o)]));
  const rows = [...new Set([...owed.keys(), ...held.keys()])]
    .map((orderId) => ({ orderId, amount: (owed.get(orderId) ?? 0) + (held.get(orderId) ?? 0), held: held.get(orderId) ?? 0 }));
  return { total: toCollect + withRider, delivered, open: toCollect - delivered, withRider, count, rows };
}

export function nextStatus(order) {
  switch (order.status) {
    case 'scheduled': return 'received';
    case 'received': return 'at_warehouse';
    case 'at_warehouse': return 'washing';
    case 'washing': return 'wash_completed';
    case 'wash_completed': return 'ready';
    case 'ironing': return 'ready';
    // Washed: the customer collects them, or a rider delivers them.
    case 'ready':
    case 'at_store': return collectsFromShop(order) ? 'delivered' : 'out_for_delivery';
    case 'out_for_delivery': return 'delivered';
    case 'delivered': return 'completed';
    default: return null;
  }
}

const NEXT_ACTION_LABEL = {
  scheduled: 'Clothes arrived',
  received: 'Send to warehouse',
  at_warehouse: 'Send to washing',
  washing: 'Ready',
  wash_completed: 'Send back to warehouse',
  ironing: 'Send back to warehouse',
  ready: 'Send for delivery',
  at_store: 'Send for delivery',
  out_for_delivery: 'Mark delivered',
  delivered: 'Mark completed',
};

/** Text of the main button, matching nextStatus. */
export function nextActionLabel(order) {
  const next = nextStatus(order);
  if (['ready', 'at_store'].includes(order.status) && next === 'delivered') return 'Self picked up';
  return NEXT_ACTION_LABEL[order.status];
}

export const PAYMENT_METHODS = [
  { key: 'cash', label: 'Cash' },
  { key: 'esewa', label: 'eSewa', online: true },
  { key: 'khalti', label: 'Khalti', online: true },
  { key: 'bank', label: 'Bank transfer', online: true },
  { key: 'wallet', label: 'Wallet' },
];
// eSewa, Khalti and bank are shown together under one "Online" choice (components/common/MethodPicker.jsx).
export const ONLINE_METHODS = PAYMENT_METHODS.filter((m) => m.online).map((m) => m.key);
// UPI and card can no longer be chosen; the labels stay for old records and backups.
export const PAYMENT_METHOD_LABEL = {
  upi: 'UPI', card: 'Card', ...Object.fromEntries(PAYMENT_METHODS.map((m) => [m.key, m.label])),
};

export const PAYMENT_STATUS_META = {
  paid: { label: 'Paid', tone: 'green' },
  partial: { label: 'Partially paid', tone: 'amber' },
  unpaid: { label: 'Unpaid', tone: 'red' },
  plan: { label: 'Covered by plan', tone: 'teal' },
  cod: { label: 'COD · with rider', tone: 'amber' },
};

/**
 * Badge for an order's payment; a bill fully covered by a monthly plan is not shown as "Paid",
 * and cash still with the rider is shown as COD until the shop receives it.
 */
export function paymentBadge(order, payments = []) {
  if (order.status !== 'cancelled' && heldOrderCash(payments, order.id) > 0) return PAYMENT_STATUS_META.cod;
  const covered = order.subscriptionId && order.items.length > 0 && Number(order.total || 0) === 0;
  return PAYMENT_STATUS_META[covered ? 'plan' : paymentStatus(order)];
}

export const ROLES = [
  { key: 'owner', label: 'Owner' },
  { key: 'manager', label: 'Manager' },
  { key: 'counter', label: 'Counter staff' },
  { key: 'operator', label: 'Wash & iron operator' },
  { key: 'rider', label: 'Pickup & delivery rider' },
  { key: 'warehouse', label: 'Warehouse staff' },
  { key: 'washing', label: 'Washing staff' },
];
/** These logins open only the portal of their place; the same list is in Backend/src/utils/util.js. */
export const PLACE_ROLES = ['warehouse', 'washing'];
export const ROLE_LABEL = Object.fromEntries(ROLES.map((r) => [r.key, r.label]));

export const GARMENT_CATEGORIES = ['Men', 'Women', 'Kids', 'Household', 'Shoes & bags', 'Hotel'];

export const EXPENSE_CATEGORIES = [
  'Rent', 'Electricity', 'Water', 'Salary', 'Supplies', 'Maintenance', 'Fuel & transport', 'Marketing', 'Miscellaneous',
];

export const ATTENDANCE_STATUS = [
  { key: 'present', label: 'Present', tone: 'green' },
  { key: 'half', label: 'Half day', tone: 'amber' },
  { key: 'leave', label: 'On leave', tone: 'blue' },
  { key: 'absent', label: 'Absent', tone: 'red' },
];
export const ATTENDANCE_META = Object.fromEntries(ATTENDANCE_STATUS.map((a) => [a.key, a]));

export const TASK_PRIORITY = [
  { key: 'high', label: 'High', tone: 'red' },
  { key: 'medium', label: 'Medium', tone: 'amber' },
  { key: 'low', label: 'Low', tone: 'gray' },
];
export const TASK_PRIORITY_META = Object.fromEntries(TASK_PRIORITY.map((p) => [p.key, p]));

export const SERVICE_TONES = ['blue', 'teal', 'purple', 'amber', 'green', 'orange', 'red', 'gray'];

// Permission keys match nav item keys. Owners always get everything.
export const PERMISSION_KEYS = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'pos', label: 'New order (counter)' },
  { key: 'orders', label: 'Orders' },
  { key: 'delivery', label: 'Delivery & riders' },
  { key: 'customers', label: 'Customers & subscriptions' },
  { key: 'services', label: 'Services & prices' },
  { key: 'inventory', label: 'Inventory' },
  { key: 'staff', label: 'Staff' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'tasks', label: 'Tasks' },
  { key: 'payments', label: 'Payments' },
  { key: 'expenses', label: 'Expenses' },
  { key: 'reports', label: 'Reports' },
  { key: 'settings', label: 'Settings' },
];

/**
 * Subscriber IDs for display: S001, S002, ... in the order customers took their first plan
 * (earliest subscription `createdAt`, else `startDate`). Cancelled plans count, and subscriptions
 * are never deleted, so a customer keeps the same ID. Returns Map customerId -> ID.
 */
export function subscriberIds(subscriptions = []) {
  const first = new Map();
  for (const s of subscriptions) {
    const at = s.createdAt || (s.startDate ? `${s.startDate}T00:00:00` : '');
    const prev = first.get(s.customerId);
    if (prev === undefined || at < prev) first.set(s.customerId, at);
  }
  const ordered = [...first.entries()].sort((a, b) => a[1].localeCompare(b[1]) || String(a[0]).localeCompare(String(b[0])));
  return new Map(ordered.map(([id], i) => [id, `S${String(i + 1).padStart(3, '0')}`]));
}

/**
 * Display ID for every customer: the subscriber ID (S001, ...) for anyone who has ever taken a plan,
 * else C001, C002, ... by the customer's place among all customers in the order they were added
 * (`createdAt`). Numbering counts every customer, so a C ID does not change when someone else takes
 * a plan (it leaves gaps instead). Orders are shown by this ID too. Returns Map customerId -> ID.
 * A rider receives only some customers, so the server sends `displayId` with each of them.
 * Mirrors Backend/src/utils/customerIds.js.
 */
export function customerIds(customers = [], subscriptions = []) {
  const subs = subscriberIds(subscriptions);
  const ordered = [...customers].sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')) || String(a.id).localeCompare(String(b.id)));
  return new Map(ordered.map((c, i) => [c.id, c.displayId ?? subs.get(c.id) ?? `C${String(i + 1).padStart(3, '0')}`]));
}
