import { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import StatusBadge from '../common/StatusBadge';
import DateRangeFilter, { initialRange } from '../common/DateRangeFilter';
import { EmptyState, SearchInput } from '../common/ui';
import { PortalGroup } from './PortalLayout';
import { useStore } from '../../context/StoreContext';
import { apiGet } from '../../services/api';
import { dateKey, digitsOnly, formatCurrency, formatDate, formatNumber, formatTime, todayKey } from '../../utils/format';
import { inRange, presetRange } from '../../utils/dateRange';

const PAGE = 50;

/** The steps in each portal's history, in the words of the people who work there: [label, tone]. */
const STEPS = {
  rider: {
    pickup: ['Picked up', 'blue'], to_warehouse: ['Store to warehouse', 'blue'], to_washing: ['Warehouse to washing', 'amber'],
    from_washing: ['Washing to warehouse', 'purple'], to_store: ['Brought to store', 'gray'], delivery: ['Delivered', 'green'], task: ['Tasks', 'gray'],
  },
  warehouse: {
    to_warehouse: ['Came from store', 'blue'], to_washing: ['Sent to washing', 'amber'], from_washing: ['Came back washed', 'purple'],
    out_for_delivery: ['Sent to customer', 'teal'], self_picked: ['Customer took it', 'green'], delivered: ['Delivered', 'green'], to_store: ['Sent to store', 'gray'],
  },
  washing: { to_washing: ['Came from warehouse', 'amber'], washed: ['Washed', 'purple'], from_washing: ['Sent back', 'green'] },
};

const sum = (rows, key) => Math.round(rows.reduce((a, r) => a + r[key], 0) * 100) / 100;
const amounts = (rows) => `${formatNumber(sum(rows, 'pieces'))} pcs · ${formatNumber(sum(rows, 'kg'), 2)} kg`;

/** All finished work of one portal, by day. It has its own request because a portal's normal data is only recent. */
export default function PortalHistory({ place, path }) {
  const { db } = useStore();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [step, setStep] = useState('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [range, setRange] = useState(() => {
    const { calendar } = initialRange();
    return { preset: 'month', calendar, ...presetRange('month', calendar) };
  });

  // db changes on every refresh, which keeps this list current too.
  useEffect(() => {
    let current = true;
    apiGet(path)
      .then((list) => { if (current) { setRows(list); setError(''); } })
      .catch((err) => { if (current) setError(err.message); });
    return () => { current = false; };
  }, [path, db]);

  const steps = STEPS[place];
  const q = query.trim().toLowerCase();
  const digits = digitsOnly(q);
  const found = (rows ?? []).filter((r) => inRange(dateKey(r.at), range)
    && (!q || r.customer.toLowerCase().includes(q) || r.code.toLowerCase() === q || r.rider?.toLowerCase().includes(q) || (digits.length >= 3 && r.phone?.includes(digits))));
  const used = Object.keys(steps).filter((key) => key === step || found.some((r) => r.type === key));
  const list = step === 'all' ? found : found.filter((r) => r.type === step);
  const days = list.slice(0, limit).reduce((m, r) => m.set(dateKey(r.at), [...(m.get(dateKey(r.at)) ?? []), r]), new Map());
  const choose = (key) => { setStep(key); setLimit(PAGE); };

  return (
    <>
      <PortalGroup title="History" side={<DateRangeFilter value={range} onChange={(r) => { setRange(r); setLimit(PAGE); }} />}>
        <SearchInput value={query} onChange={(v) => { setQuery(v); setLimit(PAGE); }} placeholder={place === 'rider' ? 'Customer, ID or phone…' : 'Customer, ID or rider…'} />
        {error && <div className="form-error" role="alert">{error}</div>}
        {!rows && !error && <p className="muted-text">Loading history…</p>}
        {used.length > 0 && (
          <div className="portal-steps">
            {used.map((key) => {
              const mine = found.filter((r) => r.type === key);
              return (
                <button key={key} type="button" className={`portal-step ${step === key ? 'active' : ''}`} aria-pressed={step === key} onClick={() => choose(step === key ? 'all' : key)}>
                  <span>{steps[key][0]}</span>
                  <strong>{mine.length}{key !== 'task' && (mine.length === 1 ? ' order' : ' orders')}</strong>
                  {key !== 'task' && <small>{amounts(mine)}</small>}
                </button>
              );
            })}
          </div>
        )}
        {step !== 'all' && <button type="button" className="link-btn" onClick={() => choose('all')}>Show all work</button>}
        {rows && list.length === 0 && <EmptyState icon={History} title="Nothing in these dates" text="Finished work shows here. Try other dates." />}
      </PortalGroup>

      {[...days].map(([day, items]) => (
        <PortalGroup key={day} title={day === todayKey() ? 'Today' : formatDate(`${day}T12:00:00`)}>
          <ul className="portal-log">
            {items.map((r) => (
              <li key={`${r.type}-${r.orderId}-${r.at}`}>
                <div className="run-main">
                  <div className="run-title"><strong>{r.customer}</strong>{r.code && <span className="portal-code">{r.code}</span>}</div>
                  <div className="run-title">
                    <StatusBadge tone={steps[r.type]?.[1]}>{r.type === 'task' ? 'Task done' : steps[r.type]?.[0] ?? r.type}</StatusBadge>
                    {r.status === 'cancelled' && <StatusBadge tone="red">Cancelled</StatusBadge>}
                  </div>
                  <div className="run-sub">{[formatTime(r.at), r.rider, r.phone].filter(Boolean).join(' · ')}</div>
                  {r.address && <div className="run-addr">{r.address}</div>}
                </div>
                {r.type !== 'task' && (
                  <div className="portal-log-amount">
                    <span>{r.pieces > 0 ? `${r.pieces} pcs` : 'Not counted'}</span>
                    <span className={r.kg > 0 ? '' : 'muted-text'}>{r.kg > 0 ? `${formatNumber(r.kg, 2)} kg` : 'No kg'}</span>
                    {r.collected > 0 && <span className="text-green">Collected {formatCurrency(r.collected)}</span>}
                    {r.due > 0 && <span className="text-red">Remaining {formatCurrency(r.due)}</span>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </PortalGroup>
      ))}
      {list.length > limit && <button type="button" className="btn" onClick={() => setLimit((l) => l + PAGE)}>Show more ({list.length - limit} left)</button>}
    </>
  );
}
