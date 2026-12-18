import { useMemo, useState } from 'react';
import { UserPlus, Download, Users } from 'lucide-react';
import Card from '../components/common/Card';
import { PageHeader, SearchInput, ChipTabs, EmptyState, Avatar } from '../components/common/ui';
import StatCard from '../components/common/StatCard';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { addDays, dateKey, digitsOnly, formatCurrency, formatShortDate } from '../utils/format';
import { balanceDue } from '../utils/pricing';
import { downloadCSV } from '../utils/csv';
import { Wallet, IndianRupee, UserCheck } from 'lucide-react';

export default function CustomersPage() {
  const { db } = useStore();
  const ui = useUI();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('recent');
  const [limit, setLimit] = useState(50);

  const enriched = useMemo(() => {
    const stats = {};
    db.orders.forEach((o) => {
      const s = (stats[o.customerId] ??= { orders: 0, spent: 0, dues: 0, last: null });
      if (o.status !== 'cancelled') {
        s.orders += 1;
        s.spent += o.total;
      }
      s.dues += balanceDue(o);
      if (!s.last || o.createdAt > s.last) s.last = o.createdAt;
    });
    return db.customers.map((c) => ({ ...c, ...(stats[c.id] ?? { orders: 0, spent: 0, dues: 0, last: null }) }));
  }, [db.customers, db.orders]);

  const inactiveSince = addDays(new Date(), -45).toISOString();
  const matches = (c, f) => {
    if (f === 'dues') return c.dues > 0;
    if (f === 'wallet') return c.wallet > 0;
    if (f === 'vip') return c.tags?.includes('VIP');
    if (f === 'inactive') return !c.last || c.last < inactiveSince;
    if (f === 'new') return c.createdAt >= addDays(new Date(), -30).toISOString();
    return true;
  };

  const tabs = [
    { key: 'all', label: 'All' },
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
      (!q || c.name.toLowerCase().includes(q) || (digits.length >= 3 && c.phone.includes(digits)) || c.area?.toLowerCase().includes(q) || c.email?.toLowerCase().includes(q))
    );
    const sorters = {
      recent: (a, b) => (b.last ?? '').localeCompare(a.last ?? ''),
      name: (a, b) => a.name.localeCompare(b.name),
      spent: (a, b) => b.spent - a.spent,
      dues: (a, b) => b.dues - a.dues,
    };
    return list.sort(sorters[sort]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enriched, filter, query, sort]);

  const totalDues = enriched.reduce((a, c) => a + c.dues, 0);
  const totalWallet = enriched.reduce((a, c) => a + Number(c.wallet || 0), 0);
  const active30 = enriched.filter((c) => c.last && c.last >= addDays(new Date(), -30).toISOString()).length;

  const exportCsv = () => {
    downloadCSV(`customers-${dateKey()}.csv`, rows, [
      { label: 'Name', value: (c) => c.name },
      { label: 'Phone', value: (c) => c.phone },
      { label: 'Email', value: (c) => c.email },
      { label: 'Area', value: (c) => c.area },
      { label: 'Address', value: (c) => c.address },
      { label: 'Orders', value: (c) => c.orders },
      { label: 'Spent', value: (c) => c.spent },
      { label: 'Dues', value: (c) => c.dues },
      { label: 'Wallet', value: (c) => c.wallet },
      { label: 'Points', value: (c) => c.points },
      { label: 'Tags', value: (c) => c.tags?.join(' ') },
    ]);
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
        <StatCard icon={Users} tone="blue" label="Customers" value={enriched.length} sub={`${active30} active this month`} />
        <StatCard icon={UserCheck} tone="teal" label="Repeat customers" value={enriched.filter((c) => c.orders > 1).length} sub="More than one order" />
        <StatCard icon={IndianRupee} tone="red" label="Outstanding dues" value={formatCurrency(totalDues)} sub={`${tabs[1].count} customers`} />
        <StatCard icon={Wallet} tone="green" label="Wallet balances" value={formatCurrency(totalWallet)} sub="Prepaid, owed as service" />
      </div>

      <Card>
        <div className="orders-toolbar"><ChipTabs tabs={tabs} value={filter} onChange={(f) => { setFilter(f); setLimit(50); }} /></div>
        <div className="toolbar-row">
          <SearchInput value={query} onChange={setQuery} placeholder="Name, phone, area or email…" className="grow" />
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
                  <th>Customer</th>
                  <th>Area</th>
                  <th className="num">Orders</th>
                  <th className="num">Spent</th>
                  <th className="num">Dues</th>
                  <th className="num">Wallet</th>
                  <th className="num">Points</th>
                  <th>Last order</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((c) => (
                  <tr key={c.id} onClick={() => ui.openCustomer(c.id)}>
                    <td>
                      <div className="cell-person">
                        <Avatar name={c.name} size="sm" />
                        <div>
                          <span className="strong">{c.name}</span>
                          {c.tags?.map((t) => <span key={t} className="mini-tag">{t}</span>)}
                          <div className="cell-sub">{c.phone}</div>
                        </div>
                      </div>
                    </td>
                    <td>{c.area || '—'}</td>
                    <td className="num">{c.orders}</td>
                    <td className="num strong">{formatCurrency(c.spent)}</td>
                    <td className={`num ${c.dues ? 'text-red strong' : ''}`}>{formatCurrency(c.dues)}</td>
                    <td className="num">{formatCurrency(c.wallet)}</td>
                    <td className="num">{c.points}</td>
                    <td>{c.last ? formatShortDate(c.last) : '—'}</td>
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
