import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Download, Zap, ArrowUpDown, ShoppingBag, CheckCircle2, ChevronLeft, Ban, X } from 'lucide-react';
import Card from '../components/common/Card';
import StatusBadge from '../components/common/StatusBadge';
import { PageHeader, SearchInput, ChipTabs, EmptyState } from '../components/common/ui';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { useAuth } from '../hooks/useAuth';
import { ORDER_STATUSES, ORDER_STATUS_META, PAYMENT_STATUS_META, OPEN_STATUSES, isCashOnDelivery } from '../utils/constants';
import { addDays, dateKey, digitsOnly, formatCurrency, formatDate, formatShortDate, isOverdue, startOfDay } from '../utils/format';
import { balanceDue, paymentStatus } from '../utils/pricing';
import { downloadCSV } from '../utils/csv';

const PAGE = 40;
const canBulkWashComplete = (o) => Boolean(o) && ['received', 'washing'].includes(o.status);
const canBulkCancel = (o) => Boolean(o) && !['completed', 'cancelled'].includes(o.status);

export default function OrdersPage() {
  const { db, setOrdersStatus, cancelOrders } = useStore();
  const ui = useUI();
  const { can } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const filter = params.get('filter') ?? 'open';
  const [query, setQuery] = useState('');
  const [range, setRange] = useState('all');
  const [payFilter, setPayFilter] = useState('all');
  const [sort, setSort] = useState('newest');
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState([]);

  const customers = useMemo(() => Object.fromEntries(db.customers.map((c) => [c.id, c])), [db.customers]);

  const completedView = filter === 'completed';
  const completedCount = db.orders.filter((o) => o.status === 'completed').length;

  const matchFilter = (o, f) => {
    if (f === 'all') return o.status !== 'completed';
    if (f === 'open') return OPEN_STATUSES.includes(o.status);
    if (f === 'overdue') return isOverdue(o);
    if (f === 'express') return o.express && OPEN_STATUSES.includes(o.status);
    return o.status === f;
  };

  const tabs = [
    { key: 'open', label: 'Open' },
    { key: 'overdue', label: 'Overdue' },
    { key: 'express', label: 'Express' },
    ...ORDER_STATUSES.filter((s) => s.key !== 'completed').map((s) => ({ key: s.key, label: s.short })),
    { key: 'all', label: 'All' },
  ].map((t) => ({ ...t, count: db.orders.filter((o) => matchFilter(o, t.key)).length }));

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = digitsOnly(q);
    const from = range === 'today' ? startOfDay() : range === '7' ? startOfDay(addDays(new Date(), -6)) : range === '30' ? startOfDay(addDays(new Date(), -29)) : null;
    const list = db.orders.filter((o) => {
      if (!matchFilter(o, filter)) return false;
      if (payFilter !== 'all' && paymentStatus(o) !== payFilter) return false;
      if (from && new Date(o.createdAt) < from) return false;
      if (q) {
        const c = customers[o.customerId];
        const hit = o.number.toLowerCase().includes(q) || c?.name.toLowerCase().includes(q) || (digits.length >= 3 && c?.phone.includes(digits)) || o.rack?.toLowerCase() === q;
        if (!hit) return false;
      }
      return true;
    });
    const sorters = {
      newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
      oldest: (a, b) => a.createdAt.localeCompare(b.createdAt),
      due: (a, b) => a.dueAt.localeCompare(b.dueAt),
      amount: (a, b) => b.total - a.total,
    };
    return list.sort(sorters[sort]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.orders, customers, filter, payFilter, query, range, sort]);

  const visible = rows.slice(0, limit);
  const allChecked = visible.length > 0 && visible.every((o) => selected.includes(o.id));
  const sum = rows.reduce((a, o) => a + (o.status === 'cancelled' ? 0 : o.total), 0);
  const dueSum = rows.reduce((a, o) => a + balanceDue(o), 0);
  const washCompleteEligible = selected.filter((id) => canBulkWashComplete(db.orders.find((o) => o.id === id)));
  const cancelEligible = selected.filter((id) => canBulkCancel(db.orders.find((o) => o.id === id)));

  const setFilter = (f) => {
    setParams(f === 'open' ? {} : { filter: f });
    setSelected([]);
    setLimit(PAGE);
  };

  const exportCsv = () => {
    downloadCSV(`orders-${dateKey()}.csv`, rows, [
      { label: 'Order', value: (o) => o.number },
      { label: 'Created', value: (o) => formatDate(o.createdAt) },
      { label: 'Due', value: (o) => formatDate(o.dueAt) },
      { label: 'Customer', value: (o) => customers[o.customerId]?.name },
      { label: 'Phone', value: (o) => customers[o.customerId]?.phone },
      { label: 'Pieces', value: (o) => o.totals.pieces },
      { label: 'Status', value: (o) => ORDER_STATUS_META[o.status].label },
      { label: 'Express', value: (o) => (o.express ? 'Yes' : 'No') },
      { label: 'Total', value: (o) => o.total },
      { label: 'Paid', value: (o) => o.paid },
      { label: 'Balance', value: (o) => balanceDue(o) },
      { label: 'Rack', value: (o) => o.rack },
    ]);
    ui.toast(`Exported ${rows.length} orders`);
  };

  const bulkMove = async (status) => {
    if (!status) return;
    const eligible = selected.filter((id) => {
      const o = db.orders.find((x) => x.id === id);
      if (!o || ['delivered', 'completed', 'cancelled', 'scheduled'].includes(o.status)) return false;
      if (status === 'out_for_delivery') return Boolean(o.delivery && !o.delivery.selfPick);
      if (status === 'delivered') {
        if (o.delivery && !o.delivery.selfPick && !o.delivery.riderId) return false;
        return balanceDue(o) === 0 || isCashOnDelivery(o);
      }
      return true;
    });
    if (eligible.length === 0) {
      ui.toast('None of the selected orders can move to that status.', 'warning');
      return;
    }
    const ok = await ui.confirm({ title: `Move ${eligible.length} orders?`, message: `They will be set to “${ORDER_STATUS_META[status].label}”.`, confirmLabel: 'Move', tone: 'primary' });
    if (!ok) return;
    setOrdersStatus(eligible, status);
    setSelected([]);
    ui.toast(`${eligible.length} orders moved to ${ORDER_STATUS_META[status].label}`);
  };

  const bulkWashComplete = async () => {
    const eligible = washCompleteEligible;
    if (eligible.length === 0) {
      ui.toast('None of the selected orders can be marked as wash completed.', 'warning');
      return;
    }
    const ok = await ui.confirm({
      title: `Mark ${eligible.length} order${eligible.length > 1 ? 's' : ''} as wash completed?`,
      message: 'Selected orders move to the Wash completed stage. They stay open until ironing, delivery and handover are done.',
      confirmLabel: 'Mark wash completed',
      tone: 'primary',
    });
    if (!ok) return;
    setOrdersStatus(eligible, 'wash_completed', 'Wash completed');
    setSelected([]);
    ui.toast(`${eligible.length} order${eligible.length > 1 ? 's' : ''} marked wash completed`);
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
            <button type="button" className="btn" onClick={exportCsv}><Download size={16} /> Export</button>
            <button
              type="button"
              className={`btn ${completedView ? 'btn-primary' : 'btn-soft'}`}
              onClick={() => setFilter(completedView ? 'open' : 'completed')}
              aria-pressed={completedView}
            >
              <CheckCircle2 size={16} /> Completed orders ({completedCount})
            </button>
            {can('pos') && <button type="button" className="btn btn-primary" onClick={() => navigate('/pos')}><Plus size={16} /> New order</button>}
          </>
        }
      />

      <Card>
        {completedView ? (
          <div className="callout tone-teal completed-bar">
            <CheckCircle2 size={16} />
            <span><strong>Completed orders</strong> — delivered orders that have been archived as completed.</span>
            <button type="button" className="link-btn" onClick={() => setFilter('open')}><ChevronLeft size={13} /> Back to active orders</button>
          </div>
        ) : (
          <div className="orders-toolbar">
            <ChipTabs tabs={tabs} value={filter} onChange={setFilter} label="Filter orders" />
          </div>
        )}
        <div className="toolbar-row">
          <SearchInput value={query} onChange={(v) => { setQuery(v); setLimit(PAGE); }} placeholder="Order no., customer, phone or rack…" className="grow" />
          <select className="input input-sm auto" value={range} onChange={(e) => setRange(e.target.value)} aria-label="Date range">
            <option value="all">Any date</option>
            <option value="today">Created today</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
          </select>
          <select className="input input-sm auto" value={payFilter} onChange={(e) => setPayFilter(e.target.value)} aria-label="Payment status">
            <option value="all">All payments</option>
            <option value="paid">Paid</option>
            <option value="partial">Partially paid</option>
            <option value="unpaid">Unpaid</option>
          </select>
          <label className="sort-select">
            <ArrowUpDown size={15} />
            <select className="input input-sm auto" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="due">Due soonest</option>
              <option value="amount">Highest amount</option>
            </select>
          </label>
        </div>

        <div className="summary-strip">
          <span>{rows.length} orders</span>
          <span>Billed {formatCurrency(sum)}</span>
          <span className={dueSum ? 'text-red' : ''}>Balance due {formatCurrency(dueSum)}</span>
        </div>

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
                  <th>Items</th>
                  <th>Status</th>
                  <th>Payment</th>
                  <th className="num">Total</th>
                  <th className="num">Balance</th>
                  <th>Due</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((o) => {
                  const meta = ORDER_STATUS_META[o.status];
                  const ps = PAYMENT_STATUS_META[paymentStatus(o)];
                  const c = customers[o.customerId];
                  const overdue = isOverdue(o);
                  return (
                    <tr key={o.id} onClick={() => ui.openOrder(o.id)}>
                      <td className="col-check" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selected.includes(o.id)}
                          onChange={(e) => setSelected((s) => (e.target.checked ? [...s, o.id] : s.filter((x) => x !== o.id)))}
                          aria-label={`Select ${o.number}`}
                        />
                      </td>
                      <td>
                        <span className="strong">{o.number}</span>
                        {o.express && <Zap size={13} className="text-orange inline-icon" aria-label="Express" />}
                        <div className="cell-sub">{formatShortDate(o.createdAt)}</div>
                      </td>
                      <td>
                        <span className="strong">{c?.name ?? '—'}</span>
                        <div className="cell-sub">{c?.phone}</div>
                      </td>
                      <td>{o.items.length ? `${o.totals.pieces} pcs` : '—'}{o.rack && <div className="cell-sub">Rack {o.rack}</div>}</td>
                      <td><StatusBadge tone={meta.tone}>{meta.short}</StatusBadge></td>
                      <td>{o.status === 'cancelled' ? '—' : <StatusBadge tone={ps.tone}>{ps.label}</StatusBadge>}</td>
                      <td className="num strong">{formatCurrency(o.total)}</td>
                      <td className={`num ${balanceDue(o) ? 'text-red strong' : ''}`}>{formatCurrency(balanceDue(o))}</td>
                      <td className={overdue ? 'text-red strong' : ''}>{formatShortDate(o.dueAt)}{overdue && <div className="cell-sub text-red">Overdue</div>}</td>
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

      {selected.length > 0 && (
        <div className="bulk-popup" role="dialog" aria-label="Actions for selected orders">
          <div className="bulk-popup-head">
            <strong>{selected.length} order{selected.length > 1 ? 's' : ''} selected</strong>
            <button type="button" className="icon-btn icon-btn-sm" onClick={() => setSelected([])} aria-label="Clear selection" title="Clear selection"><X size={15} /></button>
          </div>
          <div className="bulk-popup-cards">
            <button type="button" className="bulk-card tone-teal" onClick={bulkWashComplete} disabled={washCompleteEligible.length === 0}>
              <span className="bulk-card-icon"><CheckCircle2 size={19} /></span>
              <span className="bulk-card-text"><strong>Wash completed</strong><small>Move selected orders to Wash completed</small></span>
            </button>
            <button type="button" className="bulk-card tone-red" onClick={bulkCancel} disabled={cancelEligible.length === 0}>
              <span className="bulk-card-icon"><Ban size={19} /></span>
              <span className="bulk-card-text"><strong>Cancel</strong><small>Cancel selected orders</small></span>
            </button>
          </div>
          <select className="input input-sm bulk-popup-move" value="" onChange={(e) => bulkMove(e.target.value)} aria-label="Move selected">
            <option value="">Move to status…</option>
            {['washing', 'wash_completed', 'ironing', 'ready', 'out_for_delivery', 'delivered'].map((k) => <option key={k} value={k}>{ORDER_STATUS_META[k].label}</option>)}
          </select>
        </div>
      )}
    </>
  );
}
