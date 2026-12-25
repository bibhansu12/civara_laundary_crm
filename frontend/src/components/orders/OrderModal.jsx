import { Fragment, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle, Check, MapPin, PackageCheck, Pencil, Printer, Tags, Trash2, Truck, UserRound, Wallet, Zap,
} from 'lucide-react';
import { Modal } from '../common/Modal';
import MissedDeliveryModal from './MissedDeliveryModal';
import DropPickupModal from './DropPickupModal';
import { AssignTripModal } from './WarehouseTrips';
import StatusBadge from '../common/StatusBadge';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../hooks/useAuth';
import {
  ORDER_STATUS_META, ORDER_STATUSES, paymentBadge, PAYMENT_METHOD_LABEL,
  listStatus, REJECTED_LABEL, collectsFromShop, nextStatus, nextActionLabel, isSelfPick, isCashOnDelivery, canHoldCash, needsAccept, openTripOf, tripOrders, tripWhen, nextTrip, TRIP_META, lineTags, orderAddress, shownKg,
} from '../../utils/constants';
import { formatCurrency, formatDate, formatDateTime, isOverdue, dateKey, formatSlot, toTimeInput } from '../../utils/format';
import { balanceDue, lineTotal, tripFees } from '../../utils/pricing';
import { printReceipt, printTags } from '../../utils/print';
import { currentSubscription, subscriptionUsage } from '../../utils/subscriptions';

/** "16:30" for a delivery with one time; '' for a slot such as "08:00 – 10:00" or no time. */
const exactTime = (slot) => (/^\d\d:\d\d$/.test(slot ?? '') ? slot : '');

/** Text box that saves on blur (or Enter). */
function SaveField({ value, placeholder, disabled, label, maxLength = 300, onSave }) {
  const [text, setText] = useState(value || '');
  useEffect(() => { setText(value || ''); }, [value]);
  const commit = () => {
    const next = text.trim();
    if (next !== (value || '')) onSave(next);
  };
  return (
    <input
      className="input input-sm"
      value={text}
      placeholder={placeholder}
      disabled={disabled}
      maxLength={maxLength}
      aria-label={label}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    />
  );
}

/**
 * Charge of one run, typed by hand; empty means the usual one. Saves on blur (or Enter),
 * and the rider on that run is told. onSave gets a number, null (usual) or undefined (not valid).
 */
function ChargeField({ label, saved, now, disabled, onSave }) {
  const [text, setText] = useState(String(saved));
  useEffect(() => { setText(String(saved)); }, [saved]);
  const commit = () => {
    const raw = text.trim();
    if (raw === String(saved)) return;
    const value = raw === '' ? null : Number(raw);
    if (value !== null && (!Number.isFinite(value) || value < 0 || value > 100000)) {
      setText(String(saved));
      onSave(undefined);
      return;
    }
    onSave(value === null ? null : Math.round(value));
  };
  return (
    <label className="od-field">
      <span>{label}</span>
      <input
        className="input input-sm"
        type="number"
        inputMode="numeric"
        min="0"
        step="1"
        value={text}
        placeholder={`Usual: ${formatCurrency(now)}`}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      />
    </label>
  );
}

const PIECES_SHOWN = 3;

/** One row per piece of an item with its tag number; the first few, then the rest on "Show more". `tag` is the one searched for. */
function PieceRows({ pieces, tag }) {
  const found = pieces.findIndex((c) => tag && c.tag.toLowerCase() === tag.toLowerCase());
  const [open, setOpen] = useState(found >= PIECES_SHOWN);
  const foundRow = useRef(null);
  useEffect(() => { foundRow.current?.scrollIntoView({ block: 'center' }); }, []);
  const hidden = pieces.length - PIECES_SHOWN;
  return (
    <>
      {(open ? pieces : pieces.slice(0, PIECES_SHOWN)).map((c, i) => (
        <tr key={c.tag} ref={i === found ? foundRow : undefined} className={`om-piece ${i === found ? 'is-found' : ''}`}>
          <td>{i + 1}. {c.name || 'Clothes'}</td>
          <td className="num"><span className="om-tag">Tag {c.tag}</span></td>
          <td colSpan={2} />
        </tr>
      ))}
      {hidden > 0 && (
        <tr className="om-piece">
          <td colSpan={4}>
            <button type="button" className="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show less' : `Show more (${hidden})`}</button>
          </td>
        </tr>
      )}
    </>
  );
}

/** One order in a window in the middle of the screen: details, items and money, then pickup and delivery. */
export default function OrderModal({ orderId, tag = '', onClose }) {
  const store = useStore();
  const { db } = store;
  const ui = useUI();
  const { can } = useAuth();
  const navigate = useNavigate();
  const [sending, setSending] = useState(false);
  const [missing, setMissing] = useState(false);
  const [dropping, setDropping] = useState(false);
  const order = db.orders.find((o) => o.id === orderId);

  if (!order) {
    return (
      <Modal open onClose={onClose} title="Order not found">
        <div className="empty-state">This order was deleted.</div>
      </Modal>
    );
  }

  const customer = db.customers.find((c) => c.id === order.customerId);
  const staffName = (id) => db.staff.find((s) => s.id === id)?.name ?? '—';
  const riders = db.staff.filter((s) => s.role === 'rider' && s.active);
  const stage = listStatus(order, Object.fromEntries(db.staff.map((s) => [s.id, s.name])), db.warehouseTrips);
  const trips = db.warehouseTrips.filter((t) => tripOrders(t).some((x) => x.orderId === order.id)).reverse(); // oldest first
  const pay = paymentBadge(order, db.payments);
  const due = balanceDue(order);
  const orderPlan = order.subscriptionId ? db.subscriptions.find((s) => s.id === order.subscriptionId) ?? null : null;
  const availablePlan = order.subscriptionId ? null : currentSubscription(db.subscriptions, order.customerId);
  const next = nextStatus(order);
  const payments = db.payments.filter((p) => p.orderId === order.id);
  const selfPick = isSelfPick(order);
  const isCod = isCashOnDelivery(order);
  const riderOut = canHoldCash(order); // before this the shop takes money like any other payment
  const closed = ['delivered', 'completed', 'cancelled'].includes(order.status);
  const legLocked = order.status === 'cancelled';
  const canAddDelivery = !['delivered', 'completed', 'cancelled'].includes(order.status);

  const handedOver = collectsFromShop(order);
  const statusName = (key) => ORDER_STATUS_META[key].label;

  const moveTo = (target, note) => {
    store.setOrderStatus(order.id, target, note);
    ui.toast(`${store.orderCode(order)} → ${statusName(target)}`);
  };

  const stopTrip = async (trip) => {
    const others = trip.items.length - 1;
    const ok = await ui.confirm({ title: 'Cancel this trip?', message: `The clothes stay where they are and are taken off ${staffName(trip.riderId)}.${others > 0 ? ` ${others} other order${others > 1 ? 's' : ''} on this trip too.` : ''}`, confirmLabel: 'Cancel trip', cancelLabel: 'Keep' });
    if (!ok) return;
    try {
      await store.cancelTrip(trip.id);
      ui.toast('Trip cancelled');
    } catch (err) {
      ui.toast(err.message, 'error');
    }
  };

  const advance = async (target) => {
    if (target === 'received' && order.items.length === 0) {
      ui.toast('Add the garments first — opening the order at the counter.', 'info');
      onClose();
      navigate(`/pos/${order.id}`);
      return;
    }
    if (target === 'ready' && !order.rack) {
      const rack = await ui.prompt({ title: 'Where is it stored?', label: 'Rack / shelf', placeholder: 'e.g. A-12', confirmLabel: 'Mark ready', defaultValue: '' });
      if (rack === null) return;
      if (rack) store.update('orders', order.id, { rack: rack.toUpperCase() });
    }
    if (order.delivery && !order.delivery.selfPick && !order.delivery.riderId && (target === 'out_for_delivery' || target === 'delivered')) {
      ui.toast('Assign a rider or choose Self pick first.', 'warning');
      return;
    }
    if (['out_for_delivery', 'delivered'].includes(target) && !collectsFromShop(order) && needsAccept(order.delivery)) {
      ui.toast(`${staffName(order.delivery.riderId)} has not accepted this delivery yet.`, 'warning');
      return;
    }
    if ((target === 'delivered' || target === 'completed') && due > 0) {
      const markTarget = () => moveTo(target);
      const markUnpaid = () => moveTo(target, `Payment pending: ${formatCurrency(due)}`);
      if (isCod) {
        // Rider delivery: balance is collected on delivery by any method (now or later).
        const ok = await ui.confirm({
          title: 'Payment on delivery',
          message: `${formatCurrency(due)} is payable on delivery, by cash, online or wallet. Collect it now, or collect later from the order.`,
          confirmLabel: 'Collect now',
          cancelLabel: 'Collect later',
          tone: 'primary',
          dismissValue: null,
        });
        if (ok === null) return;
        if (ok) ui.openPayment({ orderId: order.id, requireFull: true, cod: true, onDone: markTarget });
        else markUnpaid();
        return;
      }
      if (!selfPick) {
        // No delivery set: the shop may hand over now and keep the balance due.
        const ok = await ui.confirm({
          title: `${formatCurrency(due)} not paid yet`,
          message: order.status === 'delivered'
            ? 'Collect it now, or complete the order and collect later. The balance stays due on the order.'
            : 'Collect it now, or hand over and collect later. If the customer will pay the rider, close this and assign a rider under Delivery.',
          confirmLabel: 'Collect now',
          cancelLabel: 'Pay later',
          tone: 'primary',
          dismissValue: null,
        });
        if (ok === null) return;
        if (ok) ui.openPayment({ orderId: order.id, requireFull: true, onDone: markTarget });
        else markUnpaid();
        return;
      }
      // Self pick: full payment is mandatory before handover.
      ui.toast(`Collect ${formatCurrency(due)} before handing over this order.`, 'info');
      ui.openPayment({ orderId: order.id, requireFull: true, onDone: markTarget });
      return;
    }
    moveTo(target);
  };

  const cancel = async () => {
    const reason = await ui.prompt({ title: `Cancel ${store.orderCode(order)}?`, label: 'Reason', placeholder: 'e.g. Customer changed plans', confirmLabel: 'Cancel order', tone: 'danger', required: true });
    if (!reason) return;
    store.cancelOrder(order.id, reason);
    ui.toast('Order cancelled', 'warning');
  };

  const remove = async () => {
    const ok = await ui.confirm({ title: `Delete ${store.orderCode(order)}?`, message: 'The order and its payments are removed for good. This cannot be undone.', confirmLabel: 'Delete order' });
    if (!ok) return;
    store.deleteOrder(order.id);
    ui.toast('Order deleted', 'warning');
    onClose();
  };

  const markPickedUp = async () => {
    try {
      await store.riderAction(order.id, 'picked-up');
      ui.toast('Picked up · coming to warehouse');
    } catch (err) {
      ui.toast(err.message || 'Could not save.', 'error');
    }
  };

  // Defaults when a walk-in/counter order is given home delivery from the drawer.
  const newDeliveryLeg = () => ({
    date: order.dueAt ? dateKey(order.dueAt) : dateKey(new Date()),
    slot: db.settings.slots[0] ?? '',
    address: customer?.address ?? '',
    riderId: '',
    selfPick: false,
    done: false,
  });

  const setLeg = (leg, patch) => store.update('orders', order.id, {
    [leg]: { ...(order[leg] ?? (leg === 'delivery' ? newDeliveryLeg() : {})), ...patch },
  });

  const assignRider = (leg, value) => {
    const addingDelivery = leg === 'delivery' && !order.delivery;
    // The server notes the time and asks the rider to accept; shown here at once.
    const asked = { riderId: value, assignedAt: value ? new Date().toISOString() : undefined, acceptedAt: null, rejected: undefined };
    if (leg === 'delivery') setLeg(leg, { ...asked, selfPick: false });
    else setLeg(leg, asked);
    const base = addingDelivery
      ? 'Rider assigned · home delivery added'
      : value ? (order.status === 'completed' ? 'Rider updated' : 'Rider asked to accept') : 'Rider removed';
    ui.toast(base);
  };

  // Self pick: the customer collects from the shop, so full payment is taken right away.
  const toggleSelfPick = () => {
    if (order.delivery?.selfPick) {
      setLeg('delivery', { selfPick: false, riderId: '' });
      ui.toast('Self pick removed. Assign a rider for home delivery.');
      return;
    }
    if (due > 0) {
      ui.toast(`Self pick needs full payment of ${formatCurrency(due)} now.`, 'info');
      ui.openPayment({
        orderId: order.id,
        requireFull: true,
        onDone: () => {
          setLeg('delivery', { selfPick: true, riderId: '' });
          ui.toast('Self pick selected · payment received');
        },
      });
      return;
    }
    setLeg('delivery', { selfPick: true, riderId: '' });
    ui.toast('Self pick selected');
  };

  const printCtx = { code: store.orderCode(order), customer, services: db.services, addons: db.addons, settings: db.settings, plan: orderPlan ? { sub: orderPlan, usage: subscriptionUsage(orderPlan, db.orders) } : null };
  const doPrint = (fn) => {
    if (!fn(order, printCtx)) ui.toast('Allow pop-ups for this site to print.', 'error');
  };

  // When each step happened, from the order's own history.
  const stamp = (test) => { const h = order.history.find(test); return h ? formatDateTime(h.at) : '—'; };
  const finished = ['delivered', 'completed'].includes(order.status);
  const locked = legLocked || finished;
  // Between store, warehouse and washing a rider carries the clothes, so that button asks for the rider and time.
  const openTrip = openTripOf(db.warehouseTrips, order);
  const tripNext = openTrip?.direction ?? nextTrip(order);
  const nextLabel = openTrip ? 'Change rider or time' : nextActionLabel(order);
  const fees = tripFees(order);

  /** Did the rider say yes or no to this run? */
  const riderAnswer = (leg) => {
    const run = order[leg];
    if (run?.rejected && !run.riderId) return <div className="leg-sub text-red">{staffName(run.rejected.riderId)} rejected{run.rejected.reason ? `: ${run.rejected.reason}` : ''} · {formatDateTime(run.rejected.at)}. Choose another rider.</div>;
    if (!run?.riderId || !run.assignedAt || (closed && !run.acceptedAt)) return null;
    if (run.acceptedAt) return <div className="leg-sub text-green">Accepted by {staffName(run.riderId)} · {formatDateTime(run.acceptedAt)}</div>;
    return (
      <div className="leg-sub text-amber">Waiting for {staffName(run.riderId)} to accept</div>
    );
  };

  const riderSelect = (leg) => (
    <label className="od-field">
      <span>Rider</span>
      <select className="input input-sm" value={order[leg]?.riderId || ''} disabled={legLocked} onChange={(e) => { if (e.target.value || order[leg]) assignRider(leg, e.target.value); }}>
        <option value="">Assign rider…</option>
        {riders.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
    </label>
  );

  const chargeField = (leg) => (
    <ChargeField
      label={leg === 'pickup' ? 'Pickup charge' : 'Delivery charge'}
      saved={order[leg].charge ?? ''}
      now={fees[leg]}
      disabled={closed}
      onSave={(value) => {
        if (value === undefined) { ui.toast('Enter a charge from 0 to 100000, or leave it empty.', 'warning'); return; }
        // The older single charge sits on the delivery (or on a pickup without delivery); a charge typed there replaces it.
        const replacesOld = order.deliveryChargeOverride != null && (leg === 'delivery' || !order.delivery);
        store.update('orders', order.id, { [leg]: { ...order[leg], charge: value }, ...(replacesOld ? { deliveryChargeOverride: null } : {}) });
        const name = leg === 'pickup' ? 'pickup' : 'delivery';
        ui.toast(value === null ? `Usual ${name} charge` : `${leg === 'pickup' ? 'Pickup' : 'Delivery'} charge ${formatCurrency(value)}`);
      }}
    />
  );

  const row = (label, value) => <><dt>{label}</dt><dd>{value}</dd></>;
  const sumRow = (label, value, className = '') => (
    <tr className={className}><td colSpan={3} className="num">{label}</td><td className="num">{value}</td></tr>
  );

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      autoFocus={false}
      title={`${store.orderCode(order)} · ${customer?.name ?? 'Unknown customer'}`}
      footer={
        <div className="drawer-actions">
          <button type="button" className="btn btn-sm" onClick={() => doPrint(printReceipt)} disabled={!order.items.length}><Printer size={15} /> Receipt</button>
          <button type="button" className="btn btn-sm" onClick={() => doPrint(printTags)} disabled={!order.items.length}><Tags size={15} /> Tags</button>
          <button type="button" className="btn btn-sm" onClick={() => ui.openCustomer(order.customerId)}><UserRound size={15} /> Customer</button>
          <span className="spacer" />
          {!closed && (
            <select className="input input-sm auto" value={order.status} aria-label="Set status" title="Correct the status" onChange={(e) => advance(e.target.value)}>
              {ORDER_STATUSES.filter((s) => s.key !== 'cancelled' && s.key !== 'completed').map((s) => (
                <option key={s.key} value={s.key} disabled={s.key === 'out_for_delivery' && handedOver}>{statusName(s.key)}</option>
              ))}
            </select>
          )}
          {can('settings') && <button type="button" className="btn btn-sm btn-ghost-danger" onClick={remove} aria-label="Delete order" title="Delete order"><Trash2 size={15} /></button>}
        </div>
      }
    >
      <div className="om-top">
        <div className="od-badges">
          <StatusBadge tone={stage.tone}>{stage.label}</StatusBadge>
          {stage.rejected && <StatusBadge tone="red">{REJECTED_LABEL}</StatusBadge>}
          <StatusBadge tone={pay.tone}>{pay.label}</StatusBadge>
          {isOverdue(order) && <StatusBadge tone="red">Overdue</StatusBadge>}
          {order.express && <span className="express-tag"><Zap size={12} /> Express</span>}
          {(stage.rejected || stage.place || stage.next) && (
            <span className={`om-stage ${stage.warn || stage.rejected ? 'text-red' : ''}`}>{[stage.rejected, stage.place, stage.next].filter(Boolean).join(' · ')}</span>
          )}
        </div>
        <div className="om-actions">
          {!closed && can('pos') && <button type="button" className="btn" onClick={() => { onClose(); navigate(`/pos/${order.id}`); }}><Pencil size={15} /> Edit</button>}
          {/* "Send for delivery" is in the Delivery part, under the rider. */}
          {next && next !== 'out_for_delivery' && order.status !== 'cancelled' && <button type="button" className="btn btn-primary" onClick={() => (tripNext ? setSending(true) : advance(next))}>{nextLabel}</button>}
          {!closed && <button type="button" className="btn btn-ghost-danger" onClick={cancel}>Cancel order</button>}
        </div>
      </div>

      {order.status === 'cancelled' && <div className="callout tone-red"><AlertTriangle size={16} /> Cancelled: {order.cancelReason || 'no reason given'}</div>}
      {!closed && availablePlan && Number(order.paid || 0) === 0 && can('pos') && (
        <div className="callout tone-teal">
          <span>
            This order is billed normally, but {customer?.name} is on the {availablePlan.planName} with {subscriptionUsage(availablePlan, db.orders).kgLeft} kg left.{' '}
            <button type="button" className="link-btn" onClick={() => { store.update('orders', order.id, { subscriptionId: availablePlan.id }); ui.toast(`${store.orderCode(order)} moved to the ${availablePlan.planName}`); }}>Use the plan</button>
          </span>
        </div>
      )}

      <div className="om-grid">
        <dl className="om-list">
          {row('Phone', customer?.phone ? <a href={`tel:${customer.phone}`}>{customer.phone}</a> : '—')}
          {row('Address', orderAddress(order, customer) || '—')}
          {order.subscriptionId && row('Plan', `${orderPlan?.planName ?? 'Monthly plan'} · ${order.totals.planWeight || 0} kg used`)}
          {row('Handled by', staffName(order.createdBy))}
          {row('Rack', <SaveField value={order.rack} placeholder="—" maxLength={20} disabled={closed} label="Rack" onSave={(v) => { store.update('orders', order.id, { rack: v.toUpperCase() }); ui.toast('Rack saved'); }} />)}
          {row('Note', <SaveField value={order.notes} placeholder="Add a note for the team" maxLength={1000} label="Note" onSave={(notes) => { store.update('orders', order.id, { notes }); ui.toast('Note saved'); }} />)}
        </dl>
        <dl className="om-list">
          {row('Created', formatDateTime(order.createdAt))}
          {row('Due date', (
            <span className="due-boxes">
            <input
              type="date"
              className="input input-sm"
              aria-label="Due date"
              value={order.dueAt ? dateKey(order.dueAt) : ''}
              disabled={closed}
              onChange={(e) => {
                if (!e.target.value) return;
                store.update('orders', order.id, {
                  dueAt: new Date(`${e.target.value}T${toTimeInput(order.dueAt) || '18:00'}:00`).toISOString(),
                  ...(order.delivery ? { delivery: { ...order.delivery, date: e.target.value } } : {}),
                });
              }}
            />
            <input
              key={order.dueAt}
              type="time"
              className="input input-sm"
              aria-label="Due time"
              defaultValue={toTimeInput(order.dueAt)}
              disabled={closed || !order.dueAt}
              onBlur={(e) => {
                if (!e.target.value) e.target.value = toTimeInput(order.dueAt);
                else if (e.target.value !== toTimeInput(order.dueAt)) store.update('orders', order.id, { dueAt: new Date(`${dateKey(order.dueAt)}T${e.target.value}:00`).toISOString() });
              }}
            />
            </span>
          ))}
          {order.pickup && row('Picked up', stamp((h) => h.note?.startsWith('Picked up from customer') || ['received', 'at_warehouse'].includes(h.status)))}
          {row('In warehouse', stamp((h) => h.status === 'at_warehouse'))}
          {row('Ready', stamp((h) => ['wash_completed', 'ironing', 'ready', 'at_store'].includes(h.status)))}
          {order.history.some((h) => h.status === 'at_store') && row('Back at store', stamp((h) => h.status === 'at_store'))}
          {row(handedOver ? 'Self picked up' : 'Delivered', stamp((h) => ['delivered', 'completed'].includes(h.status)))}
        </dl>
      </div>

      <div className="table-wrap om-items">
        <table className="table report-table">
          <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Price</th><th className="num">Total</th></tr></thead>
          <tbody>
            {order.items.length === 0 && <tr><td colSpan={4} className="muted-text">No clothes yet. They are added when the pickup arrives.</td></tr>}
            {order.items.map((line, li) => {
              const svc = db.services.find((s) => s.id === line.serviceId);
              const extras = (line.addonIds ?? []).map((id) => db.addons.find((a) => a.id === id)?.name).filter(Boolean);
              const isKg = svc?.unit === 'kg';
              return (
                <Fragment key={line.id}>
                <tr>
                  <td>
                    <span className="strong">{line.name}</span>
                    <div className="cell-sub">{[!isKg && svc?.name, extras.join(', '), line.color, line.brand, line.notes].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td className="num">{isKg ? `${line.weight} kg${line.qty ? ` · ${line.qty} pcs` : ''}` : `${line.qty}${line.kg > 0 ? ` · ${line.kg} kg` : ''}`}</td>
                  <td className="num">{formatCurrency(line.unitPrice)}{isKg ? '/kg' : ''}</td>
                  <td className="num">{formatCurrency(lineTotal(line, svc, db.addons))}</td>
                </tr>
                <PieceRows pieces={lineTags(line, li, store.orderCode(order))} tag={tag} />
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            {shownKg(order) > 0 && <tr className="strong"><td>Total kg</td><td className="num">{shownKg(order)} kg</td><td colSpan={2} /></tr>}
            {order.totals.planDiscount > 0 && sumRow(`Monthly plan · ${order.totals.planWeight} kg`, `−${formatCurrency(order.totals.planDiscount)}`)}
            {order.totals.express > 0 && sumRow('Express', formatCurrency(order.totals.express))}
            {order.totals.discount > 0 && sumRow(`Discount${order.couponCode ? ` · ${order.couponCode}` : ''}`, `−${formatCurrency(order.totals.discount)}`)}
            {fees.pickup > 0 && sumRow('Pickup charge', formatCurrency(fees.pickup))}
            {fees.delivery > 0 && sumRow('Delivery charge', formatCurrency(fees.delivery))}
            {order.totals.extra > 0 && sumRow(`Extra service charge${order.extraChargeNote ? ` · ${order.extraChargeNote}` : ''}`, formatCurrency(order.totals.extra))}
            {order.totals.tax > 0 && sumRow('Tax', formatCurrency(order.totals.tax))}
            {sumRow('Total', formatCurrency(order.total), 'strong')}
            {sumRow('Paid', formatCurrency(order.paid))}
            {sumRow(riderOut && due > 0 ? 'COD to collect' : 'Remaining', formatCurrency(due), `strong ${due > 0 ? 'text-red' : ''}`)}
          </tfoot>
        </table>
      </div>

      {/* While the rider is out the method is not asked; "Mark delivered" asks for it once the customer pays. */}
      {due > 0 && order.status === 'out_for_delivery' && (
        <div className="callout"><Wallet size={16} /><span><strong>COD {formatCurrency(due)}</strong> · the customer pays on delivery, by any method</span></div>
      )}
      {due > 0 && order.status !== 'out_for_delivery' && (can('payments') || isCod) && (
        <button type="button" className="btn btn-soft btn-block" onClick={() => ui.openPayment({ orderId: order.id, requireFull: riderOut || selfPick || !can('payments'), cod: riderOut })}>
          <Wallet size={16} /> {riderOut ? 'Payment on delivery · Collect' : 'Collect'} {formatCurrency(due)}
        </button>
      )}

      <div className="om-legs">
        {order.pickup && (
          <div className="leg-card">
            <div className="leg-head">
              <span className="leg-title"><MapPin size={15} /> Pickup</span>
              <StatusBadge tone={order.pickup.done ? 'green' : 'gray'}>{order.pickup.done ? 'Done' : 'Pending'}</StatusBadge>
            </div>
            <div className="leg-sub">{[formatDate(order.pickup.date), formatSlot(order.pickup.slot)].filter(Boolean).join(' · ')}</div>
            {(order.pickup.pieces || order.pickup.collectedPieces || order.pickup.kg) && (
              <div className="leg-sub">{[order.pickup.pieces && `Booked ${order.pickup.pieces} clothes`, order.pickup.collectedPieces && `rider counted ${order.pickup.collectedPieces}`, order.pickup.kg && `about ${order.pickup.kg} kg`].filter(Boolean).join(' · ')}</div>
            )}
            <SaveField value={order.pickup.address} placeholder="Pickup address" disabled={legLocked} label="Pickup address" onSave={(address) => { setLeg('pickup', { address }); ui.toast('Pickup address saved'); }} />
            <div className="leg-when">{riderSelect('pickup')}{chargeField('pickup')}</div>
            {riderAnswer('pickup')}
            {order.pickup.dropped && (
              <div className="leg-sub text-green">Dropped at store {formatDateTime(order.pickup.dropped.at)} · {[`${order.pickup.dropped.pieces} clothes`, order.pickup.dropped.kg && `about ${order.pickup.dropped.kg} kg`, order.pickup.dropped.note].filter(Boolean).join(' · ')}</div>
            )}
            {can('delivery') && order.status === 'scheduled' && order.pickup.done && order.pickup.riderId && (
              <button type="button" className="btn btn-block" onClick={() => setDropping(true)}><PackageCheck size={16} /> Rider dropped the clothes at store</button>
            )}
            {can('delivery') && order.status === 'scheduled' && !order.pickup.done && order.pickup.riderId && !needsAccept(order.pickup) && (
              <button type="button" className="btn btn-block" onClick={markPickedUp}><Check size={16} /> Rider picked up the clothes</button>
            )}
          </div>
        )}
        {(order.delivery || canAddDelivery) && (
          <div className="leg-card">
            <div className="leg-head">
              <span className="leg-title"><Truck size={15} /> Delivery</span>
              {handedOver ? <StatusBadge tone="blue">Self pick</StatusBadge> : <StatusBadge tone={order.delivery.done ? 'green' : 'gray'}>{order.delivery.done ? 'Done' : 'Pending'}</StatusBadge>}
            </div>
            {handedOver && <div className="leg-sub">The customer collects from the shop.{!locked && ' Assign a rider for home delivery.'}</div>}
            {order.delivery?.missed?.length > 0 && (
              <div className="leg-sub text-red">
                Not delivered {order.delivery.missed.length === 1 ? 'once' : `${order.delivery.missed.length} times`} · last {formatDateTime(order.delivery.missed.at(-1).at)}: {order.delivery.missed.at(-1).reason}
              </div>
            )}
            {!handedOver && (
              <>
                <div className="leg-when">
                  <label className="od-field">
                    <span>Day</span>
                    <input type="date" className="input input-sm" value={order.delivery.date || ''} disabled={legLocked || order.delivery.done} onChange={(e) => { if (e.target.value) setLeg('delivery', { date: e.target.value }); }} />
                  </label>
                  <label className="od-field">
                    <span>Time</span>
                    <input
                      key={order.delivery.slot || 'any'}
                      type="time"
                      className="input input-sm"
                      defaultValue={exactTime(order.delivery.slot)}
                      disabled={legLocked || order.delivery.done}
                      onBlur={(e) => { if (e.target.value !== exactTime(order.delivery.slot)) setLeg('delivery', { slot: e.target.value }); }}
                    />
                    {order.delivery.slot && !exactTime(order.delivery.slot) && <small className="muted-text">Now {formatSlot(order.delivery.slot)}</small>}
                  </label>
                </div>
                <SaveField value={order.delivery.address} placeholder="Delivery address" disabled={legLocked} label="Delivery address" onSave={(address) => { setLeg('delivery', { address }); ui.toast('Delivery address saved'); }} />
              </>
            )}
            <div className="leg-when">{riderSelect('delivery')}{!handedOver && chargeField('delivery')}</div>
            {riderAnswer('delivery')}
            {can('delivery') && next === 'out_for_delivery' && order.delivery?.riderId && !needsAccept(order.delivery) && (
              <button type="button" className="btn btn-primary btn-block" onClick={() => moveTo('out_for_delivery', '')}><Truck size={16} /> Send for delivery</button>
            )}
            {can('delivery') && order.status === 'out_for_delivery' && order.delivery?.riderId && (
              <button type="button" className="btn btn-block" onClick={() => setMissing(true)}><AlertTriangle size={16} /> Not delivered</button>
            )}
            {order.delivery && !locked && (
              <button type="button" className={`leg-selfpick ${selfPick ? 'is-active' : ''}`} onClick={toggleSelfPick} aria-pressed={selfPick}>
                <PackageCheck size={14} /> {selfPick ? 'Self pick chosen · tap for home delivery' : 'Change to self pick'}
              </button>
            )}
          </div>
        )}
      </div>

      {trips.length > 0 && (
        <div className="om-trips">
          {trips.map((t) => {
            const item = t.items.find((x) => x.orderId === order.id);
            const pieces = item.brought ?? item.pieces;
            return (
              <div key={t.id} className="leg-sub">
                <strong>{t.doneAt ? TRIP_META[t.direction].done : TRIP_META[t.direction].task}</strong> · {staffName(t.riderId)}{pieces ? ` · ${pieces} pcs` : ''}{tripWhen(t) && ` · go on ${tripWhen(t)}`} · assigned {formatDateTime(t.assignedAt)} · {t.acceptedAt ? `accepted ${formatDateTime(t.acceptedAt)}` : 'not accepted yet'}{t.doneAt && ` · dropped ${formatDateTime(t.doneAt)}`}
                {!t.doneAt && can('orders') && <> <button type="button" className="btn btn-sm" onClick={() => stopTrip(t)}>Cancel trip</button></>}
              </div>
            );
          })}
        </div>
      )}

      <details className="om-history">
        <summary>History and payments</summary>
        {payments.length > 0 && (
          <div className="od-payments">
            {payments.map((p) => (
              <div key={p.id} className="od-payment">
                <span>{formatDateTime(p.at)} · {PAYMENT_METHOD_LABEL[p.method]}</span>
                <strong>{formatCurrency(p.amount)}</strong>
              </div>
            ))}
          </div>
        )}
        <ol className="timeline">
          {[...order.history].reverse().map((h, i) => (
            <li key={`${h.at}-${i}`}>
              <span className={`tl-dot tone-${ORDER_STATUS_META[h.status]?.tone ?? 'gray'}`} />
              <div>
                <strong>{ORDER_STATUS_META[h.status] ? statusName(h.status) : h.status}</strong>
                {h.note && <span className="tl-note"> · {h.note}</span>}
                <div className="tl-meta">{formatDateTime(h.at)} · {staffName(h.by)}</div>
              </div>
            </li>
          ))}
        </ol>
      </details>
      {dropping && <DropPickupModal order={order} customer={customer} rider={staffName(order.pickup.riderId)} onClose={() => setDropping(false)} />}
      {missing && <MissedDeliveryModal order={order} customer={customer} onClose={() => setMissing(false)} />}
      {sending && tripNext && <AssignTripModal orders={[order]} direction={tripNext} onClose={() => setSending(false)} />}
    </Modal>
  );
}
