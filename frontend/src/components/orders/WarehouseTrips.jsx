import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { CheckCircle2, Store, Warehouse, WashingMachine } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Field } from '../common/ui';
import StatusBadge from '../common/StatusBadge';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../hooks/useAuth';
import { orderKg, shownKg, TRIP_META, describeOrderItems, openTripOf, orderAddress, tripClothes, tripOrders, tripWhen } from '../../utils/constants';
import { formatDateTime, toLocalInput, todayKey } from '../../utils/format';

const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** Kg of one order on a trip: what was typed at the drop, else the kg known for the order. */
function itemKg(db, x) {
  const order = db.orders.find((o) => o.id === x.orderId);
  return Number(x.kg || (order && orderKg(db.warehouseTrips, order)) || shownKg(order));
}
/** "26 kg", with the number of orders that have no kg; empty when none has. */
function tripKg(db, trip) {
  const list = tripOrders(trip).map((x) => itemKg(db, x));
  const kg = Math.round(list.reduce((a, v) => a + v, 0) * 100) / 100;
  const missing = list.filter((v) => !v).length;
  return kg ? `${kg} kg${missing ? ` (${many(missing, 'order')} without kg)` : ''}` : '';
}

/** Everything about one trip: rider, times and each order's customer and clothes. The shop can open an order from here. */
function TripDetailsModal({ trip, onClose }) {
  const { db, orderCode } = useStore();
  const ui = useUI();
  // The portals never open the shop's order window.
  const shop = useAuth().can('orders');
  const canOpen = !useLocation().pathname.startsWith('/portal') && shop;
  const meta = TRIP_META[trip.direction];
  const serviceNames = Object.fromEntries((db.services ?? []).map((s) => [s.id, s.name]));
  const facts = [
    ['Rider', db.staff.find((s) => s.id === trip.riderId)?.name ?? 'Rider'],
    ['Status', trip.doneAt ? meta.done : trip.acceptedAt ? 'Accepted' : 'Waiting for rider'],
    ['From', `${meta.from[0].toUpperCase()}${meta.from.slice(1)}`],
    ['To', `${meta.place[0].toUpperCase()}${meta.place.slice(1)}`],
    ['Go on', tripWhen(trip)],
    ['Assigned', formatDateTime(trip.assignedAt)],
    ['Accepted', trip.acceptedAt && formatDateTime(trip.acceptedAt)],
    ['Delivered', trip.doneAt ? formatDateTime(trip.doneAt) : 'Not delivered yet'],
    ['Orders', tripOrders(trip).length],
    ['Pieces', tripClothes(trip) || ''],
    ['Total kg', tripKg(db, trip) || 'No weight yet'],
  ].filter(([, value]) => value);
  // The trip window closes first, so the order does not open behind it.
  const open = (id) => { onClose(); ui.openOrder(id); };

  return (
    <Modal open onClose={onClose} size="lg" title={meta.task} subtitle={canOpen ? 'Click an order to open it.' : undefined} footer={<button type="button" className="btn" onClick={onClose}>Close</button>}>
      <div className="form-stack">
        <div className="pay-summary">{facts.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
        <div className="table-wrap">
          <table className={`table ${canOpen ? 'table-click' : ''}`}>
            <thead><tr><th>Order</th><th>Customer</th><th>Phone</th><th>Address</th><th>Clothes</th><th className="num">Pieces</th><th className="num">Kg</th></tr></thead>
            <tbody>
              {trip.items.map((x) => {
                const order = db.orders.find((o) => o.id === x.orderId);
                const customer = db.customers.find((c) => c.id === x.customerId);
                return (
                  <tr key={x.orderId} onClick={canOpen && order ? () => open(order.id) : undefined}>
                    <td className="strong">{order ? (canOpen ? <button type="button" className="link-btn">{orderCode(order)}</button> : orderCode(order)) : '—'}</td>
                    <td>{customer?.name ?? 'Customer'}</td>
                    <td>{customer?.phone || '—'}</td>
                    <td><div className="sub-address">{(order && orderAddress(order, customer)) || <span className="muted-text">No address</span>}</div></td>
                    <td className="order-type">{(order && describeOrderItems(order, serviceNames)) || '—'}</td>
                    <td className="num">{x.left ? <span className="text-red">Not brought</span> : (x.brought ?? x.pieces) || '—'}</td>
                    <td className="num">{(!x.left && itemKg(db, x)) || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}

/** One trip between the store and the warehouse: how many orders and clothes, whose, and each time. A click opens all its details. */
/** brief: the shorter card of the portals. A rider's own card (no rider name) needs no "accepted" badge: its list says it. */
export function TripCard({ trip, rider, brief = false, children }) {
  const { db, orderCode } = useStore();
  const [showing, setShowing] = useState(false);
  const meta = TRIP_META[trip.direction];
  const Icon = { to_store: Store, to_washing: WashingMachine }[trip.direction] ?? Warehouse;
  const orders = tripOrders(trip);
  const names = orders.map((x) => {
    const order = db.orders.find((o) => o.id === x.orderId);
    const pieces = x.brought ?? x.pieces;
    return [order ? orderCode(order) : '', db.customers.find((c) => c.id === x.customerId)?.name ?? 'Customer', pieces ? `${pieces} pcs` : ''].filter(Boolean).join(' · ');
  });
  return (
    <>
    <div className="run-card trip-card" onClick={(e) => { if (!e.target.closest('.run-actions, summary')) setShowing(true); }}>
      <div className={`run-icon tone-${meta.tone}`}><Icon size={18} /></div>
      <div className="run-main">
        <div className="run-title">
          <button type="button" className="trip-open" title="Open trip details">{meta.task}</button>
          {trip.doneAt ? <StatusBadge tone="green">{meta.done}</StatusBadge>
            : (!brief || rider) && <StatusBadge tone={trip.acceptedAt ? 'blue' : 'amber'}>{trip.acceptedAt ? 'Accepted' : 'Waiting for rider'}</StatusBadge>}
        </div>
        <div className={brief ? 'portal-facts' : 'run-sub'}><span className="strong">{[many(orders.length, 'order'), tripClothes(trip) && many(tripClothes(trip), 'piece'), tripKg(db, trip) || (brief && 'no kg yet')].filter(Boolean).join(' · ')}</span>{!brief && rider && ` · ${rider}`}</div>
        {tripWhen(trip) && <div className="run-sub">Go on <span className="strong">{tripWhen(trip)}</span></div>}
        <div className="run-sub">{brief ? [rider, trip.doneAt ? `Delivered ${formatDateTime(trip.doneAt)}` : trip.acceptedAt ? `Accepted ${formatDateTime(trip.acceptedAt)}` : `Given ${formatDateTime(trip.assignedAt)}`].filter(Boolean).join(' · ') : [`Assigned ${formatDateTime(trip.assignedAt)}`, trip.acceptedAt && `accepted ${formatDateTime(trip.acceptedAt)}`, trip.doneAt && `delivered ${formatDateTime(trip.doneAt)}`].filter(Boolean).join(' · ')}</div>
        <details className="trip-orders" open={names.length <= 3}>
          <summary>Whose clothes</summary>
          <ul>{names.map((n, i) => <li key={orders[i].orderId}>{brief ? n.split(' · ').map((x, k) => <span key={k}>{x}</span>) : n}</li>)}</ul>
        </details>
      </div>
      <div className="run-side"><div className="run-actions">{children}</div></div>
    </div>
    {showing && <TripDetailsModal trip={trip} onClose={() => setShowing(false)} />}
    </>
  );
}

/** Total kg of the orders a rider is about to get, and how many of them nobody weighed completely. */
export function OrdersKg({ orders }) {
  const { db } = useStore();
  const known = orders.map((o) => orderKg(db.warehouseTrips, o));
  const kg = Math.round(orders.reduce((a, o, i) => a + (known[i] ?? shownKg(o)), 0) * 100) / 100;
  const missing = known.filter((x) => !x).length;
  return (
    <div className="callout tone-teal">
      Total kg: <strong>{kg} kg</strong>
      {missing > 0 && ` · ${many(missing, 'order')} without full weight`}
    </div>
  );
}

/**
 * Choose the rider, day and time for orders on any warehouse trip (TRIP_META).
 * The orders do not move yet: the rider accepts first, then drops them. place: the portal that sends them.
 */
export function AssignTripModal({ orders, direction, riderId: firstRider = '', place = '', onClose, onDone }) {
  const { db, assignTrip, portalAction } = useStore();
  const ui = useUI();
  const meta = TRIP_META[direction];
  const riders = db.staff.filter((s) => s.role === 'rider' && s.active);
  const [riderId, setRiderId] = useState(firstRider);
  // Starts at the next full half hour.
  const [soon] = useState(() => {
    const d = new Date();
    d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
    return toLocalInput(d);
  });
  const [date, setDate] = useState(soon.slice(0, 10));
  const [time, setTime] = useState(soon.slice(11));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const given = orders.filter((o) => openTripOf(db.warehouseTrips, o)).length;

  const save = async () => {
    if (!riderId) return setError('Choose a rider.');
    if (!date || !time) return setError('Choose the date and time.');
    if (date < todayKey()) return setError('The date has already passed.');
    setSaving(true);
    try {
      const ids = orders.map((o) => o.id);
      const { updated } = await (place ? portalAction(`${place}/trips`, { ids, direction, riderId, date, time }) : assignTrip(ids, direction, riderId, { date, time }));
      const name = riders.find((r) => r.id === riderId)?.name ?? 'the rider';
      if (updated) ui.toast(`${many(updated, 'order')} given to ${name}. ${name} has to accept first.`);
      else ui.toast(`Nothing changed: ${name} already has this work, or the orders have moved.`, 'warning');
      onDone?.();
      onClose();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
    return undefined;
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`${meta.task}: ${many(orders.length, 'order')}`}
      subtitle={`The rider accepts or rejects first. The clothes count as at ${meta.at} once they are dropped there.`}
      footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" disabled={saving || !riders.length} onClick={save}>Send to rider</button></>}
    >
      <div className="form-stack">
        <OrdersKg orders={orders} />
        <Field label="Rider" htmlFor="trip-rider" hint={riders.length ? '' : 'No active rider. Add one on the Staff page first.'}>
          <select id="trip-rider" className="input" value={riderId} onChange={(e) => { setRiderId(e.target.value); setError(''); }}>
            <option value="">Choose a rider…</option>
            {riders.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </Field>
        <div className="form-grid">
          <Field label="Date" htmlFor="trip-date"><input id="trip-date" className="input" type="date" min={todayKey()} value={date} onChange={(e) => { setDate(e.target.value); setError(''); }} /></Field>
          <Field label="Time" htmlFor="trip-time"><input id="trip-time" className="input" type="time" value={time} onChange={(e) => { setTime(e.target.value); setError(''); }} /></Field>
        </div>
        {given > 0 && <div className="callout tone-amber">{many(given, 'order')} already with a rider. Sending again takes {given === 1 ? 'it' : 'them'} off that trip.</div>}
        {error && <div className="form-error" role="alert">{error}</div>}
      </div>
    </Modal>
  );
}

/** The rider drops the clothes, or the place (`place`: its portal) receives them, with a count per order; the saved trip is then shown as the confirmation. */
export function DropTripModal({ trip, riderName, place = '', onClose }) {
  const { db, orderCode, dropTrip, portalAction } = useStore();
  const ui = useUI();
  const meta = TRIP_META[trip.direction];
  const [rows, setRows] = useState(() => trip.items.map((x) => {
    const order = db.orders.find((o) => o.id === x.orderId);
    return { orderId: x.orderId, customerId: x.customerId, expected: x.pieces, pieces: x.pieces ? String(x.pieces) : '', kg: String((order && orderKg(db.warehouseTrips, order)) ?? ''), on: true };
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const set = (id, patch) => { setRows((list) => list.map((r) => (r.orderId === id ? { ...r, ...patch } : r))); setError(''); };
  const chosen = rows.filter((r) => r.on);
  const total = chosen.reduce((a, r) => a + Number(r.pieces || 0), 0);

  const title = place ? `Received at ${meta.place}` : meta.done;

  const save = async () => {
    if (chosen.length === 0) return setError(`Tick at least one order ${place ? 'that came' : 'you brought'}.`);
    if (chosen.some((r) => !Number.isInteger(Number(r.pieces)) || Number(r.pieces) < 1)) return setError('Enter the number of clothes for every ticked order.');
    if (chosen.some((r) => r.kg !== '' && !(Number(r.kg) >= 0.1))) return setError('Enter the weight in kg, or leave it empty.');
    setSaving(true);
    try {
      const items = chosen.map((r) => ({ orderId: r.orderId, pieces: Number(r.pieces), kg: r.kg === '' ? null : Number(r.kg) }));
      setDone(await (place ? portalAction(`${place}/trips/${trip.id}/receive`, { items }) : dropTrip(trip.id, items)));
      ui.toast(title);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
    return undefined;
  };

  if (done) {
    return (
      <Modal open onClose={onClose} size="sm" title={title} footer={<button type="button" className="btn btn-primary" onClick={onClose}>Done</button>}>
        <div className="form-stack">
          <div className="callout tone-green"><CheckCircle2 size={18} /> <span><strong>{riderName}</strong> brought <strong>{many(tripClothes(done), 'piece')}</strong> ({many(tripOrders(done).length, 'order')}) to {meta.at}.</span></div>
          <div className="pay-summary">
            <div><span>Assigned</span><strong>{formatDateTime(done.assignedAt)}</strong></div>
            <div><span>Accepted</span><strong>{formatDateTime(done.acceptedAt)}</strong></div>
            <div><span>Dropped to {meta.place}</span><strong>{formatDateTime(done.doneAt)}</strong></div>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`${title}?`}
      subtitle="Clothes and kg of each order. A rider paid by work earns by these kg. Untick an order that was not brought."
      footer={<button type="button" className="btn btn-primary" disabled={saving} onClick={save}>{title} · {many(total, 'piece')}</button>}
    >
      <div className="form-stack">
        <div className="trip-row trip-row-head"><span>Order</span><span>Clothes</span><span>Kg</span></div>
        {rows.map((r) => {
          const order = db.orders.find((o) => o.id === r.orderId);
          const name = db.customers.find((c) => c.id === r.customerId)?.name ?? 'Customer';
          return (
            <div key={r.orderId} className="trip-row">
              <label className="check-row"><input type="checkbox" checked={r.on} onChange={(e) => set(r.orderId, { on: e.target.checked })} /> <span><strong>{order ? orderCode(order) : ''}</strong> {name}{r.expected ? <small className="muted-text"> · {r.expected} given</small> : null}</span></label>
              <input className="input input-sm" type="number" inputMode="numeric" min="1" step="1" disabled={!r.on} value={r.pieces} placeholder="Clothes" onChange={(e) => set(r.orderId, { pieces: e.target.value })} aria-label={`Clothes for ${name}`} />
              <input className="input input-sm" type="number" inputMode="decimal" min="0.1" step="0.1" disabled={!r.on} value={r.kg} placeholder="Kg" onChange={(e) => set(r.orderId, { kg: e.target.value })} aria-label={`Kg for ${name}`} />
            </div>
          );
        })}
        {error && <div className="form-error" role="alert">{error}</div>}
      </div>
    </Modal>
  );
}
