import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Banknote, Bike, CalendarPlus, CheckCircle2, History, ListChecks, MapPin, Navigation, PackageCheck, Phone, Truck, XCircle } from 'lucide-react';
import StatusBadge from '../../components/common/StatusBadge';
import DateRangeFilter, { initialRange } from '../../components/common/DateRangeFilter';
import { EmptyState } from '../../components/common/ui';
import { PortalGroup, PortalTabs } from '../../components/portal/PortalLayout';
import PortalHistory from '../../components/portal/PortalHistory';
import { DropTripModal, TripCard } from '../../components/orders/WarehouseTrips';
import DropPickupModal from '../../components/orders/DropPickupModal';
import MissedDeliveryModal from '../../components/orders/MissedDeliveryModal';
import { AddPickupModal } from '../../components/orders/RiderRunForms';
import { CollectModal, PickupModal } from '../../components/riders/RiderRunModals';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../hooks/useAuth';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { DISPATCHABLE_STATUSES, RIDER_WORK, TRIP_META, canHoldCash, clothesStatus, codToCollect, needsAccept, orderKg, pickupPieces, shownKg, taskNeedsAccept } from '../../utils/constants';
import { dateKey, formatCurrency, formatDateTime, formatNumber, formatShortDate, formatSlot, todayKey } from '../../utils/format';
import { inRange, rangeLabel } from '../../utils/dateRange';
import { balanceDue } from '../../utils/pricing';
import { isOnSalary, payLines } from '../../utils/riderPay';

const FINISHED = ['delivered', 'completed'];
const JOBS_SHOWN = 50;

/** The rider's phone screen: say yes or no to new work, do it step by step, see finished work and money. */
export default function RiderPortal() {
  const { db, orderCode, riderAction, answerWork, finishTask } = useStore();
  const ui = useUI();
  const { user, authDisabled } = useAuth();
  const [params, setParams] = useSearchParams();
  const [chosenTab, setTab] = useState(null);
  const [modal, setModal] = useState(null); // { kind, id } of the window that is open
  const [busy, setBusy] = useState(false);
  const [range, setRange] = useState(() => initialRange());
  useAutoRefresh(true, 15);

  const isRider = user.role === 'rider';
  // Without a login the rider is in the link. With login on, the shop only looks: the server lets nobody else answer.
  const acts = isRider || authDisabled;
  const riders = db.staff.filter((s) => s.role === 'rider' && s.active);
  const rider = isRider ? db.staff.find((s) => s.id === user.id) : riders.find((r) => r.id === params.get('rider'));

  if (!rider) {
    return (
      <PortalGroup title="Who are you?">
        {riders.length === 0 && <EmptyState icon={Bike} title="No riders yet" text="Add a staff member with the rider role." />}
        {riders.map((r) => <button key={r.id} type="button" className="run-card portal-pick" onClick={() => setParams({ rider: r.id })}><div className="run-icon tone-teal"><Bike size={18} /></div><div className="run-main"><strong>{r.name}</strong><span className="run-sub">{r.phone}</span></div></button>)}
      </PortalGroup>
    );
  }

  const today = todayKey();
  const customerOf = (o) => db.customers.find((c) => c.id === o.customerId);
  const orderOf = (id) => db.orders.find((o) => o.id === id);
  const byDay = (leg) => (a, b) => `${a[leg].date}${a[leg].slot}`.localeCompare(`${b[leg].date}${b[leg].slot}`);
  const pickups = db.orders.filter((o) => o.status === 'scheduled' && o.pickup?.riderId === rider.id).sort(byDay('pickup'));
  const allDeliveries = db.orders.filter((o) => o.delivery?.riderId === rider.id && !o.delivery.selfPick && o.status !== 'cancelled');
  const deliveries = allDeliveries.filter((o) => !FINISHED.includes(o.status)).sort(byDay('delivery'));
  const trips = db.warehouseTrips.filter((t) => t.riderId === rider.id);
  const tasks = db.tasks.filter((t) => t.assigneeId === rider.id).sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));

  // New: nothing here is the rider's work until they say yes.
  const fresh = {
    trips: trips.filter((t) => !t.doneAt && !t.acceptedAt),
    deliveries: deliveries.filter((o) => needsAccept(o.delivery)),
    pickups: pickups.filter((o) => !o.pickup.done && needsAccept(o.pickup)),
    tasks: tasks.filter(taskNeedsAccept),
  };
  const freshIds = Object.fromEntries(Object.entries(fresh).map(([key, list]) => [key, list.map((x) => x.id)]));
  const freshCount = Object.values(fresh).reduce((a, list) => a + list.length, 0);

  const taken = deliveries.filter((o) => !needsAccept(o.delivery));
  const todo = [
    { title: 'With you, for the customer', kind: 'delivery', list: taken.filter((o) => o.status === 'out_for_delivery') },
    ...Object.entries(TRIP_META).map(([direction, m]) => ({ title: m.task, kind: 'trip', list: trips.filter((t) => !t.doneAt && t.acceptedAt && t.direction === direction) })),
    { title: 'Bring to the store', kind: 'pickup', list: pickups.filter((o) => o.pickup.done) },
    { title: 'Ready to deliver', kind: 'delivery', list: taken.filter((o) => DISPATCHABLE_STATUSES.includes(o.status)) },
    { title: 'Pickup from customer', kind: 'pickup', list: pickups.filter((o) => !o.pickup.done && !needsAccept(o.pickup)) },
    { title: 'Collect the money', kind: 'delivery', list: allDeliveries.filter((o) => FINISHED.includes(o.status) && balanceDue(o) > 0) },
    { title: 'Tasks', kind: 'task', list: tasks.filter((t) => !t.done && !taskNeedsAccept(t)) },
    { title: 'Deliver later, not ready yet', kind: 'delivery', list: taken.filter((o) => o.status !== 'out_for_delivery' && !DISPATCHABLE_STATUSES.includes(o.status)) },
  ].filter((s) => s.list.length > 0);
  const todoCount = todo.reduce((a, s) => a + s.list.length, 0);

  const tabs = [
    { key: 'new', label: 'New', count: freshCount },
    { key: 'todo', label: 'To do', count: todoCount },
    { key: 'history', label: 'History', icon: History },
    { key: 'money', label: 'Money', icon: Banknote },
  ];
  const tab = chosenTab ?? (freshCount > 0 || todoCount === 0 ? 'new' : 'todo');

  const run = async (fn, message, tone) => {
    setBusy(true);
    try {
      await fn();
      ui.toast(message, tone);
    } catch (err) {
      ui.toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const answer = async (kind, work) => {
    if (kind === 'accept') return run(() => answerWork('accept', work), 'Accepted');
    const reason = await ui.prompt({ title: 'Reject this work?', label: 'Reason (optional)', placeholder: 'e.g. Bike broken', confirmLabel: 'Reject', tone: 'danger' });
    if (reason === null) return undefined;
    return run(() => answerWork('reject', { ...work, reason }), 'Rejected. The shop chooses somebody else.', 'warning');
  };
  const answerButtons = (work) => acts && (
    <>
      <button type="button" className="btn" disabled={busy} onClick={() => answer('reject', work)}><XCircle size={17} /> Reject</button>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => answer('accept', work)}><CheckCircle2 size={17} /> Accept</button>
    </>
  );

  const renderTrip = (t) => (
    <TripCard brief key={t.id} trip={t}>
      {acts && !t.doneAt && !t.acceptedAt && answerButtons({ trips: [t.id] })}
      {acts && !t.doneAt && t.acceptedAt && <button type="button" className="btn btn-primary" onClick={() => setModal({ kind: 'drop', id: t.id })}><PackageCheck size={17} /> {TRIP_META[t.direction].done}</button>}
    </TripCard>
  );

  const renderTask = (t) => (
    <div key={t.id} className={`run-card ${!t.done && t.due && t.due < today ? 'is-late' : ''}`}>
      <div className="run-icon tone-purple"><ListChecks size={18} /></div>
      <div className="run-main">
        <div className="run-title"><strong>{t.title}</strong>{t.done && <StatusBadge tone="green">Done</StatusBadge>}</div>
        {t.due && <div className="run-sub">Due {t.due === today ? 'today' : formatShortDate(t.due)}</div>}
        {t.notes && <div className="run-note">{t.notes}</div>}
      </div>
      {!t.done && (
        <div className="run-side"><div className="run-actions">
          {taskNeedsAccept(t) ? answerButtons({ tasks: [t.id] }) : acts && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(() => finishTask(t.id), 'Task done')}><CheckCircle2 size={17} /> Done</button>}
        </div></div>
      )}
    </div>
  );

  const renderRun = (o, leg) => {
    const c = customerOf(o);
    const job = o[leg];
    const due = balanceDue(o);
    const clothes = clothesStatus(o);
    const asked = !job.done && needsAccept(job);
    const late = !job.done && job.date < today;
    const pieces = o.items.length > 0 ? o.totals.pieces : leg === 'pickup' ? pickupPieces(o) : null;
    const kg = orderKg(db.warehouseTrips, o) || shownKg(o);
    const missed = leg === 'delivery' ? job.missed?.at(-1) : null;
    return (
      <div key={`${leg}-${o.id}`} className={`run-card ${late ? 'is-late' : ''}`}>
        <div className={`run-icon tone-${leg === 'pickup' ? 'blue' : 'teal'}`}>{leg === 'pickup' ? <MapPin size={18} /> : <Truck size={18} />}</div>
        <div className="run-main">
          <div className="run-title"><strong>{c?.name ?? 'Customer'}</strong><span className="portal-code">{orderCode(o)}</span>{late && <StatusBadge tone="red">Late</StatusBadge>}</div>
          <div className="portal-facts">{[leg === 'pickup' ? 'Pickup' : 'Delivery', formatShortDate(job.date), formatSlot(job.slot) || 'Any time', pieces && `${pieces} clothes`, kg ? `${formatNumber(kg, 2)} kg` : 'no kg yet'].filter(Boolean).join(' · ')}</div>
          <div className="portal-facts">{c?.phone || 'No phone number'}</div>
          <div className="run-addr">{job.address || 'No address'}</div>
          {leg === 'delivery' && (
            <div className="run-title">
              {!canHoldCash(o) && <StatusBadge tone={clothes.tone}>{clothes.label}</StatusBadge>}
              {due > 0 ? <StatusBadge tone={canHoldCash(o) ? 'red' : 'gray'}>{canHoldCash(o) ? `Collect ${formatCurrency(due)}` : `Not paid · ${formatCurrency(due)}`}</StatusBadge> : <StatusBadge tone="green">Nothing to collect</StatusBadge>}
            </div>
          )}
          {missed && <div className="run-note text-red">Not delivered {formatShortDate(missed.at)}: {missed.reason}</div>}
          {o.notes && <div className="run-note">{o.notes}</div>}
        </div>
        <div className="run-side">
          <div className="portal-contact">
            {c?.phone && <a href={`tel:${c.phone}`} aria-label={`Call ${c.name}`}><Phone size={16} /> Call</a>}
            {job.address && <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(job.address)}`} target="_blank" rel="noreferrer"><Navigation size={16} /> Directions</a>}
          </div>
          <div className="run-actions">
            {asked && answerButtons(leg === 'pickup' ? { pickups: [o.id] } : { deliveries: [o.id] })}
            {acts && !asked && leg === 'pickup' && !job.done && <button type="button" className="btn btn-primary" onClick={() => setModal({ kind: 'pickup', id: o.id })}><PackageCheck size={17} /> Picked up</button>}
            {acts && leg === 'pickup' && job.done && <button type="button" className="btn btn-primary" onClick={() => setModal({ kind: 'bring', id: o.id })}><PackageCheck size={17} /> Dropped at store</button>}
            {acts && !asked && leg === 'delivery' && DISPATCHABLE_STATUSES.includes(o.status) && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(() => riderAction(o.id, 'start', {}), `${orderCode(o)} is out for delivery`)}><Truck size={17} /> Start delivery</button>}
            {acts && leg === 'delivery' && o.status === 'out_for_delivery' && (
              <>
                <button type="button" className="btn" onClick={() => setModal({ kind: 'missed', id: o.id })}><XCircle size={17} /> Not delivered</button>
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => (due > 0 ? setModal({ kind: 'collect', id: o.id }) : run(() => riderAction(o.id, 'deliver', {}), `${orderCode(o)} delivered`))}><CheckCircle2 size={17} /> Delivered</button>
              </>
            )}
            {acts && leg === 'delivery' && FINISHED.includes(o.status) && <button type="button" className="btn btn-primary" onClick={() => setModal({ kind: 'collect', id: o.id })}><Banknote size={17} /> Collect money</button>}
          </div>
        </div>
      </div>
    );
  };

  const RENDER = { trip: renderTrip, task: renderTask, pickup: (o) => renderRun(o, 'pickup'), delivery: (o) => renderRun(o, 'delivery') };

  const cod = codToCollect(db.orders, rider.id, db.payments, true);
  const jobs = db.riderEarnings.filter((e) => e.riderId === rider.id && inRange(dateKey(e.at), range)).sort((a, b) => b.at.localeCompare(a.at));
  const kg = Math.round(jobs.reduce((a, e) => a + Number(e.kg || 0), 0) * 100) / 100;
  const work = payLines(db, rider, range).find((x) => x.kind === 'work');
  const label = rangeLabel(range);

  const closeModal = () => setModal(null);
  const order = modal && modal.kind !== 'drop' ? orderOf(modal.id) : null;
  const trip = modal?.kind === 'drop' ? trips.find((t) => t.id === modal.id) : null;
  const modalProps = order && { order, customer: customerOf(order), onClose: closeModal };

  return (
    <>
      {!isRider && (
        <div className="rider-select" style={{ marginBottom: 0 }}>
          <label htmlFor="portal-rider">Rider</label>
          <select id="portal-rider" className="input" value={rider.id} onChange={(e) => { setParams({ rider: e.target.value }); setTab(null); }}>
            {riders.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
      )}
      {!acts && <div className="callout tone-blue">You can look here. Only {rider.name} can accept, reject and finish this work, from their own login.</div>}
      <PortalTabs tabs={tabs} value={tab} onChange={setTab} />

      {tab === 'new' && (
        <PortalGroup title="New work: accept or reject" side={acts && freshCount > 1 && <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => answer('accept', freshIds)}>Accept all ({freshCount})</button>}>
          {freshCount === 0 && <EmptyState icon={Bike} title="No new work" text="Work the shop gives you shows here first." />}
          {fresh.trips.map(renderTrip)}
          {fresh.deliveries.map(RENDER.delivery)}
          {fresh.pickups.map(RENDER.pickup)}
          {fresh.tasks.map(renderTask)}
        </PortalGroup>
      )}

      {tab === 'todo' && (
        <>
          {acts && <button type="button" className="btn" onClick={() => setModal({ kind: 'add' })}><CalendarPlus size={17} /> Add pickup (customer called you)</button>}
          {todo.length === 0 && <EmptyState icon={CheckCircle2} title="Nothing to do" text={freshCount > 0 ? 'Accept new work first.' : 'All work is done.'} />}
          {todo.map((s) => <PortalGroup key={s.title} title={`${s.title} (${s.list.length})`}>{s.list.map(RENDER[s.kind])}</PortalGroup>)}
        </>
      )}

      {tab === 'history' && <PortalHistory key={rider.id} place="rider" path={`/rider/history?riderId=${encodeURIComponent(rider.id)}`} />}

      {tab === 'money' && (
        <>
          <PortalGroup title="Customers' money">
            <div className="portal-money">
              <div><span>Still to collect</span><strong className={cod.total > cod.withRider ? 'text-red' : ''}>{formatCurrency(cod.total - cod.withRider)}</strong></div>
              <div><span>Cash with you, give to the shop</span><strong className={cod.withRider > 0 ? 'text-red' : ''}>{formatCurrency(cod.withRider)}</strong></div>
            </div>
          </PortalGroup>
          <PortalGroup title="Your work" side={<DateRangeFilter value={range} onChange={setRange} />}>
            <div className="portal-money">
              <div><span>Kg carried · {label}</span><strong>{formatNumber(kg, 2)} kg</strong></div>
              {isOnSalary(rider)
                ? <div><span>How you are paid</span><strong>Monthly salary</strong></div>
                : <div><span>Earned · {label}</span><strong>{formatCurrency(work?.earned ?? 0)}</strong></div>}
              {work && <div><span>Shop still has to pay you</span><strong>{formatCurrency(Math.max(0, work.due))}</strong></div>}
            </div>
            {jobs.length === 0 && <EmptyState icon={Bike} title="No finished work in these dates" text="A job shows here once the clothes are dropped or delivered." />}
            {jobs.slice(0, JOBS_SHOWN).map((e) => {
              const o = orderOf(e.orderId);
              return (
                <div key={e.id} className="run-card">
                  <div className="run-main">
                    <div className="run-title"><strong>{RIDER_WORK[e.work]?.label ?? e.work}</strong></div>
                    <div className="run-sub">{[formatDateTime(e.at), o && orderCode(o), o && customerOf(o)?.name].filter(Boolean).join(' · ')}</div>
                    <div className="run-sub"><span className="strong">{e.kg ? `${formatNumber(e.kg, 2)} kg` : 'No weight yet'}</span>{!e.onSalary && ` × Rs ${e.rate} = `}{!e.onSalary && <span className="strong">{formatCurrency(e.amount)}</span>}</div>
                  </div>
                </div>
              );
            })}
            {jobs.length > JOBS_SHOWN && <span className="muted-text">Newest {JOBS_SHOWN} of {jobs.length} jobs. The totals count all of them.</span>}
          </PortalGroup>
        </>
      )}
      {!isRider && !authDisabled && <Link to={`/rider?rider=${rider.id}`}>Open on the Riders page</Link>}

      {modal?.kind === 'add' && (
        <AddPickupModal
          riderId={rider.id}
          // Work the rider adds is theirs already. Without a login the server does not know that it is the rider.
          onSaved={(o) => { if (!isRider) answerWork('accept', { pickups: [o.id], deliveries: [o.id] }).catch(() => {}); }}
          onClose={closeModal}
        />
      )}
      {trip && <DropTripModal trip={trip} riderName={rider.name} onClose={closeModal} />}
      {order && modal.kind === 'pickup' && <PickupModal {...modalProps} />}
      {order && modal.kind === 'bring' && <DropPickupModal {...modalProps} />}
      {order && modal.kind === 'missed' && <MissedDeliveryModal {...modalProps} />}
      {order && modal.kind === 'collect' && <CollectModal {...modalProps} />}
    </>
  );
}
