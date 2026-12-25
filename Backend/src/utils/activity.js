import { ORDER_STATUS_KEYS, formatSlot, isPlainObject, uid, nowIso } from './util.js';
import { customerIds } from './customerIds.js';

/**
 * The activity log. Every save compares the workspace before and after it, and writes one entry:
 * a title for the list, and every changed record with its old and new values for the detail window.
 * Values are saved as readable text, because names and records can be deleted later.
 */

/** The filter chip of each collection. Notifications are left out: they only repeat what happened. */
const KIND = {
  orders: 'orders', payments: 'money', expenses: 'money', subscriptions: 'plans', warehouseTrips: 'riders', riderEarnings: 'riders',
  customers: 'customers', pickupRequests: 'customers', messages: 'customers', inventory: 'stock', stockMoves: 'stock',
  staff: 'staff', attendance: 'staff', tasks: 'staff', services: 'prices', garments: 'prices', addons: 'prices', coupons: 'prices', plans: 'prices',
};
export const ACTIVITY_KINDS = [...new Set(Object.values(KIND)), 'settings'];

const NOUN = {
  orders: 'Order', payments: 'Payment', expenses: 'Expense', subscriptions: 'Customer plan', warehouseTrips: 'Rider trip', riderEarnings: 'Rider earning', customers: 'Customer',
  pickupRequests: 'Website request', messages: 'Message', inventory: 'Stock item', stockMoves: 'Stock movement', staff: 'Staff', attendance: 'Attendance',
  tasks: 'Task', services: 'Service', garments: 'Garment', addons: 'Add-on', coupons: 'Coupon', plans: 'Plan on sale',
};
// One save can change several records; the first of these names the entry.
const RANK = ['orders+', 'subscriptions', 'payments', 'warehouseTrips', 'orders', 'stockMoves', 'expenses', 'pickupRequests', 'customers', 'staff', 'attendance', 'tasks'];
const RIDER_WORK = ['riders', 'orders'];
const MAX_RECORDS = 100;
const CLEARED = 200; // more deleted records than this in one save is the data being cleared

// Same words as ORDER_STATUSES in frontend/src/utils/constants.js.
const STATUS_WORDS = Object.fromEntries(ORDER_STATUS_KEYS.map((key, i) => [key, [
  'Pickup scheduled', 'At store, not washed', 'At warehouse, not washed', 'Washing', 'Ready, at washing', 'Ironing & pressing',
  'Ready, at warehouse', 'Ready, at store', 'Out for delivery', 'Delivered', 'Completed', 'Cancelled',
][i]]));
const TRIP_WORDS = { to_warehouse: 'Take to warehouse', to_washing: 'Take to washing', from_washing: 'Bring washed clothes to warehouse', to_store: 'Bring to store' };
const METHOD_WORDS = { cash: 'Cash', esewa: 'eSewa', khalti: 'Khalti', bank: 'Bank', wallet: 'Wallet' };

const MONEY = new Set(['total', 'paid', 'amount', 'price', 'rate', 'salary', 'wallet', 'charge', 'extraCharge', 'deliveryChargeOverride', 'costPerUnit', 'minOrder', 'maxDiscount', 'delivery', 'extra', 'deliveryCharge', 'freeDeliveryAbove', 'pointValue', 'unitPrice']);
const STAFF_REFS = new Set(['riderId', 'staffId', 'assigneeId', 'by', 'createdBy', 'heldBy', 'assignedBy', 'doneBy', 'handledBy']);
const SKIP = new Set(['id', 'number', 'fixed', 'payFor', 'tripId', 'history', 'calls', 'nextNumber', 'pointsAwarded', 'read', 'tone']);
const TOTALS = new Set(['pieces', 'weight', 'discount', 'delivery', 'extra']);
const LABELS = {
  work: 'Work', riderRates: 'Own rate', riderPay: 'Rider pay', to_warehouse: 'Store to warehouse', to_washing: 'Warehouse to washing', from_washing: 'Washing to warehouse', itemId: 'Item', customerId: 'Customer', orderId: 'Order', subscriptionId: 'Plan', planId: 'Plan', planName: 'Plan', riderId: 'Rider', staffId: 'Staff', assigneeId: 'Given to',
  by: 'Done by', createdBy: 'Made by', heldBy: 'Cash with', assignedBy: 'Given by', doneBy: 'Finished by', handledBy: 'Handled by', at: 'Time', createdAt: 'Made on',
  dueAt: 'Due date', paidTo: 'Paid to', kgLimit: 'Kg in plan', pickupLimit: 'Pickups in plan', startDate: 'Starts', endDate: 'Ends', qty: 'Quantity',
  reorderLevel: 'Low stock value alert', costPerUnit: 'Cost per unit', joinedOn: 'Joined on', slot: 'Time', selfPick: 'Self pick', done: 'Finished', acceptedAt: 'Accepted',
  assignedAt: 'Given to rider', doneAt: 'Dropped', collectedPieces: 'Clothes counted by rider', couponCode: 'Coupon', deliveryChargeOverride: 'Delivery charge',
  rejected: 'Rejected by the rider', extraCharge: 'Extra service charge', extraChargeNote: 'Extra charge reason', cancelReason: 'Cancel reason', handover: 'Given to shop', active: 'Active', items: 'Items',
  in: 'In time', out: 'Out time', weight: 'Kg', pieces: 'Clothes', kg: 'Kg', totals: '', gstin: 'GST number', direction: 'Work', kind: 'Type', missed: 'Not delivered',
};

const words = (key) => {
  const text = key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const money = (n) => `Rs ${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Looks names up in the workspace after the save, else in the one before (for deleted records). */
function lookup(prev, next) {
  const maps = new Map();
  const find = (col, id) => {
    if (!maps.has(col)) maps.set(col, new Map([...prev[col], ...next[col]].map((r) => [r.id, r])));
    return maps.get(col).get(id);
  };
  const codes = customerIds(next.customers, next.subscriptions);
  const oldCodes = customerIds(prev.customers, prev.subscriptions);
  const code = (id) => codes.get(id) ?? oldCodes.get(id) ?? '';
  const customer = (id) => [code(id), find('customers', id)?.name].filter(Boolean).join(' ');
  return { find, code, customer, staff: (id) => find('staff', id)?.name ?? '' };
}

function itemText(x, look) {
  if (x.orderId) {
    const pieces = x.brought ?? x.pieces;
    return `${look.customer(x.customerId)}${pieces ? ` ${pieces} pcs` : ''}${x.left ? ' (left behind)' : ''}`;
  }
  const amount = Number(x.weight) > 0 ? `${x.weight} kg${x.qty ? `, ${x.qty} pcs` : ''}` : `× ${x.qty ?? 1}`;
  const clothes = x.clothes?.length ? ` (${x.clothes.map((c) => `${c.name} × ${c.qty}`).join(', ')})` : '';
  return `${look.find('services', x.serviceId)?.name ?? ''} ${x.name ?? ''} ${amount}${clothes}`.trim();
}

/** One value as text. Dates stay as saved; the page shows them in its own calendar style. */
function valueText(col, key, value, look) {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (STAFF_REFS.has(key)) return look.staff(value);
  if (key === 'customerId') return look.customer(value);
  if (key === 'orderId') return look.customer(look.find('orders', value)?.customerId);
  if (key === 'subscriptionId' || key === 'endedBy') return look.find('subscriptions', value)?.planName ?? '';
  if (key === 'planId') return look.find('plans', value)?.name ?? '';
  if (key === 'itemId') return look.find('inventory', value)?.name ?? '';
  if (key === 'serviceId') return look.find('services', value)?.name ?? '';
  if (key === 'status' && col === 'orders') return STATUS_WORDS[value] ?? value;
  if (key === 'method') return METHOD_WORDS[value] ?? value;
  if (key === 'direction' && TRIP_WORDS[value]) return TRIP_WORDS[value];
  if (key === 'slot' || key === 'time') return formatSlot(value);
  if (typeof value === 'number' && MONEY.has(key)) return money(value);
  if (['status', 'kind', 'role', 'outcome', 'category'].includes(key) && /^[a-z_]+$/.test(value)) return words(value);
  return String(value);
}

/** A record as readable rows: "Pickup · Rider" -> "Ram". */
function rowsOf(col, record, look) {
  const rows = new Map();
  const walk = (value, key, path) => {
    if (path.length === 1 && (SKIP.has(key) || (key === 'totals' && !value))) return;
    if (path[0] === 'totals' && path.length === 2 && !TOTALS.has(key)) return;
    if (key === 'discountType' && !record.discountValue) return; // a kind without an amount says nothing
    if (path.join('.') === 'totals.delivery') {
      rows.set('Pickup and delivery charge', money(value));
      return;
    }
    if (path[0] === 'prices' && path.length === 2) {
      rows.set(`Price · ${look.find('services', key)?.name ?? key}`, value === null || value === '' ? '' : money(value));
      return;
    }
    if (Array.isArray(value)) {
      const text = value.map((x) => (!isPlainObject(x) ? String(x) : x.reason ? x.reason : itemText(x, look))).join('\n');
      rows.set(labelOf(path), text);
    } else if (isPlainObject(value)) Object.entries(value).forEach(([k, v]) => walk(v, k, [...path, k]));
    else rows.set(labelOf(path), valueText(col, key, value, look));
  };
  Object.entries(record ?? {}).forEach(([key, value]) => walk(value, key, [key]));
  return rows;
}
const labelOf = (path) => path.map((key) => LABELS[key] ?? words(key)).filter(Boolean).join(' · ');

/** Changed values only; a new or deleted record gives all its values. */
function fieldsOf(col, before, after, look) {
  const a = rowsOf(col, before, look);
  const b = rowsOf(col, after, look);
  const fields = [...new Set([...b.keys(), ...a.keys()])]
    .map((label) => ({ label, from: a.get(label) ?? '', to: b.get(label) ?? '' }))
    .filter((f) => f.from !== f.to && (before && after ? true : !['No', '0', 'Rs 0'].includes(f.from || f.to)));
  // Order history and calls only grow: show what was added.
  const added = (key) => (after?.[key] ?? []).slice(0, Math.max(0, (after?.[key]?.length ?? 0) - (before?.[key]?.length ?? 0)));
  if (col === 'orders' && after) newHistory(before, after).forEach((h) => h.note && fields.push({ label: 'Note', from: '', to: h.note }));
  if (col === 'customers') added('calls').forEach((call) => rowsOf(col, call, look).forEach((to, label) => to && fields.push({ label: `Call · ${label}`, from: '', to })));
  return fields;
}
const newHistory = (before, after) => (after.history ?? []).slice(before?.history?.length ?? 0);

/** What happened to one record: { title, text, quiet }. quiet = a side effect of the main change (paid amount, stock left). */
function eventOf(change, look, all) {
  const { col, before, after } = change;
  const r = after ?? before;
  const noun = NOUN[col];
  const who = r.customerId ? look.customer(r.customerId) : '';
  const became = (key) => Boolean(after?.[key]) && !before?.[key];
  const join = (...parts) => parts.filter(Boolean).join(' · ');
  const plain = (text) => ({ title: `${noun} ${!before ? 'added' : !after ? 'deleted' : 'changed'}`, text });

  if (col === 'orders') {
    if (!before) return { title: r.status === 'scheduled' ? 'Pickup booked' : 'New order', text: join(who, r.total > 0 && money(r.total)) };
    if (!after) return plain(join(who, money(r.total)));
    const note = newHistory(before, after).at(-1)?.note ?? '';
    if (before.status !== after.status) {
      const title = { cancelled: 'Order cancelled', delivered: 'Order delivered', completed: 'Order completed', out_for_delivery: 'Sent for delivery' }[after.status];
      return { title: title ?? `Order moved: ${STATUS_WORDS[after.status]}`, text: join(who, note) };
    }
    if (/ rejected: /.test(note)) return { title: 'Rider rejected work', text: join(who, note), kinds: RIDER_WORK };
    for (const leg of ['pickup', 'delivery']) {
      const [a, b] = [before[leg], after[leg]];
      if (b?.riderId && b.riderId !== a?.riderId) return { title: `${words(leg)} rider chosen`, text: join(who, look.staff(b.riderId)), kinds: RIDER_WORK };
      if (b?.acceptedAt && !a?.acceptedAt) return { title: `Rider accepted ${leg}`, text: join(who, look.staff(b.riderId)), kinds: RIDER_WORK };
      if (leg === 'pickup' && b?.done && !a?.done) return { title: 'Clothes picked up', text: join(who, look.staff(b.riderId)), kinds: RIDER_WORK };
    }
    const onlyPaid = same({ ...before, paid: 0 }, { ...after, paid: 0 });
    return { title: onlyPaid ? 'Paid amount changed' : 'Order edited', text: join(who, onlyPaid && money(after.paid)), quiet: onlyPaid };
  }
  if (col === 'payments') {
    const text = join(who, money(r.amount), METHOD_WORDS[r.method]);
    if (!before) return { title: { refund: 'Money refunded', topup: 'Wallet top-up', subscription: 'Plan money received' }[r.kind] ?? 'Money received', text };
    if (after?.handover && !before.handover) return { title: 'Cash received from rider', text: join(look.staff(r.heldBy), text) };
    return plain(text);
  }
  if (col === 'subscriptions') {
    const text = join(who, r.planName, money(r.price));
    if (!before) return { title: 'Plan sold', text };
    if (after?.status === 'cancelled' && before.status !== 'cancelled') return { title: 'Customer plan cancelled', text: join(text, r.cancelReason) };
    return plain(text);
  }
  if (col === 'warehouseTrips') {
    const text = join(look.staff(r.riderId), TRIP_WORDS[r.direction], `${r.items.length} ${r.items.length === 1 ? 'order' : 'orders'}`);
    if (!before) return { title: 'Work given to rider', text };
    if (!after) {
      // A rejected trip is deleted; its orders already say who rejected it and why.
      const rejected = all.some((c) => c.col === 'orders' && c.before && c.after && newHistory(c.before, c.after).some((h) => h.rejectedTrip));
      return { title: rejected ? 'Rejected trip removed' : 'Rider trip cancelled', text, quiet: rejected };
    }
    if (became('doneAt')) return { title: { to_washing: 'Clothes reached washing', to_store: 'Clothes reached store' }[r.direction] ?? 'Clothes reached warehouse', text };
    if (became('acceptedAt')) return { title: 'Rider accepted work', text };
    return plain(text);
  }
  if (col === 'customers') {
    const text = join(look.customer(r.id), r.phone);
    if (before && after) {
      if ((after.calls?.length ?? 0) > (before.calls?.length ?? 0)) return { title: 'Call logged', text: join(text, after.calls[0].outcome && words(after.calls[0].outcome), after.calls[0].note) };
      const rest = (c) => ({ ...c, wallet: 0, points: 0 });
      if (same(rest(before), rest(after))) return { title: 'Wallet or points changed', text, quiet: true };
    }
    return plain(text);
  }
  if (col === 'stockMoves') return { title: r.qty >= 0 ? 'Stock added' : 'Stock used', text: join(look.find('inventory', r.itemId)?.name, `${Math.abs(r.qty)} ${look.find('inventory', r.itemId)?.unit ?? ''}`.trim(), r.reason) };
  if (col === 'inventory' && before && after && same({ ...before, qty: 0 }, { ...after, qty: 0 })) return { title: 'Stock left changed', text: join(r.name, `${after.qty} ${r.unit}`), quiet: true };
  if (col === 'attendance') return { title: before ? 'Attendance changed' : 'Attendance marked', text: join(look.staff(r.staffId), r.date, words(r.status)) };
  if (col === 'tasks' && became('done')) return { title: 'Task done', text: r.title };
  if (col === 'pickupRequests') return { title: before ? 'Website request changed' : 'Website pickup request', text: join(r.name, r.phone, words(r.status ?? '')) };
  if (col === 'riderEarnings') return { title: before ? 'Rider earning changed' : 'Rider earned', text: join(look.staff(r.riderId), who, words(r.work), money(r.amount)), quiet: true };
  if (col === 'expenses') return plain(join(r.category, money(r.amount), r.paidTo));
  return plain(r.name ?? r.title ?? r.code ?? r.text ?? '');
}

const rankOf = (c) => {
  const i = RANK.indexOf(!c.before && c.col === 'orders' ? 'orders+' : c.col);
  return i === -1 ? RANK.length : i;
};

function entry(actor, fields) {
  return { id: uid('act'), at: nowIso(), actorId: actor?.id ?? '', actorName: actor?.name ?? 'System', actorRole: actor?.role ?? '', also: [], changes: [], more: 0, customer: null, target: null, ...fields };
}

/** One entry for a save, or null when nothing people care about changed. */
export function describeActivity(prev, next, actor) {
  const changes = [];
  Object.keys(KIND).forEach((col) => {
    if (same(prev[col], next[col])) return;
    const before = new Map(prev[col].map((r) => [r.id, r]));
    const after = new Map(next[col].map((r) => [r.id, r]));
    after.forEach((r, id) => { if (!before.has(id) || !same(before.get(id), r)) changes.push({ col, before: before.get(id), after: r }); });
    before.forEach((r, id) => { if (!after.has(id)) changes.push({ col, before: r }); });
  });
  const look = lookup(prev, next);
  const settings = rowsDiff(prev.settings, next.settings, look);
  if (!changes.length && !settings.length) return null;

  const removed = changes.filter((c) => !c.after);
  if (removed.length > CLEARED) {
    return entry(actor, { title: 'Data cleared', text: countText(removed), kinds: [...new Set(removed.map((c) => KIND[c.col]))], more: removed.length });
  }
  changes.sort((a, b) => rankOf(a) - rankOf(b));
  const events = changes.map((c) => ({ ...eventOf(c, look, changes), change: c }));
  const loud = events.filter((e) => !e.quiet);
  const shown = loud.length ? loud : events;
  const first = shown[0];
  const alike = first ? shown.filter((e) => e.title === first.title) : [];
  const record = first ? first.change.after ?? first.change.before : null;
  const customerId = first && alike.length === 1 ? (first.change.col === 'customers' ? record.id : record.customerId) : null;
  const customer = customerId ? look.find('customers', customerId) : null;
  const kinds = [...new Set([...shown.flatMap((e) => e.kinds ?? KIND[e.change.col]), ...(settings.length ? ['settings'] : [])])];
  return entry(actor, {
    title: first ? `${first.title}${alike.length > 1 ? ` (${alike.length})` : ''}` : 'Settings changed',
    text: first
      ? `${alike.slice(0, 4).map((e) => e.text).join(', ')}${alike.length > 4 ? ` and ${alike.length - 4} more` : ''}`
      : settings.slice(0, 3).map((f) => f.label).join(', '),
    also: [...new Set(shown.map((e) => e.title))].slice(1),
    kinds,
    customer: customer ? { id: customer.id, code: look.code(customer.id), name: customer.name, phone: customer.phone ?? '' } : null,
    orderId: alike.length === 1 ? (first.change.col === 'orders' ? record.id : record.orderId ?? null) : null,
    changes: [
      ...events.slice(0, MAX_RECORDS).map((e) => ({ title: e.title, text: e.text, isNew: !e.change.before, fields: fieldsOf(e.change.col, e.change.before, e.change.after, look) })),
      ...(settings.length ? [{ title: 'Settings changed', text: '', isNew: false, fields: settings }] : []),
    ],
    more: Math.max(0, events.length - MAX_RECORDS),
  });
}

function rowsDiff(before, after, look) {
  return same(before, after) ? [] : fieldsOf('settings', withoutCounter(before), withoutCounter(after), look);
}
// The next order number moves with every order.
const withoutCounter = ({ billing: { nextNumber, ...billing } = {}, ...rest }) => ({ ...rest, billing });

const countText = (changes) => {
  const counts = new Map();
  changes.forEach((c) => counts.set(c.col, (counts.get(c.col) ?? 0) + 1));
  return [...counts].map(([col, n]) => `${words(col)} ${n}`).join(' · ');
};

/** A backup was restored: every list is replaced, so only the new sizes are kept. */
export function describeReplace(next, actor) {
  return entry(actor, {
    title: 'Backup restored',
    text: 'All shop data was replaced from a backup file',
    kinds: ['settings'],
    changes: [{ title: 'Records after the restore', text: '', isNew: true, fields: Object.keys(KIND).filter((col) => next[col].length).map((col) => ({ label: words(col), from: '', to: String(next[col].length) })) }],
  });
}

/** Words the search box looks through. */
export const searchText = (a) => [a.title, a.text, ...a.also, a.actorName, a.customer?.code, a.customer?.name, a.customer?.phone].filter(Boolean).join(' ').slice(0, 2000);
