import { useMemo, useState } from 'react';
import { Bike, CheckCircle2, History, PackageCheck, ShoppingBag, Truck } from 'lucide-react';
import StatusBadge from '../../components/common/StatusBadge';
import { EmptyState, SearchInput } from '../../components/common/ui';
import { PortalGroup, PortalTabs } from '../../components/portal/PortalLayout';
import PortalHistory from '../../components/portal/PortalHistory';
import { AssignTripModal, DropTripModal, TripCard } from '../../components/orders/WarehouseTrips';
import { AssignRunModal } from '../../components/orders/BulkRiders';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { TRIP_META, WASHING_STATUSES, collectsFromShop, hasTag, isTagSearch, needsAccept, openTripOf, orderAddress, orderItemGroups, orderKg, shownKg } from '../../utils/constants';
import { balanceDue } from '../../utils/pricing';
import { digitsOnly, formatCurrency, formatShortDate, formatSlot, formatTime, isOverdue } from '../../utils/format';

const PAGE = 40;
const many = (n) => `${n} ${n === 1 ? 'order' : 'orders'}`;

/** What each place receives and sends out, and its two lists of clothes. */
const PLACES = {
  warehouse: { receives: ['to_warehouse', 'from_washing'], sends: 'to_washing', lists: { waiting: { label: 'Not washed', statuses: ['at_warehouse'] }, ready: { label: 'Ready', statuses: ['ready'] } } },
  washing: { receives: ['to_washing'], sends: 'from_washing', lists: { waiting: { label: 'Washing', statuses: ['washing'] }, ready: { label: 'Ready', statuses: WASHING_STATUSES.filter((s) => s !== 'washing') } } },
};

/** The phone screen of the warehouse and of washing: receive clothes from riders, then choose orders and send them on. */
export default function PlacePortal({ place }) {
  const { receives, sends, lists } = PLACES[place];
  const { db, orderCode, portalAction } = useStore();
  const ui = useUI();
  const [chosenTab, setTab] = useState(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState([]);
  const [limit, setLimit] = useState(PAGE);
  const [receiving, setReceiving] = useState(null);
  const [sending, setSending] = useState(null); // orders for the next trip
  const [delivering, setDelivering] = useState(null); // orders that get a delivery rider
  const [busy, setBusy] = useState(false);
  useAutoRefresh(true, 15);

  const customers = useMemo(() => new Map(db.customers.map((c) => [c.id, c])), [db.customers]);
  const serviceNames = useMemo(() => Object.fromEntries(db.services.map((s) => [s.id, s.name])), [db.services]);
  const staffName = (id) => db.staff.find((s) => s.id === id)?.name ?? 'the rider';
  const riders = db.staff.filter((s) => s.role === 'rider' && s.active);

  const coming = db.warehouseTrips.filter((t) => !t.doneAt && receives.includes(t.direction));
  const leaving = db.warehouseTrips.filter((t) => !t.doneAt && t.direction === sends);
  const here = (key) => db.orders.filter((o) => lists[key].statuses.includes(o.status));

  const tabs = [
    { key: 'coming', label: 'Coming', count: coming.length },
    { key: 'waiting', label: lists.waiting.label, count: here('waiting').length },
    { key: 'ready', label: 'Ready', count: here('ready').length },
    { key: 'history', label: 'History', icon: History },
  ];
  const tab = chosenTab ?? (tabs.slice(0, 3).find((t) => t.count > 0)?.key ?? 'coming');
  const open = (key) => { setTab(key); setSelected([]); setLimit(PAGE); setQuery(''); };

  const q = query.trim().toLowerCase();
  const digits = digitsOnly(q);
  const matches = (o) => {
    if (!q) return true;
    const c = customers.get(o.customerId);
    if (isTagSearch(q)) return hasTag(o, orderCode(o), q);
    return orderCode(o).toLowerCase() === q || c?.name.toLowerCase().includes(q) || o.rack?.toLowerCase() === q || (digits.length >= 3 && c?.phone?.includes(digits));
  };
  const isList = tab === 'waiting' || tab === 'ready';
  // Orders already on a trip out are shown with that trip, above the list.
  const rows = isList ? here(tab).filter((o) => !openTripOf(db.warehouseTrips, o) && matches(o)).sort((a, b) => (a.dueAt ?? '').localeCompare(b.dueAt ?? '')) : [];
  const chosen = rows.filter((o) => selected.includes(o.id));
  const tripsOut = isList ? leaving.filter((t) => t.items.some((x) => here(tab).some((o) => o.id === x.orderId))) : [];

  const send = async (path, body, message) => {
    setBusy(true);
    try {
      await portalAction(`${place}/${path}`, body);
      ui.toast(message);
      setSelected([]);
    } catch (err) {
      ui.toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const ids = (list) => list.map((o) => o.id);

  const stopTrip = async (trip) => {
    const ok = await ui.confirm({ title: 'Cancel this trip?', message: `The clothes stay here and are taken off ${staffName(trip.riderId)}.`, confirmLabel: 'Cancel trip', cancelLabel: 'Keep' });
    if (ok) send(`trips/${trip.id}`, null, 'Trip cancelled');
  };
  const handOver = async (list) => {
    const ok = await ui.confirm({ title: `Customer took ${many(list.length)}?`, message: list.map((o) => `${orderCode(o)} ${customers.get(o.customerId)?.name ?? ''}`).join(', '), confirmLabel: 'Yes, taken', tone: 'primary' });
    if (ok) send('hand-over', { ids: ids(list) }, `${many(list.length)} self picked up`);
  };

  // What the chosen orders can do next.
  const atWarehouse = place === 'warehouse';
  const self = atWarehouse && tab === 'ready' ? chosen.filter(collectsFromShop) : [];
  const unpaid = self.filter((o) => balanceDue(o) > 0);
  const home = atWarehouse && tab === 'ready' ? chosen.filter((o) => !collectsFromShop(o)) : [];
  const goOut = home.filter((o) => o.delivery.riderId && !needsAccept(o.delivery));
  const noRider = home.filter((o) => !o.delivery.riderId);
  const unanswered = home.length - goOut.length - noRider.length;

  /** Who takes these washed clothes, and what is missing before they can go. */
  const nextLine = (o) => {
    if (!atWarehouse || o.status !== 'ready') return null;
    const due = balanceDue(o);
    if (collectsFromShop(o)) return <><StatusBadge tone="purple">Customer collects</StatusBadge>{due > 0 && <StatusBadge tone="red">{`Not paid · ${formatCurrency(due)}`}</StatusBadge>}</>;
    const { riderId, rejected, date, slot } = o.delivery;
    if (!riderId) return <StatusBadge tone="red">{rejected ? `${staffName(rejected.riderId)} rejected · choose again` : 'Choose delivery rider'}</StatusBadge>;
    return <><StatusBadge tone={needsAccept(o.delivery) ? 'amber' : 'green'}>{needsAccept(o.delivery) ? `Waiting for ${staffName(riderId)} to accept` : `${staffName(riderId)} accepted`}</StatusBadge><span className="muted-text">{[formatShortDate(date), formatSlot(slot)].filter(Boolean).join(', ')}</span></>;
  };

  const renderOrder = (o) => {
    const c = customers.get(o.customerId);
    const on = selected.includes(o.id);
    const kg = orderKg(db.warehouseTrips, o) || shownKg(o);
    return (
      <label key={o.id} className={`run-card portal-pick ${on ? 'is-on' : ''}`}>
        <input type="checkbox" checked={on} onChange={() => setSelected((s) => (on ? s.filter((x) => x !== o.id) : [...s, o.id]))} aria-label={`Choose ${orderCode(o)} ${c?.name ?? ''}`} />
        <div className="run-main">
          <div className="portal-card-head">
            <div className="run-title"><strong>{c?.name ?? 'Customer'}</strong><span className="portal-code">{orderCode(o)}</span>{o.express && <StatusBadge tone="amber">Express</StatusBadge>}{isOverdue(o) && <StatusBadge tone="red">Late</StatusBadge>}</div>
            {o.dueAt && <span className="portal-due">Due {formatShortDate(o.dueAt)}, {formatTime(o.dueAt)}</span>}
          </div>
          <div className="portal-facts">{[o.totals.pieces && `${o.totals.pieces} pcs`, kg ? `${kg} kg` : 'no kg yet', o.rack && `Rack ${o.rack}`].filter(Boolean).join(' · ')}</div>
          {o.items.length > 0 && (
            <ul className="portal-clothes">
              {orderItemGroups(o, serviceNames).map((g, i) => <li key={i}>{g.service && <b>{g.service}</b>}{g.clothes.length > 0 && <span>{g.clothes.join(', ')}</span>}</li>)}
            </ul>
          )}
          {atWarehouse && o.status === 'ready' && !collectsFromShop(o) && <div className="run-addr">{orderAddress(o, c) || 'No address'}</div>}
          {atWarehouse && o.status === 'ready' && <div className="run-title">{nextLine(o)}</div>}
          {o.notes && <div className="run-note">{o.notes}</div>}
        </div>
      </label>
    );
  };

  const empty = (title, text) => <EmptyState icon={PackageCheck} title={title} text={text} />;
  const receivingTrip = db.warehouseTrips.find((t) => t.id === receiving);

  return (
    <>
      <PortalTabs tabs={tabs} value={tab} onChange={open} />

      {tab === 'coming' && (
        <PortalGroup title="Riders bringing clothes here">
          {coming.length === 0 && empty('Nothing is coming', 'A trip shows here as soon as a rider is given clothes for this place.')}
          {coming.map((t) => (
            <TripCard brief key={t.id} trip={t} rider={staffName(t.riderId)}>
              {t.acceptedAt && <button type="button" className="btn btn-primary" onClick={() => setReceiving(t.id)}><PackageCheck size={17} /> Received</button>}
            </TripCard>
          ))}
        </PortalGroup>
      )}

      {tripsOut.length > 0 && (
        <PortalGroup title={`Given to a rider, for ${TRIP_META[sends].place}`}>
          {tripsOut.map((t) => (
            <TripCard brief key={t.id} trip={t} rider={staffName(t.riderId)}>
              <button type="button" className="btn" disabled={busy} onClick={() => stopTrip(t)}>Cancel trip</button>
            </TripCard>
          ))}
        </PortalGroup>
      )}

      {isList && (
        <PortalGroup
          title={{ waiting: atWarehouse ? 'Choose clothes to send to washing' : 'Choose clothes that are washed', ready: atWarehouse ? 'Choose clothes for the customer' : 'Choose clothes to send back' }[tab]}
          side={rows.length > 0 && <button type="button" className="link-btn" onClick={() => setSelected(chosen.length === rows.length ? [] : ids(rows))}>{chosen.length === rows.length ? 'Clear' : `Choose all (${rows.length})`}</button>}
        >
          <SearchInput value={query} onChange={(v) => { setQuery(v); setLimit(PAGE); }} placeholder="Customer ID, name, tag or rack…" />
          {rows.length === 0 && (q ? empty('Nothing found', 'Check the ID, name or tag.') : empty('Nothing here', tripsOut.length ? 'All of them are given to a rider.' : 'Clothes show here once they arrive.'))}
          {rows.slice(0, limit).map(renderOrder)}
          {rows.length > limit && <button type="button" className="btn" onClick={() => setLimit((l) => l + PAGE)}>Show more ({rows.length - limit} left)</button>}
        </PortalGroup>
      )}

      {tab === 'history' && <PortalHistory place={place} path={`/portal/${place}/history`} />}

      {chosen.length > 0 && (
        <div className="portal-bar" role="region" aria-label="Chosen orders">
          <div>
            <div className="row-between"><strong>{many(chosen.length)} chosen</strong><button type="button" className="link-btn" onClick={() => setSelected([])}>Clear</button></div>
            {unanswered > 0 && <span className="text-amber">{many(unanswered)} waiting for the rider to accept.</span>}
            {unpaid.length > 0 && <span className="text-red">{many(unpaid.length)} not paid. The shop takes the money first.</span>}
            <div className="portal-bar-buttons">
              {atWarehouse && tab === 'waiting' && <button type="button" className="btn btn-primary" onClick={() => setSending(chosen)}><Bike size={17} /> Send to washing</button>}
              {!atWarehouse && tab === 'waiting' && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => send('ready', { ids: ids(chosen) }, `${many(chosen.length)} ready`)}><CheckCircle2 size={17} /> Washed, ready</button>}
              {!atWarehouse && tab === 'ready' && <button type="button" className="btn btn-primary" onClick={() => setSending(chosen)}><Bike size={17} /> Send back to warehouse</button>}
              {goOut.length > 0 && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => send('send-out', { ids: ids(goOut) }, `${many(goOut.length)} out for delivery`)}><Truck size={17} /> Send for delivery ({goOut.length})</button>}
              {self.length > unpaid.length && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => handOver(self.filter((o) => balanceDue(o) === 0))}><ShoppingBag size={17} /> Customer took it ({self.length - unpaid.length})</button>}
              {noRider.length > 0 && <button type="button" className="btn btn-primary" onClick={() => setDelivering(noRider)}><Bike size={17} /> Choose delivery rider ({noRider.length})</button>}
              {home.length > noRider.length && noRider.length === 0 && <button type="button" className="btn" onClick={() => setDelivering(home)}>Change rider or time</button>}
              {self.length > 0 && home.length === 0 && <button type="button" className="btn" onClick={() => setDelivering(self)}>Deliver home instead</button>}
            </div>
          </div>
        </div>
      )}

      {sending && <AssignTripModal place={place} direction={sends} orders={sending} onDone={() => setSelected([])} onClose={() => setSending(null)} />}
      {delivering && <AssignRunModal place={place} orders={delivering} riders={riders} onDone={() => setSelected([])} onClose={() => setDelivering(null)} />}
      {receivingTrip && <DropTripModal place={place} trip={receivingTrip} riderName={staffName(receivingTrip.riderId)} onClose={() => setReceiving(null)} />}
    </>
  );
}
