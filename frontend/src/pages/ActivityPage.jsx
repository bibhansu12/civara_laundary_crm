import { useEffect, useState } from 'react';
import { Bike, Boxes, History, Repeat, Settings, Shirt, ShoppingBag, UserCog, Users, Wallet } from 'lucide-react';
import Card from '../components/common/Card';
import DateRangeFilter from '../components/common/DateRangeFilter';
import { Modal } from '../components/common/Modal';
import { ChipTabs, EmptyState, PageHeader, SearchInput } from '../components/common/ui';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { apiGet } from '../services/api';
import { endOfDay, formatDate, formatDateTime, formatTime, startOfDay, todayKey } from '../utils/format';

// Same keys as ACTIVITY_KINDS in Backend/src/utils/activity.js.
const KINDS = {
  orders: { label: 'Orders', icon: ShoppingBag, tone: 'teal' },
  money: { label: 'Money', icon: Wallet, tone: 'green' },
  plans: { label: 'Plans', icon: Repeat, tone: 'blue' },
  riders: { label: 'Rider trips', icon: Bike, tone: 'amber' },
  customers: { label: 'Customers', icon: Users, tone: 'teal' },
  stock: { label: 'Stock', icon: Boxes, tone: 'amber' },
  staff: { label: 'Staff', icon: UserCog, tone: 'blue' },
  prices: { label: 'Prices', icon: Shirt, tone: 'teal' },
  settings: { label: 'Settings', icon: Settings, tone: 'blue' },
};
const TABS = [{ key: 'all', label: 'All' }, ...Object.entries(KINDS).map(([key, { label }]) => ({ key, label }))];
const PAGE = 50;
const MOST = 500; // the server sends no more than this at once
const REFRESH_MS = 15000;

const noon = (key) => `${key}T12:00:00`;
/** The server saves dates as they are stored; show them as the rest of the app does. */
const showDates = (text) => text
  .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g, (iso) => formatDateTime(iso))
  .replace(/\b\d{4}-\d{2}-\d{2}\b/g, (key) => formatDate(noon(key)));
const dayOf = (at) => formatDate(at);

function ActivityDetails({ item, onClose }) {
  const { db } = useStore();
  const ui = useUI();
  const [full, setFull] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    apiGet(`/activity/${item.id}`)
      .then((data) => live && setFull(data))
      .catch((err) => live && setError(err.message));
    return () => { live = false; };
  }, [item.id]);

  const go = (open) => { onClose(); open(); };
  const hasOrder = item.orderId && db.orders.some((o) => o.id === item.orderId);
  const hasCustomer = item.customer && db.customers.some((c) => c.id === item.customer.id);

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={item.title}
      subtitle={showDates(item.text)}
      footer={(
        <>
          {hasCustomer && <button type="button" className="btn" onClick={() => go(() => ui.openCustomer(item.customer.id))}>Open customer</button>}
          {hasOrder && <button type="button" className="btn btn-primary" onClick={() => go(() => ui.openOrder(item.orderId))}>Open order</button>}
          <button type="button" className="btn" onClick={onClose}>Close</button>
        </>
      )}
    >
      <div className="activity-facts">
        <div><span>When</span>{formatDateTime(item.at)}</div>
        <div><span>Who did it</span>{item.actorName}{item.actorRole && ` (${item.actorRole})`}</div>
        {item.customer && <div><span>Customer</span>{item.customer.code} {item.customer.name}</div>}
        {item.customer?.phone && <div><span>Phone</span><a href={`tel:${item.customer.phone}`}>{item.customer.phone}</a></div>}
      </div>
      {error && <p className="field-error">{error}</p>}
      {!full && !error && <p className="muted-text">Loading...</p>}
      {full?.changes.map((change, i) => (
        <section key={i} className="activity-change">
          <h3>{change.title} {change.text && <small>· {showDates(change.text)}</small>}</h3>
          {change.fields.length === 0 ? <p className="muted-text">No other details.</p> : (
            <div className="table-wrap">
              <table className="table activity-table">
                <thead><tr><th>Detail</th>{!change.isNew && <th>Before</th>}<th>{change.isNew ? 'Value' : 'After'}</th></tr></thead>
                <tbody>
                  {change.fields.map((f, n) => (
                    <tr key={n}>
                      <td>{f.label}</td>
                      {!change.isNew && <td className="activity-old">{showDates(f.from) || '—'}</td>}
                      <td><strong>{showDates(f.to) || '—'}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
      {full?.more > 0 && <p className="muted-text">{full.more} more records changed with this.</p>}
    </Modal>
  );
}

export default function ActivityPage() {
  const [range, setRange] = useState(() => ({ preset: 'all', calendar: 'BS', from: null, to: null }));
  const [kind, setKind] = useState('all');
  const [actor, setActor] = useState('');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);

  useEffect(() => {
    const params = new URLSearchParams({ limit });
    if (kind !== 'all') params.set('kind', kind);
    if (actor) params.set('actor', actor);
    if (query.trim()) params.set('q', query.trim());
    if (range.from) params.set('from', startOfDay(noon(range.from)).toISOString());
    // The server leaves "to" itself out, so ask up to the first moment of the next day.
    if (range.to) params.set('to', new Date(endOfDay(noon(range.to)).getTime() + 1).toISOString());

    let live = true;
    const load = () => apiGet(`/activity?${params}`)
      .then((next) => { if (live) { setData(next); setError(''); } })
      .catch((err) => live && setError(err.message));
    const wait = setTimeout(load, 250); // one request after typing stops
    const timer = setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
    return () => { live = false; clearTimeout(wait); clearInterval(timer); };
  }, [range, kind, actor, query, limit]);

  const change = (set) => (value) => { set(value); setLimit(PAGE); };
  const rows = data?.rows ?? [];
  const left = (data?.total ?? 0) - rows.length;
  const filtered = kind !== 'all' || actor || query.trim() || range.from;
  const days = [];
  rows.forEach((a) => {
    const day = dayOf(a.at);
    if (days.at(-1)?.day !== day) days.push({ day, rows: [] });
    days.at(-1).rows.push(a);
  });

  return (
    <>
      <PageHeader
        title="Activity"
        subtitle="Everything that happened in the shop, newest first. Click one to see the full detail."
        actions={<DateRangeFilter value={range} onChange={change(setRange)} />}
      />
      <Card>
        <div className="orders-toolbar"><ChipTabs tabs={TABS} value={kind} onChange={change(setKind)} /></div>
        <div className="toolbar-row">
          <SearchInput value={query} onChange={change(setQuery)} placeholder="Search customer, phone, ID or what happened" />
          <select className="input auto" aria-label="Person" value={actor} onChange={(e) => change(setActor)(e.target.value)}>
            <option value="">Everyone</option>
            {(data?.people ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        {error && <p className="field-error">{error}</p>}
        {!data && !error && <p className="muted-text">Loading...</p>}
        {data && rows.length === 0 && (
          <EmptyState icon={History} title="No activity" text={filtered ? 'Nothing matches these filters.' : 'New orders, payments, changes and other work show up here from now on.'} />
        )}
        {days.map(({ day, rows: list }) => (
          <div key={day}>
            <h3 className="activity-day">{day === dayOf(noon(todayKey())) ? `Today · ${day}` : day}</h3>
            <div className="panel-list">
              {list.map((a) => {
                const { icon: Icon, tone } = KINDS[a.kinds[0]] ?? { icon: History, tone: 'teal' };
                return (
                  <button key={a.id} type="button" className="panel-row" onClick={() => setOpen(a)}>
                    <span className={`row-icon tone-${tone}`}><Icon size={17} /></span>
                    <span className="row-main">
                      <span className="row-title">{a.title}{a.also.length > 0 && ` · ${a.also.join(' · ')}`}</span>
                      <span className="row-sub">{showDates(a.text)}</span>
                    </span>
                    <span className="activity-side"><strong>{a.actorName}</strong>{formatTime(a.at)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        {left > 0 && (limit < MOST
          ? <button type="button" className="btn" style={{ marginTop: 14 }} onClick={() => setLimit(Math.min(MOST, limit + PAGE))}>See more ({left} left)</button>
          : <p className="muted-text">{left} older ones are not shown. Choose dates to see them.</p>)}
      </Card>
      {open && <ActivityDetails key={open.id} item={open} onClose={() => setOpen(null)} />}
    </>
  );
}
