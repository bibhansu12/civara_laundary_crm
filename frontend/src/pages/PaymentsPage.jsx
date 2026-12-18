import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { IndianRupee, Wallet, Download, Printer, Undo2, BellRing, Clock } from 'lucide-react';
import Card from '../components/common/Card';
import StatCard from '../components/common/StatCard';
import StatusBadge from '../components/common/StatusBadge';
import { PageHeader, Segmented, SearchInput, EmptyState, Avatar } from '../components/common/ui';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { useAuth } from '../hooks/useAuth';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABEL, ORDER_STATUS_META } from '../utils/constants';
import { addDays, dateKey, formatCurrency, formatDateTime, formatShortDate, startOfDay, todayKey } from '../utils/format';
import { balanceDue } from '../utils/pricing';
import { downloadCSV } from '../utils/csv';
import { printPaymentSlip } from '../utils/print';

export default function PaymentsPage() {
  const { db, deletePayment } = useStore();
  const ui = useUI();
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'transactions';
  const [range, setRange] = useState('today');
  const [method, setMethod] = useState('all');
  const [query, setQuery] = useState('');
  const customers = useMemo(() => Object.fromEntries(db.customers.map((c) => [c.id, c])), [db.customers]);
  const orders = useMemo(() => Object.fromEntries(db.orders.map((o) => [o.id, o])), [db.orders]);

  const from = range === 'today' ? startOfDay() : range === '7' ? startOfDay(addDays(new Date(), -6)) : range === '30' ? startOfDay(addDays(new Date(), -29)) : range === 'month' ? new Date(`${todayKey().slice(0, 7)}-01T00:00:00`) : null;
  const q = query.trim().toLowerCase();

  const txns = db.payments.filter((p) => {
    if (from && new Date(p.at) < from) return false;
    if (method !== 'all' && p.method !== method) return false;
    if (q) {
      const c = customers[p.customerId];
      const o = orders[p.orderId];
      if (!(c?.name.toLowerCase().includes(q) || c?.phone.includes(q) || o?.number.toLowerCase().includes(q))) return false;
    }
    return true;
  }).sort((a, b) => b.at.localeCompare(a.at));

  const total = txns.reduce((a, p) => a + p.amount, 0);
  const byMethod = PAYMENT_METHODS.map((m) => ({ ...m, value: txns.filter((p) => p.method === m.key).reduce((a, p) => a + p.amount, 0) }));

  const dueOrders = db.orders.filter((o) => balanceDue(o) > 0 && o.status !== 'scheduled' && (!q || customers[o.customerId]?.name.toLowerCase().includes(q) || o.number.toLowerCase().includes(q)))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const dueTotal = dueOrders.reduce((a, o) => a + balanceDue(o), 0);
  const ageDays = (o) => Math.floor((Date.now() - new Date(o.createdAt).getTime()) / 86400000);

  const wallets = db.customers.filter((c) => Number(c.wallet) > 0 && (!q || c.name.toLowerCase().includes(q))).sort((a, b) => b.wallet - a.wallet);

  const voidPayment = async (p) => {
    const ok = await ui.confirm({ title: `Void ${formatCurrency(p.amount)} payment?`, message: 'The order balance goes back up (and wallet money is returned). Use this for mistakes or refunds.', confirmLabel: 'Void payment' });
    if (!ok) return;
    deletePayment(p.id);
    ui.toast('Payment voided', 'warning');
  };

  const exportCsv = () => {
    if (tab === 'dues') {
      downloadCSV(`dues-${dateKey()}.csv`, dueOrders, [
        { label: 'Order', value: (o) => o.number },
        { label: 'Date', value: (o) => formatShortDate(o.createdAt) },
        { label: 'Customer', value: (o) => customers[o.customerId]?.name },
        { label: 'Phone', value: (o) => customers[o.customerId]?.phone },
        { label: 'Total', value: (o) => o.total },
        { label: 'Paid', value: (o) => o.paid },
        { label: 'Balance', value: (o) => balanceDue(o) },
        { label: 'Status', value: (o) => ORDER_STATUS_META[o.status].label },
      ]);
    } else {
      downloadCSV(`payments-${dateKey()}.csv`, txns, [
        { label: 'Date', value: (p) => formatDateTime(p.at) },
        { label: 'Customer', value: (p) => customers[p.customerId]?.name },
        { label: 'Order', value: (p) => orders[p.orderId]?.number ?? (p.kind === 'topup' ? 'Wallet top-up' : '') },
        { label: 'Method', value: (p) => PAYMENT_METHOD_LABEL[p.method] },
        { label: 'Amount', value: (p) => p.amount },
        { label: 'Note', value: (p) => p.note },
      ]);
    }
    ui.toast('Exported');
  };

  return (
    <>
      <PageHeader
        title="Payments & dues"
        subtitle="Money in, what's still owed, and prepaid wallets."
        actions={
          <>
            <button type="button" className="btn" onClick={exportCsv}><Download size={16} /> Export</button>
            <button type="button" className="btn" onClick={() => ui.openPayment({ mode: 'topup' })}><Wallet size={16} /> Wallet top-up</button>
            <button type="button" className="btn btn-primary" onClick={() => ui.openPayment({})}><IndianRupee size={16} /> Record payment</button>
          </>
        }
      />

      <div className="grid-4">
        <StatCard icon={IndianRupee} tone="green" label="Collected" value={formatCurrency(total)} sub={`${txns.length} payments in range`} />
        <StatCard icon={Clock} tone="red" label="Outstanding dues" value={formatCurrency(db.orders.reduce((a, o) => a + balanceDue(o), 0))} sub={`${db.orders.filter((o) => balanceDue(o) > 0).length} orders`} />
        <StatCard icon={Wallet} tone="blue" label="Wallet balances" value={formatCurrency(db.customers.reduce((a, c) => a + Number(c.wallet || 0), 0))} sub={`${db.customers.filter((c) => c.wallet > 0).length} customers`} />
        <StatCard icon={IndianRupee} tone="teal" label="Today" value={formatCurrency(db.payments.filter((p) => dateKey(p.at) === todayKey()).reduce((a, p) => a + p.amount, 0))} sub="All methods" />
      </div>

      <div className="toolbar-row">
        <Segmented label="Section" value={tab} onChange={(t) => setParams(t === 'transactions' ? {} : { tab: t })} options={[{ key: 'transactions', label: 'Transactions' }, { key: 'dues', label: `Dues (${db.orders.filter((o) => balanceDue(o) > 0 && o.status !== 'scheduled').length})` }, { key: 'wallets', label: 'Wallets' }]} />
        <SearchInput value={query} onChange={setQuery} placeholder="Customer, phone or order…" className="grow" />
      </div>

      {tab === 'transactions' && (
        <Card>
          <div className="toolbar-row">
            <select className="input input-sm auto" value={range} onChange={(e) => setRange(e.target.value)} aria-label="Range">
              <option value="today">Today</option>
              <option value="7">Last 7 days</option>
              <option value="month">This month</option>
              <option value="30">Last 30 days</option>
              <option value="all">All time</option>
            </select>
            <select className="input input-sm auto" value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Method">
              <option value="all">All methods</option>
              {PAYMENT_METHODS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
            <div className="method-totals">
              {byMethod.filter((m) => m.value > 0).map((m) => <span key={m.key}>{m.label} <strong>{formatCurrency(m.value)}</strong></span>)}
            </div>
          </div>
          {txns.length === 0 ? <EmptyState icon={IndianRupee} title="No payments in this range" /> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>When</th><th>Customer</th><th>For</th><th>Method</th><th className="num">Amount</th><th>By</th><th /></tr></thead>
                <tbody>
                  {txns.slice(0, 300).map((p) => {
                    const c = customers[p.customerId];
                    const o = orders[p.orderId];
                    return (
                      <tr key={p.id}>
                        <td>{formatDateTime(p.at)}</td>
                        <td><button type="button" className="link-strong" onClick={() => ui.openCustomer(p.customerId)}>{c?.name ?? '—'}</button></td>
                        <td>{o ? <button type="button" className="link-btn" onClick={() => ui.openOrder(o.id)}>{o.number}</button> : p.kind === 'topup' ? <StatusBadge tone="blue">Wallet top-up</StatusBadge> : '—'}{p.note && <div className="cell-sub">{p.note}</div>}</td>
                        <td>{PAYMENT_METHOD_LABEL[p.method]}</td>
                        <td className="num strong text-green">{formatCurrency(p.amount)}</td>
                        <td>{db.staff.find((s) => s.id === p.by)?.name ?? '—'}</td>
                        <td className="row-actions">
                          <button type="button" className="icon-btn icon-btn-sm" title="Print receipt" aria-label="Print receipt" onClick={() => printPaymentSlip(p, { customer: c, order: o, settings: db.settings }) || ui.toast('Allow pop-ups to print.', 'error')}><Printer size={14} /></button>
                          {can('settings') ? <button type="button" className="icon-btn icon-btn-sm" title="Void / refund" aria-label="Void payment" onClick={() => voidPayment(p)}><Undo2 size={14} /></button> : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'dues' && (
        <Card>
          <div className="summary-strip"><span>{dueOrders.length} orders</span><span className="text-red">Total due {formatCurrency(dueTotal)}</span></div>
          {dueOrders.length === 0 ? <EmptyState icon={IndianRupee} title="No dues" text="Every order is fully paid." /> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Order</th><th>Customer</th><th>Status</th><th className="num">Total</th><th className="num">Paid</th><th className="num">Balance</th><th className="num">Age</th><th /></tr></thead>
                <tbody>
                  {dueOrders.map((o) => {
                    const c = customers[o.customerId];
                    const age = ageDays(o);
                    return (
                      <tr key={o.id}>
                        <td><button type="button" className="link-strong" onClick={() => ui.openOrder(o.id)}>{o.number}</button><div className="cell-sub">{formatShortDate(o.createdAt)}</div></td>
                        <td><span className="strong">{c?.name}</span><div className="cell-sub">{c?.phone}</div></td>
                        <td><StatusBadge tone={ORDER_STATUS_META[o.status].tone}>{ORDER_STATUS_META[o.status].short}</StatusBadge></td>
                        <td className="num">{formatCurrency(o.total)}</td>
                        <td className="num">{formatCurrency(o.paid)}</td>
                        <td className="num strong text-red">{formatCurrency(balanceDue(o))}</td>
                        <td className={`num ${age > 7 ? 'text-red strong' : ''}`}>{age}d</td>
                        <td className="row-actions">
                          <button type="button" className="icon-btn icon-btn-sm" title="Send reminder" aria-label="Send reminder" onClick={() => ui.openComposer({ customerId: o.customerId, orderId: o.id, template: 'reminder' })}><BellRing size={14} /></button>
                          <button type="button" className="btn btn-sm btn-soft" onClick={() => ui.openPayment({ orderId: o.id })}>Collect</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'wallets' && (
        <Card>
          {wallets.length === 0 ? <EmptyState icon={Wallet} title="No wallet balances" text="Top up a customer's wallet for prepaid plans." /> : (
            <div className="panel-list">
              {wallets.map((c) => (
                <div key={c.id} className="panel-row">
                  <Avatar name={c.name} size="sm" />
                  <span className="row-main">
                    <button type="button" className="link-strong" onClick={() => ui.openCustomer(c.id)}>{c.name}</button>
                    <span className="row-sub">{c.phone} · {c.points} pts</span>
                  </span>
                  <strong>{formatCurrency(c.wallet)}</strong>
                  <button type="button" className="btn btn-sm" onClick={() => ui.openPayment({ customerId: c.id, mode: 'topup' })}>Top up</button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </>
  );
}
