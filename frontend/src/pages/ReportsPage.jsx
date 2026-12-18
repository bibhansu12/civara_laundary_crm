import { useMemo, useState } from 'react';
import {
  IndianRupee, ShoppingBag, TrendingUp, Wallet, Download, Printer, Receipt, Users,
} from 'lucide-react';
import Card from '../components/common/Card';
import StatCard from '../components/common/StatCard';
import { BarChart, HBarList } from '../components/common/Charts';
import { PageHeader, Segmented, EmptyState, Avatar } from '../components/common/ui';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { ORDER_STATUSES, ORDER_STATUS_META, PAYMENT_METHODS } from '../utils/constants';
import {
  addDays, dateKey, formatCurrency, formatDate, formatNumber, formatShortDate, startOfDay, todayKey,
} from '../utils/format';
import { balanceDue, lineTotal } from '../utils/pricing';
import { downloadCSV } from '../utils/csv';

const RANGES = [
  { key: '7', label: '7 days' },
  { key: '30', label: '30 days' },
  { key: '90', label: '90 days' },
  { key: 'month', label: 'This month' },
];

function rangeStart(range, now) {
  if (range === 'month') return new Date(now.getFullYear(), now.getMonth(), 1);
  return startOfDay(addDays(now, -(Number(range) - 1)));
}

const pct = (part, whole) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '0%');

export default function ReportsPage() {
  const { db } = useStore();
  const ui = useUI();
  const [range, setRange] = useState('30');

  const report = useMemo(() => {
    const now = new Date();
    const from = rangeStart(range, now);
    const fromK = dateKey(from);
    const toK = todayKey();
    const inPeriod = (value) => {
      const k = dateKey(value);
      return k >= fromK && k <= toK;
    };

    const orders = db.orders.filter((o) => o.status !== 'cancelled' && inPeriod(o.createdAt));
    const payments = db.payments.filter((p) => p.kind !== 'refund' && inPeriod(p.at));
    const expenses = db.expenses.filter((e) => e.date >= fromK && e.date <= toK);

    const collected = payments.reduce((a, p) => a + Number(p.amount || 0), 0);
    const billed = orders.reduce((a, o) => a + Number(o.total || 0), 0);
    const pieces = orders.reduce((a, o) => a + Number(o.totals?.pieces || 0), 0);
    const expensesTotal = expenses.reduce((a, e) => a + Number(e.amount || 0), 0);
    const avgOrder = orders.length ? Math.round(billed / orders.length) : 0;
    const outstanding = db.orders.reduce((a, o) => a + balanceDue(o), 0);

    // Payment method split
    const methodRows = PAYMENT_METHODS.map((m) => {
      const list = payments.filter((p) => p.method === m.key);
      return { label: m.label, value: list.reduce((a, p) => a + p.amount, 0), count: list.length };
    }).filter((m) => m.value > 0)
      .sort((a, b) => b.value - a.value)
      .map((m) => ({ label: m.label, value: m.value, sub: `${pct(m.value, collected)} of total` }));

    // Orders by status
    const statusRows = ORDER_STATUSES.map((s) => ({
      label: s.short,
      value: orders.filter((o) => o.status === s.key).length,
    })).filter((s) => s.value > 0)
      .map((s) => ({ ...s, sub: `${pct(s.value, orders.length)} of orders` }));

    // Revenue by service
    const serviceMap = {};
    orders.forEach((o) => {
      (o.items ?? []).forEach((line) => {
        const svc = db.services.find((s) => s.id === line.serviceId);
        const name = svc?.name ?? 'Other';
        const row = (serviceMap[name] ??= { revenue: 0, count: 0 });
        row.revenue += lineTotal(line, svc, db.addons);
        row.count += 1;
      });
    });
    const serviceRows = Object.entries(serviceMap)
      .map(([label, v]) => ({ label, value: v.revenue, sub: `${v.count} ${v.count === 1 ? 'line' : 'lines'}` }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);

    // Top customers
    const custMap = {};
    orders.forEach((o) => {
      const row = (custMap[o.customerId] ??= { orders: 0, spent: 0, dues: 0 });
      row.orders += 1;
      row.spent += Number(o.total || 0);
      row.dues += balanceDue(o);
    });
    const topCustomers = Object.entries(custMap)
      .map(([id, v]) => ({ id, customer: db.customers.find((c) => c.id === id), ...v }))
      .filter((r) => r.customer)
      .sort((a, b) => b.spent - a.spent)
      .slice(0, 6);

    // Expenses by category
    const catMap = {};
    expenses.forEach((e) => {
      const key = e.category || 'Miscellaneous';
      catMap[key] = (catMap[key] ?? 0) + Number(e.amount || 0);
    });
    const expenseRows = Object.entries(catMap)
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value);

    // Collections over time (daily, or weekly for long ranges)
    const end = startOfDay(now);
    const totalDays = Math.round((end - startOfDay(from)) / 86400000) + 1;
    const weekly = totalDays > 45;
    const step = weekly ? 7 : 1;
    const chartData = [];
    for (let i = 0; i < totalDays; i += step) {
      const bStart = addDays(startOfDay(from), i);
      const rawEnd = addDays(bStart, step - 1);
      const bEnd = rawEnd > end ? end : rawEnd;
      const kStart = dateKey(bStart);
      const kEnd = dateKey(bEnd);
      const value = db.payments
        .filter((p) => p.kind !== 'refund')
        .filter((p) => { const k = dateKey(p.at); return k >= kStart && k <= kEnd; })
        .reduce((a, p) => a + Number(p.amount || 0), 0);
      chartData.push({
        label: totalDays <= 7
          ? bStart.toLocaleDateString('en-IN', { weekday: 'short' })
          : weekly ? formatShortDate(bStart) : String(bStart.getDate()),
        value,
        sub: step === 1 ? formatShortDate(bStart) : `${formatShortDate(bStart)} - ${formatShortDate(bEnd)}`,
      });
    }
    const labelEvery = chartData.length <= 8 ? 1 : chartData.length <= 14 ? 2 : 5;

    return {
      from, fromK, toK, orders, payments, expenses, collected, billed, pieces, expensesTotal, net: collected - expensesTotal,
      avgOrder, outstanding, methodRows, statusRows, serviceRows, topCustomers, expenseRows, chartData, labelEvery,
    };
  }, [db, range]);

  const periodLabel = `${formatDate(report.from)} - ${formatDate(new Date())}`;

  const exportCsv = () => {
    downloadCSV(`report-${report.fromK}_to-${report.toK}.csv`, report.orders, [
      { label: 'Order', value: (o) => o.number },
      { label: 'Created', value: (o) => formatDate(o.createdAt) },
      { label: 'Customer', value: (o) => db.customers.find((c) => c.id === o.customerId)?.name ?? '' },
      { label: 'Phone', value: (o) => db.customers.find((c) => c.id === o.customerId)?.phone ?? '' },
      { label: 'Status', value: (o) => ORDER_STATUS_META[o.status]?.label ?? o.status },
      { label: 'Pieces', value: (o) => o.totals?.pieces ?? 0 },
      { label: 'Total', value: (o) => o.total },
      { label: 'Paid', value: (o) => o.paid },
      { label: 'Balance', value: (o) => balanceDue(o) },
    ]);
    ui.toast(`Exported ${report.orders.length} orders`);
  };

  const printReport = () => {
    const w = window.open('', '_blank', 'width=720,height=900');
    if (!w) {
      ui.toast('Allow pop-ups to print.', 'error');
      return;
    }
    const rows = (pairs) => pairs.map(([k, v]) => `<tr><td>${k}</td><td style="text-align:right">${v}</td></tr>`).join('');
    const shop = db.settings.shop;
    w.document.write(`<html><head><title>Report ${report.fromK} to ${report.toK}</title><style>
      body{font-family:system-ui;padding:24px;font-size:13px;color:#12263f}
      table{width:100%;border-collapse:collapse;margin-bottom:8px}
      td{padding:5px 0;border-bottom:1px dashed #ccc}
      h2{margin:18px 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:#555}
      h1{font-size:18px;margin:0 0 2px}
    </style></head><body>
      <h1>${shop.name} - ${shop.branch}</h1>
      <div>Period: ${periodLabel}</div>
      <h2>Summary</h2>
      <table>${rows([
        ['Orders booked', report.orders.length],
        ['Billed', formatCurrency(report.billed)],
        ['Collected', formatCurrency(report.collected)],
        ['Expenses', formatCurrency(report.expensesTotal)],
        ['Net (collected - expenses)', formatCurrency(report.net)],
        ['Average order value', formatCurrency(report.avgOrder)],
        ['Outstanding dues (all open orders)', formatCurrency(report.outstanding)],
      ])}</table>
      <h2>Collections by method</h2>
      <table>${report.methodRows.length ? rows(report.methodRows.map((m) => [m.label, formatCurrency(m.value)])) : '<tr><td>No payments in this period.</td></tr>'}</table>
      <h2>Orders by status</h2>
      <table>${report.statusRows.length ? rows(report.statusRows.map((s) => [s.label, s.value])) : '<tr><td>No orders in this period.</td></tr>'}</table>
      <h2>Top services</h2>
      <table>${report.serviceRows.length ? rows(report.serviceRows.map((s) => [s.label, formatCurrency(s.value)])) : '<tr><td>No data.</td></tr>'}</table>
      <h2>Top customers</h2>
      <table>${report.topCustomers.length ? rows(report.topCustomers.map((c) => [c.customer.name, `${c.orders} orders - ${formatCurrency(c.spent)}`])) : '<tr><td>No data.</td></tr>'}</table>
      <h2>Expenses by category</h2>
      <table>${report.expenseRows.length ? rows(report.expenseRows.map((e) => [e.label, formatCurrency(e.value)])) : '<tr><td>No expenses in this period.</td></tr>'}</table>
      <p style="margin-top:18px;color:#777">Printed ${formatDate(new Date())}</p>
      <script>window.print()</script></body></html>`);
    w.document.close();
  };

  return (
    <>
      <PageHeader
        title="Reports"
        subtitle="Revenue, orders and customer insights for your shop."
        actions={
          <>
            <button type="button" className="btn" onClick={exportCsv}><Download size={16} /> Export orders</button>
            <button type="button" className="btn btn-primary" onClick={printReport}><Printer size={16} /> Print report</button>
          </>
        }
      />

      <div className="toolbar-row">
        <Segmented options={RANGES} value={range} onChange={setRange} label="Report period" />
        <span className="muted-text">{periodLabel}</span>
      </div>

      <div className="grid-4">
        <StatCard
          icon={IndianRupee}
          tone="green"
          label="Collected"
          value={formatCurrency(report.collected)}
          sub={`${report.payments.length} payments in period`}
          hint="All payments received in this period across every method."
        />
        <StatCard
          icon={ShoppingBag}
          tone="blue"
          label="Orders booked"
          value={report.orders.length}
          sub={`${formatNumber(report.pieces)} pieces - ${formatCurrency(report.billed)} billed`}
          hint="Orders created in this period, excluding cancelled orders."
        />
        <StatCard
          icon={TrendingUp}
          tone="purple"
          label="Average order value"
          value={formatCurrency(report.avgOrder)}
          sub="Billed value per order"
          hint="Total billed in the period divided by the number of orders booked."
        />
        <StatCard
          icon={Wallet}
          tone={report.outstanding > 0 ? 'amber' : 'gray'}
          label="Outstanding dues"
          value={formatCurrency(report.outstanding)}
          sub="Across all open orders"
          hint="Unpaid balance on all live orders, not just this period."
        />
      </div>

      <div className="grid-2-1">
        <Card className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Collections over time</h2>
            <span className="panel-count">{formatCurrency(report.collected)}</span>
          </div>
          <BarChart data={report.chartData} format={formatCurrency} height={230} labelEvery={report.labelEvery} />
        </Card>
        <Card className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Payment methods</h2>
          </div>
          <HBarList data={report.methodRows} format={formatCurrency} empty="No payments in this period." />
          <div className="totals" style={{ marginTop: 'auto' }}>
            <div><span>Collected</span><span>{formatCurrency(report.collected)}</span></div>
            <div><span>Expenses</span><span>{formatCurrency(report.expensesTotal)}</span></div>
            <div className="totals-grand"><span>Net</span><span>{formatCurrency(report.net)}</span></div>
          </div>
        </Card>
      </div>

      <div className="grid-2">
        <Card className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Orders by status</h2>
            <span className="panel-count">{report.orders.length}</span>
          </div>
          <HBarList data={report.statusRows} format={(v) => formatNumber(v)} empty="No orders booked in this period." />
        </Card>
        <Card className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Popular services</h2>
            <span className="panel-count">By revenue</span>
          </div>
          <HBarList data={report.serviceRows} format={formatCurrency} empty="No service revenue in this period." />
        </Card>
      </div>

      <div className="grid-2">
        <Card className="panel">
          <div className="panel-head">
            <h2 className="panel-title"><Users size={17} className="inline-icon" /> Top customers</h2>
          </div>
          {report.topCustomers.length === 0 ? (
            <EmptyState icon={Users} title="No customers yet" text="Customers with orders in this period will appear here." compact />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th>Customer</th><th className="num">Orders</th><th className="num">Spent</th><th className="num">Dues</th></tr>
                </thead>
                <tbody>
                  {report.topCustomers.map((row) => (
                    <tr key={row.id} className="table-click" onClick={() => ui.openCustomer(row.id)}>
                      <td>
                        <div className="cell-person">
                          <Avatar name={row.customer.name} size="sm" />
                          <div>
                            <div className="strong">{row.customer.name}</div>
                            <div className="cell-sub">{row.customer.phone}</div>
                          </div>
                        </div>
                      </td>
                      <td className="num">{row.orders}</td>
                      <td className="num strong">{formatCurrency(row.spent)}</td>
                      <td className={`num ${row.dues > 0 ? 'text-red strong' : ''}`}>{formatCurrency(row.dues)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="panel">
          <div className="panel-head">
            <h2 className="panel-title"><Receipt size={17} className="inline-icon" /> Expenses by category</h2>
            <span className="panel-count">{formatCurrency(report.expensesTotal)}</span>
          </div>
          <HBarList data={report.expenseRows} format={formatCurrency} empty="No expenses recorded in this period." />
        </Card>
      </div>
    </>
  );
}
