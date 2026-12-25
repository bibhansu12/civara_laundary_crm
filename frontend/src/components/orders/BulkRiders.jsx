import { Fragment, useState } from 'react';
import { Bike } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Field } from '../common/ui';
import { AssignTripModal, OrdersKg } from './WarehouseTrips';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { DISPATCHABLE_STATUSES, TRIP_FROM, canAssignRider } from '../../utils/constants';
import { formatSlot, todayKey } from '../../utils/format';

const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

const JOBS = [
  { key: 'pickup', label: 'Pickup from customer', fits: (o) => canAssignRider(o, 'pickup') },
  { key: 'to_warehouse', label: 'Send to warehouse' },
  { key: 'to_washing', label: 'Send to washing' },
  { key: 'from_washing', label: 'Send back to warehouse' },
  { key: 'delivery', label: 'Choose delivery rider', fits: (o) => DISPATCHABLE_STATUSES.includes(o.status) && canAssignRider(o, 'delivery') },
].map((j) => (j.fits ? j : { ...j, trip: true, fits: (o) => TRIP_FROM[j.key].includes(o.status) }));

const OTHER = '__other';

/** Addresses taken on this order (delivery, then pickup). The customer's saved one is used only when the order has none. */
function knownAddresses(order, customer) {
  const seen = new Map();
  const add = (address) => {
    const text = (address ?? '').trim();
    const key = text.toLowerCase().replace(/\s+/g, ' ');
    if (text && !seen.has(key)) seen.set(key, text);
  };
  add(order.delivery?.address);
  add(order.pickup?.address);
  if (!seen.size) add(customer?.address || customer?.area);
  return [...seen.values()];
}

/**
 * Choose the rider, day, time and addresses that take many washed orders to their customers.
 * place: the portal that sends them.
 * With `again` (one order whose rider said no, a pickup or a delivery) it starts from the day and time already booked.
 */
export function AssignRunModal({ orders, riders, leg = 'delivery', again = false, place = '', onClose, onDone }) {
  const { db, orderCode, assignRiders, portalAction } = useStore();
  const ui = useUI();
  const [riderId, setRiderId] = useState('');
  const delivery = leg === 'delivery';
  const booked = again ? orders[0][leg] : null;
  const [date, setDate] = useState(booked?.date > todayKey() ? booked.date : todayKey());
  const [slot, setSlot] = useState(/^\d{2}:\d{2}$/.test(booked?.slot ?? '') ? booked.slot : '');
  const oldSlot = booked?.slot && !/^\d{2}:\d{2}$/.test(booked.slot) ? booked.slot : ''; // a range, which the time box cannot show
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // One row per order: the address chosen from the known ones, or a new one typed.
  const [places, setPlaces] = useState(() => (delivery ? orders : []).map((o) => {
    const customer = db.customers.find((c) => c.id === o.customerId);
    const known = knownAddresses(o, customer);
    return { id: o.id, code: orderCode(o), name: customer?.name ?? 'Customer', known, choice: known[0] ?? OTHER, typed: '' };
  }));
  const setPlace = (id, patch) => { setPlaces((list) => list.map((p) => (p.id === id ? { ...p, ...patch } : p))); setError(''); };
  const added = delivery ? orders.filter((o) => !o.delivery).length : 0;
  const switched = delivery ? orders.filter((o) => o.delivery?.selfPick).length : 0;

  const save = async () => {
    if (!riderId) return setError('Choose a rider.');
    if (!date) return setError('Choose the date.');
    if (date < todayKey()) return setError('The date has already passed.');
    const addresses = Object.fromEntries(places.map((p) => [p.id, p.choice === OTHER ? p.typed.trim() : p.choice]));
    const missing = places.find((p) => !addresses[p.id]);
    if (missing) return setError(`Enter the delivery address for ${missing.code} ${missing.name}.`);
    const ids = orders.map((o) => o.id);
    const when = { date, slot: slot || oldSlot };
    if (place) {
      setSaving(true);
      try {
        await portalAction(`${place}/delivery-rider`, { ids, leg, riderId, ...when, addresses });
      } catch (err) {
        setSaving(false);
        return setError(err.message);
      }
    } else assignRiders(ids, leg, riderId, when, addresses);
    ui.toast(`${many(orders.length, 'order')} given to ${riders.find((r) => r.id === riderId).name} for ${leg}`);
    onDone?.();
    onClose();
    return undefined;
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`${delivery ? 'Delivery' : 'Pickup'} rider: ${many(orders.length, 'order')}`}
      subtitle={delivery ? 'The rider accepts first. Then press “Send for delivery” when they leave with the clothes.' : 'The rider is asked to accept.'}
      footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" disabled={saving || !riders.length} onClick={save}>Assign rider</button></>}
    >
      <div className="form-stack">
        <OrdersKg orders={orders} />
        <Field label="Rider" htmlFor="dlv-rider" hint={riders.length ? '' : 'No active rider. Add one on the Staff page first.'}>
          <select id="dlv-rider" className="input" value={riderId} onChange={(e) => { setRiderId(e.target.value); setError(''); }}>
            <option value="">Choose a rider…</option>
            {riders.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </Field>
        <div className="form-grid">
          <Field label="Date" htmlFor="dlv-date"><input id="dlv-date" className="input" type="date" min={todayKey()} value={date} onChange={(e) => { setDate(e.target.value); setError(''); }} /></Field>
          <Field label="Time" htmlFor="dlv-time" hint={oldSlot ? `Now ${formatSlot(oldSlot)}. Empty keeps it.` : 'Empty = any time'}><input id="dlv-time" className="input" type="time" value={slot} onChange={(e) => setSlot(e.target.value)} /></Field>
        </div>
        {places.map((p) => (
          <Field key={p.id} label={`Address · ${p.code} ${p.name}`} htmlFor={`dlv-place-${p.id}`}>
            <select id={`dlv-place-${p.id}`} className="input" value={p.choice} onChange={(e) => setPlace(p.id, { choice: e.target.value })}>
              {p.known.map((address) => <option key={address} value={address}>{address}</option>)}
              <option value={OTHER}>Other address…</option>
            </select>
            {p.choice === OTHER && <input className="input" style={{ marginTop: 8 }} maxLength={300} value={p.typed} onChange={(e) => setPlace(p.id, { typed: e.target.value })} placeholder="House, street, area" aria-label={`New address for ${p.name}`} />}
          </Field>
        ))}
        {added > 0 && <div className="callout tone-amber">{many(added, 'order')} self pick now. Home delivery is added, with the usual delivery charge.</div>}
        {switched > 0 && <div className="callout tone-amber">{many(switched, 'order')} changed from self pick to home delivery.</div>}
        {error && <div className="form-error" role="alert">{error}</div>}
      </div>
    </Modal>
  );
}

/**
 * An order that already has its delivery rider is not offered again as a step; only a small "Change rider or time" stays.
 * What a rider can do with the selected orders; jobs that fit none of them are left out. The number is how many fit.
 * Trips and deliveries are buttons that ask for the rider, date and time; pickups (which have their own day) are a rider dropdown.
 */
export default function BulkRiders({ orders, jobs, onDone }) {
  const { db, assignRiders } = useStore();
  const ui = useUI();
  const [trip, setTrip] = useState(null); // { direction, orders } while its day and time are chosen
  const [delivering, setDelivering] = useState(null); // orders, while the delivery rider and day are chosen
  const riders = db.staff.filter((s) => s.role === 'rider' && s.active);

  const give = async (job, riderId) => {
    if (!riderId) return;
    const fit = orders.filter(job.fits);
    const name = riders.find((r) => r.id === riderId).name;
    const skipped = orders.length - fit.length;
    const ok = await ui.confirm({
      title: `${job.label}: give ${many(fit.length, 'order')} to ${name}?`,
      message: [
        `${name} is asked to accept.`,
        skipped > 0 && `${many(skipped, 'selected order')} skipped, because this job does not fit there.`,
      ].filter(Boolean).join(' '),
      confirmLabel: 'Assign',
      tone: 'primary',
    });
    if (!ok) return;
    const ids = fit.map((o) => o.id);
    assignRiders(ids, job.key, riderId);
    ui.toast(`${many(ids.length, 'order')} given to ${name}`);
    onDone(job.key);
  };

  return (
    <div className="bulk-popup-cards">
      {JOBS.filter((j) => jobs.includes(j.key)).map((job) => {
        const fit = orders.filter(job.fits);
        const n = fit.length;
        if (!n) return null;
        if (job.key === 'delivery') {
          const given = fit.filter((o) => o.delivery?.riderId);
          const open = fit.filter((o) => !o.delivery?.riderId);
          return (
            <Fragment key={job.key}>
              {open.length > 0 && (
                <button type="button" className="bulk-card tone-blue bulk-card-wide" onClick={() => setDelivering(open)}>
                  <span className="bulk-card-icon"><Bike size={19} /></span>
                  <span className="bulk-card-text"><strong>{job.label} ({open.length})</strong><small>Rider, date, time and address</small></span>
                </button>
              )}
              {given.length > 0 && open.length === 0 && <button type="button" className="link-btn bulk-card-wide" onClick={() => setDelivering(given)}>Change rider, time or address ({given.length})</button>}
            </Fragment>
          );
        }
        if (job.trip) {
          return (
            <button key={job.key} type="button" className="bulk-card tone-blue bulk-card-wide" onClick={() => setTrip({ direction: job.key, orders: fit })}>
              <span className="bulk-card-icon"><Bike size={19} /></span>
              <span className="bulk-card-text"><strong>{job.label} ({n})</strong><small>Choose the rider, date and time</small></span>
            </button>
          );
        }
        return (
          <select key={job.key} className="input input-sm bulk-card-wide" value="" disabled={!riders.length} onChange={(e) => give(job, e.target.value)} aria-label={`${job.label}: choose a rider`}>
            <option value="">{riders.length ? `${job.label} (${n}) · choose rider…` : 'No active rider'}</option>
            {riders.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        );
      })}
      {delivering && <AssignRunModal orders={delivering} riders={riders} onClose={() => setDelivering(null)} onDone={() => onDone('delivery')} />}
      {trip && <AssignTripModal {...trip} onClose={() => setTrip(null)} onDone={() => onDone()} />}
    </div>
  );
}
