import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight, ArrowLeft, Printer, Tags, MessageCircle, Pencil, Ban, Trash2, Wallet,
  Phone, MapPin, Truck, PackageCheck, Zap, Clock, Check, AlertTriangle,
} from 'lucide-react';
import { Drawer } from '../common/Modal';
import StatusBadge from '../common/StatusBadge';
import { Avatar } from '../common/ui';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../hooks/useAuth';
import {
  ORDER_STATUS_META, ORDER_STATUSES, PAYMENT_STATUS_META, PAYMENT_METHOD_LABEL,
  nextStatus, prevStatus, NEXT_ACTION_LABEL, isSelfPick, isCashOnDelivery,
} from '../../utils/constants';
import { formatCurrency, formatDate, formatDateTime, isOverdue, dateKey } from '../../utils/format';
import { balanceDue, lineTotal, paymentStatus } from '../../utils/pricing';
import { printReceipt, printTags } from '../../utils/print';
import { templateForStatus } from '../../utils/messages';

const FLOW = ['received', 'washing', 'wash_completed', 'ironing', 'ready', 'out_for_delivery', 'delivered'];

/** Editable location field that saves on blur (or Enter). */
function AddressField({ value, placeholder, disabled, onSave }) {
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
      aria-label={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    />
  );
}

export default function OrderDrawer({ orderId, onClose }) {
  const store = useStore();
  const { db } = store;
  const ui = useUI();
  const { can } = useAuth();
  const navigate = useNavigate();
  const order = db.orders.find((o) => o.id === orderId);

  if (!order) {
    return (
      <Drawer open onClose={onClose} title="Order not found">
        <div className="empty-state">This order was deleted.</div>
      </Drawer>
    );
  }

  const customer = db.customers.find((c) => c.id === order.customerId);
  const staffName = (id) => db.staff.find((s) => s.id === id)?.name ?? '—';
  const riders = db.staff.filter((s) => s.role === 'rider' && s.active);
  const meta = ORDER_STATUS_META[order.status];
  const pay = PAYMENT_STATUS_META[paymentStatus(order)];
  const due = balanceDue(order);
  const next = nextStatus(order);
  const prev = prevStatus(order);
  const payments = db.payments.filter((p) => p.orderId === order.id);
  const selfPick = isSelfPick(order);
  const isCod = isCashOnDelivery(order);
  const flow = FLOW.filter((s) => s !== 'out_for_delivery' || (order.delivery && !order.delivery.selfPick));
  const flowShown = order.status === 'completed' ? [...flow, 'completed'] : flow;
  const stepIndex = flowShown.indexOf(order.status);
  const closed = ['delivered', 'completed', 'cancelled'].includes(order.status);
  const canComplete = order.status === 'delivered';
  const legLocked = order.status === 'cancelled';
  const canAddDelivery = !['delivered', 'completed', 'cancelled'].includes(order.status);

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
    if ((target === 'delivered' || target === 'completed') && due > 0) {
      const markTarget = () => {
        store.setOrderStatus(order.id, target);
        ui.toast(`${order.number} → ${ORDER_STATUS_META[target].label}`);
      };
      if (isCod) {
        // Rider delivery: balance is collected as Cash on Delivery (now or later).
        const ok = await ui.confirm({
          title: 'Cash on Delivery',
          message: `${formatCurrency(due)} is payable on delivery. Collect it now, or collect later from the order.`,
          confirmLabel: 'Collect now',
          cancelLabel: 'Collect later',
          tone: 'primary',
        });
        if (ok) ui.openPayment({ orderId: order.id, requireFull: true, cod: true, onDone: markTarget });
        else markTarget();
        return;
      }
      // Self pick / counter handover: full payment is mandatory before handover.
      ui.toast(`Collect ${formatCurrency(due)} before handing over this order.`, 'info');
      ui.openPayment({ orderId: order.id, requireFull: true, onDone: markTarget });
      return;
    }
    store.setOrderStatus(order.id, target);
    ui.toast(`${order.number} → ${ORDER_STATUS_META[target].label}`);
  };

  const cancel = async () => {
    const reason = await ui.prompt({ title: `Cancel ${order.number}?`, label: 'Reason', placeholder: 'e.g. Customer changed plans', confirmLabel: 'Cancel order', tone: 'danger', required: true });
    if (!reason) return;
    store.cancelOrder(order.id, reason);
    ui.toast('Order cancelled', 'warning');
  };

  const remove = async () => {
    const ok = await ui.confirm({ title: `Delete ${order.number}?`, message: 'The order and its payments are removed for good. This cannot be undone.', confirmLabel: 'Delete order' });
    if (!ok) return;
    store.deleteOrder(order.id);
    ui.toast('Order deleted', 'warning');
    onClose();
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
    const suffix = leg === 'delivery' && value && due > 0 && !addingDelivery ? ' · Cash on Delivery' : '';
    if (leg === 'delivery') setLeg(leg, { riderId: value, selfPick: false });
    else setLeg(leg, { riderId: value });
    const base = addingDelivery
      ? 'Rider assigned · home delivery added'
      : value ? (order.status === 'completed' ? 'Rider updated' : 'Rider assigned') : 'Rider removed';
    ui.toast(`${base}${suffix}`);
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

  const printCtx = { customer, services: db.services, addons: db.addons, settings: db.settings };
  const doPrint = (fn) => {
    if (!fn(order, printCtx)) ui.toast('Allow pop-ups for this site to print.', 'error');
  };

  return (
    <Drawer
      open
      onClose={onClose}
      width={620}
      title={
        <span className="drawer-title-row">
          {order.number}
          {order.express && <span className="express-tag"><Zap size={12} /> Express</span>}
        </span>
      }
      subtitle={`Created ${formatDateTime(order.createdAt)} by ${staffName(order.createdBy)}`}
      footer={
        <div className="drawer-actions">
          <button type="button" className="btn btn-sm" onClick={() => doPrint(printReceipt)} disabled={!order.items.length}><Printer size={15} /> Receipt</button>
          <button type="button" className="btn btn-sm" onClick={() => doPrint(printTags)} disabled={!order.items.length}><Tags size={15} /> Tags</button>
          <button type="button" className="btn btn-sm" onClick={() => ui.openComposer({ customerId: order.customerId, orderId: order.id, template: templateForStatus(order.status) })}><MessageCircle size={15} /> Notify</button>
          {!closed && can('pos') && (
            <button type="button" className="btn btn-sm" onClick={() => { onClose(); navigate(`/pos/${order.id}`); }}><Pencil size={15} /> Edit</button>
          )}
          <span className="spacer" />
          {!closed && <button type="button" className="btn btn-sm btn-ghost-danger" onClick={cancel}><Ban size={15} /> Cancel</button>}
          {can('settings') && <button type="button" className="btn btn-sm btn-ghost-danger" onClick={remove} aria-label="Delete order" title="Delete order"><Trash2 size={15} /></button>}
        </div>
      }
    >
      <div className="od-badges">
        <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
        <StatusBadge tone={pay.tone}>{pay.label}</StatusBadge>
        {isOverdue(order) && <StatusBadge tone="red">Overdue</StatusBadge>}
        {order.rack && <span className="rack-tag">Rack {order.rack}</span>}
      </div>

      {order.status === 'cancelled' ? (
        <div className="callout tone-red"><AlertTriangle size={16} /> Cancelled: {order.cancelReason || 'no reason given'}</div>
      ) : (
        <>
          <ol className="stepper">
            {order.status === 'scheduled' && (
              <li className="is-current"><span className="step-dot"><Clock size={12} /></span><span>Pickup</span></li>
            )}
            {flowShown.map((s, i) => (
              <li key={s} className={i < stepIndex ? 'is-done' : i === stepIndex ? 'is-current' : ''}>
                <span className="step-dot">{i < stepIndex || (i === stepIndex && order.status === 'completed') ? <Check size={12} /> : i + 1}</span>
                <span>{ORDER_STATUS_META[s].short}</span>
              </li>
            ))}
          </ol>
          {(!closed || canComplete) && (
            <div className="od-advance">
              {prev && (
                <button type="button" className="btn" onClick={() => advance(prev)} title={`Back to ${ORDER_STATUS_META[prev].label}`}>
                  <ArrowLeft size={16} />
                </button>
              )}
              {next && (
                <button type="button" className="btn btn-primary grow" onClick={() => advance(next)}>
                  {order.status === 'ready' && (!order.delivery || selfPick) ? 'Hand over to customer' : NEXT_ACTION_LABEL[order.status]} <ArrowRight size={16} />
                </button>
              )}
              {!closed && (
                <select
                  className="input input-sm"
                  value={order.status}
                  aria-label="Set status"
                  onChange={(e) => advance(e.target.value)}
                >
                  {ORDER_STATUSES.filter((s) => s.key !== 'cancelled' && (s.key !== 'completed' || order.status === 'delivered')).map((s) => (
                    <option key={s.key} value={s.key} disabled={s.key === 'out_for_delivery' && (!order.delivery || selfPick)}>{s.label}</option>
                  ))}
                </select>
              )}
            </div>
          )}
        </>
      )}

      <section className="od-section">
        <button type="button" className="od-customer" onClick={() => ui.openCustomer(order.customerId)}>
          <Avatar name={customer?.name} />
          <span className="od-customer-main">
            <strong>{customer?.name ?? 'Unknown customer'}</strong>
            <span><Phone size={12} /> {customer?.phone ?? '—'}{customer?.area ? ` · ${customer.area}` : ''}</span>
          </span>
          <ArrowRight size={16} className="row-chevron" />
        </button>
      </section>

      <section className="od-grid">
        <div className="od-field">
          <span>Due date</span>
          <input
            type="date"
            className="input input-sm"
            value={order.dueAt ? dateKey(order.dueAt) : ''}
            disabled={closed}
            onChange={(e) => {
              if (!e.target.value) return;
              const d = new Date(`${e.target.value}T18:00:00`);
              store.update('orders', order.id, { dueAt: d.toISOString() });
              if (order.delivery) setLeg('delivery', { date: e.target.value });
            }}
          />
        </div>
        <div className="od-field">
          <span>Rack / shelf</span>
          <input
            className="input input-sm"
            value={order.rack}
            placeholder="—"
            disabled={closed}
            onChange={(e) => store.update('orders', order.id, { rack: e.target.value.toUpperCase() })}
          />
        </div>
      </section>

      {(order.pickup || order.delivery || canAddDelivery) && (
        <section className="od-section">
          <h3 className="od-h">Pickup & delivery</h3>
          {order.pickup && (
            <div className="leg-card">
              <div className="leg-head">
                <span className="leg-title"><MapPin size={15} /> Pickup</span>
                {order.pickup.done ? <StatusBadge tone="green">Done</StatusBadge> : <StatusBadge tone="gray">Pending</StatusBadge>}
              </div>
              <div className="leg-sub">{formatDate(order.pickup.date)} · {order.pickup.slot}</div>
              <AddressField
                value={order.pickup.address || ''}
                placeholder="Pickup location / address"
                disabled={legLocked}
                onSave={(address) => { setLeg('pickup', { address }); ui.toast('Pickup location updated'); }}
              />
              <select
                className="input input-sm"
                value={order.pickup.riderId || ''}
                disabled={legLocked}
                onChange={(e) => assignRider('pickup', e.target.value)}
              >
                <option value="">Assign rider…</option>
                {riders.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
          )}
          {order.delivery ? (
            <div className="leg-card">
              <div className="leg-head">
                <span className="leg-title"><Truck size={15} /> Delivery</span>
                {order.delivery.done ? <StatusBadge tone="green">Done</StatusBadge> : <StatusBadge tone="gray">Pending</StatusBadge>}
                {selfPick && <StatusBadge tone="blue">Self pick</StatusBadge>}
              </div>
              <div className="leg-sub">{formatDate(order.delivery.date)} · {order.delivery.slot}</div>
              {selfPick ? (
                <div className="leg-sub">Customer collects from the shop</div>
              ) : (
                <AddressField
                  value={order.delivery.address || ''}
                  placeholder="Delivery location / address"
                  disabled={legLocked}
                  onSave={(address) => { setLeg('delivery', { address }); ui.toast('Delivery location updated'); }}
                />
              )}
              <select
                className="input input-sm"
                value={order.delivery.riderId || ''}
                disabled={legLocked}
                onChange={(e) => assignRider('delivery', e.target.value)}
              >
                <option value="">Assign rider…</option>
                {riders.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
              <button
                type="button"
                className={`leg-selfpick ${selfPick ? 'is-active' : ''}`}
                onClick={toggleSelfPick}
                disabled={legLocked}
                aria-pressed={selfPick}
              >
                <PackageCheck size={14} /> {selfPick ? 'Self pick · customer collects from shop' : 'Self pick (customer collects from shop)'}
              </button>
            </div>
          ) : canAddDelivery && (
            <div className="leg-card">
              <div className="leg-head">
                <span className="leg-title"><Truck size={15} /> Delivery</span>
                <StatusBadge tone="gray">Not set</StatusBadge>
              </div>
              <div className="leg-sub">No home delivery yet. Add the location or assign a rider if the customer wants it delivered.</div>
              <AddressField
                value={order.delivery?.address ?? customer?.address ?? ''}
                placeholder="Delivery location / address"
                disabled={legLocked}
                onSave={(address) => { setLeg('delivery', { address }); ui.toast('Home delivery added'); }}
              />
              <select
                className="input input-sm"
                value={order.delivery?.riderId || ''}
                disabled={legLocked}
                onChange={(e) => { if (e.target.value) assignRider('delivery', e.target.value); }}
              >
                <option value="">Assign rider…</option>
                {riders.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
          )}
        </section>
      )}

      <section className="od-section">
        <h3 className="od-h">Garments <span className="muted-text">{order.totals.pieces} pcs{order.totals.weight ? ` · ${order.totals.weight} kg` : ''}</span></h3>
        {order.items.length === 0 ? (
          <div className="empty-state">No garments yet. They are added when the pickup arrives.</div>
        ) : (
          <div className="od-items">
            {order.items.map((line, i) => {
              const svc = db.services.find((s) => s.id === line.serviceId);
              const extras = (line.addonIds ?? []).map((id) => db.addons.find((a) => a.id === id)?.name).filter(Boolean);
              return (
                <div key={line.id} className="od-item">
                  <span className={`svc-dot tone-${svc?.tone ?? 'gray'}`}>{svc?.code}</span>
                  <div className="od-item-main">
                    <strong>{line.name}</strong>
                    <span>
                      {svc?.unit === 'kg' ? `${line.weight} kg · ${line.qty} pcs` : `${line.qty} × ${formatCurrency(line.unitPrice)}`}
                      {extras.length ? ` · ${extras.join(', ')}` : ''}
                      {line.color ? ` · ${line.color}` : ''}
                    </span>
                    {line.notes && <em>{line.notes}</em>}
                    <span className="tag-no">Tag {order.number}-{i + 1}</span>
                  </div>
                  <strong>{formatCurrency(lineTotal(line, svc, db.addons))}</strong>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="od-section">
        <div className="totals">
          <div><span>Subtotal</span><span>{formatCurrency(order.totals.subtotal)}</span></div>
          {order.totals.express > 0 && <div><span>Express ({db.settings.billing.expressPct}%)</span><span>{formatCurrency(order.totals.express)}</span></div>}
          {order.totals.discount > 0 && <div><span>Discount{order.couponCode ? ` · ${order.couponCode}` : ''}</span><span>−{formatCurrency(order.totals.discount)}</span></div>}
          {order.totals.delivery > 0 && <div><span>Pickup / delivery</span><span>{formatCurrency(order.totals.delivery)}</span></div>}
          {order.totals.tax > 0 && <div><span>{db.settings.billing.taxLabel}</span><span>{formatCurrency(order.totals.tax)}</span></div>}
          <div className="totals-grand"><span>Total</span><span>{formatCurrency(order.total)}</span></div>
          <div><span>Paid</span><span>{formatCurrency(order.paid)}</span></div>
          <div className={due > 0 ? 'totals-due' : ''}><span>Balance</span><span>{formatCurrency(due)}</span></div>
        </div>
        {due > 0 && can('payments') && (
          <button type="button" className="btn btn-soft btn-block" onClick={() => ui.openPayment({ orderId: order.id, requireFull: isCod || selfPick, cod: isCod })}>
            <Wallet size={16} /> {isCod ? `Cash on Delivery · Collect ${formatCurrency(due)}` : selfPick ? `Collect ${formatCurrency(due)} · full payment` : `Collect ${formatCurrency(due)}`}
          </button>
        )}
        {due > 0 && !can('payments') && (isCod || order.status === 'out_for_delivery') && (
          <button type="button" className="btn btn-soft btn-block" onClick={() => ui.openPayment({ orderId: order.id, requireFull: true, cod: true })}>
            <Wallet size={16} /> Cash on Delivery · Collect {formatCurrency(due)}
          </button>
        )}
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
      </section>

      <section className="od-section">
        <h3 className="od-h">Notes</h3>
        <textarea
          className="input textarea"
          rows={2}
          defaultValue={order.notes}
          placeholder="Add a note for the team…"
          onBlur={(e) => {
            if (e.target.value !== order.notes) {
              store.update('orders', order.id, { notes: e.target.value });
              ui.toast('Note saved');
            }
          }}
        />
      </section>

      <section className="od-section">
        <h3 className="od-h">Timeline</h3>
        <ol className="timeline">
          {[...order.history].reverse().map((h, i) => (
            <li key={`${h.at}-${i}`}>
              <span className={`tl-dot tone-${ORDER_STATUS_META[h.status]?.tone ?? 'gray'}`} />
              <div>
                <strong>{ORDER_STATUS_META[h.status]?.label ?? h.status}</strong>
                {h.note && <span className="tl-note"> · {h.note}</span>}
                <div className="tl-meta">{formatDateTime(h.at)} · {staffName(h.by)}</div>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {order.status === 'ready' && (
        <div className="callout tone-purple"><PackageCheck size={16} /> Ready{order.rack ? ` on rack ${order.rack}` : ''}. Send the customer a “ready” message from Notify.</div>
      )}
    </Drawer>
  );
}
