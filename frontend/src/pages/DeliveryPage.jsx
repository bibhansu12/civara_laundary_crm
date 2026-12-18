import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarPlus, MapPin, Truck, Phone, PackageCheck, CheckCircle2, CalendarClock, Ban, Navigation, MessageCircle } from 'lucide-react';
import Card from '../components/common/Card';
import StatusBadge from '../components/common/StatusBadge';
import { Modal } from '../components/common/Modal';
import { PageHeader, Segmented, Field, EmptyState, Toggle } from '../components/common/ui';
import CustomerPicker from '../components/customers/CustomerPicker';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { useAuth } from '../hooks/useAuth';
import { ORDER_STATUS_META } from '../utils/constants';
import { addDays, dateKey, formatCurrency, formatShortDate, todayKey } from '../utils/format';
import { balanceDue } from '../utils/pricing';

function BookPickupModal({ onClose }) {
  const { db, createOrder } = useStore();
  const ui = useUI();
  const [customerId, setCustomerId] = useState(null);
  const [date, setDate] = useState(todayKey());
  const [slot, setSlot] = useState(db.settings.slots[0]);
  const [address, setAddress] = useState('');
  const [riderId, setRiderId] = useState('');
  const [deliverBack, setDeliverBack] = useState(true);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const customer = db.customers.find((c) => c.id === customerId);
  const riders = db.staff.filter((s) => s.role === 'rider' && s.active);

  useEffect(() => {
    if (customer) setAddress(customer.address ?? '');
  }, [customer]);

  const submit = (e) => {
    e.preventDefault();
    if (!customer) return setError('Choose a customer.');
    if (!address.trim()) return setError('Add the pickup address.');
    const dueDate = dateKey(addDays(new Date(`${date}T12:00:00`), db.settings.billing.defaultTurnaround));
    const order = createOrder({
      customerId,
      status: 'scheduled',
      items: [],
      dueAt: new Date(`${dueDate}T18:00:00`).toISOString(),
      pickup: { date, slot, address: address.trim(), riderId, done: false },
      delivery: deliverBack ? { date: dueDate, slot, address: address.trim(), riderId: '', selfPick: false, done: false } : null,
      notes,
    });
    ui.toast(`Pickup booked · ${order.number}`);
    onClose();
    return undefined;
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Book a pickup"
      subtitle="Garments are counted and priced when they reach the shop."
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" form="pickup-form" className="btn btn-primary">Book pickup</button>
        </>
      }
    >
      <form id="pickup-form" className="form-stack" onSubmit={submit} noValidate>
        <Field label="Customer"><CustomerPicker value={customerId} onChange={setCustomerId} /></Field>
        <div className="form-grid">
          <Field label="Date"><input className="input" type="date" value={date} min={todayKey()} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Time slot">
            <select className="input" value={slot} onChange={(e) => setSlot(e.target.value)}>
              {db.settings.slots.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Pickup address"><textarea className="input textarea" rows={2} value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
        <Field label="Rider">
          <select className="input" value={riderId} onChange={(e) => setRiderId(e.target.value)}>
            <option value="">Assign later</option>
            {riders.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </Field>
        <Toggle checked={deliverBack} onChange={setDeliverBack} label="Deliver back home" description="Schedules a delivery when the order is ready" />
        <Field label="Notes"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. 2 blankets, call at gate" /></Field>
        {error && <div className="form-error" role="alert">{error}</div>}
      </form>
    </Modal>
  );
}

export default function DeliveryPage() {
  const store = useStore();
  const { db } = store;
  const ui = useUI();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState('pickups');
  const [when, setWhen] = useState('today');
  const [rider, setRider] = useState(user?.role === 'rider' ? user.id : 'all');
  const booking = params.get('book') === '1';
  const today = todayKey();
  const tomorrow = dateKey(addDays(new Date(), 1));
  const riders = db.staff.filter((s) => s.role === 'rider' && s.active);
  const customers = useMemo(() => Object.fromEntries(db.customers.map((c) => [c.id, c])), [db.customers]);

  const inWhen = (date) => {
    if (when === 'today') return date <= today;
    if (when === 'tomorrow') return date === tomorrow;
    return true;
  };

  const pickups = db.orders.filter((o) => o.status === 'scheduled' && o.pickup && inWhen(o.pickup.date) && (rider === 'all' || o.pickup.riderId === rider || (rider === 'none' && !o.pickup.riderId)));
  const deliveries = db.orders.filter((o) => o.delivery && !o.delivery.selfPick && ['ready', 'out_for_delivery', 'washing', 'wash_completed', 'ironing', 'received'].includes(o.status) && inWhen(o.delivery.date) && (rider === 'all' || o.delivery.riderId === rider || (rider === 'none' && !o.delivery.riderId)));
  const done = db.orders.filter((o) => {
    const doneToday = o.history.some((h) => dateKey(h.at) === today && ((h.status === 'received' && o.pickup) || (h.status === 'delivered' && o.delivery)));
    return doneToday && (rider === 'all' || o.pickup?.riderId === rider || o.delivery?.riderId === rider);
  });

  const list = tab === 'pickups' ? pickups : tab === 'deliveries' ? deliveries : done;
  list.sort((a, b) => {
    const leg = tab === 'pickups' ? 'pickup' : 'delivery';
    return `${a[leg]?.date}${a[leg]?.slot}`.localeCompare(`${b[leg]?.date}${b[leg]?.slot}`);
  });

  const setLeg = (order, leg, patch) => store.update('orders', order.id, { [leg]: { ...(order[leg] ?? {}), ...patch } });

  const reschedule = async (order, leg) => {
    const value = await ui.prompt({ title: 'Reschedule', label: 'New date (YYYY-MM-DD)', defaultValue: order[leg].date, confirmLabel: 'Save', required: true });
    if (!value) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      ui.toast('Use the format YYYY-MM-DD.', 'error');
      return;
    }
    setLeg(order, leg, { date: value });
    ui.toast('Rescheduled');
  };

  const cancelPickup = async (order) => {
    const reason = await ui.prompt({ title: `Cancel pickup ${order.number}?`, label: 'Reason', confirmLabel: 'Cancel pickup', tone: 'danger', required: true });
    if (!reason) return;
    store.cancelOrder(order.id, reason);
    ui.toast('Pickup cancelled', 'warning');
  };

  const dispatch = (order) => {
    if (!order.delivery.riderId) {
      ui.toast('Assign a rider first.', 'warning');
      return;
    }
    store.setOrderStatus(order.id, 'out_for_delivery');
    ui.toast(`${order.number} is out for delivery`);
  };

  const deliver = async (order) => {
    const due = balanceDue(order);
    if (due > 0) {
      ui.openPayment({
        orderId: order.id,
        requireFull: true,
        cod: true,
        onDone: () => {
          store.setOrderStatus(order.id, 'delivered', 'Paid on delivery');
          ui.toast(`${order.number} delivered`);
        },
      });
      return;
    }
    store.setOrderStatus(order.id, 'delivered');
    ui.toast(`${order.number} delivered`);
  };

  const mapsLink = (address) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

  return (
    <>
      <PageHeader
        title="Pickup & delivery"
        subtitle="Today's route for riders: collect, dispatch and deliver."
        actions={<button type="button" className="btn btn-primary" onClick={() => setParams({ book: '1' })}><CalendarPlus size={16} /> Book pickup</button>}
      />

      <Card>
        <div className="toolbar-row">
          <Segmented
            label="Run type"
            value={tab}
            onChange={setTab}
            options={[
              { key: 'pickups', label: `Pickups (${pickups.length})` },
              { key: 'deliveries', label: `Deliveries (${deliveries.length})` },
              { key: 'done', label: `Done today (${done.length})` },
            ]}
          />
          <span className="grow" />
          {tab !== 'done' && (
            <select className="input input-sm auto" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="When">
              <option value="today">Today & missed</option>
              <option value="tomorrow">Tomorrow</option>
              <option value="all">All upcoming</option>
            </select>
          )}
          <select className="input input-sm auto" value={rider} onChange={(e) => setRider(e.target.value)} aria-label="Rider">
            <option value="all">All riders</option>
            <option value="none">Unassigned</option>
            {riders.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>

        {list.length === 0 ? (
          <EmptyState icon={Truck} title="No runs here" text={tab === 'pickups' ? 'Book a pickup when a customer calls.' : 'Orders with home delivery show here when due.'} />
        ) : (
          <div className="run-list">
            {list.map((o) => {
              const leg = tab === 'pickups' || (tab === 'done' && !['delivered', 'completed'].includes(o.status)) ? 'pickup' : 'delivery';
              const c = customers[o.customerId];
              const meta = ORDER_STATUS_META[o.status];
              const due = balanceDue(o);
              const late = o[leg]?.date < today && !o[leg]?.done;
              return (
                <div key={o.id} className={`run-card ${late ? 'is-late' : ''}`}>
                  <div className={`run-icon tone-${leg === 'pickup' ? 'blue' : 'teal'}`}>{leg === 'pickup' ? <MapPin size={18} /> : <Truck size={18} />}</div>
                  <div className="run-main">
                    <div className="run-title">
                      <button type="button" className="link-strong" onClick={() => ui.openCustomer(o.customerId)}>{c?.name}</button>
                      <StatusBadge tone={meta.tone}>{meta.short}</StatusBadge>
                      {late && <StatusBadge tone="red">Late</StatusBadge>}
                    </div>
                    <div className="run-sub">
                      <button type="button" className="link-btn" onClick={() => ui.openOrder(o.id)}>{o.number}</button>
                      · {formatShortDate(o[leg].date)} · {o[leg].slot}
                      {o.items.length > 0 && ` · ${o.totals.pieces} pcs`}
                    </div>
                    <div className="run-addr">{o[leg].address}</div>
                    {o.notes && <div className="run-note">{o.notes}</div>}
                  </div>
                  <div className="run-side">
                    {leg === 'delivery' && due > 0 && <div className="cod">Cash on Delivery · {formatCurrency(due)}</div>}
                    {tab !== 'done' && (
                      <select className="input input-sm" value={o[leg].riderId || ''} onChange={(e) => { setLeg(o, leg, { riderId: e.target.value }); ui.toast('Rider assigned'); }} aria-label="Rider">
                        <option value="">Assign rider…</option>
                        {riders.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                      </select>
                    )}
                    <div className="run-actions">
                      <a className="icon-btn icon-btn-sm" href={`tel:${c?.phone}`} aria-label="Call" title="Call"><Phone size={15} /></a>
                      <a className="icon-btn icon-btn-sm" href={mapsLink(o[leg].address)} target="_blank" rel="noreferrer" aria-label="Open in maps" title="Directions"><Navigation size={15} /></a>
                      <button type="button" className="icon-btn icon-btn-sm" onClick={() => ui.openComposer({ customerId: o.customerId, orderId: o.id, template: leg === 'delivery' ? 'out' : 'received' })} aria-label="Message" title="Message"><MessageCircle size={15} /></button>
                      {tab === 'pickups' && (
                        <>
                          <button type="button" className="icon-btn icon-btn-sm" onClick={() => reschedule(o, 'pickup')} aria-label="Reschedule" title="Reschedule"><CalendarClock size={15} /></button>
                          <button type="button" className="icon-btn icon-btn-sm" onClick={() => cancelPickup(o)} aria-label="Cancel pickup" title="Cancel"><Ban size={15} /></button>
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate(`/pos/${o.id}`)}><PackageCheck size={15} /> Picked up</button>
                        </>
                      )}
                      {tab === 'deliveries' && o.status === 'ready' && (
                        <>
                          <button type="button" className="icon-btn icon-btn-sm" onClick={() => reschedule(o, 'delivery')} aria-label="Reschedule" title="Reschedule"><CalendarClock size={15} /></button>
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => dispatch(o)}><Truck size={15} /> Dispatch</button>
                        </>
                      )}
                      {tab === 'deliveries' && o.status === 'out_for_delivery' && (
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => deliver(o)}><CheckCircle2 size={15} /> Delivered</button>
                      )}
                      {tab === 'deliveries' && ['received', 'washing', 'wash_completed', 'ironing'].includes(o.status) && (
                        <span className="muted-text">Still {meta.short.toLowerCase()}</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {booking && <BookPickupModal onClose={() => setParams({})} />}
    </>
  );
}
