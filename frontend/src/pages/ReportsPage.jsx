import { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Banknote, ShoppingBag, TrendingUp, Wallet, Download, Printer, Receipt, Users, HandCoins, Sparkles, Scale, Maximize2, ArrowLeft,
  PhoneCall, CalendarCheck, CalendarClock, UserCog, Repeat, Bike, Warehouse, WashingMachine, Store,
} from 'lucide-react';
import Card from '../components/common/Card';
import StatCard from '../components/common/StatCard';
import StatusBadge from '../components/common/StatusBadge';
import { BarChart } from '../components/common/Charts';
import DateRangeFilter, { initialRange } from '../components/common/DateRangeFilter';
import { PageHeader, EmptyState, SearchInput } from '../components/common/ui';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import {
  PAYMENT_METHOD_LABEL, isHeldByRider, shopReceivedAt, customerIds, listStatus, orderItemLines, TRIP_META, tripClothes, tripOrders, ROLE_LABEL, ATTENDANCE_META,
  shownKg,
} from '../utils/constants';
import { dateKey, formatCurrency, formatDate, formatDateTime, formatShortDate, formatSlot, formatNumber, todayKey } from '../utils/format';
import { chartBuckets, inRange, presetRange, rangeFromParams, rangeLabel, rangeQuery } from '../utils/dateRange';
import { balanceDue, lineTotal } from '../utils/pricing';
import { SUBSCRIPTION_STATE_META, subscriptionDues, subscriptionMoney, subscriptionState, subscriptionUsage } from '../utils/subscriptions';
import { ORDERED_OUTCOMES, outcomeMeta } from '../utils/calls';
import { MOVE_STEPS, MOVE_STEP_META, clothesMovements } from '../utils/movement';
import { KINDS } from '../utils/riderRuns';
import OrderTypeList from '../components/orders/OrderTypeList';
import { collectedMoney, customerMoney, moneyOf, newMoney } from '../utils/money';
import { downloadPDF } from '../utils/pdf';

/** The report menu (/reports): every report has one card, and opens at /reports/<key>. */
const REPORT_GROUPS = [
  {
    title: 'Orders & money',
    tone: 'green',
    reports: [
      { key: 'summary', icon: TrendingUp, label: 'Business summary', text: 'Collected, expenses, net and dues in one place' },
      { key: 'orders', icon: ShoppingBag, label: 'Orders', text: 'Every order with clothes, status, paid and due' },
      { key: 'payments', icon: Banknote, label: 'Payments & dues', text: 'Money received, by method, and what is still owed' },
      { key: 'expenses', icon: Receipt, label: 'Expenses', text: 'What the shop spent, by category' },
    ],
  },
  {
    title: 'Customers & services',
    tone: 'blue',
    reports: [
      { key: 'customers', icon: Users, label: 'Customers', text: 'Total money, paid and due of every customer' },
      { key: 'subscriptions', icon: Repeat, label: 'Subscriptions', text: 'Plans sold, kg and pickups used, and dues' },
      { key: 'calls', icon: PhoneCall, label: 'Calls', text: 'Every call to customers and its result' },
      { key: 'services', icon: Sparkles, label: 'Popular services', text: 'Which services are used most and earn most' },
    ],
  },
  {
    title: 'Riders & staff',
    tone: 'purple',
    reports: [
      { key: 'riders', icon: Bike, label: 'Riders', text: 'Pickups, deliveries, cash collected and handed over' },
      { key: 'movement', icon: WashingMachine, label: 'Clothes movement', text: 'Day by day: reached warehouse, sent to washing, came back and delivered' },
      { key: 'warehouse', icon: Warehouse, label: 'Warehouse trips', text: 'Orders carried between store, warehouse and washing, whose, and which rider' },
      { key: 'staff', icon: UserCog, label: 'Staff', text: 'Days worked, orders made, calls and salary paid' },
      { key: 'attendance', icon: CalendarCheck, label: 'Attendance', text: 'Present, half day, leave and absent, with hours' },
    ],
  },
];
const REPORTS = REPORT_GROUPS.flatMap((g) => g.reports);

/** Tables each report exports; a report not listed has one table with its own key. The summary has none. */
const REPORT_TABLES = {
  summary: [],
  riders: ['riderSummary', 'riderRuns', 'riders'],
  movement: ['movementDays', 'movement'],
  warehouse: ['toWarehouse', 'toWashing', 'fromWashing', 'toStore', 'tripRiders'],
  attendance: ['attendanceSummary', 'attendance'],
  payments: ['dues', 'payments'],
};

/**
 * Part of a table, for a figure card that counts only some rows: /reports/<section>/<table>?only=<key>.
 * Each test must agree with the figure on its card. label: the page title, when it is not the table's own.
 */
const ONLY = {
  orders: {
    live: { test: (o) => o.status !== 'cancelled' },
    paid: { label: 'Paid', test: (o) => o.status !== 'cancelled' && Number(o.paid) > 0 },
    due: { label: 'Due', test: (o) => balanceDue(o) > 0 },
  },
  calls: {
    ordered: { label: 'Led to an order', test: (x) => ORDERED_OUTCOMES.has(x.outcome) },
    missed: { label: 'Not reached', test: (x) => ['no_answer', 'unreachable'].includes(x.outcome) },
    complaint: { label: 'Complaints', test: (x) => x.outcome === 'complaint' },
  },
  subscriptions: {
    sold: { test: (s) => s.state !== 'cancelled' },
    due: { label: 'Due', test: (s) => s.state !== 'cancelled' && s.money.due > 0 },
  },
  movement: Object.fromEntries(Object.entries(MOVE_STEP_META).map(([key, m]) => [key, { label: m.label, test: (x) => x.step === key }])),
  openTrips: {
    accepted: { label: 'With riders', test: (x) => Boolean(x.trip.acceptedAt) },
    waiting: { label: 'Not accepted yet', test: (x) => !x.trip.acceptedAt },
  },
  staff: {
    active: { label: 'Active', test: (x) => x.active },
    worked: { label: 'Days worked', test: (x) => x.days > 0 },
    made: { label: 'Orders made', test: (x) => x.created > 0 },
    salary: { label: 'Salary paid', test: (x) => x.salaryPaid > 0 },
  },
  attendance: Object.fromEntries(['present', 'half', 'leave', 'absent'].map((key) => [key, { label: ATTENDANCE_META[key]?.label ?? key, test: (a) => a.status === key }])),
  payments: { paid: { test: (p) => p.counted } },
  riderRuns: {
    pickups: { label: 'Pickups done', test: (x) => x.type === 'Pickup' && x.state.group === 'done' },
    deliveries: { label: 'Deliveries done', test: (x) => x.type === 'Delivery' && x.state.group === 'done' },
    open: { label: 'Not done', test: (x) => ['pending', 'missed'].includes(x.state.group) },
  },
  riders: {
    handed: { label: 'Handed over', test: (p) => Boolean(p.handover) },
    held: { label: 'Not handed over', test: (p) => !p.handover },
  },
  customers: {
    total: { label: 'Total money', test: (x) => x.total > 0 },
    paid: { label: 'Paid', test: (x) => x.paid > 0 },
    due: { label: 'Due', test: (x) => x.due > 0 },
  },
  services: {
    kg: { label: 'By weight', test: (s) => s.kg > 0 },
    pieces: { label: 'By piece', test: (s) => s.pieces > 0 },
  },
  expenses: { cash: { label: 'Cash', test: (e) => e.method === 'cash' } },
};

const PAGE = 50;
const pct = (part, whole) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '0%');
const kg = (n) => (n > 0 ? `${Math.round(n * 100) / 100} kg` : '—');
const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;
/** "09:15" to "18:00" as hours, or null when a time is missing or out of order. */
function hoursBetween(from, to) {
  if (!from || !to) return null;
  const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const diff = mins(to) - mins(from);
  return diff > 0 ? round2(diff / 60) : null;
}
const sum = (list, fn) => list.reduce((a, x) => a + Number(fn(x) || 0), 0);

/** Reports open on This Month, in the calendar the user last chose. */
function monthRange() {
  const { calendar } = initialRange();
  return { preset: 'month', calendar, ...presetRange('month', calendar) };
}

/** The date range travels in the link, so an enlarged card opens on the same dates. */
const rangeFromQuery = (params) => rangeFromParams(params) ?? monthRange();

const matches = (rows, columns, query) => {
  const q = (query ?? '').trim().toLowerCase();
  return q ? rows.filter((x) => columns.some((c) => String(c.text(x) ?? '').toLowerCase().includes(q))) : rows;
};

/**
 * A report card. onEnlarge, when given, adds the enlarge button that opens
 * the card on its own page (/reports/<section>/<key>).
 */
function ReportPanel({ title, count, onEnlarge, children }) {
  return (
    <Card className="panel">
      <div className="panel-head">
        <h2 className="panel-title">{title}</h2>
        <div className="panel-head-actions">
          {count != null && <span className="panel-count">{count}</span>}
          {onEnlarge && (
            <button type="button" className="icon-btn icon-btn-sm" onClick={onEnlarge} title="Open on its own page" aria-label="Enlarge">
              <Maximize2 size={15} />
            </button>
          )}
        </div>
      </div>
      {children}
    </Card>
  );
}

/**
 * A history table whose columns also drive the PDF export.
 * columns: [{ label, text(row) -> string|number, cell?(row) -> node, num?, wrap?, className? }]
 */
function HistoryTable({ title, rows, columns, empty, onRow, query, onEnlarge }) {
  const list = matches(rows, columns, query);
  return (
    <ReportPanel title={title} count={list.length} onEnlarge={onEnlarge}>
      <HistoryBody list={list} columns={columns} empty={empty} onRow={onRow} />
    </ReportPanel>
  );
}

function HistoryBody({ list, columns, empty, onRow }) {
  const [shown, setShown] = useState(PAGE);
  return (
    <>
      {list.length === 0 ? <EmptyState icon={Receipt} title={empty} compact /> : (
        <>
          <div className="table-wrap">
            <table className="table report-table">
              <thead>
                <tr>{columns.map((c) => <th key={c.label} className={c.num ? 'num' : ''}>{c.label}</th>)}</tr>
              </thead>
              <tbody>
                {list.slice(0, shown).map((r, i) => (
                  <tr key={r.id ?? i} className={onRow ? 'table-click' : ''} onClick={onRow ? () => onRow(r) : undefined}>
                    {columns.map((c) => (
                      <td key={c.label} className={[c.num ? 'num' : '', c.wrap ? 'report-wrap' : '', c.className ?? ''].join(' ').trim()}>
                        {c.cell ? c.cell(r) : (c.text(r) === '' || c.text(r) == null ? '—' : c.text(r))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {list.length > shown && (
            <button type="button" className="btn btn-ghost" style={{ marginTop: 10 }} onClick={() => setShown((n) => n + PAGE)}>
              See more ({list.length - shown} left)
            </button>
          )}
        </>
      )}
    </>
  );
}

/**
 * A short summary table for the report cards (no paging).
 * columns as in HistoryTable.
 */
function ReportTable({ rows: all, columns, empty, onRow, query }) {
  const rows = matches(all, columns, query);
  if (rows.length === 0) return <EmptyState icon={Receipt} title={empty} compact />;
  return (
    <div className="table-wrap">
      <table className={`table report-table${onRow ? ' table-click' : ''}`}>
        <thead>
          <tr>{columns.map((c) => <th key={c.label} className={c.num ? 'num' : ''}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((x, i) => (
            <tr key={x.id ?? x.label ?? i} onClick={onRow ? () => onRow(x) : undefined}>
              {columns.map((c) => (
                <td key={c.label} className={c.num ? 'num' : ''}>
                  {c.cell ? c.cell(x) : (c.text(x) === '' || c.text(x) == null ? '—' : c.text(x))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Remounts for each report, so the search box and "See more" start fresh. */
export default function ReportsPage() {
  const { section, view } = useParams();
  return <Reports key={`${section ?? ''}/${view ?? ''}`} section={section} view={view} />;
}

function Reports({ section, view }) {
  const { db, orderCode } = useStore();
  const ui = useUI();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const search = params.toString();
  const range = useMemo(() => rangeFromQuery(new URLSearchParams(search)), [search]);
  const onlyKey = params.get('only');
  const setRange = (next) => setParams(`${rangeQuery(next)}${onlyKey ? `&only=${onlyKey}` : ''}`, { replace: true });
  const report = REPORTS.find((x) => x.key === section);
  const [query, setQuery] = useState('');
  const label = rangeLabel(range);

  const r = useMemo(() => {
    const today = todayKey();
    const inR = (value) => Boolean(value) && inRange(dateKey(value), range);
    const inKey = (key) => Boolean(key) && inRange(key, range);
    const customer = new Map(db.customers.map((c) => [c.id, c]));
    const staff = new Map(db.staff.map((s) => [s.id, s]));
    const staffName = (id) => (id ? staff.get(id)?.name ?? 'Removed staff' : '—');
    const subsById = new Map(db.subscriptions.map((s) => [s.id, s]));
    const ordersById = new Map(db.orders.map((o) => [o.id, o]));
    const subIds = customerIds(db.customers, db.subscriptions);
    const cName = (id) => customer.get(id)?.name ?? 'Removed customer';
    const cPhone = (id) => customer.get(id)?.phone ?? '';

    /* Orders ---------------------------------------------------------- */
    const allInRange = db.orders.filter((o) => inR(o.createdAt));
    const orders = allInRange.filter((o) => o.status !== 'cancelled');
    const cancelled = allInRange.length - orders.length;
    const billed = sum(orders, (o) => o.total);

    /* Payments -------------------------------------------------------- */
    const refundTotal = sum(db.payments.filter((p) => p.kind === 'refund' && inR(p.at)), (p) => p.amount);
    // Money the shop has: rider cash counts from the day it is handed over.
    const received = collectedMoney(db).filter((p) => inR(shopReceivedAt(p)));
    const collected = sum(received, (p) => p.amount);
    const withRiders = sum(db.payments.filter((p) => p.kind !== 'refund' && isHeldByRider(p)), (p) => p.amount);
    const methodMap = {};
    received.forEach((p) => {
      const row = (methodMap[p.method] ??= { label: PAYMENT_METHOD_LABEL[p.method] ?? p.method, value: 0, count: 0 });
      row.value += Number(p.amount || 0);
      row.count += 1;
    });
    const methodRows = Object.values(methodMap).filter((x) => x.value > 0)
      .map((x) => ({ ...x, sub: `${pct(x.value, collected)} of total` }))
      .sort((a, b) => b.value - a.value);
    const chartData = chartBuckets(range, collectedMoney(db)
      .map((p) => ({ ...p, at: shopReceivedAt(p) })), today);
    const labelEvery = chartData.length <= 8 ? 1 : chartData.length <= 14 ? 2 : 5;
    const paidFor = (p) => {
      if (p.kind === 'order') return `Order ${subIds.get(ordersById.get(p.orderId)?.customerId) ?? ''}`.trim();
      if (p.kind === 'subscription') return subsById.get(p.subscriptionId)?.planName ?? 'Monthly plan';
      if (p.kind === 'topup') return 'Wallet top-up';
      if (p.kind === 'refund') return 'Refund';
      return p.kind ?? '';
    };

    /* Pickups and deliveries ------------------------------------------ */
    // Same rules as the Riders page: a done run is dated by when it happened, a pending one by its booked day.
    const runs = Object.entries(KINDS).flatMap(([kind, k]) => db.orders.filter(k.has).map((o) => ({
      id: `${o.id}-${kind}`, order: o, type: kind === 'pickup' ? 'Pickup' : 'Delivery', day: k.day(o), riderId: k.riderId(o), state: k.state(o, today),
    }))).filter((x) => inKey(x.day)).sort((a, b) => b.day.localeCompare(a.day));
    const runsDone = (type, riderId) => runs.filter((x) => x.type === type && x.state.group === 'done' && (!riderId || x.riderId === riderId)).length;

    /* Clothes movement ------------------------------------------------ */
    const moves = clothesMovements(db).filter((x) => inR(x.at));
    const moveDays = [...new Set(moves.map((x) => dateKey(x.at)))].map((day) => {
      const own = moves.filter((x) => dateKey(x.at) === day);
      return { id: day, day, ...Object.fromEntries(MOVE_STEPS.map((s) => [s.key, own.filter((x) => x.step === s.key)])) };
    });

    /* Warehouse trips ------------------------------------------------- */
    // One row per order that arrived in these dates. Orders moved by the staff, without a rider's trip, have no tripId in their history.
    const doneTrips = db.warehouseTrips.filter((t) => t.doneAt && inR(t.doneAt));
    const arrivals = (direction, status) => [
      ...doneTrips.filter((t) => t.direction === direction).flatMap((t) => tripOrders(t).map((x) => ({
        id: `${t.id}-${x.orderId}`, order: ordersById.get(x.orderId), customerId: x.customerId, riderId: t.riderId, at: t.doneAt,
        assignedAt: t.assignedAt, acceptedAt: t.acceptedAt, given: x.pieces, pieces: x.brought,
      }))),
      ...db.orders.flatMap((o) => (o.history ?? []).filter((h, i) => h.status === status && ![status, 'out_for_delivery'].includes(o.history[i - 1]?.status) && !h.tripId && inR(h.at)).map((h) => ({
        id: `${o.id}-${h.at}`, order: o, customerId: o.customerId, riderId: null, at: h.at, assignedAt: null, acceptedAt: null, given: null, pieces: Number(o.totals?.pieces || 0) || null,
      }))),
    ].sort((a, b) => b.at.localeCompare(a.at));
    const toWarehouse = arrivals('to_warehouse', 'at_warehouse');
    const toWashing = arrivals('to_washing', 'washing');
    const fromWashing = arrivals('from_washing', 'ready');
    const toStore = arrivals('to_store', 'at_store');
    const openTrips = db.warehouseTrips.filter((t) => !t.doneAt);
    const openTripRows = openTrips.flatMap((trip) => trip.items.map((x) => ({ id: `${trip.id}-${x.orderId}`, trip, order: ordersById.get(x.orderId), customerId: x.customerId, pieces: x.pieces })));
    const tripRiders = [...new Set(doneTrips.map((t) => t.riderId))].map((id) => {
      const own = doneTrips.filter((t) => t.riderId === id);
      const part = (direction) => own.filter((t) => t.direction === direction);
      const total = (direction) => ({ orders: sum(part(direction), (t) => tripOrders(t).length), pieces: sum(part(direction), tripClothes) });
      return { id, name: staffName(id), trips: own.length, out: total('to_warehouse'), wash: total('to_washing'), washed: total('from_washing'), back: total('to_store') };
    });

    /* Rider money ----------------------------------------------------- */
    // Money a rider took from customers in these dates (payments with heldBy).
    const riderPayments = db.payments.filter((p) => p.heldBy && p.kind !== 'refund' && inR(p.at))
      .sort((a, b) => `${b.at}`.localeCompare(`${a.at}`));
    const riderTaken = sum(riderPayments, (p) => p.amount);
    const riderHanded = sum(riderPayments.filter((p) => p.handover), (p) => p.amount);
    const riders = db.staff.filter((s) => s.role === 'rider').map((rd) => {
      const mine = riderPayments.filter((p) => p.heldBy === rd.id);
      const taken = sum(mine, (p) => p.amount);
      const handed = sum(mine.filter((p) => p.handover), (p) => p.amount);
      const heldNow = sum(db.payments.filter((p) => p.heldBy === rd.id && p.kind !== 'refund' && isHeldByRider(p)), (p) => p.amount);
      const last = mine.find((p) => p.handover)?.handover?.at ?? '';
      return {
        id: rd.id, name: rd.name, active: rd.active !== false,
        count: mine.length,
        pickups: runsDone('Pickup', rd.id), deliveries: runsDone('Delivery', rd.id),
        taken, handed, notHanded: taken - handed, heldNow, last,
      };
    }).filter((x) => x.active || x.count || x.heldNow || x.pickups || x.deliveries)
      .sort((a, b) => b.taken - a.taken);

    /* Customer money -------------------------------------------------- */
    const plansLive = db.subscriptions.filter((s) => s.status !== 'cancelled' && inR(s.createdAt || s.startDate));
    const custMap = new Map();
    const entry = (id) => {
      if (!custMap.has(id)) custMap.set(id, { id, orders: 0, plans: 0, kg: 0, last: '' });
      return custMap.get(id);
    };
    orders.forEach((o) => {
      const e = entry(o.customerId);
      e.orders += 1;
      e.kg += shownKg(o);
      if (`${o.createdAt}` > e.last) e.last = o.createdAt;
    });
    plansLive.forEach((s) => {
      const e = entry(s.customerId);
      e.plans += 1;
    });
    // Paid and due are for the orders and plans made in these dates, so total = paid + due.
    const custMoney = customerMoney(orders, plansLive, db.payments);
    const dueOf = (id) => sum(db.orders.filter((o) => o.customerId === id && o.status !== 'cancelled'), balanceDue)
      + subscriptionDues(db.subscriptions, db.payments, id);
    const customerRows = [...custMap.values()].filter((x) => customer.has(x.id))
      .map((x) => ({ ...x, ...moneyOf(custMoney, x.id), isNew: inR(customer.get(x.id).createdAt) }))
      .sort((a, b) => b.total - a.total);
    const customerTotal = sum(customerRows, (x) => x.total);
    const customerPaid = sum(customerRows, (x) => x.paid);
    const newCustomers = db.customers.filter((c) => inR(c.createdAt)).length;
    const allDues = db.customers.map((c) => ({ c, due: dueOf(c.id) })).filter((x) => x.due > 0);
    const dueTotal = sum(allDues, (x) => x.due);
    const dueRows = allDues.map(({ c, due }) => {
      const plans = subscriptionDues(db.subscriptions, db.payments, c.id);
      return { id: c.id, customerId: c.id, orders: due - plans, plans, due };
    }).sort((a, b) => b.due - a.due);
    const heldCash = db.payments.filter((p) => p.kind !== 'refund' && isHeldByRider(p)).sort((a, b) => `${b.at}`.localeCompare(`${a.at}`));

    /* Popular services ------------------------------------------------ */
    // Wash covered by a plan was paid for when the plan was sold.
    const serviceMap = {};
    orders.forEach((o) => {
      let covered = Number(o.totals?.planDiscount || 0);
      const seen = new Set();
      (o.items ?? []).forEach((line) => {
        const svc = db.services.find((s) => s.id === line.serviceId);
        const name = svc?.name ?? 'Other';
        const row = (serviceMap[name] ??= { id: name, name, revenue: 0, orders: 0, lines: 0, kg: 0, pieces: 0 });
        const value = lineTotal(line, svc, db.addons);
        const cut = svc?.normalWash ? Math.min(covered, value) : 0;
        covered -= cut;
        row.revenue += value - cut;
        row.lines += 1;
        row.kg += Number(line.weight || 0);
        if (!(line.weight > 0)) row.pieces += Number(line.qty || 0);
        if (!seen.has(name)) { seen.add(name); row.orders += 1; }
      });
    });
    const services = Object.values(serviceMap).sort((a, b) => b.revenue - a.revenue);
    const serviceTotal = sum(services, (s) => s.revenue);
    const serviceRows = services.map((s) => ({
      label: s.name, value: s.revenue,
      sub: [`${s.orders} ${s.orders === 1 ? 'order' : 'orders'}`, s.kg > 0 ? kg(s.kg) : '', s.pieces ? `${s.pieces} pcs` : ''].filter(Boolean).join(' · '),
    }));

    /* Expenses -------------------------------------------------------- */
    const expenses = db.expenses.filter((e) => inKey(e.date)).sort((a, b) => b.date.localeCompare(a.date));
    const expensesTotal = sum(expenses, (e) => e.amount);
    const catMap = {};
    expenses.forEach((e) => {
      const key = e.category || 'Miscellaneous';
      const row = (catMap[key] ??= { label: key, value: 0, count: 0 });
      row.value += Number(e.amount || 0);
      row.count += 1;
    });
    const expenseRows = Object.values(catMap).map((x) => ({ ...x, sub: pct(x.value, expensesTotal) }))
      .sort((a, b) => b.value - a.value);

    /* Orders list ----------------------------------------------------- */
    const byNewest = (field) => (a, b) => String(b[field] ?? '').localeCompare(String(a[field] ?? ''));
    const orderRows = [...allInRange].sort(byNewest('createdAt'));
    const serviceNames = Object.fromEntries(db.services.map((s) => [s.id, s.name]));
    const statusMap = {};
    allInRange.forEach((o) => {
      const { label: name, tone } = listStatus(o);
      const row = (statusMap[name] ??= { label: name, tone, count: 0, value: 0 });
      row.count += 1;
      row.value += Number(o.total || 0);
    });
    const statusRows = Object.values(statusMap).sort((a, b) => b.count - a.count);

    /* Calls ----------------------------------------------------------- */
    const calls = db.customers.flatMap((c) => (c.calls ?? []).filter((x) => inR(x.at)).map((x) => ({ ...x, customerId: c.id })))
      .sort(byNewest('at'));
    const callMap = {};
    calls.forEach((x) => {
      const meta = outcomeMeta(x.outcome);
      const row = (callMap[x.outcome] ??= { key: x.outcome, label: meta.label, tone: meta.tone, count: 0 });
      row.count += 1;
    });
    const callRows = Object.values(callMap).sort((a, b) => b.count - a.count);

    /* Subscriptions --------------------------------------------------- */
    const planRows = db.subscriptions.filter((s) => inR(s.createdAt || s.startDate)).map((s) => ({
      ...s, at: s.createdAt || s.startDate, state: subscriptionState(s), usage: subscriptionUsage(s, db.orders), money: subscriptionMoney(s, db.payments),
    })).sort(byNewest('at'));
    const plansSold = planRows.filter((s) => s.state !== 'cancelled');
    const activePlanRows = db.subscriptions.filter((s) => subscriptionState(s) === 'active').map((s) => ({
      ...s, at: s.createdAt || s.startDate, state: 'active', usage: subscriptionUsage(s, db.orders), money: subscriptionMoney(s, db.payments),
    })).sort((a, b) => a.endDate.localeCompare(b.endDate));
    const activePlans = activePlanRows.length;

    /* Attendance and staff -------------------------------------------- */
    const attendance = db.attendance.filter((a) => a.status && inKey(a.date))
      .map((a) => ({ ...a, name: staffName(a.staffId), hours: hoursBetween(a.in, a.out) }))
      .sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
    const attendanceRows = db.staff.map((m) => {
      const mine = attendance.filter((a) => a.staffId === m.id);
      const n = (status) => mine.filter((a) => a.status === status).length;
      return {
        id: m.id, name: m.name, role: ROLE_LABEL[m.role] ?? m.role, listed: m.active !== false && m.role !== 'owner',
        marked: mine.length, present: n('present'), half: n('half'), leave: n('leave'), absent: n('absent'),
        days: n('present') + n('half') * 0.5, hours: round2(sum(mine, (a) => a.hours)),
      };
    }).filter((x) => x.listed || x.marked);
    const counted = newMoney(db);
    const staffRows = db.staff.map((m) => ({
      id: m.id, name: m.name, phone: m.phone ?? '', role: ROLE_LABEL[m.role] ?? m.role, active: m.active !== false,
      days: attendanceRows.find((x) => x.id === m.id)?.days ?? 0,
      created: orders.filter((o) => o.createdBy === m.id).length,
      updates: sum(db.orders, (o) => (o.history ?? []).filter((x) => x.by === m.id && inR(x.at)).length),
      calls: calls.filter((x) => x.by === m.id).length,
      taken: sum(counted.filter((p) => p.by === m.id && inR(p.at)), (p) => p.amount),
      salary: Number(m.salary || 0),
      salaryPaid: sum(expenses.filter((e) => e.category === 'Salary' && e.staffId === m.id), (e) => e.amount),
    })).filter((x) => x.active || x.days || x.created || x.updates || x.calls || x.taken || x.salaryPaid);

    /* Payments and dues ----------------------------------------------- */
    const countedIds = new Set(counted.map((p) => p.id));
    const payments = db.payments.filter((p) => inR(p.at)).map((p) => ({ ...p, counted: countedIds.has(p.id) })).sort(byNewest('at'));
    const paymentsTotal = sum(payments.filter((p) => p.counted), (p) => p.amount);
    const dues = [
      ...orders.map((o) => ({
        id: o.id, orderId: o.id, at: o.createdAt, customerId: o.customerId, what: `Order ${subIds.get(o.customerId) ?? o.number}`, total: Number(o.total || 0), paid: Number(o.paid || 0), due: balanceDue(o),
      })),
      ...planRows.map((s) => ({
        id: s.id, at: s.at, customerId: s.customerId, what: s.planName ?? 'Monthly plan', total: Number(s.price || 0), paid: s.money.paid, due: s.money.due,
      })),
    ].filter((x) => x.due > 0).sort(byNewest('at'));

    return {
      moves, moveDays, activePlanRows, openTripRows, dueRows, heldCash,
      toWarehouse, toWashing, fromWashing, toStore, openTrips, tripRiders,
      serviceNames, orderRows, statusRows, runs, runsDone, calls, callRows, planRows, plansSold, activePlans,
      attendance, attendanceRows, staffRows, payments, paymentsTotal, dues,
      customer, staffName, subIds, cName, cPhone, paidFor,
      allInRange, orders, cancelled, billed,
      received, collected, refundTotal, withRiders, methodRows, chartData, labelEvery,
      riderPayments, riderTaken, riderHanded, riders,
      customerRows, customerTotal, customerPaid, newCustomers, allDues, dueTotal,
      services, serviceTotal, serviceRows,
      expenses, expensesTotal, expenseRows, net: collected - expensesTotal - refundTotal,
    };
  }, [db, range]);

  /* Tables: one column list drives both the screen and the PDF ---------- */
  const bold = (fn) => (x) => <span className="strong">{fn(x)}</span>;
  const customerCells = [
    { label: 'Customer', text: (x) => r.cName(x.customerId), cell: bold((x) => r.cName(x.customerId)) },
    { label: 'Phone', text: (x) => r.cPhone(x.customerId) },
  ];
  const dueCell = (fn) => ({
    label: 'Due', num: true, text: (x) => formatCurrency(fn(x)),
    cell: (x) => <span className={fn(x) > 0 ? 'text-red strong' : ''}>{formatCurrency(fn(x))}</span>,
  });
  const badge = (fn) => (x) => <StatusBadge tone={fn(x).tone}>{fn(x).label}</StatusBadge>;
  const planState = (s) => SUBSCRIPTION_STATE_META[s.state] ?? { label: s.state, tone: 'gray' };
  const attendanceState = (a) => ATTENDANCE_META[a.status] ?? { label: a.status, tone: 'gray' };
  const cashState = (p) => (p.heldBy ? (p.handover ? `Received from ${r.staffName(p.heldBy)}` : `With ${r.staffName(p.heldBy)}`) : '');
  const tripTable = (direction, rows) => ({
    title: `${{ to_warehouse: 'Went to warehouse', to_washing: 'Went to washing', from_washing: 'Came back from washing', to_store: 'Brought to store' }[direction]} · ${label}`,
    rows,
    empty: { to_warehouse: 'Nothing went to the warehouse in these dates', to_washing: 'Nothing went to washing in these dates', from_washing: 'Nothing came back from washing in these dates', to_store: 'Nothing came back to the store in these dates' }[direction],
    onRow: (x) => (x.order ? ui.openOrder(x.order.id) : undefined),
    columns: [
      { label: TRIP_META[direction].done, text: (x) => formatDateTime(x.at) },
      { label: 'Order', text: (x) => (x.order ? orderCode(x.order) : ''), cell: bold((x) => (x.order ? orderCode(x.order) : 'Deleted')) },
      ...customerCells,
      { label: 'Rider', text: (x) => (x.riderId ? r.staffName(x.riderId) : 'No rider') },
      { label: 'Clothes given', num: true, text: (x) => x.given ?? '' },
      { label: 'Clothes brought', num: true, text: (x) => x.pieces ?? '', cell: (x) => <span className={`strong ${x.given && x.given !== x.pieces ? 'text-red' : ''}`}>{x.pieces ?? '—'}</span> },
      { label: 'Assigned', text: (x) => (x.assignedAt ? formatDateTime(x.assignedAt) : '') },
      { label: 'Accepted', text: (x) => (x.acceptedAt ? formatDateTime(x.acceptedAt) : '') },
    ],
  });
  const tables = {
    movementDays: {
      title: `Orders per day · ${label}`,
      rows: r.moveDays,
      empty: 'No clothes moved in these dates',
      columns: [
        { label: 'Date', text: (x) => formatDate(x.day), cell: bold((x) => formatDate(x.day)) },
        ...MOVE_STEPS.map((s) => ({
          label: s.label, num: true, text: (x) => (x[s.key].length ? `${x[s.key].length} (${sum(x[s.key], (m) => m.pieces)} pcs)` : '0'),
          cell: (x) => (x[s.key].length ? <><span className="strong">{x[s.key].length}</span> <span className="muted-text">{sum(x[s.key], (m) => m.pieces)} pcs</span></> : <span className="muted-text">0</span>),
        })),
      ],
    },
    movement: {
      title: `Every order · ${label}`,
      rows: r.moves,
      empty: 'No clothes moved in these dates',
      onRow: (x) => (x.order ? ui.openOrder(x.order.id) : undefined),
      columns: [
        { label: 'Date', text: (x) => formatDateTime(x.at) },
        { label: 'Step', text: (x) => MOVE_STEP_META[x.step].label, cell: badge((x) => MOVE_STEP_META[x.step]) },
        { label: 'Rider', text: (x) => (x.riderId ? r.staffName(x.riderId) : 'No rider') },
        { label: 'Order', text: (x) => (x.order ? orderCode(x.order) : 'Deleted') },
        ...customerCells,
        { label: 'Address', text: (x) => x.address, cell: (x) => <div className="sub-address">{x.address || '—'}</div> },
        { label: 'Clothes', num: true, text: (x) => x.pieces || '' },
      ],
    },
    toWarehouse: tripTable('to_warehouse', r.toWarehouse),
    toWashing: tripTable('to_washing', r.toWashing),
    fromWashing: tripTable('from_washing', r.fromWashing),
    toStore: tripTable('to_store', r.toStore),
    tripRiders: {
      title: `Warehouse trips by rider · ${label}`,
      rows: r.tripRiders,
      empty: 'No finished trips in these dates',
      columns: [
        { label: 'Rider', text: (x) => x.name, cell: bold((x) => x.name) },
        { label: 'Trips', num: true, text: (x) => x.trips },
        { label: 'Orders to warehouse', num: true, text: (x) => x.out.orders },
        { label: 'Clothes to warehouse', num: true, text: (x) => x.out.pieces },
        { label: 'Orders to washing', num: true, text: (x) => x.wash.orders },
        { label: 'Clothes to washing', num: true, text: (x) => x.wash.pieces },
        { label: 'Orders from washing', num: true, text: (x) => x.washed.orders },
        { label: 'Clothes from washing', num: true, text: (x) => x.washed.pieces },
        { label: 'Orders to store', num: true, text: (x) => x.back.orders },
        { label: 'Clothes to store', num: true, text: (x) => x.back.pieces },
      ],
    },
    orders: {
      title: `Orders · ${label}`,
      rows: r.orderRows,
      empty: 'No orders in these dates',
      onRow: (o) => ui.openOrder(o.id),
      columns: [
        { label: 'Date', text: (o) => formatDateTime(o.createdAt) },
        { label: 'Order', text: (o) => orderCode(o), cell: bold(orderCode) },
        ...customerCells,
        {
          label: 'Type', className: 'order-type',
          text: (o) => orderItemLines(o, r.serviceNames).join('\n') || 'Not counted yet',
          cell: (o) => (o.items?.length ? <OrderTypeList order={o} serviceNames={r.serviceNames} /> : 'Not counted yet'),
        },
        { label: 'Kg', num: true, text: (o) => shownKg(o) || '' },
        { label: 'Status', text: (o) => listStatus(o).label, cell: badge(listStatus) },
        { label: 'Total', num: true, text: (o) => formatCurrency(o.total), cell: bold((o) => formatCurrency(o.total)) },
        { label: 'Paid', num: true, text: (o) => formatCurrency(o.paid) },
        dueCell(balanceDue),
      ],
    },
    calls: {
      title: `Calls · ${label}`,
      rows: r.calls,
      empty: 'No calls logged in these dates',
      onRow: (x) => ui.openCustomer(x.customerId),
      columns: [
        { label: 'When', text: (x) => formatDateTime(x.at) },
        ...customerCells,
        { label: 'Result', text: (x) => outcomeMeta(x.outcome).label, cell: badge((x) => outcomeMeta(x.outcome)) },
        { label: 'Note', wrap: true, text: (x) => x.note ?? '' },
        { label: 'Pickup', text: (x) => (x.pickupDate ? `${formatShortDate(`${x.pickupDate}T12:00:00`)}${x.pickupSlot ? `, ${formatSlot(x.pickupSlot)}` : ''}` : '') },
        { label: 'Called by', text: (x) => r.staffName(x.by) },
        { label: 'Call again', text: (x) => (x.followUp ? formatDate(`${x.followUp}T12:00:00`) : '') },
      ],
    },
    subscriptions: {
      title: `Subscriptions · ${label}`,
      rows: r.planRows,
      empty: 'No plans sold in these dates',
      onRow: (s) => ui.openCustomer(s.customerId),
      columns: [
        { label: 'ID', text: (s) => r.subIds.get(s.customerId) ?? '' },
        ...customerCells,
        { label: 'Plan', text: (s) => s.planName ?? 'Monthly plan' },
        { label: 'Sold', text: (s) => formatDate(s.at) },
        { label: 'Period', text: (s) => `${formatShortDate(`${s.startDate}T12:00:00`)} – ${formatDate(`${s.endDate}T12:00:00`)}` },
        { label: 'Status', text: (s) => planState(s).label, cell: badge(planState) },
        { label: 'Kg used', num: true, text: (s) => `${s.usage.kgUsed} / ${s.kgLimit}` },
        { label: 'Pickups', num: true, text: (s) => `${s.usage.pickupsUsed} / ${s.pickupLimit}` },
        { label: 'Price', num: true, text: (s) => formatCurrency(s.price), cell: bold((s) => formatCurrency(s.price)) },
        { label: 'Paid', num: true, text: (s) => formatCurrency(s.money.paid) },
        dueCell((s) => s.money.due),
      ],
    },
    staff: {
      title: `Staff · ${label}`,
      rows: r.staffRows,
      empty: 'No staff',
      columns: [
        { label: 'Name', text: (x) => x.name, cell: (x) => <span className="strong">{x.name}{!x.active && <span style={{ marginLeft: 6 }}><StatusBadge tone="gray">Inactive</StatusBadge></span>}</span> },
        { label: 'Phone', text: (x) => x.phone },
        { label: 'Role', text: (x) => x.role },
        { label: 'Days worked', num: true, text: (x) => x.days },
        { label: 'Orders made', num: true, text: (x) => x.created },
        { label: 'Order updates', num: true, text: (x) => x.updates },
        { label: 'Calls', num: true, text: (x) => x.calls },
        { label: 'Payments recorded', num: true, text: (x) => formatCurrency(x.taken) },
        { label: 'Monthly salary', num: true, text: (x) => (x.salary ? formatCurrency(x.salary) : '') },
        { label: 'Salary paid', num: true, text: (x) => formatCurrency(x.salaryPaid), cell: bold((x) => formatCurrency(x.salaryPaid)) },
      ],
    },
    attendanceSummary: {
      title: `Attendance by staff · ${label}`,
      rows: r.attendanceRows,
      empty: 'No staff',
      columns: [
        { label: 'Name', text: (x) => x.name, cell: bold((x) => x.name) },
        { label: 'Role', text: (x) => x.role },
        { label: 'Present', num: true, text: (x) => x.present },
        { label: 'Half day', num: true, text: (x) => x.half },
        { label: 'On leave', num: true, text: (x) => x.leave },
        { label: 'Absent', num: true, text: (x) => x.absent, cell: (x) => <span className={x.absent > 0 ? 'text-red strong' : ''}>{x.absent}</span> },
        { label: 'Days worked', num: true, text: (x) => x.days, cell: bold((x) => x.days) },
        { label: 'Hours', num: true, text: (x) => x.hours || '' },
      ],
    },
    attendance: {
      title: `Attendance records · ${label}`,
      rows: r.attendance,
      empty: 'No attendance marked in these dates',
      columns: [
        { label: 'Date', text: (a) => formatDate(`${a.date}T12:00:00`) },
        { label: 'Name', text: (a) => a.name, cell: bold((a) => a.name) },
        { label: 'Status', text: (a) => attendanceState(a).label, cell: badge(attendanceState) },
        { label: 'In', text: (a) => a.in ?? '' },
        { label: 'Out', text: (a) => a.out ?? '' },
        { label: 'Hours', num: true, text: (a) => a.hours ?? '' },
      ],
    },
    payments: {
      title: `Payments · ${label}`,
      rows: r.payments,
      empty: 'No payments in these dates',
      onRow: (p) => (p.customerId ? ui.openCustomer(p.customerId) : undefined),
      columns: [
        { label: 'When', text: (p) => formatDateTime(p.at) },
        { label: 'Customer', text: (p) => (p.customerId ? r.cName(p.customerId) : ''), cell: (p) => <span className="strong">{p.customerId ? r.cName(p.customerId) : '—'}</span> },
        { label: 'Phone', text: (p) => (p.customerId ? r.cPhone(p.customerId) : '') },
        { label: 'For', text: (p) => r.paidFor(p) },
        { label: 'Method', text: (p) => PAYMENT_METHOD_LABEL[p.method] ?? p.method },
        { label: 'Recorded by', text: (p) => r.staffName(p.by) },
        { label: 'Rider cash', text: cashState, cell: (p) => (cashState(p) ? <span className={p.handover ? 'text-green' : 'text-red'}>{cashState(p)}</span> : '—') },
        { label: 'Amount', num: true, text: (p) => formatCurrency(p.amount), cell: bold((p) => formatCurrency(p.amount)) },
      ],
    },
    dues: {
      title: `Dues · ${label}`,
      rows: r.dues,
      empty: 'Nothing owed on orders or plans from these dates',
      onRow: (x) => (x.orderId ? ui.openOrder(x.orderId) : ui.openCustomer(x.customerId)),
      columns: [
        { label: 'Date', text: (x) => formatDate(x.at) },
        ...customerCells,
        { label: 'For', text: (x) => x.what },
        { label: 'Total', num: true, text: (x) => formatCurrency(x.total) },
        { label: 'Paid', num: true, text: (x) => formatCurrency(x.paid) },
        dueCell((x) => x.due),
      ],
    },
    riderRuns: {
      title: `Pickups and deliveries · ${label}`,
      rows: r.runs,
      empty: 'No pickups or deliveries in these dates',
      onRow: (x) => ui.openOrder(x.order.id),
      columns: [
        { label: 'Date', text: (x) => formatDate(`${x.day}T12:00:00`) },
        { label: 'Run', text: (x) => x.type },
        { label: 'Rider', text: (x) => (x.riderId ? r.staffName(x.riderId) : 'No rider'), cell: bold((x) => (x.riderId ? r.staffName(x.riderId) : 'No rider')) },
        { label: 'Order', text: (x) => orderCode(x.order) },
        { label: 'Customer', text: (x) => r.cName(x.order.customerId) },
        { label: 'Phone', text: (x) => r.cPhone(x.order.customerId) },
        { label: 'Status', text: (x) => x.state.label, cell: badge((x) => x.state) },
      ],
    },
    riderSummary: {
      title: `Riders · ${label}`,
      rows: r.riders,
      empty: 'No riders',
      columns: [
        { label: 'Rider', text: (x) => x.name, cell: (x) => <span className="strong">{x.name}</span> },
        { label: 'Pickups done', num: true, text: (x) => x.pickups },
        { label: 'Deliveries done', num: true, text: (x) => x.deliveries },
        { label: 'Payments', num: true, text: (x) => x.count },
        { label: 'Collected', num: true, text: (x) => formatCurrency(x.taken), cell: (x) => <span className="strong">{formatCurrency(x.taken)}</span> },
        { label: 'Handed over', num: true, text: (x) => formatCurrency(x.handed) },
        {
          label: 'Not handed over', num: true, text: (x) => formatCurrency(x.notHanded),
          cell: (x) => <span className={x.notHanded > 0 ? 'text-red strong' : ''}>{formatCurrency(x.notHanded)}</span>,
        },
        {
          label: 'Cash in hand now', num: true, text: (x) => formatCurrency(x.heldNow),
          cell: (x) => <span className={x.heldNow > 0 ? 'text-red strong' : ''}>{formatCurrency(x.heldNow)}</span>,
        },
      ],
    },
    riders: {
      title: `Rider collections · ${label}`,
      rows: r.riderPayments,
      empty: 'No money collected by riders in these dates',
      onRow: (p) => (p.customerId ? ui.openCustomer(p.customerId) : undefined),
      columns: [
        { label: 'When', text: (p) => formatDateTime(p.at) },
        { label: 'Rider', text: (p) => r.staffName(p.heldBy) },
        { label: 'Customer', text: (p) => (p.customerId ? r.cName(p.customerId) : '') },
        { label: 'Phone', text: (p) => (p.customerId ? r.cPhone(p.customerId) : '') },
        { label: 'For', text: (p) => r.paidFor(p) },
        { label: 'Method', text: (p) => PAYMENT_METHOD_LABEL[p.method] ?? p.method },
        {
          label: 'Handover', text: (p) => (p.handover ? `Received ${formatDateTime(p.handover.at)}` : 'With rider'),
          cell: (p) => <span className={p.handover ? 'text-green' : 'text-red'}>{p.handover ? `Received ${formatDateTime(p.handover.at)}` : 'With rider'}</span>,
        },
        { label: 'Amount', num: true, text: (p) => formatCurrency(p.amount), cell: (p) => <span className="strong">{formatCurrency(p.amount)}</span> },
      ],
    },
    customers: {
      title: `Customer money · ${label}`,
      rows: r.customerRows,
      empty: 'No orders or plans in these dates',
      onRow: (x) => ui.openCustomer(x.id),
      columns: [
        { label: 'ID', text: (x) => r.subIds.get(x.id) ?? '' },
        { label: 'Customer', text: (x) => r.cName(x.id), cell: (x) => <span className="strong">{r.cName(x.id)}{x.isNew && <span style={{ marginLeft: 6 }}><StatusBadge tone="green">New</StatusBadge></span>}</span> },
        { label: 'Phone', text: (x) => r.cPhone(x.id) },
        { label: 'Area', text: (x) => r.customer.get(x.id)?.area ?? '' },
        { label: 'Orders', num: true, text: (x) => x.orders },
        { label: 'Plans', num: true, text: (x) => x.plans },
        { label: 'Kg', num: true, text: (x) => (x.kg > 0 ? Math.round(x.kg * 100) / 100 : '') },
        { label: 'Last order', text: (x) => (x.last ? formatDate(x.last) : '') },
        { label: 'Total money', num: true, text: (x) => formatCurrency(x.total), cell: (x) => <span className="strong">{formatCurrency(x.total)}</span> },
        { label: 'Paid', num: true, text: (x) => formatCurrency(x.paid) },
        {
          label: 'Due', num: true, text: (x) => formatCurrency(x.due),
          cell: (x) => <span className={x.due > 0 ? 'text-red strong' : ''}>{formatCurrency(x.due)}</span>,
        },
      ],
    },
    services: {
      title: `Popular services · ${label}`,
      rows: r.services,
      empty: 'No service money in these dates',
      columns: [
        { label: 'Service', text: (s) => s.name, cell: (s) => <span className="strong">{s.name}</span> },
        { label: 'Orders', num: true, text: (s) => s.orders },
        { label: 'Lines', num: true, text: (s) => s.lines },
        { label: 'Kg', num: true, text: (s) => (s.kg > 0 ? Math.round(s.kg * 100) / 100 : '') },
        { label: 'Pieces', num: true, text: (s) => s.pieces || '' },
        { label: 'Share', num: true, text: (s) => pct(s.revenue, r.serviceTotal) },
        { label: 'Money', num: true, text: (s) => formatCurrency(s.revenue), cell: (s) => <span className="strong">{formatCurrency(s.revenue)}</span> },
      ],
    },
    expenses: {
      title: `Expenses · ${label}`,
      rows: r.expenses,
      empty: 'No expenses in these dates',
      columns: [
        { label: 'Date', text: (e) => formatDate(e.date) },
        { label: 'Category', text: (e) => e.category || 'Miscellaneous' },
        { label: 'Paid to', text: (e) => e.paidTo ?? '' },
        { label: 'Method', text: (e) => PAYMENT_METHOD_LABEL[e.method] ?? e.method ?? '' },
        { label: 'Note', text: (e) => e.note ?? '', wrap: true },
        { label: 'Amount', num: true, text: (e) => formatCurrency(e.amount), cell: (e) => <span className="strong">{formatCurrency(e.amount)}</span> },
      ],
    },
  };

  // Lists behind the figure cards. now: true = as it is today, the dates do not matter.
  tables.received = {
    ...tables.payments,
    title: `Collected by the shop · ${label}`,
    rows: [...r.received].sort((a, b) => shopReceivedAt(b).localeCompare(shopReceivedAt(a))),
    columns: tables.payments.columns.map((c) => (c.label === 'When' ? { label: 'Received', text: (p) => formatDateTime(shopReceivedAt(p)) } : c)),
  };
  tables.allDues = {
    now: true, title: 'Outstanding dues · now', rows: r.dueRows, empty: 'Nobody owes money', onRow: (x) => ui.openCustomer(x.customerId),
    columns: [
      ...customerCells,
      { label: 'Due on orders', num: true, text: (x) => formatCurrency(x.orders) },
      { label: 'Due on plans', num: true, text: (x) => formatCurrency(x.plans) },
      dueCell((x) => x.due),
    ],
  };
  tables.activePlans = { ...tables.subscriptions, now: true, title: 'Active plans · now', rows: r.activePlanRows, empty: 'No active plans' };
  tables.heldCash = { ...tables.riders, now: true, title: 'Cash in hand with riders · now', rows: r.heldCash, empty: 'No cash with riders' };
  tables.openTrips = {
    now: true, title: 'Rider trips · now', rows: r.openTripRows, empty: 'No open trips', onRow: (x) => (x.order ? ui.openOrder(x.order.id) : undefined),
    columns: [
      { label: 'Trip', text: (x) => TRIP_META[x.trip.direction].task },
      { label: 'Rider', text: (x) => r.staffName(x.trip.riderId) },
      { label: 'Order', text: (x) => (x.order ? orderCode(x.order) : 'Deleted') },
      ...customerCells,
      { label: 'Clothes', num: true, text: (x) => x.pieces || '' },
      { label: 'Assigned', text: (x) => formatDateTime(x.trip.assignedAt) },
      { label: 'Accepted', text: (x) => (x.trip.acceptedAt ? formatDateTime(x.trip.acceptedAt) : '') },
    ],
  };

  const money = (v) => <span className="strong">{formatCurrency(v)}</span>;
  const summary = {
    statuses: [
      { label: 'Status', text: (x) => x.label, cell: badge((x) => x) },
      { label: 'Orders', num: true, text: (x) => x.count },
      { label: 'Share', num: true, text: (x) => pct(x.count, r.allInRange.length) },
      { label: 'Billed', num: true, text: (x) => formatCurrency(x.value), cell: (x) => money(x.value) },
    ],
    calls: [
      { label: 'Result', text: (x) => x.label, cell: badge((x) => x) },
      { label: 'Calls', num: true, text: (x) => x.count, cell: bold((x) => x.count) },
      { label: 'Share', num: true, text: (x) => pct(x.count, r.calls.length) },
    ],
    methods: [
      { label: 'Method', text: (x) => x.label, cell: (x) => <span className="strong">{x.label}</span> },
      { label: 'Payments', num: true, text: (x) => x.count },
      { label: 'Amount', num: true, text: (x) => formatCurrency(x.value), cell: (x) => money(x.value) },
    ],
    expenses: [
      { label: 'Category', text: (x) => x.label, cell: (x) => <span className="strong">{x.label}</span> },
      { label: 'Entries', num: true, text: (x) => x.count },
      { label: 'Share', num: true, text: (x) => pct(x.value, r.expensesTotal) },
      { label: 'Amount', num: true, text: (x) => formatCurrency(x.value), cell: (x) => money(x.value) },
    ],
  };

  const exportReport = () => {
    const keys = REPORT_TABLES[section] ?? [section];
    keys.forEach((k) => {
      const t = tables[k];
      downloadPDF(`report-${k}-${range.from ?? 'all'}_${range.to ?? todayKey()}.pdf`, t.rows,
        t.columns.map((c) => ({ label: c.label, value: (row) => c.text(row) ?? '' })),
        { title: t.title, shop: db.settings.shop });
    });
    ui.toast(`Exported ${keys.length} ${keys.length === 1 ? 'report' : 'reports'}`);
  };

  const printReport = () => {
    const w = window.open('', '_blank', 'width=760,height=900');
    if (!w) {
      ui.toast('Allow pop-ups to print.', 'error');
      return;
    }
    const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const rows = (pairs) => pairs.map(([k, v]) => `<tr><td>${esc(k)}</td><td style="text-align:right">${esc(v)}</td></tr>`).join('');
    const block = (title, list, fmt = formatCurrency) => `<h2>${title}</h2><table>${list.length ? rows(list.map((x) => [x.label, fmt(x.value)])) : '<tr><td>Nothing in these dates.</td></tr>'}</table>`;
    const shop = db.settings.shop;
    w.document.write(`<html><head><title>Report ${esc(label)}</title><style>
      body{font-family:system-ui;padding:24px;font-size:13px;color:#12263f}
      table{width:100%;border-collapse:collapse;margin-bottom:8px}
      td{padding:5px 0;border-bottom:1px dashed #ccc}
      h2{margin:18px 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:#555}
      h1{font-size:18px;margin:0 0 2px}
    </style></head><body>
      <h1>${esc(shop.name)} - ${esc(shop.branch)}</h1>
      <div>Period: ${esc(label)}${range.from ? ` (${formatDate(range.from)} - ${formatDate(range.to)})` : ''}</div>
      <h2>Money</h2>
      <table>${rows([
        ['Collected by the shop', formatCurrency(r.collected)],
        ['Refunds', formatCurrency(r.refundTotal)],
        ['Expenses', formatCurrency(r.expensesTotal)],
        ['Net (collected - refunds - expenses)', formatCurrency(r.net)],
        ['Orders booked', r.orders.length],
        ['Billed', formatCurrency(r.billed)],
        ['Outstanding dues, orders and plans (now)', formatCurrency(r.dueTotal)],
      ])}</table>
      <h2>Money collected by riders</h2>
      <table>${r.riders.length ? rows(r.riders.map((x) => [x.name, `${formatCurrency(x.taken)} collected · ${formatCurrency(x.handed)} handed over · ${formatCurrency(x.heldNow)} in hand now`])) : '<tr><td>No riders.</td></tr>'}</table>
      <h2>Customer money (top 10)</h2>
      <table>${r.customerRows.length ? rows(r.customerRows.slice(0, 10).map((x) => [r.cName(x.id), `${x.orders} orders · ${x.plans} plans · total ${formatCurrency(x.total)} · paid ${formatCurrency(x.paid)} · due ${formatCurrency(x.due)}`])) : '<tr><td>Nothing in these dates.</td></tr>'}</table>
      ${block('Orders by status', r.statusRows.map((x) => ({ label: x.label, value: x.count })), String)}
      ${block('Calls by result', r.callRows.map((x) => ({ label: x.label, value: x.count })), String)}
      <h2>Subscriptions</h2>
      <table>${rows([
        ['Plans sold', r.plansSold.length],
        ['Plan money', formatCurrency(sum(r.plansSold, (x) => x.price))],
        ['Still due on these plans', formatCurrency(sum(r.plansSold, (x) => x.money.due))],
      ])}</table>
      <h2>Staff and attendance</h2>
      <table>${r.staffRows.length ? rows(r.staffRows.map((x) => [x.name, `${x.days} days worked · ${x.created} orders made · ${formatCurrency(x.salaryPaid)} salary paid`])) : '<tr><td>No staff.</td></tr>'}</table>
      ${block('Popular services by money', r.serviceRows)}
      ${block('Expenses by category', r.expenseRows)}
      <p style="margin-top:18px;color:#777">Printed ${formatDateTime(new Date())}</p>
      <script>window.print()</script></body></html>`);
    w.document.close();
  };

  // Where a figure card goes: the table behind it, only its rows.
  const rowsOf = (key, only) => `/reports/${section}/${key}?${rangeQuery(range)}${only ? `&only=${only}` : ''}`;
  const enlarge = (key) => () => navigate(`/reports/${section}/${key}?${rangeQuery(range)}`);
  const table = (k) => <HistoryTable key={`${k}-${label}`} {...tables[k]} query={query} onEnlarge={enlarge(k)} />;

  /* Summary cards: big is true on the card's own page (all rows, taller chart) */
  const cards = {
    'order-status': {
      title: 'Orders by status',
      count: r.allInRange.length,
      pdf: { rows: r.statusRows, columns: summary.statuses },
      body: (big) => <ReportTable rows={r.statusRows} columns={summary.statuses} query={big ? query : ''} empty="No orders in these dates." />,
    },
    'call-results': {
      title: 'Calls by result',
      count: r.calls.length,
      pdf: { rows: r.callRows, columns: summary.calls },
      body: (big) => <ReportTable rows={r.callRows} columns={summary.calls} query={big ? query : ''} empty="No calls logged in these dates." />,
    },
    collections: {
      title: 'Collections over time',
      count: formatCurrency(r.collected),
      body: (big) => <BarChart data={r.chartData} format={formatCurrency} height={big ? 440 : 230} labelEvery={big ? 1 : r.labelEvery} />,
    },
    'payment-methods': {
      title: 'Payment methods',
      count: formatCurrency(r.collected),
      pdf: { rows: r.methodRows, columns: summary.methods },
      body: (big) => (
        <>
          <ReportTable rows={r.methodRows} columns={summary.methods} query={big ? query : ''} empty="No payments in these dates." />
          <div className="totals" style={{ marginTop: 'auto' }}>
            <div><span>Collected</span><span>{formatCurrency(r.collected)}</span></div>
            <div><span>Refunds</span><span>{formatCurrency(r.refundTotal)}</span></div>
            <div><span>Expenses</span><span>{formatCurrency(r.expensesTotal)}</span></div>
            <div className="totals-grand"><span>Net</span><span>{formatCurrency(r.net)}</span></div>
          </div>
        </>
      ),
    },
    'expense-categories': {
      title: 'Expenses by category',
      icon: Receipt,
      count: formatCurrency(r.expensesTotal),
      pdf: { rows: r.expenseRows, columns: summary.expenses },
      body: (big) => <ReportTable rows={r.expenseRows} columns={summary.expenses} query={big ? query : ''} empty="No expenses in these dates." />,
    },
  };
  const titleOf = (c) => (c.icon ? <><c.icon size={17} className="inline-icon" /> {c.title}</> : c.title);
  const card = (k) => (
    <ReportPanel title={titleOf(cards[k])} count={cards[k].count} onEnlarge={enlarge(k)}>
      {cards[k].body(false)}
    </ReportPanel>
  );

  const backTitle = (to, hint, text) => (
    <span className="report-view-title">
      <button type="button" className="icon-btn icon-btn-sm" onClick={() => navigate(`${to}?${rangeQuery(range)}`)} title={hint} aria-label={hint}>
        <ArrowLeft size={17} />
      </button>
      {text}
    </span>
  );
  const printButton = <button type="button" className="btn btn-primary" onClick={printReport}><Printer size={16} /> Print report</button>;

  if (section && !report) return <Navigate to="/reports" replace />;

  /* One card on its own page: /reports/<section>/<card key or table key> */
  if (view) {
    const one = cards[view];
    const part = ONLY[view]?.[onlyKey];
    const hist = tables[view] && part ? { ...tables[view], title: part.label ? `${part.label} · ${tables[view].title}` : tables[view].title, rows: tables[view].rows.filter(part.test) } : tables[view];
    if (!one && !hist) return <Navigate to={`/reports/${section}`} replace />;
    const pdf = one ? one.pdf : hist;
    const exportOne = () => {
      downloadPDF(`report-${view}-${range.from ?? 'all'}_${range.to ?? todayKey()}.pdf`, matches(pdf.rows, pdf.columns, query),
        pdf.columns.map((c) => ({ label: c.label, value: (row) => c.text(row) ?? '' })),
        { title: one ? `${one.title} · ${label}` : hist.title, shop: db.settings.shop });
      ui.toast('Exported 1 report');
    };
    return (
      <div className="report-page">
        <PageHeader
          back={false}
          title={backTitle(`/reports/${section}`, `Back to ${report.label}`, one ? one.title : hist.title.split(' · ')[0])}
          subtitle={hist?.now ? 'Right now' : part?.label ? `${tables[view].title.split(' · ')[0]} · ${label}` : label}
          actions={pdf && <button type="button" className="btn" onClick={exportOne}><Download size={16} /> Export PDF</button>}
        />
        <div className="toolbar-row">
          {!hist?.now && <DateRangeFilter value={range} onChange={setRange} />}
          {pdf && <SearchInput value={query} onChange={setQuery} placeholder="Search this report…" />}
        </div>
        {one ? (
          <ReportPanel title={titleOf(one)} count={one.count}>{one.body(true)}</ReportPanel>
        ) : (
          <HistoryTable key={`${view}-${label}`} {...hist} query={query} />
        )}
      </div>
    );
  }
  /* The report menu: /reports */
  if (!section) {
    return (
      <div className="report-page">
        <PageHeader
          back="/"
          title="Reports"
          subtitle="Choose a report to open it."
          actions={
            <>
              <DateRangeFilter value={range} onChange={setRange} />
              {printButton}
            </>
          }
        />
        {REPORT_GROUPS.map((g) => (
          <section key={g.title}>
            <h2 className="report-group-title">{g.title}</h2>
            <div className="grid-4">
              {g.reports.map((x) => (
                <Link key={x.key} to={`/reports/${x.key}?${rangeQuery(range)}`} className={`report-card tone-${g.tone}`}>
                  <span className="report-card-icon"><x.icon size={22} /></span>
                  <span className="report-card-name">{x.label}</span>
                  <span className="report-card-text">{x.key === 'warehouse' ? `${label}: ${r.toWarehouse.length} orders to warehouse, ${r.toStore.length} back to store` : x.text}</span>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    );
  }

  /* One report: /reports/<section> */
  return (
    <div className="report-page">
      <PageHeader
        back={false}
        title={backTitle('/reports', 'Back to all reports', report.label)}
        subtitle={`${report.text} · ${label}`}
        actions={
          <>
            <DateRangeFilter value={range} onChange={setRange} />
            {section === 'summary' ? printButton : <button type="button" className="btn" onClick={exportReport}><Download size={16} /> Export PDF</button>}
          </>
        }
      />

      {section !== 'summary' && <SearchInput value={query} onChange={setQuery} placeholder="Search this report…" />}

      {section === 'summary' && (
        <>
          <div className="grid-4">
            <StatCard icon={Banknote} tone="green" to={rowsOf('received')} label={`Collected · ${label}`} value={formatCurrency(r.collected)} sub={`${r.received.length} payments${r.withRiders > 0 ? ` · ${formatCurrency(r.withRiders)} still with riders` : ''}`} hint="Money the shop received in these dates, any method. Paying from the wallet is not counted again, and cancelled orders and plans are left out. Cash a rider collected counts from the day it was handed over." />
            <StatCard icon={ShoppingBag} tone="blue" to={rowsOf('orders', 'live')} label="Orders booked" value={r.orders.length} sub={`${formatCurrency(r.billed)} billed${r.cancelled ? ` · ${r.cancelled} cancelled` : ''}`} hint="Orders created in these dates, cancelled ones left out." />
            <StatCard icon={TrendingUp} tone="purple" to={rowsOf('payment-methods')} label="Net" value={formatCurrency(r.net)} sub={`Expenses ${formatCurrency(r.expensesTotal)}${r.refundTotal ? ` · refunds ${formatCurrency(r.refundTotal)}` : ''}`} hint="Collected minus refunds and expenses dated in these dates." />
            <StatCard icon={Wallet} tone={r.dueTotal > 0 ? 'amber' : 'gray'} to={rowsOf('allDues')} label="Outstanding dues" value={formatCurrency(r.dueTotal)} sub={`${r.allDues.length} customers · orders and plans`} hint="What customers owe right now, whatever dates are chosen." />
          </div>
          {card('collections')}
        </>
      )}

      {section === 'orders' && (
        <>
          <div className="grid-4">
            <StatCard icon={ShoppingBag} tone="blue" to={rowsOf('orders', 'live')} label={`Orders · ${label}`} value={r.orders.length} sub={r.cancelled ? `${r.cancelled} cancelled, left out` : 'None cancelled'} hint="Orders created in these dates." />
            <StatCard icon={Receipt} tone="purple" to={rowsOf('orders', 'live')} label="Billed" value={formatCurrency(r.billed)} sub="Cancelled orders left out" />
            <StatCard icon={Banknote} tone="green" to={rowsOf('orders', 'paid')} label="Paid" value={formatCurrency(sum(r.orders, (o) => o.paid))} sub="On these orders, up to now" />
            <StatCard icon={Wallet} tone={sum(r.orders, balanceDue) > 0 ? 'amber' : 'gray'} to={rowsOf('orders', 'due')} label="Due" value={formatCurrency(sum(r.orders, balanceDue))} sub="On these orders, now" />
          </div>
          {card('order-status')}
          {table('orders')}
        </>
      )}

      {section === 'calls' && (
        <>
          <div className="grid-4">
            <StatCard icon={PhoneCall} tone="blue" to={rowsOf('calls')} label={`Calls · ${label}`} value={r.calls.length} sub={`${new Set(r.calls.map((x) => x.customerId)).size} customers called`} />
            <StatCard icon={ShoppingBag} tone="green" to={rowsOf('calls', 'ordered')} label="Led to an order" value={r.calls.filter((x) => ORDERED_OUTCOMES.has(x.outcome)).length} sub="Confirmed or booked" />
            <StatCard icon={PhoneCall} tone="amber" to={rowsOf('calls', 'missed')} label="Not reached" value={r.calls.filter((x) => ['no_answer', 'unreachable'].includes(x.outcome)).length} sub="No answer or switched off" />
            <StatCard icon={PhoneCall} tone="red" to={rowsOf('calls', 'complaint')} label="Complaints" value={r.calls.filter((x) => x.outcome === 'complaint').length} />
          </div>
          {card('call-results')}
          {table('calls')}
        </>
      )}

      {section === 'subscriptions' && (
        <>
          <div className="grid-4">
            <StatCard icon={Repeat} tone="blue" to={rowsOf('subscriptions', 'sold')} label={`Plans sold · ${label}`} value={r.plansSold.length} sub={r.planRows.length > r.plansSold.length ? `${r.planRows.length - r.plansSold.length} cancelled, left out` : 'None cancelled'} hint="Plans sold in these dates, renewals included." />
            <StatCard icon={Receipt} tone="purple" to={rowsOf('subscriptions', 'sold')} label="Plan money" value={formatCurrency(sum(r.plansSold, (s) => s.price))} sub={`${formatCurrency(sum(r.plansSold, (s) => s.money.paid))} paid so far`} />
            <StatCard icon={Wallet} tone={sum(r.plansSold, (s) => s.money.due) > 0 ? 'amber' : 'gray'} to={rowsOf('subscriptions', 'due')} label="Due" value={formatCurrency(sum(r.plansSold, (s) => s.money.due))} sub="On these plans, now" />
            <StatCard icon={Repeat} tone="green" to={rowsOf('activePlans')} label="Active plans now" value={r.activePlans} sub="Whatever dates are chosen" />
          </div>
          {table('subscriptions')}
        </>
      )}

      {section === 'movement' && (
        <>
          <div className="grid-4">
            {['to_warehouse', 'assigned_washing', 'to_washing', 'from_washing', 'delivered', 'self_picked'].map((key) => {
              const own = r.moves.filter((x) => x.step === key);
              const icon = { to_warehouse: Warehouse, assigned_washing: Bike, to_washing: WashingMachine, from_washing: Sparkles, delivered: Bike, self_picked: ShoppingBag }[key];
              return <StatCard key={key} icon={icon} tone={MOVE_STEP_META[key].tone} to={rowsOf('movement', key)} label={`${MOVE_STEP_META[key].label} · ${label}`} value={own.length} sub={`orders · ${sum(own, (x) => x.pieces)} pieces`} />;
            })}
          </div>
          {table('movementDays')}
          {table('movement')}
        </>
      )}

      {section === 'warehouse' && (
        <>
          <div className="grid-4">
            <StatCard icon={Warehouse} tone="blue" to={rowsOf('toWarehouse')} label={`Went to warehouse · ${label}`} value={r.toWarehouse.length} sub={`orders · ${sum(r.toWarehouse, (x) => x.pieces)} pieces`} />
            <StatCard icon={Store} tone="green" to={rowsOf('toStore')} label={`Brought to store · ${label}`} value={r.toStore.length} sub={`orders · ${sum(r.toStore, (x) => x.pieces)} pieces`} />
            <StatCard icon={Bike} tone="purple" to={rowsOf('openTrips', 'accepted')} label="With riders now" value={sum(r.openTrips.filter((t) => t.acceptedAt), (t) => t.items.length)} sub="Orders accepted, not dropped yet" />
            <StatCard icon={CalendarClock} tone="amber" to={rowsOf('openTrips', 'waiting')} label="Not accepted yet" value={sum(r.openTrips.filter((t) => !t.acceptedAt), (t) => t.items.length)} sub="Orders given to a rider, now" />
          </div>
          {table('toWarehouse')}
          {table('toWashing')}
          {table('fromWashing')}
          {table('toStore')}
          {table('tripRiders')}
        </>
      )}

      {section === 'staff' && (
        <>
          <div className="grid-4">
            <StatCard icon={UserCog} tone="blue" to={rowsOf('staff', 'active')} label="Active staff" value={r.staffRows.filter((x) => x.active).length} sub="Now" />
            <StatCard icon={CalendarCheck} tone="green" to={rowsOf('staff', 'worked')} label={`Days worked · ${label}`} value={sum(r.staffRows, (x) => x.days)} sub="All staff together, half days count 0.5" />
            <StatCard icon={ShoppingBag} tone="purple" to={rowsOf('staff', 'made')} label="Orders made" value={sum(r.staffRows, (x) => x.created)} sub="Cancelled orders left out" />
            <StatCard icon={Banknote} tone="red" to={rowsOf('staff', 'salary')} label="Salary paid" value={formatCurrency(sum(r.staffRows, (x) => x.salaryPaid))} sub="Salary expenses in these dates" hint="Salary recorded with the Pay button on the Staff page. Salary typed in on the Expenses page has no staff member and is not included." />
          </div>
          {table('staff')}
        </>
      )}

      {section === 'attendance' && (
        <>
          <div className="grid-4">
            <StatCard icon={CalendarCheck} tone="green" to={rowsOf('attendance', 'present')} label={`Present · ${label}`} value={r.attendance.filter((a) => a.status === 'present').length} sub="Staff days" />
            <StatCard icon={CalendarClock} tone="amber" to={rowsOf('attendance', 'half')} label="Half days" value={r.attendance.filter((a) => a.status === 'half').length} />
            <StatCard icon={CalendarClock} tone="blue" to={rowsOf('attendance', 'leave')} label="On leave" value={r.attendance.filter((a) => a.status === 'leave').length} />
            <StatCard icon={CalendarClock} tone="red" to={rowsOf('attendance', 'absent')} label="Absent" value={r.attendance.filter((a) => a.status === 'absent').length} />
          </div>
          {table('attendanceSummary')}
          {table('attendance')}
        </>
      )}

      {section === 'payments' && (
        <>
          <div className="grid-4">
            <StatCard icon={Banknote} tone="green" to={rowsOf('received')} label={`Collected · ${label}`} value={formatCurrency(r.collected)} sub={r.withRiders > 0 ? `${formatCurrency(r.withRiders)} still with riders` : 'All methods'} hint="Money the shop received in these dates. Cash a rider collected counts from the day it was handed over." />
            <StatCard icon={Receipt} tone="blue" to={rowsOf('payments', 'paid')} label="Payments recorded" value={formatCurrency(r.paymentsTotal)} sub={`${r.payments.filter((p) => p.counted).length} payments`} hint="Everything customers paid in these dates, including cash riders have not handed over. Money paid from a wallet is left out, because it was counted at the top-up, and so is money paid on cancelled orders and plans." />
            <StatCard icon={CalendarClock} tone={r.dues.length ? 'amber' : 'gray'} to={rowsOf('dues')} label="Due from these dates" value={formatCurrency(sum(r.dues, (x) => x.due))} sub={`${r.dues.length} orders and plans`} hint="Still owed now on orders and plans made in these dates." />
            <StatCard icon={Wallet} tone={r.dueTotal > 0 ? 'red' : 'gray'} to={rowsOf('allDues')} label="All dues now" value={formatCurrency(r.dueTotal)} sub={`${r.allDues.length} customers, whatever dates are chosen`} />
          </div>
          {card('payment-methods')}
          {table('dues')}
          {table('payments')}
        </>
      )}

      {section === 'riders' && (
        <>
          <div className="grid-3">
            <StatCard icon={Bike} tone="blue" to={rowsOf('riderRuns', 'pickups')} label={`Pickups done · ${label}`} value={r.runsDone('Pickup')} />
            <StatCard icon={Bike} tone="green" to={rowsOf('riderRuns', 'deliveries')} label={`Deliveries done · ${label}`} value={r.runsDone('Delivery')} />
            <StatCard icon={Bike} tone="amber" to={rowsOf('riderRuns', 'open')} label="Not done" value={r.runs.filter((x) => ['pending', 'missed'].includes(x.state.group)).length} sub="Pickups and deliveries booked in these dates" />
          </div>
          <div className="grid-4">
            <StatCard icon={HandCoins} tone="green" to={rowsOf('riders')} label={`Collected by riders · ${label}`} value={formatCurrency(r.riderTaken)} sub={`${r.riderPayments.length} payments`} hint="Money riders took from customers in these dates, any method." />
            <StatCard icon={Banknote} tone="blue" to={rowsOf('riders', 'handed')} label="Handed over" value={formatCurrency(r.riderHanded)} sub="Of the money collected in these dates" />
            <StatCard icon={Wallet} tone={r.riderTaken - r.riderHanded > 0 ? 'amber' : 'gray'} to={rowsOf('riders', 'held')} label="Not handed over" value={formatCurrency(r.riderTaken - r.riderHanded)} sub="Of the money collected in these dates" />
            <StatCard icon={HandCoins} tone={r.withRiders > 0 ? 'red' : 'gray'} to={rowsOf('heldCash')} label="Cash in hand now" value={formatCurrency(r.withRiders)} sub="All riders, whatever dates are chosen" />
          </div>
          {table('riderSummary')}
          {table('riderRuns')}
          {table('riders')}
        </>
      )}

      {section === 'customers' && (
        <>
          <div className="grid-4">
            <StatCard icon={Users} tone="blue" to={rowsOf('customers')} label="Customers with orders or plans" value={r.customerRows.length} sub={`${r.newCustomers} new customers in these dates`} />
            <StatCard icon={ShoppingBag} tone="green" to={rowsOf('customers', 'total')} label="Total money" value={formatCurrency(r.customerTotal)} sub="Orders and plans taken in these dates" />
            <StatCard icon={Banknote} tone="purple" to={rowsOf('customers', 'paid')} label="Paid" value={formatCurrency(r.customerPaid)} sub="On these orders and plans, up to now" />
            <StatCard icon={Wallet} tone={r.dueTotal > 0 ? 'amber' : 'gray'} to={rowsOf('allDues')} label="Customers owing" value={r.allDues.length} sub={`${formatCurrency(r.dueTotal)} now`} />
          </div>
          {table('customers')}
        </>
      )}

      {section === 'services' && (
        <>
          <div className="grid-4">
            <StatCard icon={Sparkles} tone="green" to={rowsOf('services')} label="Service money" value={formatCurrency(r.serviceTotal)} sub={`${r.services.length} services used`} hint="Order lines priced in these dates. Wash covered by a plan is left out: it was paid when the plan was sold." />
            <StatCard icon={TrendingUp} tone="blue" to={rowsOf('services')} label="Most popular" value={r.services[0]?.name ?? '—'} sub={r.services[0] ? `${formatCurrency(r.services[0].revenue)} · ${pct(r.services[0].revenue, r.serviceTotal)}` : 'No orders in these dates'} />
            <StatCard icon={Scale} tone="teal" to={rowsOf('services', 'kg')} label="Washed by weight" value={kg(sum(r.services, (s) => s.kg))} />
            <StatCard icon={ShoppingBag} tone="purple" to={rowsOf('services', 'pieces')} label="Pieces counted" value={formatNumber(sum(r.services, (s) => s.pieces))} />
          </div>
          {table('services')}
        </>
      )}

      {section === 'expenses' && (
        <>
          <div className="grid-4">
            <StatCard icon={Receipt} tone="red" to={rowsOf('expenses')} label="Expenses" value={formatCurrency(r.expensesTotal)} sub={`${r.expenses.length} entries`} />
            <StatCard icon={Banknote} tone="green" to={rowsOf('received')} label="Collected" value={formatCurrency(r.collected)} />
            <StatCard icon={TrendingUp} tone="purple" to={rowsOf('payment-methods')} label="Net" value={formatCurrency(r.net)} sub="After refunds and expenses" />
            <StatCard icon={Wallet} tone="gray" to={rowsOf('expenses', 'cash')} label="Cash expenses" value={formatCurrency(sum(r.expenses.filter((e) => e.method === 'cash'), (e) => e.amount))} sub={`Bank ${formatCurrency(sum(r.expenses.filter((e) => e.method !== 'cash'), (e) => e.amount))}`} />
          </div>
          {card('expense-categories')}
          {table('expenses')}
        </>
      )}
    </div>
  );
}
