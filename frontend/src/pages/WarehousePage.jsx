import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Download, ShoppingBag, Truck, Warehouse, WashingMachine, X } from 'lucide-react';
import Card from '../components/common/Card';
import StatusBadge from '../components/common/StatusBadge';
import DateRangeFilter, { initialRange } from '../components/common/DateRangeFilter';
import { ChipTabs, EmptyState, PageHeader, SearchInput } from '../components/common/ui';
import BulkRiders from '../components/orders/BulkRiders';
import { AssignTripModal, DropTripModal, TripCard } from '../components/orders/WarehouseTrips';
import OrderTypeList from '../components/orders/OrderTypeList';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import {
  REJECTED_LABEL, TRIP_META, WAREHOUSE_STATUSES, WASHING_STATUSES, collectsFromShop, describeOrderItems, isWashed, listStatus, needsAccept, nextActionLabel, nextTrip, openTripOf, orderAddress, riderInfo,
  shownKg,
} from '../utils/constants';
import { balanceDue, paymentStatus } from '../utils/pricing';
import { subscriptionMoney } from '../utils/subscriptions';
import { dateKey, digitsOnly, formatCurrency, formatDate, formatShortDate, formatTime } from '../utils/format';
import { inRange, rangeLabel } from '../utils/dateRange';
import { downloadPDF } from '../utils/pdf';

const PAGE = 40;
const NO_ADDRESS = '-';

const last = (o, status) => o.history.findLast((h) => h.status === status)?.at;

/**
 * The two stops between the store and the customer. arrivedAt is when the clothes last came in; older orders
 * without that step count from their creation. jobs are the rider's jobs in the bulk window.
 * labels: the words of the Status column (listStatus) that can occur there, for the status filter.
 */
const PLACES = {
  warehouse: {
    title: 'Warehouse',
    subtitle: 'Clothes at the warehouse. Select orders to send them to washing or to the customer.',
    icon: Warehouse,
    statuses: WAREHOUSE_STATUSES,
    jobs: ['to_washing', 'delivery'],
    labels: ['Not washed', 'Assigned to washing', 'Ready', 'Delivery rider assigned', REJECTED_LABEL],
    empty: 'Orders appear here after a rider drops them at the warehouse.',
    arrivedAt: (o) => last(o, o.status) ?? o.createdAt,
    tabs: [
      { key: 'all', label: 'All', match: () => true },
      { key: 'not_washed', label: 'Not washed, send to washing', match: (o) => o.status === 'at_warehouse' },
      { key: 'washed', label: 'Ready, send to customer', match: (o) => o.status === 'ready' },
    ],
  },
  washing: {
    title: 'Washing',
    subtitle: 'Clothes at washing. Press Ready when washed, then give them to a rider to take back to the warehouse.',
    icon: WashingMachine,
    statuses: WASHING_STATUSES,
    jobs: ['from_washing'],
    labels: ['Washing', 'Ready', 'Assigned to warehouse', REJECTED_LABEL],
    empty: 'Orders appear here after a rider drops them at washing.',
    arrivedAt: (o) => last(o, 'washing') ?? last(o, o.status) ?? o.createdAt,
    tabs: [
      { key: 'all', label: 'All', match: () => true },
      { key: 'not_washed', label: 'Washing', match: (o) => o.status === 'washing' },
      { key: 'washed', label: 'Ready, send back', match: (o) => o.status !== 'washing' },
    ],
  },
};

/** The Warehouse page and the Washing page: what is there now, and the riders who bring or take it. */
export default function WarehousePage({ place }) {
  const { title, subtitle, icon, statuses, jobs, labels, empty, arrivedAt, tabs: TABS } = PLACES[place];
  const { db, orderCode, setOrdersStatus, cancelTrip } = useStore();
  const ui = useUI();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.key === params.get('show')) ? params.get('show') : 'all';
  const [query, setQuery] = useState('');
  const [range, setRange] = useState(() => ({ ...initialRange(), preset: 'all', from: null, to: null }));
  const [payFilter, setPayFilter] = useState('all');
  const [status, setStatus] = useState(''); // '' = all, else a label of the Status column
  const [address, setAddress] = useState(''); // '' = all, else an addressKey
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState([]);
  const [dropping, setDropping] = useState(null);
  const [sending, setSending] = useState(null); // { orders, direction } while the rider, day and time are chosen
  useAutoRefresh();

  const customers = useMemo(() => new Map(db.customers.map((c) => [c.id, c])), [db.customers]);
  const staffNames = useMemo(() => Object.fromEntries(db.staff.map((s) => [s.id, s.name])), [db.staff]);
  const serviceNames = useMemo(() => Object.fromEntries(db.services.map((s) => [s.id, s.name])), [db.services]);

  const plans = useMemo(() => new Map(db.subscriptions.map((s) => [s.id, s])), [db.subscriptions]);
  const planOf = (o) => plans.get(o.subscriptionId);
  const planDueOf = (o) => (planOf(o) ? subscriptionMoney(planOf(o), db.payments).due : 0);
  const atWarehouse = place === 'warehouse';

  // Addresses of the orders here, for the address filter. Capitals and extra spaces make no difference.
  const addressKey = (o) => orderAddress(o, customers.get(o.customerId)).trim().replace(/\s+/g, ' ').toLowerCase() || NO_ADDRESS;
  const here = db.orders.filter((o) => statuses.includes(o.status));
  const addresses = new Map();
  here.forEach((o) => {
    const key = addressKey(o);
    addresses.set(key, { label: addresses.get(key)?.label ?? (key === NO_ADDRESS ? 'No address' : orderAddress(o, customers.get(o.customerId)).trim()), count: (addresses.get(key)?.count ?? 0) + 1 });
  });
  const chosenAddress = addresses.has(address) ? address : ''; // its last order may have left

  const q = query.trim().toLowerCase();
  const digits = digitsOnly(q);
  // The filters and the search also decide the numbers on the tabs.
  // "Rejected by rider" stands beside the normal status, so such an order is found under both.
  const hasLabel = (o, label) => { const st = listStatus(o, staffNames, db.warehouseTrips); return label === REJECTED_LABEL ? Boolean(st.rejected) : st.label === label; };
  const found = here.filter((o) => {
    if (payFilter !== 'all' && paymentStatus(o) !== payFilter) return false;
    if (chosenAddress && addressKey(o) !== chosenAddress) return false;
    if (!inRange(dateKey(arrivedAt(o)), range)) return false;
    if (!q) return true;
    const c = customers.get(o.customerId);
    return orderCode(o).toLowerCase() === q || c?.name.toLowerCase().includes(q) || (digits.length >= 3 && c?.phone.includes(digits))
      || orderAddress(o, c).toLowerCase().includes(q) || o.rack?.toLowerCase() === q;
  }).sort((a, b) => arrivedAt(b).localeCompare(arrivedAt(a)));
  const inView = status ? found.filter((o) => hasLabel(o, status)) : found;
  const rows = inView.filter(TABS.find((t) => t.key === tab).match);

  const visible = rows.slice(0, limit);
  const chosen = rows.filter((o) => selected.includes(o.id)); // an order that left the list is not acted on
  const washing = chosen.filter((o) => o.status === 'washing');
  const withRider = chosen.filter((o) => o.status === 'ready' && !collectsFromShop(o) && o.delivery.riderId && !openTripOf(db.warehouseTrips, o));
  const goingOut = withRider.filter((o) => !needsAccept(o.delivery));
  const unanswered = withRider.length - goingOut.length;
  const needRider = chosen.some((o) => o.status === 'ready' && !o.delivery?.riderId);
  const collected = chosen.filter((o) => o.status === 'ready' && collectsFromShop(o) && !openTripOf(db.warehouseTrips, o));
  const allChecked = visible.length > 0 && visible.every((o) => selected.includes(o.id));
  // A trip shows where it starts and where it goes.
  const tripsHere = db.warehouseTrips.filter((t) => [TRIP_META[t.direction].from, TRIP_META[t.direction].place].includes(place));
  const openTrips = tripsHere.filter((t) => !t.doneAt);
  // Finished today, newest first, so the delivered time can still be read here.
  const doneToday = tripsHere.filter((t) => t.doneAt && dateKey(t.doneAt) === dateKey()).sort((a, b) => b.doneAt.localeCompare(a.doneAt));
  const droppingTrip = db.warehouseTrips.find((t) => t.id === dropping); // also once done: the window then shows the confirmation

  /** The riders leave with the clothes, once they said yes. */
  const sendOut = (orders) => {
    setOrdersStatus(orders.map((o) => o.id), 'out_for_delivery', '');
    setSelected([]);
    ui.toast(`${orders.length} order${orders.length > 1 ? 's' : ''} out for delivery`);
  };

  const tripAct = async (fn, message) => {
    try {
      await fn();
      ui.toast(message);
    } catch (err) {
      ui.toast(err.message, 'error');
    }
  };

  /** The customer came for washed clothes. Unpaid orders are paid first: one opens the payment window, several are left out. */
  const markCollected = async (orders) => {
    const paid = orders.filter((o) => balanceDue(o) === 0);
    const finish = (list) => {
      setOrdersStatus(list.map((o) => o.id), 'delivered', 'Self picked up');
      setSelected([]);
      ui.toast(`${list.length} order${list.length > 1 ? 's' : ''} self picked up`);
    };
    if (orders.length === 1 && paid.length === 0) {
      ui.openPayment({ orderId: orders[0].id, requireFull: true, onDone: () => finish(orders) });
      return;
    }
    if (paid.length === 0) {
      ui.toast('These orders are not paid. Select one at a time to take the payment.', 'warning');
      return;
    }
    const left = orders.length - paid.length;
    const ok = await ui.confirm({
      title: `Self picked up: ${paid.length} order${paid.length > 1 ? 's' : ''}?`,
      message: `The customer took the clothes.${left > 0 ? ` ${left} unpaid order${left > 1 ? 's are' : ' is'} left out: take the payment first.` : ''}`,
      confirmLabel: 'Self picked up',
      tone: 'primary',
    });
    if (ok) finish(paid);
  };

  const stopTrip = async (trip) => {
    const ok = await ui.confirm({ title: 'Cancel this trip?', message: `The orders stay where they are and are taken off ${staffNames[trip.riderId] ?? 'the rider'}.`, confirmLabel: 'Cancel trip', cancelLabel: 'Keep' });
    if (ok) tripAct(() => cancelTrip(trip.id), 'Trip cancelled');
  };

  /** Washing is finished. The orders stay selected, so they can be given to a rider next. */
  const markReady = (orders) => {
    setOrdersStatus(orders.map((o) => o.id), 'wash_completed', 'Ready');
    ui.toast(`${orders.length} order${orders.length > 1 ? 's' : ''} ready. Now give ${orders.length > 1 ? 'them' : 'it'} to a rider.`);
  };

  const exportPdf = () => {
    downloadPDF(`${place}-${dateKey()}.pdf`, rows, [
      { label: 'Order', value: (o) => orderCode(o) },
      { label: 'Customer', value: (o) => customers.get(o.customerId)?.name },
      { label: 'Phone', value: (o) => customers.get(o.customerId)?.phone },
      { label: 'Address', value: (o) => orderAddress(o, customers.get(o.customerId)) },
      { label: 'Came in', value: (o) => formatDate(arrivedAt(o)) },
      { label: 'Wash', value: (o) => (isWashed(o) ? 'Ready' : 'Not washed') },
      { label: 'Status', value: (o) => { const st = listStatus(o, staffNames, db.warehouseTrips); return [st.label, st.rejected && REJECTED_LABEL].filter(Boolean).join(' · '); } },
      { label: 'Who takes it', value: (o) => { const r = riderInfo(o, staffNames, db.warehouseTrips); return [r.name, r.task, r.when].filter(Boolean).join(' · '); } },
      ...(atWarehouse ? [{ label: 'Paid', value: (o) => o.paid }, { label: 'Remaining', value: (o) => balanceDue(o) + planDueOf(o) }, { label: 'Of it plan due', value: (o) => planDueOf(o) || '' }, { label: 'Plan', value: (o) => planOf(o)?.planName ?? '' }] : []),
      { label: 'Clothes', value: (o) => describeOrderItems(o, serviceNames) },
      { label: 'Pieces', value: (o) => o.totals.pieces },
      { label: 'Kg', value: (o) => shownKg(o) || '' },
      { label: 'Rack', value: (o) => o.rack },
    ], { title: `${title} · ${status || TABS.find((t) => t.key === tab).label} · ${rangeLabel(range)}`, shop: db.settings.shop });
    ui.toast(`Exported ${rows.length} orders`);
  };

  return (
    <>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          <>
            <DateRangeFilter value={range} onChange={(r) => { setRange(r); setLimit(PAGE); }} />
            <button type="button" className="btn" onClick={exportPdf} disabled={rows.length === 0}><Download size={16} /> Export</button>
          </>
        }
      />
      {openTrips.length + doneToday.length > 0 && (
        <Card className="panel">
          <div className="panel-head"><h2 className="panel-title">Rider trips now</h2><span className="panel-count">{openTrips.length}</span></div>
          <div className="run-list">
            {openTrips.map((t) => (
              <TripCard key={t.id} trip={t} rider={staffNames[t.riderId] ?? 'Rider'}>
                <button type="button" className="btn btn-sm" onClick={() => stopTrip(t)}>Cancel trip</button>
                {t.acceptedAt && <button type="button" className="btn btn-sm btn-primary" onClick={() => setDropping(t.id)}>{TRIP_META[t.direction].done}</button>}
              </TripCard>
            ))}
            {openTrips.length === 0 && <div className="muted-text">No trip is open.</div>}
          </div>
          {doneToday.length > 0 && (
            <details className="trips-done">
              <summary>Delivered today ({doneToday.length})</summary>
              <div className="run-list">{doneToday.map((t) => <TripCard key={t.id} trip={t} rider={staffNames[t.riderId] ?? 'Rider'} />)}</div>
            </details>
          )}
        </Card>
      )}
      <Card>
        <div className="orders-toolbar">
          <ChipTabs
            tabs={TABS.map((t) => ({ key: t.key, label: t.label, count: inView.filter(t.match).length }))}
            value={tab}
            onChange={(key) => { setParams(key === 'all' ? {} : { show: key }, { replace: true }); setStatus(''); setLimit(PAGE); setSelected([]); }}
            label="Washed or not"
          />
        </div>
        <div className="toolbar-row">
          <SearchInput value={query} onChange={(v) => { setQuery(v); setLimit(PAGE); }} placeholder="Customer ID, name, phone, address or rack…" className="grow" />
          <select
            className="input input-sm auto"
            value={status}
            onChange={(e) => { setStatus(e.target.value); setParams({}, { replace: true }); setLimit(PAGE); setSelected([]); }}
            aria-label="Status"
          >
            <option value="">All statuses</option>
            {labels.map((x) => <option key={x} value={x}>{x} ({found.filter((o) => hasLabel(o, x)).length})</option>)}
          </select>
          <select className="input input-sm auto wh-address" value={chosenAddress} onChange={(e) => { setAddress(e.target.value); setLimit(PAGE); }} aria-label="Address">
            <option value="">All addresses</option>
            {[...addresses].sort((a, b) => a[1].label.localeCompare(b[1].label)).map(([key, a]) => <option key={key} value={key}>{a.label} ({a.count})</option>)}
          </select>
          {atWarehouse && (
            <select className="input input-sm auto" value={payFilter} onChange={(e) => { setPayFilter(e.target.value); setLimit(PAGE); }} aria-label="Payment status">
              <option value="all">All payments</option>
              <option value="paid">Paid</option>
              <option value="partial">Partially paid</option>
              <option value="unpaid">Unpaid</option>
            </select>
          )}
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={icon} title="Nothing here" text={empty} />
        ) : (
          <div className="table-wrap">
            <table className="table table-click">
              <thead>
                <tr><th className="col-check"><input type="checkbox" checked={allChecked} onChange={(e) => setSelected(e.target.checked ? visible.map((o) => o.id) : [])} aria-label="Select all" /></th><th>Order</th><th>Customer</th><th>Phone</th><th>Address</th><th>Status</th><th>Who takes it</th>{atWarehouse && <><th className="num">Paid</th><th className="num">Remaining</th><th>Plan</th></>}{place === 'washing' && <th>Next step</th>}<th>Clothes</th><th>Came in</th><th>Due</th></tr>
              </thead>
              <tbody>
                {visible.map((o) => {
                  const c = customers.get(o.customerId);
                  const st = listStatus(o, staffNames, db.warehouseTrips);
                  const rider = riderInfo(o, staffNames, db.warehouseTrips);
                  const trip = nextTrip(o);
                  const onTrip = Boolean(openTripOf(db.warehouseTrips, o));
                  return (
                    <tr key={o.id} onClick={() => ui.openOrder(o.id)}>
                      <td className="col-check" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={selected.includes(o.id)} onChange={(e) => setSelected((s) => (e.target.checked ? [...s, o.id] : s.filter((x) => x !== o.id)))} aria-label={`Select ${orderCode(o)}`} />
                      </td>
                      <td><span className="strong">{orderCode(o)}</span>{o.rack && <div className="cell-sub">Rack {o.rack}</div>}</td>
                      <td><span className="strong">{c?.name ?? '—'}</span></td>
                      <td>{c?.phone || '—'}</td>
                      <td><div className="sub-address">{orderAddress(o, c) || '—'}</div></td>
                      <td><StatusBadge tone={st.tone}>{st.label}</StatusBadge>{st.rejected && <div className="status-rejected" title={st.rejected}><StatusBadge tone="red">{REJECTED_LABEL}</StatusBadge></div>}</td>
                      <td>
                        <div className={`strong ${rider.warn ? 'text-red' : ''}`}>{rider.name || '—'}</div>
                        {rider.task && <div className="stage-line">{rider.task}</div>}
                        {rider.when && <div className="stage-line muted-text">{rider.when}</div>}
                      </td>
                      {atWarehouse && (
                        <>
                          <td className={`num strong ${o.paid > 0 ? 'text-green' : ''}`}>{formatCurrency(o.paid)}</td>
                          <td className={`num strong ${balanceDue(o) + planDueOf(o) > 0 ? 'text-red' : ''}`}>
                            {formatCurrency(balanceDue(o) + planDueOf(o))}
                            {planDueOf(o) > 0 && <div className="stage-line muted-text">{balanceDue(o) > 0 ? `Order ${formatCurrency(balanceDue(o))} + plan ${formatCurrency(planDueOf(o))}` : 'For the plan'}</div>}
                          </td>
                          <td>{planOf(o)?.planName ?? <span className="muted-text">No plan</span>}</td>
                        </>
                      )}
                      {place === 'washing' && <td onClick={(e) => e.stopPropagation()}>
                        <div className="wh-actions">
                          {o.status === 'washing' && <button type="button" className="btn btn-sm btn-primary" onClick={() => markReady([o])}>Ready</button>}
                          {trip && !onTrip && <button type="button" className="btn btn-sm btn-primary" onClick={() => setSending({ orders: [o], direction: trip })}>{nextActionLabel(o)}</button>}
                        </div>
                      </td>}
                      <td className="order-type">
                        <div className="strong">{[`${o.totals.pieces} pcs`, shownKg(o) > 0 && `${shownKg(o)} kg`].filter(Boolean).join(' · ')}</div>
                        <OrderTypeList order={o} serviceNames={serviceNames} />
                      </td>
                      <td>{formatShortDate(arrivedAt(o))}</td>
                      <td>{formatShortDate(o.dueAt)}<div className="cell-sub">{formatTime(o.dueAt)}</div></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > limit && (
          <div className="load-more">
            <button type="button" className="btn" onClick={() => setLimit((l) => l + PAGE)}>Show more ({rows.length - limit} left)</button>
          </div>
        )}
      </Card>

      {chosen.length > 0 && (
        <div className="bulk-popup" role="dialog" aria-label="Actions for selected orders">
          <div className="bulk-popup-head">
            <strong>{chosen.length} order{chosen.length > 1 ? 's' : ''} selected</strong>
            <button type="button" className="icon-btn icon-btn-sm" onClick={() => setSelected([])} aria-label="Clear selection" title="Clear selection"><X size={15} /></button>
          </div>
          {washing.length > 0 && (
            <div className="bulk-popup-cards">
              <button type="button" className="bulk-card tone-teal bulk-card-wide" onClick={() => markReady(washing)}>
                <span className="bulk-card-icon"><CheckCircle2 size={19} /></span>
                <span className="bulk-card-text"><strong>Ready ({washing.length})</strong><small>Washing is finished</small></span>
              </button>
            </div>
          )}
          {collected.length > 0 && (
            <div className="bulk-popup-cards">
              <button type="button" className="bulk-card tone-green bulk-card-wide" onClick={() => markCollected(collected)}>
                <span className="bulk-card-icon"><ShoppingBag size={19} /></span>
                <span className="bulk-card-text"><strong>Self picked up ({collected.length})</strong><small>The customer came and took the clothes</small></span>
              </button>
            </div>
          )}
          {/* One delivery button at a time: choose the rider while a selected order has none (BulkRiders), then send them all. */}
          {goingOut.length > 0 && !needRider && (
            <div className="bulk-popup-cards">
              <button type="button" className="bulk-card tone-teal bulk-card-wide" onClick={() => sendOut(goingOut)}>
                <span className="bulk-card-icon"><Truck size={19} /></span>
                <span className="bulk-card-text"><strong>Send for delivery ({goingOut.length})</strong><small>The rider leaves with the clothes</small></span>
              </button>
            </div>
          )}
          {unanswered > 0 && !needRider && <div className="callout tone-amber">{unanswered} order{unanswered > 1 ? 's' : ''} waiting for the rider to accept. {unanswered > 1 ? 'They' : 'It'} can go out after that.</div>}
          {/* After choosing a delivery rider the orders stay selected, so they can be sent out next. */}
          <BulkRiders orders={chosen} jobs={jobs} onDone={(job) => job !== 'delivery' && setSelected([])} />
        </div>
      )}
      {sending && <AssignTripModal {...sending} onClose={() => setSending(null)} />}
      {droppingTrip && <DropTripModal trip={droppingTrip} riderName={staffNames[droppingTrip.riderId] ?? 'Rider'} onClose={() => setDropping(null)} />}
    </>
  );
}
