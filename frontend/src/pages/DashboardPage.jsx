import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ShoppingBag, Banknote, AlertTriangle, Plus, CalendarPlus, UserPlus, Receipt,
  Truck, MapPin, ArrowRight, Zap, Users, Wallet, Repeat, Trophy,
} from 'lucide-react';
import StatCard from '../components/common/StatCard';
import Card from '../components/common/Card';
import StatusBadge from '../components/common/StatusBadge';
import { BarChart } from '../components/common/Charts';
import { EmptyState, Segmented } from '../components/common/ui';
import DateRangeFilter, { initialRange } from '../components/common/DateRangeFilter';
import { useAuth } from '../hooks/useAuth';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { OPEN_STATUSES, ORDER_STATUS_META, ORDER_STATUSES, codToCollect, isHeldByRider, shopReceivedAt, PAYMENT_METHOD_LABEL, describeOrderItems, listStatus, orderServiceAmounts } from '../utils/constants';
import { dateKey, formatCurrency, formatShortDate, todayKey, formatSlot } from '../utils/format';
import { chartBuckets, inRange, rangeLabel, rangeQuery } from '../utils/dateRange';
import { balanceDue } from '../utils/pricing';
import { customerMoney, collectedMoney, moneyOf } from '../utils/money';
import { subscriptionDues, subscriptionMoney, subscriptionState } from '../utils/subscriptions';

const DUES_STEP = 10; // rows shown at first in "Money to receive", and added by "See more"

const greetingFor = (hour) => (hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening');

export default function DashboardPage() {
  const { user, can } = useAuth();
  const { db, orderCode } = useStore();
  const ui = useUI();
  const navigate = useNavigate();
  const [range, setRange] = useState(initialRange);
  const [pipelineScope, setPipelineScope] = useState('now'); // 'now' = open work, 'range' = orders booked in the chosen dates
  const [allRuns, setAllRuns] = useState(false); // the runs card shows 8 at first
  const [duesShown, setDuesShown] = useState(DUES_STEP);
  useAutoRefresh(); // riders record Cash on Delivery from their own phones
  const label = rangeLabel(range);
  const today = todayKey();
  const now = new Date();
  const customer = (id) => db.customers.find((c) => c.id === id);
  const showMoney = can('payments') || can('reports');

  const shopPayments = useMemo(
    () => collectedMoney(db).map((p) => (p.heldBy ? { ...p, at: shopReceivedAt(p) } : p)),
    [db.payments, db.orders, db.subscriptions]
  );

  const s = useMemo(() => {
    const live = db.orders.filter((o) => o.status !== 'cancelled');
    const booked = live.filter((o) => inRange(dateKey(o.createdAt), range) && o.status !== 'scheduled');
    // Cash a rider still holds is not in the shop yet; it counts on the day it is handed over.
    const collected = shopPayments.filter((p) => inRange(dateKey(p.at), range));
    const withRiders = db.payments.filter((p) => isHeldByRider(p) && p.kind !== 'refund').reduce((a, p) => a + p.amount, 0);
    const collectedTotal = collected.reduce((a, p) => a + p.amount, 0);
    const byMethod = collected.reduce((acc, p) => ({ ...acc, [p.method]: (acc[p.method] ?? 0) + p.amount }), {});
    const inProcess = live.filter((o) => ['received', 'at_warehouse', 'washing', 'wash_completed', 'ironing'].includes(o.status));
    const ready = live.filter((o) => ['ready', 'at_store'].includes(o.status));
    // Unpaid = open orders still carrying a balance (completed orders are closed and excluded).
    const unpaid = live
      .filter((o) => o.status !== 'completed' && balanceDue(o) > 0)
      .sort((a, b) => `${a.dueAt}`.localeCompare(`${b.dueAt}`));
    const planDues = subscriptionDues(db.subscriptions, db.payments);
    const dues = unpaid.reduce((a, o) => a + balanceDue(o), 0) + planDues;
    const pickups = live.filter((o) => o.status === 'scheduled' && o.pickup?.date <= today);
    const deliveries = live.filter((o) => o.delivery && ['ready', 'at_store', 'out_for_delivery'].includes(o.status) && o.delivery.date <= today);
    const cod = codToCollect(live, null, db.payments);
    return { booked, collected, planDues, cod, withRiders, collectedTotal, byMethod, inProcess, ready, unpaid, dues, pickups, deliveries, billed: booked.reduce((a, o) => a + o.total, 0) };
  }, [db.orders, db.payments, db.subscriptions, shopPayments, today, range]);

  // Total of expenses dated in the chosen range.
  const spent = useMemo(() => db.expenses.filter((e) => inRange(e.date, range)), [db.expenses, range]);
  const spendTotal = spent.reduce((a, e) => a + Number(e.amount || 0), 0);

  // Where each top card goes when clicked. No permission for that page: the card is not clickable.
  const dates = rangeQuery(range);
  const links = {
    orders: can('orders') ? `/orders?filter=booked&${dates}` : null,
    collected: can('payments') ? `/payments?show=received&${dates}` : null,
    unpaid: can('payments') ? '/payments?dates=all&show=due_open' : null,
    // The money comes from the riders, so it opens the table of what each rider has to give.
    cod: can('rider') ? '/rider?show=cod' : can('orders') ? '/orders?filter=cod' : null,
    expenses: can('expenses') ? `/expenses?${dates}` : null,
    inProcess: can('orders') ? '/orders?filter=in_process' : null,
    ready: can('orders') ? '/orders?filter=ready_all' : null,
  };

  // Money to receive: every unpaid order and plan behind the "Unpaid now" card, biggest first.
  const toReceive = useMemo(() => [
    ...s.unpaid.map((o) => ({ id: o.id, order: o, customerId: o.customerId, total: Number(o.total), due: balanceDue(o) })),
    ...db.subscriptions.map((x) => ({ id: x.id, plan: x, customerId: x.customerId, total: Number(x.price), due: subscriptionMoney(x, db.payments).due })),
  ].filter((r) => r.due > 0).sort((a, b) => b.due - a.due), [s.unpaid, db.subscriptions, db.payments]);

  const serviceNames = useMemo(() => Object.fromEntries(db.services.map((x) => [x.id, x.name])), [db.services]);
  // Services behind a "Money to receive" row, each with its kg or pieces.
  const servicesOf = ({ order, plan }) => (order
    ? orderServiceAmounts(order, serviceNames)
    : [{ service: plan.planName || 'Monthly plan', amount: plan.kgLimit ? `${plan.kgLimit} kg` : '' }]);

  // What each top card lists when its info icon is hovered.
  const previews = useMemo(() => {
    const names = new Map(db.customers.map((c) => [c.id, c.name]));
    const orders = new Map(db.orders.map((o) => [o.id, o]));
    const plans = new Map(db.subscriptions.map((x) => [x.id, x]));
    const services = Object.fromEntries(db.services.map((x) => [x.id, x.name]));
    const line = (customerId, ...rest) => [names.get(customerId) ?? 'Customer', ...rest].filter(Boolean).join(' · ');
    const newest = (key) => (a, b) => `${b[key]}`.localeCompare(`${a[key]}`);
    const paidFor = (p) => (orderCode(orders.get(p.orderId)) || null) ?? (p.kind === 'topup' ? 'Wallet top-up' : plans.get(p.subscriptionId)?.planName);
    return {
      orders: {
        title: `New orders · ${label}`,
        empty: 'No orders in these dates.',
        rows: [...s.booked].sort(newest('createdAt')).map((o) => ({
          id: o.id,
          text: line(o.customerId, describeOrderItems(o, services) || 'Not counted yet'),
          value: showMoney ? formatCurrency(o.total) : listStatus(o).label,
        })),
      },
      collected: {
        title: `Payments · ${label}`,
        empty: 'No payments in these dates.',
        rows: [...s.collected].sort(newest('at')).map((p) => ({
          id: p.id, text: line(p.customerId, PAYMENT_METHOD_LABEL[p.method] ?? p.method, paidFor(p)), value: formatCurrency(p.amount),
        })),
      },
      unpaid: {
        title: 'Unpaid now',
        empty: 'Nothing is unpaid.',
        rows: [
          ...s.unpaid.map((o) => ({ id: o.id, text: line(o.customerId, orderCode(o)), amount: balanceDue(o) })),
          ...db.subscriptions.map((x) => ({ id: x.id, text: line(x.customerId, x.planName), amount: subscriptionMoney(x, db.payments).due })),
        ].filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount).map((x) => ({ ...x, value: formatCurrency(x.amount) })),
      },
      cod: {
        title: 'COD to collect',
        empty: 'No cash to collect.',
        rows: [...s.cod.rows].sort((a, b) => b.amount - a.amount).map((x) => {
          const o = orders.get(x.orderId);
          return { id: x.orderId, text: line(o?.customerId, orderCode(o), x.held > 0 && 'with rider'), value: formatCurrency(x.amount) };
        }),
      },
      expenses: {
        title: `Expenses · ${label}`,
        empty: 'No expenses in these dates.',
        rows: [...spent].sort(newest('date')).map((e) => ({ id: e.id, text: [e.category, e.paidTo].filter(Boolean).join(' · '), value: formatCurrency(e.amount) })),
      },
      inProcess: {
        title: 'In process',
        empty: 'Nothing is being washed.',
        rows: s.inProcess.map((o) => ({ id: o.id, text: line(o.customerId, orderCode(o)), value: listStatus(o).label })),
      },
      ready: {
        title: 'Ready orders',
        empty: 'No orders are ready.',
        rows: s.ready.map((o) => ({ id: o.id, text: line(o.customerId, orderCode(o)), value: o.rack ? `Rack ${o.rack}` : 'No rack' })),
      },
    };
  }, [db.customers, db.orders, db.subscriptions, db.services, db.payments, s, spent, label, showMoney, orderCode]);

  const chart = useMemo(() => chartBuckets(range, shopPayments, today), [shopPayments, range, today]);

  // Runs: on "Today" the open pickups and deliveries due now (overdue included);
  // for other dates every pickup and delivery whose date falls in the range, done or not.
  const todayOnly = range.preset === 'today';
  const runs = useMemo(() => {
    if (todayOnly) return [...s.pickups.map((o) => ({ o, kind: 'pickup' })), ...s.deliveries.map((o) => ({ o, kind: 'delivery' }))];
    const live = db.orders.filter((o) => o.status !== 'cancelled');
    return [
      ...live.filter((o) => o.pickup?.date && inRange(o.pickup.date, range)).map((o) => ({ o, kind: 'pickup' })),
      ...live.filter((o) => o.delivery?.date && inRange(o.delivery.date, range)).map((o) => ({ o, kind: 'delivery' })),
    ].sort((a, b) => `${b.o[b.kind].date}`.localeCompare(`${a.o[a.kind].date}`));
  }, [todayOnly, s.pickups, s.deliveries, db.orders, range]);

  // Customers ranked by their bills in the chosen dates: orders and monthly plans, cancelled ones left out.
  // "Paid" and "due" are for those same bills.
  const topCustomers = useMemo(() => {
    const byId = new Map();
    const entry = (id) => {
      if (!byId.has(id)) byId.set(id, { id, orders: 0, plans: 0 });
      return byId.get(id);
    };
    const orders = db.orders.filter((o) => o.status !== 'cancelled' && inRange(dateKey(o.createdAt), range));
    const plans = db.subscriptions.filter((x) => x.status !== 'cancelled' && Number(x.price) > 0 && inRange(dateKey(x.createdAt || x.startDate), range));
    orders.forEach((o) => { entry(o.customerId).orders += 1; });
    plans.forEach((x) => { entry(x.customerId).plans += 1; });
    const money = customerMoney(orders, plans, db.payments);
    return [...byId.values()].map((t) => ({ ...t, ...moneyOf(money, t.id) })).filter((t) => t.total > 0).sort((a, b) => b.total - a.total).slice(0, 10);
  }, [db.orders, db.subscriptions, db.payments, range]);

  const pipelineOrders = pipelineScope === 'now' ? db.orders : db.orders.filter((o) => inRange(dateKey(o.createdAt), range));
  const pipelineKeys = pipelineScope === 'now'
    ? OPEN_STATUSES
    : ORDER_STATUSES.map((x) => x.key);
  const pipeline = pipelineKeys.map((key) => ({
    key,
    ...ORDER_STATUS_META[key],
    // The warehouse and the store hold clothes twice, so the short name is not enough here.
    ...(['received', 'at_warehouse', 'ready', 'at_store'].includes(key) ? { short: ORDER_STATUS_META[key].label } : {}),
    count: pipelineOrders.filter((o) => o.status === key).length,
  }));
  const pipelineTotal = pipeline.reduce((a, p) => a + p.count, 0);

  const activePlans = db.subscriptions.filter((x) => subscriptionState(x) === 'active');
  const staffActive = db.staff.filter((x) => x.active && x.role !== 'owner');
  const presentToday = db.attendance.filter((a) => a.date === today && (a.status === 'present' || a.status === 'half')).length;
  const myTasks = db.tasks.filter((t) => !t.done && (t.assigneeId === user?.id || ['owner', 'manager'].includes(user?.role))).slice(0, 4);

  const quick = [
    { key: 'pos', label: 'New order', icon: Plus, run: () => navigate('/pos'), primary: true },
    { key: 'rider', label: 'Assign pickup', icon: CalendarPlus, run: () => navigate('/rider?add=pickup') },
    { key: 'customers', label: 'Add customer', icon: UserPlus, run: () => ui.openCustomerForm() },
    { key: 'payments', label: 'Sell plan', icon: Repeat, run: () => ui.openSubscribe() },
    { key: 'expenses', label: 'Add expense', icon: Receipt, run: () => navigate('/expenses?new=1') },
  ].filter((q) => can(q.key));

  return (
    <>
      <div className="dash-top">
        <div className="dash-greeting">
          <h1>{greetingFor(now.getHours())}, {user?.name?.split(' ')[0]}</h1>
          <p>{now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · {db.settings.shop.branch}</p>
        </div>
        <div className="quick-row">
          <DateRangeFilter value={range} onChange={setRange} />
          {quick.map(({ label, icon: Icon, run, primary }) => (
            <button key={label} type="button" className={`btn ${primary ? 'btn-primary' : ''}`} onClick={run}>
              <Icon size={16} /> {label}
            </button>
          ))}
        </div>
      </div>

      <div className={showMoney ? 'grid-4' : 'grid-3'}>
        {showMoney ? (
          <>
        <StatCard icon={ShoppingBag} tone="blue" label={`Orders · ${label}`} value={s.booked.length} sub={`${formatCurrency(s.billed)} billed`} hint="Orders booked in the chosen dates. A pickup counts once its clothes arrive, so Reports can show more orders." to={links.orders} preview={previews.orders} />
        <StatCard icon={Banknote} tone="green" label={`Collected · ${label}`} value={formatCurrency(s.collectedTotal)} sub={[Object.entries(s.byMethod).map(([m, v]) => `${PAYMENT_METHOD_LABEL[m] ?? m} ${formatCurrency(v)}`).join(' · ') || 'No payments yet', s.withRiders > 0 ? `${formatCurrency(s.withRiders)} still with riders` : ''].filter(Boolean).join(' · ')} hint="All payments the shop received in the chosen dates, any method, including plans and wallet top-ups. Paying from the wallet is not counted again, and cancelled orders and plans are left out. Cash a rider collected counts from the day the rider hands it over." to={links.collected} preview={previews.collected} />
        <StatCard icon={AlertTriangle} tone={s.dues > 0 ? 'red' : 'gray'} label="Unpaid now" value={formatCurrency(s.dues)} sub={`${s.unpaid.length} unpaid order${s.unpaid.length === 1 ? '' : 's'}${s.planDues > 0 ? ` · ${formatCurrency(s.planDues)} on plans` : ''}`} hint="Balance still to collect from open orders and monthly plans, whatever dates are chosen." to={links.unpaid} preview={previews.unpaid} />
        <StatCard icon={Truck} tone={s.cod.total > 0 ? 'red' : 'gray'} label="COD to collect" value={formatCurrency(s.cod.total)} sub={`${s.cod.count} order${s.cod.count === 1 ? '' : 's'}${s.cod.withRider > 0 ? ` · ${formatCurrency(s.cod.withRider)} with riders` : ''}${s.cod.delivered > 0 ? ` · ${formatCurrency(s.cod.delivered)} already delivered` : ''}`} hint="Cash on Delivery the shop does not have yet, whatever dates are chosen: still to collect on orders sent for delivery, plus cash riders collected but have not handed over. Orders not sent out yet are not included." to={links.cod} preview={previews.cod} />
          </>
        ) : (
          <>
            <StatCard icon={ShoppingBag} tone="blue" label={`Orders · ${label}`} value={s.booked.length} sub="Booked in these dates" hint="Orders booked in the chosen dates. A pickup counts once its clothes arrive, so Reports can show more orders." to={links.orders} preview={previews.orders} />
            <StatCard icon={Zap} tone="amber" label="In process" value={s.inProcess.length} sub="Washing, ironing & pressing" hint="Orders currently being processed in the shop." to={links.inProcess} preview={previews.inProcess} />
            <StatCard icon={Truck} tone="teal" label="Ready orders" value={s.ready.length} sub={`${s.deliveries.length} delivery${s.deliveries.length === 1 ? '' : 's'} due today`} hint="Orders ready for collection or delivery." to={links.ready} preview={previews.ready} />
          </>
        )}
      </div>

      {showMoney && (
        <div className="grid-4">
          <StatCard icon={Receipt} tone="orange" label={`Expenses · ${label}`} value={formatCurrency(spendTotal)} hint="Expenses dated in the chosen dates." to={links.expenses} preview={previews.expenses} />
        </div>
      )}

      <div className="grid-2">
        <Card className="panel">
          <div className="panel-head">
            <h2 className="panel-title">{todayOnly ? "Today's runs" : `Runs · ${label}`}</h2>
            <span className="panel-count">{runs.length}</span>
            {can('rider') && <Link to="/rider" className="section-link">Open <ArrowRight size={14} /></Link>}
          </div>
          {runs.length === 0 ? (
            <EmptyState icon={Truck} title={todayOnly ? 'No runs pending' : 'No runs in these dates'} text={todayOnly ? 'Pickups and deliveries for today appear here.' : 'Pickups and deliveries dated in the chosen range appear here.'} />
          ) : (
            <div className="panel-list">
              {(allRuns ? runs : runs.slice(0, 8)).map(({ o, kind }) => (
                <button key={`${kind}-${o.id}`} type="button" className="panel-row" onClick={() => ui.openOrder(o.id)}>
                  <span className={`row-icon tone-${kind === 'pickup' ? 'blue' : 'teal'}`}>{kind === 'pickup' ? <MapPin size={17} /> : <Truck size={17} />}</span>
                  <span className="row-main">
                    <span className="row-title">{customer(o.customerId)?.name}</span>
                    <span className="row-sub">{kind === 'pickup' ? 'Pickup' : 'Delivery'}{todayOnly ? '' : ` · ${formatShortDate(o[kind].date)}`} · {formatSlot(o[kind].slot) || 'Any time'} · {o[kind].riderId ? db.staff.find((x) => x.id === o[kind].riderId)?.name : 'No rider'}</span>
                  </span>
                  <StatusBadge tone={ORDER_STATUS_META[o.status].tone}>{ORDER_STATUS_META[o.status].short}</StatusBadge>
                </button>
              ))}
              {runs.length > 8 && (
                <button type="button" className="link-btn" onClick={() => setAllRuns(!allRuns)}>{allRuns ? 'Show less' : `${runs.length - 8} more`}</button>
              )}
            </div>
          )}
        </Card>

        <Card className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Order pipeline</h2>
            <Segmented small label="Pipeline" value={pipelineScope} onChange={setPipelineScope} options={[{ key: 'now', label: 'Now' }, { key: 'range', label }]} />
          </div>
          <div className="pipeline">
            {pipeline.map((stage) => {
              const row = (
                <>
                  <span className="pipeline-label"><span className="pipeline-dot" />{stage.label}</span>
                  <span className="pipeline-count">{stage.count}</span>
                  <div className="pipeline-track">
                    <div className="pipeline-fill" style={{ width: stage.count ? `${Math.max((stage.count / Math.max(pipelineTotal, 1)) * 100, 5)}%` : '0%' }} />
                  </div>
                </>
              );
              // Completed orders are not listed on the Orders page. With dates, the list counts the day the order was made, as here.
              return can('orders') && stage.key !== 'completed' ? (
                <Link key={stage.key} to={`/orders?filter=${stage.key}${pipelineScope === 'now' ? '' : `&by=created&${dates}`}`} className={`pipeline-row tone-${stage.tone}`}>{row}</Link>
              ) : (
                <div key={stage.key} className={`pipeline-row tone-${stage.tone}`}>{row}</div>
              );
            })}
          </div>
        </Card>
      </div>

      {showMoney && (
        <Card className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Money to receive · <span className="text-red">{formatCurrency(s.dues)}</span></h2>
            {can('payments') && <Link to="/payments?dates=all&show=due_open" className="section-link">Payments <ArrowRight size={14} /></Link>}
          </div>
          {toReceive.length === 0 ? (
            <EmptyState icon={Wallet} title="Nothing to receive" text="Customers who still owe money on an order or a monthly plan appear here." />
          ) : (
            <>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Customer</th><th>Phone</th><th>Service</th><th className="num">Total</th><th className="num">Paid</th><th className="num">Remaining</th>{can('payments') && <th />}</tr></thead>
                  <tbody>
                    {toReceive.slice(0, duesShown).map(({ id, order, plan, customerId, total, due }) => {
                      const c = customer(customerId);
                      const services = servicesOf({ order, plan });
                      return (
                        <tr key={id}>
                          <td>{can('customers') ? <button type="button" className="link-strong" onClick={() => ui.openCustomer(customerId)}>{c?.name ?? 'Customer'}</button> : <span className="strong">{c?.name ?? 'Customer'}</span>}</td>
                          <td>{c?.phone ? <a href={`tel:${c.phone}`}>{c.phone}</a> : <span className="muted-text">—</span>}</td>
                          <td>
                            {services.length === 0 ? <span className="muted-text">Not counted yet</span> : services.map((x, i) => (
                              <div key={i}><span className="strong">{x.service}</span>{x.amount && <span> · {x.amount}</span>}</div>
                            ))}
                          </td>
                          <td className="num">{formatCurrency(total)}</td>
                          <td className="num">{formatCurrency(total - due)}</td>
                          <td className="num"><strong className="text-red">{formatCurrency(due)}</strong></td>
                          {can('payments') && (
                            <td className="row-actions">
                              <button type="button" className="btn btn-sm btn-primary" onClick={() => ui.openPayment(order ? { orderId: order.id } : { mode: 'plan', subscriptionId: plan.id, customerId })}>Receive</button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {toReceive.length > duesShown && (
                <button type="button" className="btn btn-sm" onClick={() => setDuesShown((n) => n + DUES_STEP)}>See more ({toReceive.length - duesShown} left)</button>
              )}
            </>
          )}
        </Card>
      )}

      {showMoney && (
        <Card className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Top customers · {label}</h2>
            {can('customers') && <Link to="/customers" className="section-link">All customers <ArrowRight size={14} /></Link>}
          </div>
          {topCustomers.length === 0 ? (
            <EmptyState icon={Trophy} title="No orders or plans in these dates" text="Customers with orders or plans in the chosen dates are ranked here by their total money." />
          ) : (
            <div className="panel-list">
              {topCustomers.map((t, i) => {
                const c = customer(t.id);
                const row = (
                  <>
                    <span className="row-icon tone-amber top-rank">{i + 1}</span>
                    <span className="row-main">
                      <span className="row-title">{c?.name ?? 'Customer'}</span>
                      <span className="row-sub">
                        {t.orders} order{t.orders === 1 ? '' : 's'}{t.plans ? ` · ${t.plans} plan${t.plans === 1 ? '' : 's'}` : ''}{c?.phone ? ` · ${c.phone}` : ''}
                        {` · ${formatCurrency(t.paid)} paid`}
                        {t.due > 0 && <span className="text-red"> · {formatCurrency(t.due)} due</span>}
                      </span>
                    </span>
                    <strong className="top-spent">Total {formatCurrency(t.total)}</strong>
                  </>
                );
                return can('customers')
                  ? <button key={t.id} type="button" className="panel-row" onClick={() => ui.openCustomer(t.id)}>{row}</button>
                  : <div key={t.id} className="panel-row">{row}</div>;
              })}
            </div>
          )}
        </Card>
      )}

      <div className="grid-2-1">
        {showMoney ? (
          <Card className="panel">
            <div className="panel-head">
              <h2 className="panel-title">Collections</h2>
              <span className="muted-text">{chart[0].sub} → {chart.at(-1).sub}</span>
            </div>
            <BarChart data={chart} format={formatCurrency} height={220} labelEvery={Math.ceil(chart.length / 12)} />
          </Card>
        ) : (
          <Card className="panel">
            <div className="panel-head"><h2 className="panel-title">Ready orders</h2></div>
            <div className="panel-list">
              {s.ready.slice(0, 6).map((o) => (
                <button key={o.id} type="button" className="panel-row" onClick={() => ui.openOrder(o.id)}>
                  <span className="row-main">
                    <span className="row-title">{orderCode(o)} · {customer(o.customerId)?.name}</span>
                    <span className="row-sub">Rack {o.rack || '—'}</span>
                  </span>
                </button>
              ))}
            </div>
          </Card>
        )}

        <Card className="panel">
          <div className="panel-head"><h2 className="panel-title">Shop today</h2></div>
          <div className="today-list">
            {can('attendance') && (
              <Link to="/attendance" className="today-item">
                <Users size={17} /> <span>Staff present</span> <strong>{presentToday}/{staffActive.length}</strong>
              </Link>
            )}
            {can('customers') && (
              <Link to="/subscriptions" className="today-item">
                <Repeat size={17} /> <span>Active plans</span> <strong>{activePlans.length}</strong>
              </Link>
            )}
            {showMoney && (
              <Link to="/payments?dates=all&show=due_open" className="today-item">
                <Wallet size={17} /> <span>Pending dues</span> <strong>{formatCurrency(s.dues)}</strong>
              </Link>
            )}
            {can('orders') && (
              <Link to="/orders?filter=express" className="today-item">
                <Zap size={17} /> <span>Express in process</span> <strong>{db.orders.filter((o) => o.express && ['received', 'at_warehouse', 'washing', 'wash_completed', 'ironing'].includes(o.status)).length}</strong>
              </Link>
            )}
          </div>
          {myTasks.length > 0 && (
            <>
              <div className="od-h" style={{ marginTop: 4 }}>Open tasks</div>
              <div className="panel-list">
                {myTasks.map((t) => (
                  <Link key={t.id} to="/tasks" className="panel-row">
                    <span className="row-main">
                      <span className="row-title">{t.title}</span>
                      <span className="row-sub">Due {formatShortDate(t.due)} · {db.staff.find((x) => x.id === t.assigneeId)?.name ?? 'Unassigned'}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </>
          )}
        </Card>
      </div>
    </>
  );
}
