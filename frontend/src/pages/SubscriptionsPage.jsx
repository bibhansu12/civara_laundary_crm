import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Ban, Banknote, CalendarClock, Pencil, Plus, RefreshCw, Repeat, Users } from 'lucide-react';
import Card from '../components/common/Card';
import StatCard from '../components/common/StatCard';
import StatusBadge from '../components/common/StatusBadge';
import { Avatar, ChipTabs, EmptyState, PageHeader, SearchInput } from '../components/common/ui';
import PlanUsage from '../components/customers/PlanUsage';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { useAuth } from '../hooks/useAuth';
import { dateKey, digitsOnly, formatCurrency, formatDate, todayKey } from '../utils/format';
import { SUBSCRIPTION_STATE_META, daysLeft, renewalReason, shopToday, subscriptionDues, subscriptionMoney, subscriptionState, subscriptionUsage } from '../utils/subscriptions';
import { cancelledCheck } from '../utils/money';
import { subscriberIds } from '../utils/constants';
import { presetRange, rangeQuery } from '../utils/dateRange';

export default function SubscriptionsPage() {
  const { db, cancelSubscription, update, updateSubscriptionPrice } = useStore();
  const ui = useUI();
  const navigate = useNavigate();
  const { can } = useAuth();
  const [filter, setFilter] = useState('active');
  const [query, setQuery] = useState('');
  const sell = can('payments');
  const today = shopToday();

  const ids = useMemo(() => subscriberIds(db.subscriptions), [db.subscriptions]);
  const all = useMemo(() => db.subscriptions.map((s) => ({
    ...s,
    subId: ids.get(s.customerId) ?? '',
    customer: db.customers.find((c) => c.id === s.customerId),
    state: subscriptionState(s, today),
    renew: renewalReason(s, db.subscriptions, db.orders, today),
    usage: subscriptionUsage(s, db.orders),
    money: subscriptionMoney(s, db.payments),
  })), [db.subscriptions, db.customers, db.orders, db.payments, today, ids]);

  const matches = (s, key) => {
    if (key === 'all') return true;
    if (key === 'renew') return Boolean(s.renew);
    if (key === 'due') return s.money.due > 0;
    if (key === 'past') return ['expired', 'ended', 'cancelled'].includes(s.state);
    return s.state === key;
  };
  const tabs = [
    { key: 'active', label: 'Active' },
    { key: 'renew', label: 'To renew' },
    { key: 'due', label: 'Money due' },
    { key: 'upcoming', label: 'Upcoming' },
    { key: 'past', label: 'Past' },
    { key: 'all', label: 'All' },
  ].map((t) => ({ ...t, count: all.filter((s) => matches(s, t.key)).length }));

  const q = query.trim().toLowerCase();
  const digits = digitsOnly(q);
  const rows = all
    .filter((s) => matches(s, filter) && (!q || s.subId.toLowerCase() === q || s.customer?.name.toLowerCase().includes(q) || s.planName.toLowerCase().includes(q) || [s.customer?.address, s.customer?.area].some((x) => x?.toLowerCase().includes(q)) || (digits.length >= 3 && s.customer?.phone.includes(digits))))
    .sort((a, b) => (filter === 'active' || filter === 'renew' ? a.endDate.localeCompare(b.endDate) : b.startDate.localeCompare(a.startDate)));

  const active = all.filter((s) => s.state === 'active');
  const isCancelled = cancelledCheck(db);
  const monthSales = db.payments
    .filter((p) => !isCancelled(p) && p.kind === 'subscription' && dateKey(p.at).startsWith(todayKey().slice(0, 7)))
    .reduce((a, p) => a + p.amount, 0);
  const activePlans = db.plans.filter((p) => p.active);

  // A card on top shows its plans in the list below.
  const showCard = (f) => () => { setFilter(f); setQuery(''); };
  const planMoneyLink = `/payments?show=plans&${rangeQuery({ preset: 'month', calendar: 'AD', ...presetRange('month', 'AD') })}`;

  const askMoney = async (title, message, current) => {
    const answer = await ui.prompt({ title, message, label: 'Money (Rs)', defaultValue: String(current), confirmLabel: 'Save', required: true });
    if (answer === null) return null;
    const price = Number(answer);
    if (!Number.isInteger(price) || price < 0) {
      ui.toast('Enter a whole amount.', 'error');
      return null;
    }
    return price === current ? null : price;
  };

  const editPlanMoney = async (p) => {
    const price = await askMoney(`${p.name} money`, 'Used for every new sale and renewal from now on. Plans already sold keep their money.', p.price);
    if (price === null) return;
    update('plans', p.id, { price });
    ui.toast(`${p.name} is now ${formatCurrency(price)}`);
  };

  const editSoldMoney = async (s) => {
    const price = await askMoney(`${s.customer?.name ?? 'Customer'} · ${s.planName}`, `Changes only this customer's plan. ${formatCurrency(s.money.paid)} is already paid.`, s.price);
    if (price === null) return;
    try {
      await updateSubscriptionPrice(s.id, price);
      ui.toast('Plan money updated');
    } catch (err) {
      ui.toast(err.message, 'error');
    }
  };

  const cancel = async (s) => {
    const reason = await ui.prompt({
      title: `Cancel ${s.customer?.name ?? 'customer'}'s ${s.planName}?`,
      message: 'The plan stops now. Money is not returned here; void its payment in Payments & dues for a refund.',
      label: 'Reason', confirmLabel: 'Cancel plan', cancelLabel: 'Keep plan', tone: 'danger', required: true,
    });
    if (!reason) return;
    try {
      await cancelSubscription(s.id, reason);
      ui.toast('Plan cancelled', 'warning');
    } catch (err) {
      ui.toast(err.message, 'error');
    }
  };

  return (
    <>
      <PageHeader
        title="Subscriptions"
        subtitle="Customers on monthly plans. Everyone else is billed per order as usual."
        actions={sell && <button type="button" className="btn btn-primary" onClick={() => ui.openSubscribe()}><Plus size={16} /> New subscription</button>}
      />

      <div className="grid-4">
        <StatCard icon={Users} tone="blue" onClick={showCard('active')} label="Active subscribers" value={active.length} sub={`${db.customers.length - new Set(active.map((s) => s.customerId)).size} customers without a plan`} />
        <StatCard icon={Banknote} tone="green" to={sell ? planMoneyLink : null} label="Plan money received this month" value={formatCurrency(monthSales)} sub={`${formatCurrency(subscriptionDues(db.subscriptions, db.payments))} still due on plans`} />
        <StatCard icon={CalendarClock} tone="amber" onClick={showCard('renew')} label="To renew" value={tabs[1].count} sub="Ending, ended or low on kg" />
        <StatCard icon={Repeat} tone="teal" onClick={showCard('active')} label="Wash still owed" value={`${Math.round(active.reduce((a, s) => a + s.usage.kgLeft, 0))} kg`} sub="Left on active plans" />
      </div>

      {activePlans.length === 0 ? (
        <Card>
          <EmptyState icon={Repeat} title="No plans yet" text="Add monthly plans, or load the shop price list." action={can('services') && <Link className="btn btn-primary" to="/services?tab=plans">Set up plans</Link>} />
        </Card>
      ) : (
        <div className="card-grid">
          {activePlans.map((p) => (
            <Card key={p.id} className={`service-card plan-card ${p.featured ? 'tone-teal' : 'tone-gray'}`}>
              <div className="row-between">
                <h3>{p.name}</h3>
                {p.featured && <StatusBadge tone="teal">Most popular</StatusBadge>}
              </div>
              <div className="plan-price">{formatCurrency(p.price)} <small>per month</small></div>
              <p className="service-desc">Up to {p.kgLimit} kg clothes · {p.pickupLimit} pickups a month</p>
              <div className="card-actions">
                <span className="muted-text">{active.filter((s) => s.planId === p.id).length} active</span>
                <span className="spacer" />
                {can('services') && <button type="button" className="btn btn-sm" onClick={() => editPlanMoney(p)}><Pencil size={14} /> Edit money</button>}
                {sell && <button type="button" className="btn btn-sm" onClick={() => ui.openSubscribe({ planId: p.id })}>Sell plan</button>}
              </div>
            </Card>
          ))}
        </div>
      )}

      <div id="card-list" />
      <Card>
        <div className="orders-toolbar"><ChipTabs tabs={tabs} value={filter} onChange={setFilter} /></div>
        <div className="toolbar-row"><SearchInput value={query} onChange={setQuery} placeholder="Customer, ID (S001), phone, address or plan…" className="grow" /></div>
        {rows.length === 0 ? <EmptyState icon={Repeat} title="No subscriptions here" /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>ID</th><th>Customer</th><th>Phone</th><th>Address</th><th>Plan</th><th>Plan started</th><th>Plan ending</th><th>Money paid</th><th style={{ textAlign: 'center' }}>Money remaining</th><th>Used</th><th>Status</th><th /></tr></thead>
              <tbody>
                {rows.map((s) => {
                  const meta = SUBSCRIPTION_STATE_META[s.state];
                  return (
                    <tr key={s.id}>
                      <td style={{ whiteSpace: 'nowrap' }}><span className="strong">{s.subId}</span></td>
                      <td>
                        <div className="cell-person">
                          <Avatar name={s.customer?.name} size="sm" />
                          <div>
                            <button type="button" className="link-strong" onClick={() => ui.openCustomer(s.customerId)}>{s.customer?.name ?? '—'}</button>
                          </div>
                        </div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>{s.customer?.phone || '—'}</td>
                      <td className="sub-address">
                        {/* One line: the address, else the area, else "No address". Area is added only when the address does not already name it. */}
                        {s.customer?.address || s.customer?.area || <span className="cell-sub">No address</span>}
                        {s.customer?.address && s.customer?.area && !s.customer.address.toLowerCase().includes(s.customer.area.toLowerCase()) && (
                          <div className="cell-sub">{s.customer.area}</div>
                        )}
                      </td>
                      <td><span className="strong">{s.planName}</span></td>
                      <td style={{ whiteSpace: 'nowrap' }}>{formatDate(s.startDate)}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{formatDate(s.endDate)}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div className="sub-money">
                          <span><span className="strong">{formatCurrency(s.money.paid)}</span> <span className="muted-text">of {formatCurrency(s.price)}</span></span>
                          {sell && s.state !== 'cancelled' && <button type="button" className="icon-btn icon-btn-sm" onClick={() => editSoldMoney(s)} aria-label="Edit plan money" title="Edit plan money"><Pencil size={13} /></button>}
                        </div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap', textAlign: 'center' }}>
                        {s.money.due > 0 ? (
                          <div className="sub-money sub-money-center">
                            <span className="strong text-red">{formatCurrency(s.money.due)}</span>
                            {sell && <button type="button" className="link-btn" onClick={() => ui.openPayment({ mode: 'plan', subscriptionId: s.id, customerId: s.customerId })}>Receive</button>}
                          </div>
                        ) : <span className="muted-text">{s.state === 'cancelled' ? '—' : 'Paid'}</span>}
                      </td>
                      <td><PlanUsage sub={s} usage={s.usage} /></td>
                      <td>
                        <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                        {(s.renew || s.state === 'active') && <div className={`cell-sub ${s.renew ? 'text-red' : ''}`}>{s.renew ?? daysLeft(s, today)}</div>}
                      </td>
                      <td className="row-actions">
                        {can('pos') && s.customer && s.state === 'active' && <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate(`/pos?customer=${s.customerId}`)}><Plus size={14} /> Order</button>}
                        {sell && s.customer && ['active', 'expired'].includes(s.state) && <button type="button" className="btn btn-sm" onClick={() => ui.openSubscribe({ customerId: s.customerId, planId: s.planId })}><RefreshCw size={14} /> Renew</button>}
                        {sell && ['active', 'upcoming'].includes(s.state) && <button type="button" className="icon-btn icon-btn-sm" onClick={() => cancel(s)} aria-label="Cancel plan" title="Cancel plan"><Ban size={14} /></button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
