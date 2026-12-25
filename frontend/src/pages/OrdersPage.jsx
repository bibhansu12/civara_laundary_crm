import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Download, Zap, ShoppingBag, Ban, X, Pencil } from 'lucide-react';
import Card from '../components/common/Card';
import StatusBadge from '../components/common/StatusBadge';
import DateRangeFilter, { initialRange } from '../components/common/DateRangeFilter';
import { PageHeader, SearchInput, ChipTabs, EmptyState } from '../components/common/ui';
import BulkRiders from '../components/orders/BulkRiders';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { useAuth } from '../hooks/useAuth';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { REJECTED_LABEL, rejectedWork, shownKg, OPEN_STATUSES, paymentBadge, pickupPieces, describeOrderItems, listStatus, orderAddress, canAssignRider, needsDeliveryRider, isWashed, openTripOf, codToCollect, isTagSearch, hasTag } from '../utils/constants';
import OrderTypeList from '../components/orders/OrderTypeList';
import { dateKey, digitsOnly, formatCurrency, formatDate, formatDateTime, formatShortDate, formatTime, isOverdue } from '../utils/format';
import { balanceDue, paymentStatus } from '../utils/pricing';
import { subscriptionMoney } from '../utils/subscriptions';
import { inRange, rangeFromParams, rangeLabel } from '../utils/dateRange';
import { downloadPDF } from '../utils/pdf';

const PAGE = 40;
const TAG_OPEN_MS = 700; // wait after the last key, so "1.2" does not open while "1.22" is typed

// Filter chips, in the order the clothes travel. Links with a plain status (?filter=ready) work too.
const STAGES = [
  { key: 'open', label: 'Open', match: (o) => OPEN_STATUSES.includes(o.status) },
  { key: 'pickup_unassigned', label: 'Needs pickup rider', match: (o) => canAssignRider(o, 'pickup') && !o.pickup.riderId },
  { key: 'on_pickup', label: 'On pickup', match: (o) => o.status === 'scheduled' && Boolean(o.pickup?.riderId || o.pickup?.done) },
  { key: 'at_shop', label: 'At store, not washed', match: (o) => o.status === 'received' },
  { key: 'not_washed', label: 'Not washed', match: (o) => ['received', 'at_warehouse', 'washing'].includes(o.status) },
  { key: 'washed', label: 'Ready', match: isWashed },
  { key: 'at_store', label: 'Ready, at store', match: (o) => o.status === 'at_store' },
  { key: 'delivery_unassigned', label: 'Needs delivery rider', match: needsDeliveryRider },
  { key: 'out_for_delivery', label: 'Out for delivery', match: (o) => o.status === 'out_for_delivery' },
  { key: 'delivered', label: 'Delivered', match: (o) => o.status === 'delivered' },
  { key: 'cancelled', label: 'Cancelled', match: (o) => o.status === 'cancelled' },
  { key: 'all', label: 'All', match: (o) => o.status !== 'completed' },
];

// The words of the Status column, for the status dropdown, in the order the clothes travel.
const STATUS_LABELS = [
  'Waiting for clothes', 'Pickup asked', 'Waiting for rider (clothes not arrived)', 'Pickup rider assigned (clothes not arrived)', 'Picked up', 'Pickup arrived', 'Not washed', 'Assigned to warehouse',
  'Assigned to washing', 'Washing', 'Ready', 'Delivery rider assigned', 'Out for delivery', 'Delivered', 'Cancelled',
  REJECTED_LABEL, // beside the normal status, so such an order is counted under both
];

// These chips are not one step, so their dates are the day the order was made.
const BY_CREATED = ['open', 'all', 'overdue', 'plan', 'express', 'booked', 'in_process', 'cod'];

// Lists opened from a dashboard card or a link, without a chip of their own; the page shows their name.
const LINK_FILTERS = { booked: 'Orders booked', in_process: 'In process', ready_all: 'Ready orders', cod: 'COD to collect', overdue: 'Overdue', plan: 'On a plan', express: 'Express in process' };

const canBulkCancel = (o) => Boolean(o) && !['completed', 'cancelled'].includes(o.status);

export default function OrdersPage() {
  const { db, orderCode, cancelOrders } = useStore();
  const ui = useUI();
  const { can } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // Completed orders are not listed on this page.
  const rawFilter = params.get('filter') ?? 'open';
  const filter = rawFilter === 'completed' ? 'open' : rawFilter;
  // One status from the dropdown (?status=Ready) is used instead of a chip.
  const status = STATUS_LABELS.includes(params.get('status')) ? params.get('status') : '';
  const [query, setQuery] = useState('');
  // Order creation dates: those in the link (dashboard Orders card), else all dates.
  const [range, setRange] = useState(() => rangeFromParams(params) ?? { ...initialRange(), preset: 'all', from: null, to: null });
  const [payFilter, setPayFilter] = useState('all');
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState([]);
  useAutoRefresh(); // riders record Cash on Delivery from their own phones

  const customers = useMemo(() => Object.fromEntries(db.customers.map((c) => [c.id, c])), [db.customers]);

  const staffNames = useMemo(() => Object.fromEntries(db.staff.map((s) => [s.id, s.name])), [db.staff]);

  const plans = useMemo(() => Object.fromEntries(db.subscriptions.map((s) => [s.id, s])), [db.subscriptions]);

  const serviceNames = useMemo(() => Object.fromEntries(db.services.map((s) => [s.id, s.name])), [db.services]);


  const codIds = new Set(filter === 'cod' ? codToCollect(db.orders.filter((o) => o.status !== 'cancelled'), null, db.payments).rows.map((r) => r.orderId) : []);
  const matchFilter = (o, f) => {
    const stage = STAGES.find((x) => x.key === f);
    if (stage) return stage.match(o);
    if (f === 'ready_all') return ['ready', 'at_store'].includes(o.status); // the dashboard's Ready card
    if (f === 'booked') return !['cancelled', 'scheduled'].includes(o.status);
    if (f === 'in_process') return ['received', 'at_warehouse', 'washing', 'wash_completed', 'ironing'].includes(o.status);
    if (f === 'cod') return codIds.has(o.id);
    if (f === 'overdue') return isOverdue(o);
    if (f === 'plan') return Boolean(o.subscriptionId) && OPEN_STATUSES.includes(o.status);
    if (f === 'express') return o.express && matchFilter(o, 'in_process');
    return o.status === f;
  };

  const labelOf = (o) => (o.status === 'completed' ? '' : listStatus(o, staffNames, db.warehouseTrips).label);

  /** The day an order got the chosen status: when the rider was assigned, else when it reached its present step. */
  const statusAt = (o, label) => {
    if (label === REJECTED_LABEL) return rejectedWork(db.warehouseTrips, o)?.at;
    if (label.startsWith('Assigned to')) return openTripOf(db.warehouseTrips, o)?.assignedAt;
    if (label === 'Delivery rider assigned' && o.delivery?.assignedAt) return o.delivery.assignedAt;
    if (['Waiting for rider (clothes not arrived)', 'Pickup rider assigned (clothes not arrived)'].includes(label) && o.pickup?.assignedAt) return o.pickup.assignedAt;
    return o.history.findLast((h) => h.status === o.status)?.at;
  };
  const onDate = (at) => inRange(dateKey(at), range);
  // ?by=created (the dashboard's order pipeline) dates every chip by the day the order was made.
  const byCreated = (f) => BY_CREATED.includes(f) || params.get('by') === 'created';
  const inDates = (o, f) => onDate(byCreated(f) ? o.createdAt : statusAt(o, '') ?? o.createdAt);

  // Search and payment first; the numbers on the chips and in the status dropdown follow them and the dates.
  const q = query.trim().toLowerCase();
  const digits = digitsOnly(q);
  // A tag number (C004-1.3) finds the orders that have that piece.
  const isTag = isTagSearch(q);
  const found = db.orders.filter((o) => {
    if (payFilter !== 'all' && paymentStatus(o) !== payFilter) return false;
    if (!q) return true;
    if (isTag) return hasTag(o, orderCode(o), q);
    const c = customers[o.customerId];
    return orderCode(o).toLowerCase() === q || o.number.toLowerCase().includes(q) || c?.name.toLowerCase().includes(q) || (digits.length >= 3 && c?.phone.includes(digits)) || o.rack?.toLowerCase() === q || orderAddress(o, c).toLowerCase().includes(q);
  });
  const tabs = STAGES.map((t) => ({ key: t.key, label: t.label, count: found.filter((o) => t.match(o) && inDates(o, t.key)).length }));
  const byStatus = new Map(STATUS_LABELS.map((label) => [label, []]));
  found.forEach((o) => {
    const label = labelOf(o);
    if (byStatus.has(label) && onDate(statusAt(o, label) ?? o.createdAt)) byStatus.get(label).push(o);
    if (rejectedWork(db.warehouseTrips, o) && onDate(statusAt(o, REJECTED_LABEL))) byStatus.get(REJECTED_LABEL).push(o);
  });
  const listed = status ? byStatus.get(status) : found.filter((o) => matchFilter(o, filter) && inDates(o, filter));
  // The clothes with a tag can be at any step, so a tag not in the open list is looked up in all orders.
  const rows = (isTag && !listed.length ? [...found] : listed)
    .sort((x, y) => y.createdAt.localeCompare(x.createdAt)); // newest first

  // The order with the searched tag opens by itself: the only one, or the only one still open. Else the user picks.
  const openRows = isTag ? rows.filter((o) => OPEN_STATUSES.includes(o.status)) : [];
  const tagOrderId = isTag ? (rows.length === 1 ? rows[0] : openRows.length === 1 ? openRows[0] : null)?.id ?? null : null;
  useEffect(() => {
    if (!tagOrderId) return undefined;
    const timer = setTimeout(() => ui.openOrder(tagOrderId, q), TAG_OPEN_MS);
    return () => clearTimeout(timer);
  }, [tagOrderId, q]);

  const visible = rows.slice(0, limit);
  const allChecked = visible.length > 0 && visible.every((o) => selected.includes(o.id));
  const paidSum = rows.reduce((a, o) => a + (o.status === 'cancelled' ? 0 : o.paid), 0);
  // Remaining is what the order still owes plus what its plan still owes.
  const planDueOf = (o) => (o.status !== 'cancelled' && plans[o.subscriptionId] ? subscriptionMoney(plans[o.subscriptionId], db.payments).due : 0);
  // Several orders can use one plan, so the total counts each plan once.
  const planDues = new Map(rows.filter((o) => planDueOf(o) > 0).map((o) => [o.subscriptionId, planDueOf(o)]));
  const dueSum = rows.reduce((a, o) => a + balanceDue(o), 0) + [...planDues.values()].reduce((a, n) => a + n, 0);
  const cancelEligible = selected.filter((id) => canBulkCancel(db.orders.find((o) => o.id === id)));

  const setFilter = (f) => {
    setParams(f === 'open' ? {} : { filter: f }, { replace: true });
    setSelected([]);
    setLimit(PAGE);
  };
  const setStatus = (label) => {
    setParams(label ? { status: label } : { filter: 'all' }, { replace: true });
    setSelected([]);
    setLimit(PAGE);
  };

  const exportCsv = () => {
    downloadPDF(`orders-${dateKey()}.pdf`, rows, [
      { label: 'Order', value: (o) => orderCode(o) },
      { label: 'Created', value: (o) => formatDate(o.createdAt) },
      { label: 'Due', value: (o) => formatDateTime(o.dueAt) },
      { label: 'Customer', value: (o) => customers[o.customerId]?.name },
      { label: 'Phone', value: (o) => customers[o.customerId]?.phone },
      { label: 'Address', value: (o) => orderAddress(o, customers[o.customerId]) },
      { label: 'Pieces', value: (o) => o.totals.pieces },
      { label: 'Kg', value: (o) => (shownKg(o) > 0 ? shownKg(o) : o.pickup?.kg ? `about ${o.pickup.kg}` : '') },
      { label: 'Type', value: (o) => describeOrderItems(o, serviceNames) },
      { label: 'Status', value: (o) => { const st = listStatus(o, staffNames, db.warehouseTrips); return [st.label, st.rejected && REJECTED_LABEL].filter(Boolean).join(' · '); } },
      { label: 'Place & next step', value: (o) => { const st = listStatus(o, staffNames, db.warehouseTrips); return [st.rejected, st.place, st.next].filter(Boolean).join(' · '); } },
      { label: 'Express', value: (o) => (o.express ? 'Yes' : 'No') },
      { label: 'Plan', value: (o) => plans[o.subscriptionId]?.planName ?? '' },
      { label: 'Plan kg', value: (o) => o.totals.planWeight || '' },
      { label: 'Total', value: (o) => o.total },
      { label: 'Paid', value: (o) => o.paid },
      { label: 'Remaining', value: (o) => balanceDue(o) + planDueOf(o) },
      { label: 'Of it plan due', value: (o) => planDueOf(o) || '' },
      { label: 'Rack', value: (o) => o.rack },
    ], { title: `Orders · ${status || (STAGES.find((t) => t.key === filter)?.label ?? LINK_FILTERS[filter] ?? 'Filtered')} · ${rangeLabel(range)}`, shop: db.settings.shop });
    ui.toast(`Exported ${rows.length} orders`);
  };

  const bulkCancel = async () => {
    const eligible = cancelEligible;
    if (eligible.length === 0) {
      ui.toast('None of the selected orders can be cancelled.', 'warning');
      return;
    }
    const reason = await ui.prompt({
      title: `Cancel ${eligible.length} order${eligible.length > 1 ? 's' : ''}?`,
      label: 'Reason',
      placeholder: 'e.g. Customer changed plans',
      confirmLabel: 'Cancel order',
      tone: 'danger',
      required: true,
    });
    if (!reason) return;
    cancelOrders(eligible, reason);
    setSelected([]);
    ui.toast(`${eligible.length} order${eligible.length > 1 ? 's' : ''} cancelled`, 'warning');
  };

  return (
    <>
      <PageHeader
        title="Orders"
        subtitle="Every garment from drop-off to delivery."
        actions={
          <>
            <DateRangeFilter value={range} onChange={(r) => { setRange(r); setLimit(PAGE); }} />
            <button type="button" className="btn" onClick={exportCsv}><Download size={16} /> Export</button>
            {can('pos') && <button type="button" className="btn btn-primary" onClick={() => navigate('/pos')}><Plus size={16} /> New order</button>}
          </>
        }
      />

      <Card>
        <div className="orders-toolbar">
          <ChipTabs tabs={tabs} value={status ? '' : filter} onChange={setFilter} label="Filter orders" />
        </div>
        {!status && LINK_FILTERS[filter] && (
          <div className="card-filter"><span>Showing <strong>{LINK_FILTERS[filter]}</strong></span><button type="button" className="link-btn" onClick={() => setFilter('open')}>Show open orders</button></div>
        )}
        <div className="toolbar-row">
          <SearchInput value={query} onChange={(v) => { setQuery(v); setLimit(PAGE); }} placeholder="Customer ID, tag, name, phone, address or rack…" className="grow" />
          <select className="input input-sm auto" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Order status">
            <option value="">All statuses</option>
            {STATUS_LABELS.map((label) => <option key={label} value={label}>{label} ({byStatus.get(label).length})</option>)}
          </select>
          <select className="input input-sm auto" value={payFilter} onChange={(e) => setPayFilter(e.target.value)} aria-label="Payment status">
            <option value="all">All payments</option>
            <option value="paid">Paid</option>
            <option value="partial">Partially paid</option>
            <option value="unpaid">Unpaid</option>
          </select>
        </div>

        {(range.from || range.to) && (
          <div className="field-hint">{rangeLabel(range)}: {!status && byCreated(filter) ? 'by the day the order was made.' : 'by the day the order got this status.'}</div>
        )}
        {rows.length === 0 ? (
          <EmptyState icon={ShoppingBag} title="No orders here" text={query ? 'Try another search.' : 'Orders matching this filter will appear here.'} />
        ) : (
          <div className="table-wrap">
            <table className="table table-click">
              <thead>
                <tr>
                  <th className="col-check">
                    <input type="checkbox" checked={allChecked} onChange={(e) => setSelected(e.target.checked ? visible.map((o) => o.id) : [])} aria-label="Select all" />
                  </th>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Phone</th>
                  <th>Address</th>
                  <th>Status</th>
                  <th>Place &amp; next step</th>
                  <th>Items</th>
                  <th className="num">Kg</th>
                  <th>Type</th>
                  <th>Payment</th>
                  <th className="money-col">Total</th>
                  <th className="money-col">Paid</th>
                  <th className="money-col">Remaining</th>
                  <th>Plan</th>
                  <th>Due</th>
                  {can('pos') && <th>Edit</th>}
                </tr>
              </thead>
              <tbody>
                {visible.map((o) => {
                  const st = listStatus(o, staffNames, db.warehouseTrips);
                  const ps = paymentBadge(o, db.payments);
                  const c = customers[o.customerId];
                  const overdue = isOverdue(o);
                  const plan = plans[o.subscriptionId];
                  const planDue = planDueOf(o);
                  const remaining = balanceDue(o) + planDue;
                  return (
                    <tr key={o.id} onClick={() => ui.openOrder(o.id, isTag ? q : '')}>
                      <td className="col-check" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selected.includes(o.id)}
                          onChange={(e) => setSelected((s) => (e.target.checked ? [...s, o.id] : s.filter((x) => x !== o.id)))}
                          aria-label={`Select ${orderCode(o)}`}
                        />
                      </td>
                      <td>
                        <span className="strong">{orderCode(o)}</span>
                        {o.express && <Zap size={13} className="text-orange inline-icon" aria-label="Express" />}
                        <div className="cell-sub">{formatShortDate(o.createdAt)}</div>
                      </td>
                      <td>
                        <span className="strong">{c?.name ?? '—'}</span>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>{c?.phone || '—'}</td>
                      <td><div className="sub-address">{orderAddress(o, c) || <span className="muted-text">No address</span>}</div></td>
                      <td><StatusBadge tone={st.tone}>{st.label}</StatusBadge>{st.rejected && <div className="status-rejected" title={st.rejected}><StatusBadge tone="red">{REJECTED_LABEL}</StatusBadge></div>}</td>
                      <td className="order-stage">
                        {st.rejected && <div className="stage-line text-red">{st.rejected}</div>}
                        {st.place && <div className="stage-line">{st.place}</div>}
                        {st.next && <div className={`stage-line ${st.warn ? 'text-red' : 'muted-text'}`}>{st.next}</div>}
                        {!st.rejected && !st.place && !st.next && <span className="muted-text">—</span>}
                      </td>
                      <td>
                        {o.items.length ? `${o.totals.pieces} pcs` : pickupPieces(o) ? `${pickupPieces(o)} clothes` : '—'}
                        {['scheduled', 'received', 'at_warehouse'].includes(o.status) && o.pickup?.done && !o.items.length && can('pos') && (
                          <button type="button" className="btn btn-sm" onClick={(e) => { e.stopPropagation(); navigate(`/pos/${o.id}`); }}>Add weight</button>
                        )}
                        {o.rack && <div className="cell-sub">Rack {o.rack}</div>}</td>
                      <td className="num">
                        {shownKg(o) > 0 ? <span className="strong">{shownKg(o)} kg</span>
                          : o.pickup?.kg ? <span className="muted-text">about {o.pickup.kg} kg</span> : <span className="muted-text">—</span>}
                      </td>
                      <td className="order-type">{o.items.length ? <OrderTypeList order={o} serviceNames={serviceNames} /> : <span className="cell-sub">Not counted yet</span>}</td>
                      <td>{o.status === 'cancelled' ? '—' : <StatusBadge tone={ps.tone}>{ps.label}</StatusBadge>}</td>
                      <td className="money-col strong">{formatCurrency(o.total)}</td>
                      <td className="money-col">{formatCurrency(o.paid)}</td>
                      <td className={`money-col ${remaining ? 'text-red strong' : ''}`}>
                        {formatCurrency(remaining)}
                        {planDue > 0 && <div className="stage-line muted-text">{balanceDue(o) > 0 ? `Order ${formatCurrency(balanceDue(o))} + plan ${formatCurrency(planDue)}` : 'For the plan'}</div>}
                      </td>
                      <td>
                        {plan?.planName ?? <span className="muted-text">No plan</span>}
                        {plan && o.totals.planWeight > 0 && <div className="cell-sub">{o.totals.planWeight} kg from plan</div>}
                      </td>
                      <td className={overdue ? 'text-red strong' : ''}>{formatShortDate(o.dueAt)}<div className="cell-sub">{formatTime(o.dueAt)}</div>{overdue && <div className="cell-sub text-red">Overdue</div>}</td>
                      {can('pos') && (
                        <td onClick={(e) => e.stopPropagation()}>
                          {!['delivered', 'completed', 'cancelled'].includes(o.status) && (
                            <button type="button" className="btn btn-sm" onClick={() => navigate(`/pos/${o.id}`)} title={`Edit order ${orderCode(o)}`}><Pencil size={14} /> Edit order</button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={12} />
                  <td className={`money-col ${paidSum ? 'text-green' : ''}`}><span className="total-label">Total paid</span>{formatCurrency(paidSum)}</td>
                  <td className={`money-col ${dueSum ? 'text-red' : ''}`} title={planDues.size ? 'Orders and plans. A plan used by several orders is counted once.' : undefined}><span className="total-label">Remaining</span>{formatCurrency(dueSum)}</td>
                  <td colSpan={can('pos') ? 3 : 2} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {rows.length > limit && (
          <div className="load-more">
            <button type="button" className="btn" onClick={() => setLimit((l) => l + PAGE)}>Show more ({rows.length - limit} left)</button>
          </div>
        )}
      </Card>

      {selected.length > 0 && (
        <div className="bulk-popup" role="dialog" aria-label="Actions for selected orders">
          <div className="bulk-popup-head">
            <strong>{selected.length} order{selected.length > 1 ? 's' : ''} selected</strong>
            <button type="button" className="icon-btn icon-btn-sm" onClick={() => setSelected([])} aria-label="Clear selection" title="Clear selection"><X size={15} /></button>
          </div>
          <BulkRiders orders={db.orders.filter((o) => selected.includes(o.id))} jobs={['pickup', 'to_warehouse', 'delivery']} onDone={() => setSelected([])} />
          <div className="bulk-popup-cards">
            <button type="button" className="bulk-card tone-red bulk-card-wide" onClick={bulkCancel} disabled={cancelEligible.length === 0}>
              <span className="bulk-card-icon"><Ban size={19} /></span>
              <span className="bulk-card-text"><strong>Cancel</strong><small>Cancel selected orders</small></span>
            </button>
          </div>
        </div>
      )}
    </>
  );
}
