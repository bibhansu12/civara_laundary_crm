import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Banknote, Bike, CalendarPlus, CheckCircle2, MapPin, Navigation, PackageCheck, Phone, RefreshCw, Truck, XCircle,
} from 'lucide-react';
import Card from '../components/common/Card';
import DateRangeFilter, { initialRange } from '../components/common/DateRangeFilter';
import StatCard from '../components/common/StatCard';
import StatusBadge from '../components/common/StatusBadge';
import { EmptyState, PageHeader, Segmented } from '../components/common/ui';
import RiderCod from '../components/orders/RiderCod';
import { AssignRunModal } from '../components/orders/BulkRiders';
import { AssignTripModal, TripCard } from '../components/orders/WarehouseTrips';
import RiderWork from '../components/riders/RiderWork';
import { kgSummary } from '../components/riders/RiderJobs';
import RiderPayCards, { RiderPayText } from '../components/riders/RiderPayInfo';
import { isOnSalary } from '../utils/riderPay';
import { AddPickupModal } from '../components/orders/RiderRunForms';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { useAuth } from '../hooks/useAuth';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { TRIP_META, canAssignRider, canHoldCash, clothesStatus, codToCollect, needsAccept, pickupPieces, rejectedTripOf, tripOrders } from '../utils/constants';
import { dateKey, formatCurrency, formatShortDate, todayKey, formatSlot } from '../utils/format';
import { inRange, rangeFromParams, rangeLabel, rangeQuery } from '../utils/dateRange';
import { balanceDue } from '../utils/pricing';

const FINISHED = ['delivered', 'completed'];

/** The shop looks at the riders' work here and gives it out. Riders themselves use RiderPortal. */
export default function RiderPage() {
  const { db, orderCode, refresh, update } = useStore();
  const ui = useUI();
  const { can, authDisabled } = useAuth();
  const activeRiders = db.staff.filter((s) => s.role === 'rider' && s.active);
  // A rider who was switched off but still owes the shop money stays on the page, so no COD is missed.
  const riders = [...activeRiders, ...db.staff.filter((s) => s.role === 'rider' && !s.active && codToCollect(db.orders, s.id, db.payments).total > 0)];
  const [params, setParams] = useSearchParams();
  // ?rider=<id>&<dates> (from the Total kg page) opens the page on that rider and those dates.
  const [chosen, setChosen] = useState(() => (riders.some((r) => r.id === params.get('rider')) ? params.get('rider') : null));
  const [again, setAgain] = useState(null); // rejected work given to another rider: { leg, orders } or { direction, orders }
  const [cardKey, setCardKey] = useState(null); // the card on top whose rows are listed
  const [range, setRange] = useState(() => rangeFromParams(params) ?? initialRange());
  const seesPay = can('staff'); // kg and money cards
  const tab = params.get('tab') ? 'all' : 'runs';
  // ?add=pickup (from the dashboard and the top bar) opens the pickup form.
  const adding = params.get('add') === 'pickup';
  // The Calls page also sends phone, name, date and slot (and address, kg, notes for a website request) to fill the form in.
  const PREFILL = ['phone', 'name', 'date', 'slot', 'address', 'kg', 'notes'];
  // ?request=<id>: the pickup comes from a website request, which is marked assigned once saved.
  const requestId = params.get('request');
  const prefill = Object.fromEntries(PREFILL.filter((k) => params.get(k)).map((k) => [k, params.get(k)]));
  const setAdding = (open) => setParams((p) => {
    const next = new URLSearchParams(p);
    if (open) next.set('add', 'pickup');
    else ['add', 'request', ...PREFILL].forEach((k) => next.delete(k));
    return next;
  }, { replace: true });
  useAutoRefresh(true, 15);
  // ?show=cod (the dashboard card "COD to collect") goes to the money table on the first tab.
  const showMoney = params.get('show') === 'cod';
  useEffect(() => {
    if (!showMoney) return undefined;
    const timer = window.setTimeout(() => document.getElementById('card-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    return () => window.clearTimeout(timer);
  }, [showMoney]);

  // The shop sees every rider together ('all', the default) or one rider.
  const riderId = chosen ?? (riders.length > 0 ? 'all' : undefined);
  const allRiders = riderId === 'all';
  const rider = riders.find((r) => r.id === riderId);
  const riderIds = new Set(riders.map((r) => r.id));
  const mine = (id) => Boolean(id) && (allRiders ? riderIds.has(id) : id === riderId);
  const riderName = (id) => riders.find((r) => r.id === id)?.name;
  const today = todayKey();
  const customerOf = (o) => db.customers.find((c) => c.id === o.customerId);
  const deliversFor = (o) => mine(o.delivery?.riderId) && !o.delivery.selfPick;
  // An order can be both a pickup and a delivery run, for the same or for two riders.
  // A delivery shows as soon as it is assigned, even before the clothes reach the shop.
  const bySlot = (leg) => (a, b) => `${a[leg].date}${a[leg].slot}`.localeCompare(`${b[leg].date}${b[leg].slot}`);

  const pickups = db.orders.filter((o) => o.status === 'scheduled' && mine(o.pickup?.riderId)).sort(bySlot('pickup'));
  const deliveries = db.orders.filter((o) => deliversFor(o) && !['cancelled', ...FINISHED].includes(o.status)).sort(bySlot('delivery'));
  const trips = db.warehouseTrips.filter((t) => mine(t.riderId) && !t.doneAt);
  const doneTrips = db.warehouseTrips.filter((t) => mine(t.riderId) && t.doneAt && inRange(dateKey(t.doneAt), range));
  const runTotal = pickups.length + deliveries.length + trips.length;
  // Work the rider has not said yes or no to. It is theirs only after they accept.
  const fresh = {
    trips: trips.filter((t) => !t.acceptedAt),
    pickups: pickups.filter((o) => !o.pickup.done && needsAccept(o.pickup)),
    deliveries: deliveries.filter((o) => needsAccept(o.delivery)),
  };
  const freshCount = fresh.trips.length + fresh.pickups.length + fresh.deliveries.length;
  const freshOrders = fresh.trips.reduce((a, t) => a + t.items.length, 0) + fresh.pickups.length + fresh.deliveries.length;
  // Work a rider said no to and nobody has been given since. Only the shop can give it to another rider.
  const staffName = (id) => db.staff.find((s) => s.id === id)?.name ?? 'Rider';
  const saidNo = (id) => allRiders || id === riderId;
  const rejectedRun = (leg) => (o) => o[leg]?.rejected && !o[leg].riderId && !o[leg].selfPick && canAssignRider(o, leg) && saidNo(o[leg].rejected.riderId);
  const rejected = {
    deliveries: db.orders.filter(rejectedRun('delivery')).sort(bySlot('delivery')),
    pickups: db.orders.filter(rejectedRun('pickup')).sort(bySlot('pickup')),
    trips: [], // one entry per rejected trip, with the orders still waiting
  };
  db.orders.forEach((o) => {
    const trip = rejectedTripOf(db.warehouseTrips, o);
    if (!trip || !saidNo(trip.riderId)) return;
    const same = rejected.trips.find((t) => t.id === trip.id);
    if (same) same.orders.push(o);
    else rejected.trips.push({ ...trip, orders: [o] });
  });
  const rejectedCount = rejected.deliveries.length + rejected.pickups.length + rejected.trips.reduce((a, t) => a + t.orders.length, 0);
  const isDelivered = (o) => o.delivery.done || FINISHED.includes(o.status);
  // Stat cards follow the date filter. A delivery counts in the range when its delivery day,
  // its hand-over or a "not delivered" falls in it (a miss moves the delivery day forward).
  const deliveredIn = (o) => o.history.some((h) => FINISHED.includes(h.status) && inRange(dateKey(h.at), range));
  const missedIn = (o) => (o.delivery?.missed ?? []).some((m) => inRange(dateKey(m.at), range));
  const rangeDeliveries = db.orders.filter((o) => deliversFor(o)
    && ((o.delivery.date && inRange(o.delivery.date, range)) || deliveredIn(o) || missedIn(o)));
  const rangePickups = db.orders.filter((o) => mine(o.pickup?.riderId) && o.pickup.date && inRange(o.pickup.date, range));
  const dv = { delivered: 0, remaining: 0, missed: 0, cancelled: 0 };
  rangeDeliveries.forEach((o) => {
    if (o.status === 'cancelled') dv.cancelled += 1;
    else if (isDelivered(o)) dv.delivered += 1;
    else if (missedIn(o)) dv.missed += 1;
    else dv.remaining += 1;
  });
  // pickup.done is also set when a booking is cancelled, so cancelled is checked first.
  const pk = { done: 0, remaining: 0, cancelled: 0 };
  rangePickups.forEach((o) => {
    if (o.status === 'cancelled') pk.cancelled += 1;
    else if (o.pickup.done) pk.done += 1;
    else pk.remaining += 1;
  });
  const rangeLate = rangePickups.filter((o) => o.status === 'scheduled' && !o.pickup.done && o.pickup.date < today).length
    + rangeDeliveries.filter((o) => o.status !== 'cancelled' && !isDelivered(o) && o.delivery.date < today).length;
  const assigned = rangeDeliveries.length + rangePickups.length;
  const label = rangeLabel(range);
  const pending = db.orders.filter((o) => deliversFor(o) && FINISHED.includes(o.status) && balanceDue(o) > 0);
  const cod = codToCollect(db.orders, allRiders ? null : riderId, db.payments);
  const collected = db.payments.filter((p) => (mine(p.by) || mine(p.heldBy)) && p.kind === 'order' && inRange(dateKey(p.at), range));
  const sum = (list) => list.reduce((a, p) => a + p.amount, 0);

  // The rows behind each card, so the list below shows exactly what the card counted. Only for the shop.
  const runKeys = (dels, picks) => new Set([...dels.map((o) => `delivery-${o.id}`), ...picks.map((o) => `pickup-${o.id}`)]);
  const live = (o) => o.status !== 'cancelled';
  const CARD_ROWS = {
    assigned: () => ({ label: `Assigned · ${label}`, keys: runKeys(rangeDeliveries, rangePickups) }),
    delivered: () => ({ label: `Delivered · ${label}`, keys: runKeys(rangeDeliveries.filter((o) => live(o) && isDelivered(o)), []) }),
    remaining: () => ({ label: `Remaining · ${label}`, keys: runKeys(rangeDeliveries.filter((o) => live(o) && !isDelivered(o) && !missedIn(o)), rangePickups.filter((o) => live(o) && !o.pickup.done)) }),
    cancelled: () => ({ label: `Cancelled · ${label}`, keys: runKeys(rangeDeliveries.filter((o) => !live(o)), rangePickups.filter((o) => !live(o))) }),
    trips: () => ({ label: `Warehouse trips · ${label}`, keys: new Set(doneTrips.map((t) => `trip-${t.id}`)) }),
  };
  // Kg the riders carried in the dates and what they earned with it. The card opens RiderKgPage.
  const jobs = db.riderEarnings.filter((e) => (allRiders ? db.staff.some((s) => s.id === e.riderId && s.role === 'rider') : e.riderId === riderId) && inRange(dateKey(e.at), range));
  const clearCard = () => setCardKey(null);
  const pick = CARD_ROWS[cardKey] ? { ...CARD_ROWS[cardKey](), onClear: clearCard } : null;
  const showCard = (key) => () => { setCardKey(key); setParams({ tab: 'all' }, { replace: true }); };
  // The COD card goes to the money table on the first tab, ready to type.
  const showCod = () => {
    setCardKey(null);
    setParams({}, { replace: true });
    window.setTimeout(() => document.getElementById('rider-money')?.focus({ preventScroll: true }), 80);
  };
  const payLink = (link) => (can('payments') ? link : null);

  const renderTrip = (t) => (
    <TripCard key={t.id} trip={t} rider={allRiders ? riderName(t.riderId) : ''} />
  );

  const againButton = (work) => can('orders') && <button type="button" className="btn btn-primary btn-sm" onClick={() => setAgain(work)}><Bike size={15} /> Assign again</button>;

  const renderRejectedTrip = (t) => (
    <div key={t.id} className="run-card">
      <div className={`run-icon tone-${TRIP_META[t.direction].tone}`}><Truck size={18} /></div>
      <div className="run-main">
        <div className="run-title">
          <strong>{TRIP_META[t.direction].task}</strong>
          <StatusBadge tone="red">{`Rejected by ${staffName(t.riderId)}`}</StatusBadge>
        </div>
        <div className="run-sub">{t.orders.map((o) => `${orderCode(o)} ${customerOf(o)?.name ?? 'Customer'}`).join(', ')}</div>
        {t.reason && <div className="run-note text-red">Reason: {t.reason}</div>}
      </div>
      <div className="run-side"><div className="run-actions">{againButton({ direction: t.direction, orders: t.orders })}</div></div>
    </div>
  );

  const renderRun = (o, leg) => {
    const c = customerOf(o);
    const due = balanceDue(o);
    const clothes = clothesStatus(o);
    const job = o[leg];
    const late = job.date < today && !job.done;
    const refused = !job.riderId && job.rejected;
    const asked = !job.done && needsAccept(job);
    return (
      <div key={`${leg}-${o.id}`} className={`run-card ${late ? 'is-late' : ''}`}>
        <div className={`run-icon tone-${leg === 'pickup' ? 'blue' : 'teal'}`}>{leg === 'pickup' ? <MapPin size={18} /> : <Truck size={18} />}</div>
        <div className="run-main">
          <div className="run-title">
            <strong>{c?.name ?? 'Customer'}</strong>
            <StatusBadge tone={clothes.tone}>{clothes.label}</StatusBadge>
            {clothes.place && <span className="muted-text">{clothes.place}</span>}
            {late && <StatusBadge tone="red">Late</StatusBadge>}
            {refused && <StatusBadge tone="red">{`Rejected by ${staffName(refused.riderId)}`}</StatusBadge>}
          </div>
          <div className="run-sub">{orderCode(o)} · {formatShortDate(job.date)} · {formatSlot(job.slot) || 'Any time'}{allRiders && !refused && ` · ${riderName(job.riderId) ?? 'Rider'}`}{o.items.length > 0 ? ` · ${o.totals.pieces} pcs` : leg === 'pickup' && pickupPieces(o) && ` · ${pickupPieces(o)} clothes`}</div>
          <div className="run-addr">{job.address || 'No address'}</div>
          {leg === 'delivery' && o.delivery.missed?.length > 0 && (
            <div className="run-note text-red">
              Not delivered {o.delivery.missed.length > 1 ? `${o.delivery.missed.length} times` : ''} · last {formatShortDate(o.delivery.missed.at(-1).at)}: {o.delivery.missed.at(-1).reason}
            </div>
          )}
          {refused?.reason && <div className="run-note text-red">Reason: {refused.reason}</div>}
          {o.notes && <div className="run-note">{o.notes}</div>}
        </div>
        <div className="run-side">
          {leg === 'delivery' && (due > 0
            ? !canHoldCash(o) ? <StatusBadge tone="gray">{`Not paid · ${formatCurrency(due)}`}</StatusBadge> : (can('payments')
              ? <button type="button" className="cod" title="Enter the money received" onClick={() => ui.openPayment({ orderId: o.id })}>COD · collect {formatCurrency(due)}</button>
              : <div className="cod">COD · collect {formatCurrency(due)}</div>)
            : <StatusBadge tone="green">Nothing to collect</StatusBadge>)}
          <div className="run-actions">
            {c?.phone && <a className="icon-btn icon-btn-sm" href={`tel:${c.phone}`} aria-label="Call" title="Call"><Phone size={15} /></a>}
            {job.address && <a className="icon-btn icon-btn-sm" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(job.address)}`} target="_blank" rel="noreferrer" aria-label="Directions" title="Directions"><Navigation size={15} /></a>}
            <button type="button" className="btn btn-sm" onClick={() => ui.openOrder(o.id)}>Open order</button>
            {refused && againButton({ leg, orders: [o] })}
            {leg === 'pickup' && job.done && <span className="muted-text">Coming to the shop</span>}
            {leg === 'delivery' && !asked && !refused && ['scheduled', 'received', 'at_warehouse', 'washing'].includes(o.status) && <span className="muted-text">{o.status === 'scheduled' ? 'Not at the shop yet' : 'Not ready yet'}</span>}
          </div>
        </div>
      </div>
    );
  };

  const taken = trips.filter((t) => t.acceptedAt);
  const sections = [
    ...Object.entries(TRIP_META).map(([direction, m]) => ({ title: m.task, list: taken.filter((t) => t.direction === direction), leg: 'trip' })),
    { title: 'Pickup from customer', list: pickups.filter((o) => !o.pickup.done && !fresh.pickups.includes(o)), leg: 'pickup' },
    { title: 'Drop picked up clothes at store', list: pickups.filter((o) => o.pickup.done), leg: 'pickup' },
    { title: 'Payment pending', list: pending, leg: 'delivery' },
  ].filter((s) => s.list.length > 0);

  return (
    <>
      <PageHeader
        title="Riders"
        subtitle="Each rider's work, history and cash. Riders accept and do their work in the rider portal."
        actions={
          <>
            <DateRangeFilter value={range} onChange={setRange} />
            <button type="button" className="btn" onClick={refresh}><RefreshCw size={16} /> Refresh</button>
            {can('payments') && <Link className="btn" to={`/payments?tab=rider-cash&rider=${riderId ?? 'all'}`}><Banknote size={16} /> Receive cash</Link>}
            {can('staff') && <Link className="btn" to="/staff">Manage riders</Link>}
            {riderId && <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}><CalendarPlus size={16} /> Assign pickup</button>}
          </>
        }
      />

      {riders.length > 0 && (
        <div className="rider-select">
          <label htmlFor="rider-select">Rider</label>
          <select id="rider-select" className="input" value={riderId} onChange={(e) => setChosen(e.target.value)}>
            <option value="all">All riders</option>
            {riders.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
      )}
      <RiderPayText rider={rider} />
      {rider && !rider.email && !authDisabled && (
        <div className="callout tone-amber">{rider.name} cannot sign in yet, so they cannot accept work. Add an email and password for them in Staff.</div>
      )}

      {!riderId ? (
        <Card><EmptyState icon={Bike} title="No riders yet" text="Add a staff member with the rider role." /></Card>
      ) : (
        <>
          <div className="grid-4">
            <StatCard icon={CalendarPlus} tone="blue" onClick={showCard('assigned')} label={`Assigned · ${label}`} value={assigned} sub={`${rangeDeliveries.length} deliveries · ${rangePickups.length} pickups`} />
            <StatCard icon={CheckCircle2} tone="green" onClick={showCard('delivered')} label={`Delivered · ${label}`} value={dv.delivered} sub={[`${pk.done} picked up`, dv.missed > 0 && `${dv.missed} not delivered`].filter(Boolean).join(' · ')} />
            <StatCard icon={Truck} tone="teal" onClick={showCard('remaining')} label={`Remaining · ${label}`} value={dv.remaining + pk.remaining} sub={[`${dv.remaining} to deliver · ${pk.remaining} to pick up`, rangeLate > 0 && `${rangeLate} late`].filter(Boolean).join(' · ')} />
            <StatCard icon={XCircle} tone="red" onClick={showCard('cancelled')} label={`Cancelled · ${label}`} value={dv.cancelled + pk.cancelled} sub={`${dv.cancelled} deliveries · ${pk.cancelled} pickups`} />
          </div>
          <div className="grid-4">
            <StatCard icon={Banknote} tone="red" onClick={showCod} label="COD to collect" value={formatCurrency(cod.total)} sub={[`${formatCurrency(cod.open)} out for delivery`, cod.delivered > 0 && `${formatCurrency(cod.delivered)} already delivered`, cod.withRider > 0 && `${formatCurrency(cod.withRider)} cash with ${allRiders ? 'riders' : 'the rider'}, not given to the shop`].filter(Boolean).join(' · ')} />
            <StatCard icon={CheckCircle2} tone="green" to={payLink(`/payments?show=riders&rider=${riderId}&${rangeQuery(range)}`)} label={`Collected · ${label}`} value={formatCurrency(sum(collected))} sub="All methods" />
            <StatCard icon={PackageCheck} tone="purple" onClick={showCard('trips')} label={`Warehouse trips · ${label}`} value={doneTrips.length} sub={['warehouse', 'washing', 'store'].map((place) => `${doneTrips.filter((t) => TRIP_META[t.direction].place === place).reduce((a, t) => a + tripOrders(t).length, 0)} orders to ${place}`).join(' · ')} />
            {seesPay && (
              <>
                <StatCard
                  icon={Bike} tone="green" label={`Total kg · ${label}`} {...kgSummary(jobs, !!rider && isOnSalary(rider))}
                  to={`/rider/kg?rider=${riderId}&${rangeQuery(range)}`}
                />
                <RiderPayCards rider={rider} range={range} to={`/rider/kg?rider=${riderId}&${rangeQuery(range)}`} />
              </>
            )}
          </div>
          <div id="card-list" />
          <Segmented
            label="View"
            value={tab}
            onChange={(key) => { setCardKey(null); setParams(key === 'runs' ? {} : { tab: key }, { replace: true }); }}
            options={[{ key: 'runs', label: `Remaining runs (${runTotal})` }, { key: 'all', label: 'All' }]}
          />
          {tab === 'all' && <RiderWork key={`${riderId}-${cardKey}`} riderId={allRiders ? null : riderId} range={range} pick={pick} money={seesPay} />}
          {tab === 'runs' && <RiderCod key={riderId} riders={riders} rider={rider} onChoose={setChosen} />}
          {tab === 'runs' && rejectedCount > 0 && (
            <Card className="panel">
              <div className="panel-head">
                <h2 className="panel-title">Rejected by the rider, choose again</h2>
                <span className="panel-count">{rejectedCount} {rejectedCount === 1 ? 'order' : 'orders'}</span>
              </div>
              <div className="run-list">
                {rejected.trips.map(renderRejectedTrip)}
                {rejected.deliveries.map((o) => renderRun(o, 'delivery'))}
                {rejected.pickups.map((o) => renderRun(o, 'pickup'))}
              </div>
            </Card>
          )}
          {tab === 'runs' && freshCount > 0 && (
            <Card className="panel">
              <div className="panel-head">
                <h2 className="panel-title">Waiting for the rider to accept</h2>
                <div className="panel-head-actions">
                <span className="panel-count">{freshOrders} {freshOrders === 1 ? 'order' : 'orders'}</span>
                <Link className="btn btn-sm" to={allRiders ? '/portal' : `/portal/rider?rider=${riderId}`}>Rider portal</Link>
                </div>
              </div>
              <div className="run-list">
                {fresh.trips.map(renderTrip)}
                {fresh.deliveries.map((o) => renderRun(o, 'delivery'))}
                {fresh.pickups.map((o) => renderRun(o, 'pickup'))}
              </div>
            </Card>
          )}
          {tab === 'runs' && sections.length === 0 && freshCount === 0 && rejectedCount === 0 && <Card><EmptyState icon={Bike} title="No runs right now" text="New runs appear here when the shop assigns them." /></Card>}
          {/* No Deliveries list here: they are in "All". */}
          {tab === 'runs' && sections.map((s) => (
            <Card key={s.title} className="panel">
              <div className="panel-head">
                <h2 className="panel-title">{s.title}</h2>
                <span className="panel-count">{s.list.length}</span>
              </div>
              <div className="run-list">{s.list.map((x) => (s.leg === 'trip' ? renderTrip(x) : renderRun(x, s.leg)))}</div>
            </Card>
          ))}
        </>
      )}

      {adding && riderId && <AddPickupModal riderId={allRiders ? null : riderId} riders={activeRiders} assign initial={prefill} onSaved={(order) => { if (requestId && db.pickupRequests?.some((r) => r.id === requestId)) update('pickupRequests', requestId, { status: 'assigned', orderId: order.id }); }} onClose={() => setAdding(false)} />}
      {again?.leg && <AssignRunModal again leg={again.leg} orders={again.orders} riders={activeRiders} onClose={() => setAgain(null)} />}
      {again?.direction && <AssignTripModal direction={again.direction} orders={again.orders} onClose={() => setAgain(null)} />}
    </>
  );
}
