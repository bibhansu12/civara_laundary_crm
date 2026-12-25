import { useMemo, useState } from 'react';
import { UserPlus, Download, Trash2, Users } from 'lucide-react';
import Card from '../components/common/Card';
import { PageHeader, SearchInput, ChipTabs, EmptyState, Avatar } from '../components/common/ui';
import StatCard from '../components/common/StatCard';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { useAuth } from '../hooks/useAuth';
import { addDays, dateKey, digitsOnly, formatCurrency, formatShortDate } from '../utils/format';
import { useDeleteCustomer } from '../hooks/useDeleteCustomer';
import { currentSubscription } from '../utils/subscriptions';
import { customerMoney, moneyOf } from '../utils/money';
import { downloadPDF } from '../utils/pdf';
import { customerIds } from '../utils/constants';
import { Wallet, Banknote, UserCheck } from 'lucide-react';

const NO_STATS = { orders: 0, last: null };

export default function CustomersPage() {
  const { db } = useStore();
  const ui = useUI();
  const { can } = useAuth();
  const deleteCustomer = useDeleteCustomer();
  const canSellPlan = can('payments') && db.plans.some((p) => p.active);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('recent');
  const [limit, setLimit] = useState(50);

  const enriched = useMemo(() => {
    const stats = {};
    db.orders.forEach((o) => {
      const s = (stats[o.customerId] ??= { ...NO_STATS });
      if (o.status !== 'cancelled') s.orders += 1;
      if (!s.last || o.createdAt > s.last) s.last = o.createdAt;
    });
    const money = customerMoney(db.orders, db.subscriptions, db.payments);
    const ids = customerIds(db.customers, db.subscriptions);
    return db.customers.map((c) => ({ ...c, subId: ids.get(c.id) ?? '', plan: currentSubscription(db.subscriptions, c.id)?.planName ?? '', ...(stats[c.id] ?? NO_STATS), ...moneyOf(money, c.id) }));
  }, [db.customers, db.orders, db.payments, db.subscriptions]);

  const inactiveSince = addDays(new Date(), -45).toISOString();
  const matches = (c, f) => {
    if (f === 'plan') return Boolean(c.plan);
    if (f === 'noplan') return !c.plan;
    if (f === 'repeat') return c.orders > 1;
    if (f === 'dues') return c.due > 0;
    if (f === 'wallet') return c.wallet > 0;
    if (f === 'vip') return c.tags?.includes('VIP');
    if (f === 'inactive') return !c.last || c.last < inactiveSince;
    if (f === 'new') return c.createdAt >= addDays(new Date(), -30).toISOString();
    return true;
  };

  const tabs = [
    { key: 'all', label: 'All' },
    { key: 'plan', label: 'On a plan' },
    { key: 'noplan', label: 'No plan' },
    { key: 'repeat', label: 'Repeat' },
    { key: 'dues', label: 'With dues' },
    { key: 'wallet', label: 'Wallet balance' },
    { key: 'vip', label: 'VIP' },
    { key: 'new', label: 'New (30 days)' },
    { key: 'inactive', label: 'Inactive 45+ days' },
  ].map((t) => ({ ...t, count: enriched.filter((c) => matches(c, t.key)).length }));

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = digitsOnly(q);
    const list = enriched.filter((c) =>
      matches(c, filter) &&
      (!q || c.name.toLowerCase().includes(q) || c.subId.toLowerCase() === q || (digits.length >= 3 && c.phone.includes(digits)) || c.area?.toLowerCase().includes(q) || c.email?.toLowerCase().includes(q))
    );
    const sorters = {
      recent: (a, b) => (b.last ?? '').localeCompare(a.last ?? ''),
      name: (a, b) => a.name.localeCompare(b.name),
      spent: (a, b) => b.total - a.total,
      dues: (a, b) => b.due - a.due,
    };
    return list.sort(sorters[sort]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enriched, filter, query, sort]);

  const totalDues = enriched.reduce((a, c) => a + c.due, 0);
  const totalWallet = enriched.reduce((a, c) => a + Number(c.wallet || 0), 0);
  const active30 = enriched.filter((c) => c.last && c.last >= addDays(new Date(), -30).toISOString()).length;

  // A card on top shows its customers in the list below.
  const showCard = (f, by = 'recent') => () => { setFilter(f); setSort(by); setQuery(''); setLimit(50); };

  const exportCsv = () => {
    downloadPDF(`customers-${dateKey()}.pdf`, rows, [
      { label: 'ID', value: (c) => c.subId },
      { label: 'Name', value: (c) => c.name },
      { label: 'Phone', value: (c) => c.phone },
      { label: 'Email', value: (c) => c.email },
      { label: 'Area', value: (c) => c.area },
      { label: 'Address', value: (c) => c.address },
      { label: 'Plan', value: (c) => c.plan },
      { label: 'Orders', value: (c) => c.orders },
      { label: 'Total money', value: (c) => c.total },
      { label: 'Paid', value: (c) => c.paid },
      { label: 'Dues', value: (c) => c.due },
      { label: 'Wallet', value: (c) => c.wallet },
      { label: 'Points', value: (c) => c.points },
      { label: 'Tags', value: (c) => c.tags?.join(' ') },
    ], { title: 'Customers', shop: db.settings.shop });
    ui.toast(`Exported ${rows.length} customers`);
  };

  return (
    <>
      <PageHeader
        title="Customers"
        subtitle="Contacts, order history, dues, wallet and loyalty."
        actions={
          <>
            <button type="button" className="btn" onClick={exportCsv}><Download size={16} /> Export</button>
            <button type="button" className="btn btn-primary" onClick={() => ui.openCustomerForm({ onSaved: (c) => ui.openCustomer(c.id) })}><UserPlus size={16} /> Add customer</button>
          </>
        }
      />

      <div className="grid-4">
        <StatCard icon={Users} tone="blue" onClick={showCard('all')} label="Customers" value={enriched.length} sub={`${active30} active this month`} />
        <StatCard icon={UserCheck} tone="teal" onClick={showCard('repeat')} label="Repeat customers" value={enriched.filter((c) => c.orders > 1).length} sub="More than one order" />
        <StatCard icon={Banknote} tone="red" onClick={showCard('dues', 'dues')} label="Outstanding dues" value={formatCurrency(totalDues)} sub={`${tabs.find((t) => t.key === 'dues').count} customers`} />
        <StatCard icon={Wallet} tone="green" onClick={showCard('wallet')} label="Wallet balances" value={formatCurrency(totalWallet)} sub="Prepaid, owed as service" />
      </div>

      <div id="card-list" />
      <Card>
        <div className="orders-toolbar"><ChipTabs tabs={tabs} value={filter} onChange={(f) => { setFilter(f); setLimit(50); }} /></div>
        <div className="toolbar-row">
          <SearchInput value={query} onChange={setQuery} placeholder="Name, phone, area, email or ID (S001)…" className="grow" />
          <select className="input input-sm auto" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
            <option value="recent">Recent activity</option>
            <option value="name">Name A–Z</option>
            <option value="spent">Top spenders</option>
            <option value="dues">Highest dues</option>
          </select>
        </div>

        {rows.length === 0 ? (
          <EmptyState icon={Users} title="No customers found" text="Try another search or add a new customer." />
        ) : (
          <div className="table-wrap">
            <table className="table table-click">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Customer</th>
                  <th>Phone</th>
                  <th>Area</th>
                  <th>Plan</th>
                  <th className="num">Orders</th>
                  <th className="num" title="Orders and monthly plans together">Total money</th>
                  <th className="num">Paid</th>
                  <th className="num">Dues</th>
                  <th className="num">Wallet</th>
                  <th className="num">Points</th>
                  <th>Last order</th>
                  {can('settings') && <th />}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((c) => (
                  <tr key={c.id} onClick={() => ui.openCustomer(c.id)}>
                    <td style={{ whiteSpace: 'nowrap' }}><span className="strong">{c.subId}</span></td>
                    <td>
                      <div className="cell-person">
                        <Avatar name={c.name} size="sm" />
                        <div>
                          <span className="strong">{c.name}</span>
                          {c.tags?.map((t) => <span key={t} className="mini-tag">{t}</span>)}
                        </div>
                      </div>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{c.phone || '—'}</td>
                    <td>{c.area || '—'}</td>
                    <td>
                      {c.plan || (canSellPlan
                        ? <button type="button" className="link-btn" onClick={(e) => { e.stopPropagation(); ui.openSubscribe({ customerId: c.id }); }}>Start plan</button>
                        : '—')}
                    </td>
                    <td className="num">{c.orders}</td>
                    <td className="num strong">{formatCurrency(c.total)}</td>
                    <td className="num">{formatCurrency(c.paid)}</td>
                    <td className={`num ${c.due ? 'text-red strong' : ''}`}>{formatCurrency(c.due)}</td>
                    <td className="num">{formatCurrency(c.wallet)}</td>
                    <td className="num">{c.points}</td>
                    <td>{c.last ? formatShortDate(c.last) : '—'}</td>
                    {can('settings') && (
                      <td className="row-actions">
                        <button type="button" className="icon-btn icon-btn-sm" onClick={(e) => { e.stopPropagation(); deleteCustomer(c); }} aria-label={`Delete ${c.name}`} title="Delete customer"><Trash2 size={14} /></button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > limit && (
          <div className="load-more"><button type="button" className="btn" onClick={() => setLimit((l) => l + 50)}>Show more ({rows.length - limit} left)</button></div>
        )}
      </Card>
    </>
  );
}
