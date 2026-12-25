import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Banknote, Wallet, Download, Printer, Undo2, Clock, Bike } from 'lucide-react';
import Card from '../components/common/Card';
import StatCard from '../components/common/StatCard';
import StatusBadge from '../components/common/StatusBadge';
import { PageHeader, Segmented, SearchInput, EmptyState, Avatar } from '../components/common/ui';
import DateRangeFilter, { initialRange } from '../components/common/DateRangeFilter';
import { undoesPlan, useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { useAuth } from '../hooks/useAuth';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { shownKg, PAYMENT_METHODS, PAYMENT_METHOD_LABEL, isHeldByRider, shopReceivedAt, describeOrderItems } from '../utils/constants';
import { dateKey, formatCurrency, formatDateTime, todayKey } from '../utils/format';
import { inRange, rangeFromParams, rangeLabel } from '../utils/dateRange';
import { balanceDue } from '../utils/pricing';
import { subscriptionDues, subscriptionMoney } from '../utils/subscriptions';
import { cancelledCheck, collectedMoney } from '../utils/money';
import { downloadPDF } from '../utils/pdf';
import { printPaymentSlip } from '../utils/print';

// What the Transactions list holds. Cards here and on other pages open it with ?show=<key>.
const SHOWS = [
  { key: 'all', label: 'All (paid and unpaid)' },
  { key: 'paid', label: 'Payments only' },
  { key: 'received', label: 'Received by the shop' },
  { key: 'plans', label: 'Monthly plan payments' },
  { key: 'due', label: 'Still to pay' },
  { key: 'due_open', label: 'Still to pay, not completed' }, // the dashboard's "Unpaid now" leaves completed orders out
];

export default function PaymentsPage() {
  const { db, orderCode, deletePayment, receiveRiderCash } = useStore();
  const ui = useUI();
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = ['rider-cash', 'wallets'].includes(params.get('tab')) ? params.get('tab') : 'transactions';
  const [range, setRange] = useState(() => (params.get('dates') === 'all' ? { ...initialRange(), preset: 'all', from: null, to: null } : rangeFromParams(params) ?? initialRange()));
  const [method, setMethod] = useState('all');
  // 'riders' comes only from the Riders page, with ?rider=<id> or 'all'.
  const [show, setShow] = useState(() => (params.get('show') === 'riders' || SHOWS.some((x) => x.key === params.get('show')) ? params.get('show') : 'all'));
  const [riderFilter] = useState(() => params.get('rider') ?? 'all');
  const [query, setQuery] = useState('');
  const [receiving, setReceiving] = useState(null);
  useAutoRefresh(); // riders record Cash on Delivery from their own phones
  const customers = useMemo(() => Object.fromEntries(db.customers.map((c) => [c.id, c])), [db.customers]);
  const orders = useMemo(() => Object.fromEntries(db.orders.map((o) => [o.id, o])), [db.orders]);
  const plans = useMemo(() => Object.fromEntries(db.subscriptions.map((s) => [s.id, s])), [db.subscriptions]);
  const serviceNames = useMemo(() => Object.fromEntries(db.services.map((s) => [s.id, s.name])), [db.services]);
  const q = query.trim().toLowerCase();

  // Orders and plans with nothing paid yet have no payment, so they get a row of their own to show the due.
  const paidOrders = new Set(db.payments.map((p) => p.orderId));
  const unpaid = [
    ...db.orders.filter((o) => balanceDue(o) > 0 && !paidOrders.has(o.id))
      .map((o) => ({ id: `due-${o.id}`, unpaid: true, at: o.createdAt, customerId: o.customerId, orderId: o.id, amount: 0 })),
    ...db.subscriptions.map((s) => ({ sub: s, money: subscriptionMoney(s, db.payments) })).filter(({ money }) => money.due > 0 && money.paid === 0)
      .map(({ sub }) => ({ id: `due-${sub.id}`, unpaid: true, at: sub.createdAt || sub.startDate, customerId: sub.customerId, kind: 'subscription', subscriptionId: sub.id, amount: 0 })),
  ];

  // Everything still owed, one row for each order and plan, so the Due column adds up to "Outstanding dues".
  const owed = !show.startsWith('due') ? [] : [
    ...db.orders.filter((o) => balanceDue(o) > 0 && (show === 'due' || o.status !== 'completed'))
      .map((o) => ({ id: `due-${o.id}`, unpaid: true, at: o.createdAt, customerId: o.customerId, orderId: o.id, amount: 0, paidSoFar: o.paid })),
    ...db.subscriptions.map((s) => ({ sub: s, money: subscriptionMoney(s, db.payments) })).filter(({ money }) => money.due > 0)
      .map(({ sub, money }) => ({ id: `due-${sub.id}`, unpaid: true, at: sub.createdAt || sub.startDate, customerId: sub.customerId, kind: 'subscription', subscriptionId: sub.id, amount: 0, paidSoFar: money.paid })),
  ];
  const riderIds = new Set(db.staff.filter((s) => (riderFilter === 'all' ? s.role === 'rider' && s.active : s.id === riderFilter)).map((s) => s.id));
  const isCancelled = cancelledCheck(db); // these payments are listed, but no total counts them
  const byShow = {
    all: () => [...db.payments, ...unpaid],
    paid: () => db.payments,
    received: () => collectedMoney(db),
    plans: () => db.payments.filter((p) => p.kind === 'subscription' && !isCancelled(p)),
    riders: () => db.payments.filter((p) => p.kind === 'order' && (riderIds.has(p.by) || riderIds.has(p.heldBy))),
    due: () => owed,
    due_open: () => owed,
  };

  const pick = (list, dayOf = (p) => p.at) => list.filter((p) => {
    if (!inRange(dateKey(dayOf(p)), range)) return false;
    if (method !== 'all' && p.method !== method) return false;
    if (q) {
      const c = customers[p.customerId];
      const o = orders[p.orderId];
      if (!(c?.name.toLowerCase().includes(q) || c?.phone.includes(q) || orderCode(o).toLowerCase() === q || o?.number.toLowerCase().includes(q))) return false;
    }
    return true;
  });
  const txns = pick(byShow[show](), show === 'received' ? shopReceivedAt : undefined).sort((a, b) => b.at.localeCompare(a.at));

  const collected = pick(collectedMoney(db), shopReceivedAt);
  const total = collected.reduce((a, p) => a + p.amount, 0);
  const paymentCount = collected.length;
  // What the payment was for and what is still owed on it now.
  const paidFor = (p) => {
    const o = orders[p.orderId];
    if (o) return describeOrderItems(o, serviceNames) || (o.status === 'scheduled' ? 'Not counted yet' : '');
    if (p.kind === 'subscription') return plans[p.subscriptionId]?.planName ?? 'Monthly plan';
    return '';
  };
  const paidKg = (p) => {
    const o = orders[p.orderId];
    if (o) return shownKg(o) || null;
    const sub = plans[p.subscriptionId];
    return p.kind === 'subscription' && sub?.kgLimit ? sub.kgLimit : null;
  };
  const slipDetails = (p) => {
    const sub = p.kind === 'subscription' ? plans[p.subscriptionId] : null;
    const money = sub ? subscriptionMoney(sub, db.payments) : null;
    return {
      serviceType: paidFor(p),
      kg: paidKg(p),
      plan: sub ? { name: sub.planName, total: sub.price, paid: money.paid, due: money.due } : null,
      by: staffName(p.by),
      cash: p.heldBy ? (p.handover ? `Received from ${staffName(p.heldBy)} by ${staffName(p.handover.by)}` : `Still with ${staffName(p.heldBy)}`) : null,
    };
  };
  const dueNow = (p) => {
    const o = orders[p.orderId];
    if (o) return o.status === 'cancelled' ? null : balanceDue(o);
    const sub = plans[p.subscriptionId];
    return p.kind === 'subscription' && sub && sub.status !== 'cancelled' ? subscriptionMoney(sub, db.payments).due : null;
  };
  const byMethod = PAYMENT_METHODS.map((m) => ({ ...m, value: txns.filter((p) => p.method === m.key && !isCancelled(p)).reduce((a, p) => a + p.amount, 0) }));

  const planDueTotal = subscriptionDues(db.subscriptions, db.payments);
  const wallets = db.customers.filter((c) => Number(c.wallet) > 0 && (!q || c.name.toLowerCase().includes(q))).sort((a, b) => b.wallet - a.wallet);

  const staffName = (id) => db.staff.find((s) => s.id === id)?.name ?? '—';
  const heldPayments = db.payments.filter(isHeldByRider);
  // The Riders page opens this tab for one rider with ?tab=rider-cash&rider=<id>.
  const cashRider = tab === 'rider-cash' && params.get('rider') && params.get('rider') !== 'all' ? params.get('rider') : null;
  const riderCash = [...new Set(heldPayments.map((p) => p.heldBy))].filter((id) => !cashRider || id === cashRider).map((id) => {
    const list = heldPayments.filter((p) => p.heldBy === id);
    return { id, name: staffName(id), list, amount: list.reduce((a, p) => a + p.amount, 0) };
  }).filter((r) => !q || r.name.toLowerCase().includes(q)).sort((a, b) => b.amount - a.amount);

  const receiveCash = async (r) => {
    const ok = await ui.confirm({ title: `Received ${formatCurrency(r.amount)} from ${r.name}?`, message: 'Count the cash first. These payments are then marked as received by the shop.', confirmLabel: 'Cash received', tone: 'primary' });
    if (!ok) return;
    setReceiving(r.id);
    try {
      await receiveRiderCash(r.id, r.list.map((p) => p.id));
      ui.toast(`${formatCurrency(r.amount)} received from ${r.name}`);
    } catch (err) {
      ui.toast(err.message, 'error');
    } finally {
      setReceiving(null);
    }
  };

  const voidPayment = async (p) => {
    const isPlan = undoesPlan(p, db.payments);
    if (isPlan && db.orders.some((o) => o.subscriptionId === p.subscriptionId && o.status !== 'cancelled')) {
      ui.toast('This plan is already used on orders. Take the plan off those orders first.', 'warning');
      return;
    }
    const ok = await ui.confirm({ title: `Void ${formatCurrency(p.amount)} payment?`, message: isPlan ? 'The monthly plan is cancelled (and wallet money is returned). Use this for mistakes or refunds.' : p.kind === 'subscription' ? 'The balance due on the plan goes back up (and wallet money is returned).' : 'The order balance goes back up (and wallet money is returned). Use this for mistakes or refunds.', confirmLabel: 'Void payment' });
    if (!ok) return;
    deletePayment(p.id);
    ui.toast('Payment voided', 'warning');
  };

  const allDates = { ...initialRange(), preset: 'all', from: null, to: null };
  // A card on top shows its rows in the list below.
  const showCard = (key, dates = range) => () => {
    setParams({}, { replace: true });
    setShow(key);
    setRange(dates);
    setQuery('');
    if (key === 'due') setMethod('all');
  };

  const exportCsv = () => {
    downloadPDF(`payments-${dateKey()}.pdf`, txns, [
      { label: 'Date', value: (p) => formatDateTime(p.at) },
      { label: 'Customer', value: (p) => customers[p.customerId]?.name },
      { label: 'Phone', value: (p) => customers[p.customerId]?.phone },
      { label: 'Order', value: (p) => (orderCode(orders[p.orderId]) || null) ?? (p.kind === 'topup' ? 'Wallet top-up' : p.kind === 'subscription' ? 'Monthly plan' : '') },
      { label: 'Service type', value: paidFor },
      { label: 'Kg', value: (p) => paidKg(p) ?? '' },
      { label: 'Method', value: (p) => (p.unpaid ? (p.paidSoFar > 0 ? 'Partially paid' : 'Not paid') : PAYMENT_METHOD_LABEL[p.method]) },
      { label: 'Amount', value: (p) => p.paidSoFar || p.amount },
      { label: 'Due', value: (p) => (isCancelled(p) ? 'Cancelled' : dueNow(p) ?? '') },
      { label: 'By', value: (p) => (p.unpaid ? '' : staffName(p.by)) + (p.heldBy ? (p.handover ? ' · received from rider' : ' · cash with rider') : '') },
      { label: 'Note', value: (p) => p.note },
    ], { title: `Payments · ${rangeLabel(range)}`, shop: db.settings.shop });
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
            <button type="button" className="btn btn-primary" onClick={() => ui.openPayment({})}><Banknote size={16} /> Record payment</button>
          </>
        }
      />

      <div className="grid-4">
        <StatCard icon={Banknote} tone="green" onClick={showCard('received')} label={`Collected · ${rangeLabel(range)}`} value={formatCurrency(total)} sub={`${paymentCount} payments${heldPayments.length ? ` · ${formatCurrency(heldPayments.reduce((a, p) => a + p.amount, 0))} still with riders` : ''}`} />
        <StatCard icon={Clock} tone="red" onClick={showCard('due', allDates)} label="Outstanding dues" value={formatCurrency(db.orders.reduce((a, o) => a + balanceDue(o), 0) + planDueTotal)} sub={`${db.orders.filter((o) => balanceDue(o) > 0).length} orders${planDueTotal > 0 ? ` · ${formatCurrency(planDueTotal)} on plans` : ''}`} />
        <StatCard icon={Wallet} tone="blue" onClick={() => { setParams({ tab: 'wallets' }, { replace: true }); setQuery(''); }} label="Wallet balances" value={formatCurrency(db.customers.reduce((a, c) => a + Number(c.wallet || 0), 0))} sub={`${db.customers.filter((c) => c.wallet > 0).length} customers`} />
        <StatCard icon={Banknote} tone="teal" onClick={() => { showCard('received', initialRange())(); setMethod('all'); }} label="Collected today" value={formatCurrency(collectedMoney(db).filter((p) => dateKey(shopReceivedAt(p)) === todayKey()).reduce((a, p) => a + p.amount, 0))} sub="All methods" />
      </div>

      <div id="card-list" />
      <div className="toolbar-row">
        <Segmented label="Section" value={tab} onChange={(t) => setParams(t === 'transactions' ? {} : { tab: t }, { replace: true })} options={[{ key: 'transactions', label: 'Transactions' }, { key: 'rider-cash', label: `Rider cash (${new Set(heldPayments.map((p) => p.heldBy)).size})` }, { key: 'wallets', label: 'Wallets' }]} />
        <SearchInput value={query} onChange={setQuery} placeholder="Customer, phone or order…" className="grow" />
      </div>

      {tab === 'transactions' && (
        <Card>
          <div className="toolbar-row">
            <DateRangeFilter value={range} onChange={setRange} />
            <select className="input input-sm auto" value={show} onChange={(e) => setShow(e.target.value)} aria-label="Show">
              {SHOWS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
              {show === 'riders' && <option value="riders">Taken by {riderFilter === 'all' ? 'riders' : staffName(riderFilter)}</option>}
            </select>
            <select className="input input-sm auto" value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Method">
              <option value="all">All methods</option>
              {PAYMENT_METHODS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
            <div className="method-totals">
              {show.startsWith('due') && <span>To pay <strong className="text-red">{formatCurrency(txns.reduce((a, p) => a + (dueNow(p) ?? 0), 0))}</strong></span>}
              {byMethod.filter((m) => m.value > 0).map((m) => <span key={m.key}>{m.label} <strong>{formatCurrency(m.value)}</strong></span>)}
            </div>
          </div>
          {txns.length === 0 ? <EmptyState icon={Banknote} title={`No payments · ${rangeLabel(range)}`} /> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>When</th><th>Customer</th><th>For</th><th>Service type</th><th className="num">Kg</th><th>Method</th><th className="num">Amount</th><th className="num">Due</th><th>By</th><th /></tr></thead>
                <tbody>
                  {txns.slice(0, 300).map((p) => {
                    const c = customers[p.customerId];
                    const o = orders[p.orderId];
                    return (
                      <tr key={p.id}>
                        <td>{formatDateTime(p.at)}</td>
                        <td><button type="button" className="link-strong" onClick={() => ui.openCustomer(p.customerId)}>{c?.name ?? '—'}</button></td>
                        <td>{o ? <button type="button" className="link-btn" onClick={() => ui.openOrder(o.id)}>{orderCode(o)}</button> : p.kind === 'topup' ? <StatusBadge tone="blue">Wallet top-up</StatusBadge> : p.kind === 'subscription' ? <StatusBadge tone="teal">Monthly plan</StatusBadge> : '—'}{p.note && <div className="cell-sub">{p.note}</div>}</td>
                        <td className="order-type">{paidFor(p) ? paidFor(p).split(' · ').map((t, i) => <span key={i} className="order-type-line">{t}</span>) : <span className="muted-text">—</span>}</td>
                        <td className="num">{paidKg(p) != null ? `${paidKg(p)} kg` : <span className="muted-text">—</span>}</td>
                        <td>{p.unpaid ? <StatusBadge tone={p.paidSoFar > 0 ? 'amber' : 'red'}>{p.paidSoFar > 0 ? 'Partially paid' : 'Not paid'}</StatusBadge> : PAYMENT_METHOD_LABEL[p.method]}</td>
                        <td className="num">{p.unpaid && !(p.paidSoFar > 0) ? <span className="muted-text">—</span> : <span className="strong text-green">{formatCurrency(p.paidSoFar || p.amount)}</span>}</td>
                        <td className="num">{isCancelled(p) ? <StatusBadge tone="red">Cancelled</StatusBadge> : dueNow(p) == null ? <span className="muted-text">—</span> : dueNow(p) > 0 ? <span className="strong text-red">{formatCurrency(dueNow(p))}</span> : <span className="muted-text">Paid</span>}</td>
                        <td>{p.unpaid ? <span className="muted-text">—</span> : staffName(p.by)}{p.heldBy && <div className={`cell-sub ${p.handover ? '' : 'text-red'}`}>{p.handover ? `Received by ${staffName(p.handover.by)}` : 'Cash with rider'}</div>}</td>
                        <td className="row-actions">
                          {dueNow(p) > 0 && <button type="button" className="btn btn-sm btn-soft" onClick={() => ui.openPayment(o ? { orderId: o.id } : { mode: 'plan', subscriptionId: p.subscriptionId, customerId: p.customerId })}>Collect</button>}
                          {!p.unpaid && <button type="button" className="icon-btn icon-btn-sm" title="Print receipt" aria-label="Print receipt" onClick={() => printPaymentSlip(p, { customer: c, order: o, code: orderCode(o), settings: db.settings, details: slipDetails(p) }) || ui.toast('Allow pop-ups to print.', 'error')}><Printer size={14} /></button>}
                          {!p.unpaid && can('settings') ? <button type="button" className="icon-btn icon-btn-sm" title="Void / refund" aria-label="Void payment" onClick={() => voidPayment(p)}><Undo2 size={14} /></button> : null}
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

      {tab === 'rider-cash' && (
        <Card>
          {cashRider && <div className="card-filter"><span>Showing <strong>{staffName(cashRider)}</strong></span><button type="button" className="link-btn" onClick={() => setParams({ tab: 'rider-cash' }, { replace: true })}>Show all riders</button></div>}
          <div className="summary-strip"><span>Cash with riders</span><span className="strong">{formatCurrency(riderCash.reduce((a, r) => a + r.amount, 0))}</span></div>
          {riderCash.length === 0 ? <EmptyState icon={Bike} title="No cash with riders" text="Cash on Delivery appears here until the shop receives it." /> : (
            <div className="panel-list">
              {riderCash.map((r) => (
                <div key={r.id} className="panel-row">
                  <Avatar name={r.name} size="sm" />
                  <span className="row-main">
                    <span className="strong">{r.name}</span>
                    <span className="row-sub">{r.list.map((p) => `${orderCode(orders[p.orderId]) || 'Order'} ${formatCurrency(p.amount)}`).join(' · ')}</span>
                  </span>
                  <strong>{formatCurrency(r.amount)}</strong>
                  <button type="button" className="btn btn-sm btn-primary" disabled={receiving === r.id} onClick={() => receiveCash(r)}>Received from rider</button>
                </div>
              ))}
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
                    <span className="row-sub">{c.phone ? `${c.phone} · ` : ''}{c.points} pts</span>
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
