import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Phone, PhoneCall, Shirt, UserPlus, Users, ClipboardList, Globe, Repeat } from 'lucide-react';
import Card from '../components/common/Card';
import StatusBadge from '../components/common/StatusBadge';
import { Modal } from '../components/common/Modal';
import { PageHeader, SearchInput, ChipTabs, EmptyState, Field } from '../components/common/ui';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { useAuth } from '../hooks/useAuth';
import { dateKey, digitsOnly, formatCurrency, formatDate, formatDateTime, formatShortDate, uid, formatSlot } from '../utils/format';
import { listStatus, shownKg } from '../utils/constants';
import { balanceDue } from '../utils/pricing';
import { SUBSCRIPTION_STATE_META, daysLeft, shiftDateKey, shopToday, subscriptionMoney, subscriptionState } from '../utils/subscriptions';
import {
  CALL_OUTCOMES, ORDERED_OUTCOMES, classifyCustomers, compareForCalling, outcomeMeta, suggestedFollowUp,
} from '../utils/calls';

/** Rows shown at first in a list; "See more" adds the same number again. */
const PAGE = 10;

/** Statuses the Orders page shows as "Wash completed": washed, not yet out for delivery or handed over. */
const WASHED_STATUSES = ['wash_completed', 'ironing', 'ready', 'at_store'];

/** A running plan is on the call list once it has this many days left or fewer. */
const PLAN_ENDING_DAYS = 4;

function matchesQuery(c, q) {
  if (!q) return true;
  const digits = digitsOnly(q);
  return c.name.toLowerCase().includes(q) || (c.area ?? '').toLowerCase().includes(q) || (digits && (c.phone ?? '').includes(digits));
}

/** "Pickup 21 Dec, 08:00 – 10:00" for a confirmed pickup, else ''. */
const pickupText = (call) => (call.pickupDate ? `Pickup ${formatShortDate(`${call.pickupDate}T12:00:00`)}${call.pickupSlot ? `, ${formatSlot(call.pickupSlot)}` : ''}` : '');

function LogCallModal({ customer, onClose, staffName }) {
  const { db, update } = useStore();
  const { user, can } = useAuth();
  const ui = useUI();
  const navigate = useNavigate();
  const calls = customer.calls ?? [];
  const [outcome, setOutcome] = useState('');
  const [note, setNote] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [pickupDate, setPickupDate] = useState(() => dateKey(new Date()));
  const [pickupSlot, setPickupSlot] = useState(db.settings.slots[0] ?? '');
  const [error, setError] = useState('');
  const meta = outcome ? outcomeMeta(outcome) : null;

  const pick = (key) => {
    setOutcome(key);
    setFollowUp(suggestedFollowUp(key, calls));
    setError('');
  };

  const save = () => {
    if (!outcome) return setError('Choose what happened on the call.');
    if (meta.needsNote && !note.trim()) return setError('Write what the complaint was about.');
    if (followUp && followUp < dateKey(new Date())) return setError('The follow-up date cannot be in the past.');
    if (meta.needsPickup && (!pickupDate || pickupDate < dateKey(new Date()))) return setError('Choose a pickup day from today on.');
    const call = {
      id: uid('cal'),
      at: new Date().toISOString(),
      outcome,
      note: note.trim(),
      followUp: meta.followUpDays == null ? '' : followUp,
      ...(meta.needsPickup ? { pickupDate, pickupSlot } : {}),
      by: user?.id ?? null,
    };
    update('customers', customer.id, (c) => ({ calls: [call, ...(c.calls ?? [])].slice(0, 100) }));
    ui.toast(`Call saved: ${meta.label}`);
    onClose();
    if (meta.needsPickup && can('rider')) {
      // Opens "Assign pickup" with this customer, day and time filled in.
      const prefill = new URLSearchParams({ add: 'pickup', phone: customer.phone ?? '', name: customer.name, date: pickupDate, slot: pickupSlot });
      navigate(`/rider?${prefill}`);
    } else if (outcome === 'booked' && can('rider')) navigate('/rider?add=pickup');
    else if (ordersNow) navigate(`/pos?customer=${customer.id}`);
  };
  const ordersNow = outcome === 'order_confirmed' && can('pos');
  const assigns = (meta?.needsPickup || outcome === 'booked') && can('rider');

  return (
    <Modal
      open
      onClose={onClose}
      title={`Call ${customer.name}`}
      subtitle={customer.phone ? <a href={`tel:${customer.phone}`}><Phone size={13} /> {customer.phone}</a> : 'No phone number'}
      footer={(
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={save}>
            {assigns ? 'Save and assign pickup' : ordersNow ? 'Save and create order' : 'Save call'}
          </button>
        </>
      )}
    >
      <p className="cell-sub" style={{ marginTop: 0 }}>{customer.reason ?? `${customer.orders} order${customer.orders === 1 ? '' : 's'}`}{customer.totalMoney ? ` · total ${formatCurrency(customer.totalMoney)}` : ''}</p>
      <div className="form-grid">
        <Field label="Call result" htmlFor="call-outcome" className="span-2" error={error} hint={meta?.hint}>
          <select id="call-outcome" className="input" value={outcome} onChange={(e) => pick(e.target.value)}>
            <option value="" disabled>Choose what happened…</option>
            {CALL_OUTCOMES.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        </Field>
        {meta?.needsPickup && (
          <>
            <Field label="Pickup day" htmlFor="call-pickup-date">
              <input id="call-pickup-date" type="date" className="input" value={pickupDate} min={dateKey(new Date())} onChange={(e) => setPickupDate(e.target.value)} />
            </Field>
            <Field label="Pickup time" htmlFor="call-pickup-slot">
              <select id="call-pickup-slot" className="input" value={pickupSlot} onChange={(e) => setPickupSlot(e.target.value)}>
                {db.settings.slots.map((s) => <option key={s} value={s}>{formatSlot(s)}</option>)}
              </select>
            </Field>
          </>
        )}
        {meta && meta.followUpDays != null && (
          <Field label="Call again on" htmlFor="call-follow">
            <input id="call-follow" type="date" className="input" value={followUp} min={dateKey(new Date())} onChange={(e) => setFollowUp(e.target.value)} />
          </Field>
        )}
        <Field label={meta?.needsNote ? 'Note (required)' : 'Note'} htmlFor="call-note" className="span-2">
          <textarea id="call-note" className="input textarea" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did they say?" />
        </Field>
      </div>
      {calls.length > 0 && (
        <>
          <h3 className="panel-title" style={{ margin: '16px 0 8px' }}>Earlier calls</h3>
          <div className="panel-list">
            {calls.slice(0, 5).map((c) => (
              <div key={c.id} className="panel-row">
                <span className="row-main">
                  <span className="row-title">{outcomeMeta(c.outcome).label}</span>
                  <span className="row-sub">{formatShortDate(c.at)}{c.by ? ` · ${staffName(c.by)}` : ''}{pickupText(c) ? ` · ${pickupText(c)}` : ''}{c.note ? ` · ${c.note}` : ''}</span>
                </span>
                {c.followUp && <span className="cell-sub">Next: {formatShortDate(`${c.followUp}T12:00:00`)}</span>}
              </div>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}

const REQUEST_TABS = [
  { key: 'new', label: 'New' },
  { key: 'assigned', label: 'Pickup assigned' },
  { key: 'closed', label: 'Closed' },
  { key: 'all', label: 'All' },
];

const PLAN_TABS = [
  { key: 'all', label: 'All' },
  { key: 'ending', label: 'Ending soon' },
  { key: 'due', label: 'Due remaining' },
];

const CUSTOMER_TABS = [
  { key: 'due', label: 'To call' },
  { key: 'later', label: 'Call later' },
  { key: 'closed', label: 'Closed' },
  { key: 'all', label: 'All' },
];

const LISTS = ['requests', 'ready', 'plans', 'customers', 'history'];

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const dayText = (key) => formatShortDate(`${key}T12:00:00`);

/** Result badge without the explanation in brackets, which stays in the tooltip and the Log call window. */
function ResultBadge({ outcome }) {
  const meta = outcomeMeta(outcome);
  return <span title={meta.label}><StatusBadge tone={meta.tone}>{meta.label.replace(/ \(.*\)$/, '')}</StatusBadge></span>;
}

function PhoneCell({ phone, name }) {
  if (!phone) return <span className="cell-sub">No phone number</span>;
  return <a className="call-phone" href={`tel:${phone}`} aria-label={`Call ${name ?? 'customer'}, ${phone}`}><Phone size={14} aria-hidden="true" />{phone}</a>;
}

/** The latest call in a table cell: result, when and by whom, what they said, when to call again. */
function LastCall({ call, staffName, today, none = 'Not called yet', urgent = false }) {
  if (!call) return <span className={urgent ? 'text-red strong' : 'call-quiet'}>{none}</span>;
  const said = [call.note, pickupText(call)].filter(Boolean).join(', ');
  return (
    <>
      <ResultBadge outcome={call.outcome} />
      <div className="cell-sub">{formatDateTime(call.at)}{call.by ? ` by ${staffName(call.by)}` : ''}</div>
      {said && <div className="call-said">{said}</div>}
      {call.followUp && <div className={`cell-sub ${call.followUp <= today ? 'text-red strong' : ''}`}>Call again {dayText(call.followUp)}</div>}
    </>
  );
}

/** Table shared by every list. columns: [{ label, width, hidden }]; cells take their label on small screens. */
function CallTable({ columns, rows }) {
  return (
    <table className="table call-table">
      <colgroup>{columns.map((c) => <col key={c.label} style={{ width: c.width }} />)}</colgroup>
      <thead><tr>{columns.map((c) => <th key={c.label} aria-label={c.label}>{!c.hidden && c.label}</th>)}</tr></thead>
      <tbody>
        {rows.map(({ key, cells }) => (
          <tr key={key}>
            {cells.map((cell, i) => <td key={columns[i].label} data-label={columns[i].hidden ? undefined : columns[i].label}>{cell}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function CallsPage() {
  const { db, orderCode, update } = useStore();
  const { can } = useAuth();
  const ui = useUI();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState({ requests: 'new', plans: 'all', customers: 'due', history: 'all' });
  const [sort, setSort] = useState('default');
  const [limit, setLimit] = useState(PAGE);
  const [calling, setCalling] = useState(null);

  const today = dateKey(new Date());
  const shopDay = shopToday();
  const q = query.trim().toLowerCase();
  const staffName = (id) => db.staff.find((s) => s.id === id)?.name ?? 'Staff';
  const setFilter = (list, value) => { setFilters((f) => ({ ...f, [list]: value })); setLimit(PAGE); };

  const customerById = useMemo(() => new Map(db.customers.map((c) => [c.id, c])), [db.customers]);
  const customerByPhone = useMemo(() => new Map(db.customers.filter((c) => c.phone).map((c) => [c.phone, c])), [db.customers]);
  const { regular, rare } = useMemo(
    () => classifyCustomers({ customers: db.customers, orders: db.orders, subscriptions: db.subscriptions, payments: db.payments }),
    [db.customers, db.orders, db.subscriptions],
  );

  // Orders whose wash is done (shown as "Wash completed" on the Orders page), waiting for
  // delivery or collection. `call` is the last call since then, so staff see who was told.
  const ready = useMemo(() => db.orders
    .filter((o) => WASHED_STATUSES.includes(o.status))
    .map((order) => {
      const customer = customerById.get(order.customerId);
      const readyAt = (order.history ?? []).find((h) => WASHED_STATUSES.includes(h.status))?.at ?? '';
      return { order, customer, call: (customer?.calls ?? []).find((c) => (c.at ?? '') >= readyAt) };
    })
    .sort((a, b) => (a.order.delivery?.date ?? a.order.dueAt ?? '').localeCompare(b.order.delivery?.date ?? b.order.dueAt ?? '')),
  [db.orders, customerById]);

  // Plans ending within PLAN_ENDING_DAYS with no later plan, or with money still owed.
  const plans = useMemo(() => {
    const lastDay = shiftDateKey(shopDay, PLAN_ENDING_DAYS);
    return db.subscriptions
      .map((sub) => {
        const state = subscriptionState(sub, shopDay);
        const renewed = db.subscriptions.some((s) => s.id !== sub.id && s.customerId === sub.customerId
          && s.status === 'active' && s.startDate > sub.startDate);
        return {
          sub,
          state,
          customer: customerById.get(sub.customerId),
          ending: state === 'active' && sub.endDate <= lastDay && !renewed,
          ...subscriptionMoney(sub, db.payments),
        };
      })
      .filter((r) => r.customer && (r.ending || r.due > 0))
      .sort((a, b) => Number(b.ending) - Number(a.ending) || a.sub.endDate.localeCompare(b.sub.endDate));
  }, [customerById, db.subscriptions, db.payments, shopDay]);

  // Every logged call, newest first.
  const history = useMemo(() => db.customers
    .flatMap((c) => (c.calls ?? []).map((call) => ({ ...call, customer: c })))
    .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? '')), [db.customers]);

  const digits = digitsOnly(query);
  // What the search leaves in each list, before the list's own filter.
  const found = {
    requests: (db.pickupRequests ?? []).filter((r) => !q
      || r.name.toLowerCase().includes(q) || (r.address ?? '').toLowerCase().includes(q)
      || (r.notes ?? '').toLowerCase().includes(q) || (digits && r.phone.includes(digits))),
    ready: ready.filter(({ order, customer }) => !q || orderCode(order).toLowerCase() === q || order.number.toLowerCase().includes(q) || (customer && matchesQuery(customer, q))),
    plans: plans.filter((r) => matchesQuery(r.customer, q) || r.sub.planName.toLowerCase().includes(q)),
    customers: rare.filter((c) => matchesQuery(c, q)),
    history: history.filter((r) => matchesQuery(r.customer, q) || (r.note ?? '').toLowerCase().includes(q)),
  };
  const passes = {
    requests: (r, key) => key === 'all' || r.status === key,
    ready: () => true,
    plans: (r, key) => key === 'all' || (key === 'ending' ? r.ending : r.due > 0),
    customers: (c, key) => key === 'all' || c.status === key,
    history: (r, key) => key === 'all' || r.outcome === key,
  };
  const chips = (list, tabs) => tabs.map((t) => ({ ...t, count: found[list].filter((r) => passes[list](r, t.key)).length }));

  const waiting = {
    requests: found.requests.filter((r) => r.status === 'new').length,
    ready: found.ready.length,
    plans: found.plans.length,
    customers: found.customers.filter((c) => c.status === 'due').length,
    history: found.history.length,
  };
  // Without a list in the link, open on the first one with somebody to call.
  const [firstList] = useState(() => LISTS.slice(0, 4).find((key) => waiting[key] > 0) ?? 'customers');
  const list = LISTS.includes(params.get('list')) ? params.get('list') : firstList;
  const openList = (key) => { setParams({ list: key }, { replace: true }); setLimit(PAGE); };

  const notTold = ready.filter((r) => !r.call).length;
  const callsToday = history.filter((c) => dateKey(new Date(c.at)) === today).length;
  const monthStart = `${today.slice(0, 7)}-01`;
  const bookedThisMonth = history.filter((c) => ORDERED_OUTCOMES.has(c.outcome) && dateKey(new Date(c.at)) >= monthStart).length;

  const LIST_META = {
    requests: { icon: Globe, label: 'Website requests', sub: 'New pickup requests' },
    ready: { icon: Shirt, label: 'Clothes ready', sub: notTold ? `${plural(notTold, 'order')} not called yet` : 'Washed, waiting to go' },
    plans: { icon: Repeat, label: 'Subscriptions', sub: 'Ending soon or money due' },
    customers: { icon: Users, label: 'Customers', sub: 'Never called, or due again' },
    history: { icon: ClipboardList, label: 'Call results', sub: 'Every call logged' },
  };

  let rows = found[list].filter((r) => passes[list](r, filters[list]));
  if (list === 'customers') {
    const dir = sort === 'za' ? -1 : 1;
    if (sort !== 'default') rows.sort((a, b) => dir * (a.name ?? '').localeCompare(b.name ?? '', undefined, { sensitivity: 'base' }));
    else if (filters.customers === 'due') rows.sort(compareForCalling);
    else rows.sort((a, b) => (b.calls?.[0]?.at ?? '').localeCompare(a.calls?.[0]?.at ?? ''));
  }
  const total = rows.length;
  rows = rows.slice(0, limit);

  const customerLink = (c) => <button type="button" className="link-strong" onClick={() => ui.openCustomer(c.id)}>{c.name}</button>;
  const logButton = (c) => <button type="button" className="btn btn-sm" onClick={() => setCalling(c.id)} aria-label={`Log call with ${c.name}`}><PhoneCall size={15} /> Log call</button>;

  const assign = (r) => {
    const prefill = new URLSearchParams({
      add: 'pickup', request: r.id, phone: r.phone, name: r.name, address: r.address,
      ...(r.kg ? { kg: String(r.kg) } : {}),
      notes: [r.notes, r.plan && `Plan: ${r.plan}`].filter(Boolean).join(' · '),
    });
    navigate(`/rider?${prefill}`);
  };
  const setStatus = (r, status, message) => {
    update('pickupRequests', r.id, { status });
    ui.toast(message);
  };

  const VIEWS = {
    requests: {
      columns: [{ label: 'Customer', width: '17%' }, { label: 'Phone', width: '14%' }, { label: 'Pickup from', width: '20%' }, { label: 'Notes', width: '22%' }, { label: 'Status', width: '13%' }, { label: 'Actions', width: '14%', hidden: true }],
      cells: (r) => {
        const known = customerByPhone.get(r.phone);
        const number = r.orderId && orderCode(db.orders.find((o) => o.id === r.orderId));
        return [
          <>
            {known ? customerLink({ id: known.id, name: r.name }) : <span className="strong">{r.name}</span>}
            <div className="cell-sub">{known ? 'Saved customer' : 'New customer'}</div>
          </>,
          <PhoneCell phone={r.phone} name={r.name} />,
          <>
            {r.address || 'No address'}
            {r.outsideRingRoad && <div className="cell-sub">Outside Ring Road</div>}
            {r.kg ? <div className="cell-sub">About {r.kg} kg</div> : null}
          </>,
          <>
            {r.notes || (!r.plan && !r.estimate && r.estimateTotal == null && <span className="call-quiet">No notes</span>)}
            {r.plan && <div className="cell-sub">Plan: {r.plan}</div>}
            {r.estimate && <div className="cell-sub request-estimate">{r.estimate}</div>}
            {r.estimateTotal != null && <div className="cell-sub">Estimate {formatCurrency(r.estimateTotal)}</div>}
          </>,
          <>
            {r.status === 'new' && <StatusBadge tone="amber">New</StatusBadge>}
            {r.status === 'assigned' && <StatusBadge tone="green">Pickup assigned</StatusBadge>}
            {r.status === 'closed' && <StatusBadge tone="gray">Closed</StatusBadge>}
            {number && <div><button type="button" className="link-btn" onClick={() => ui.openOrder(r.orderId)}>{number}</button></div>}
            <div className="cell-sub">Received {formatDateTime(r.at)}</div>
          </>,
          <span className="call-actions">
            {r.status === 'new' && can('rider') && <button type="button" className="btn btn-sm btn-primary" onClick={() => assign(r)}>Assign pickup</button>}
            {r.status === 'new'
              ? <button type="button" className="btn btn-sm" onClick={() => setStatus(r, 'closed', 'Request closed')}>Close</button>
              : <button type="button" className="btn btn-sm" onClick={() => setStatus(r, 'new', 'Request moved back to New')}>Reopen</button>}
          </span>,
        ];
      },
      empty: { title: filters.requests === 'new' ? 'No new requests' : 'Nothing here', text: 'Requests from the website’s pickup form show here. Call the customer, then assign a pickup to a rider.' },
    },
    ready: {
      columns: [{ label: 'Customer', width: '14%' }, { label: 'Phone', width: '13%' }, { label: 'Order', width: '12%' }, { label: 'Status', width: '17%' }, { label: 'Delivery', width: '15%' }, { label: 'Last call since washed', width: '17%' }, { label: 'Actions', width: '12%', hidden: true }],
      cells: ({ order, customer, call }) => {
        const due = balanceDue(order);
        const leg = order.delivery;
        const rider = leg?.riderId ? staffName(leg.riderId) : '';
        const st = listStatus(order, {}, db.warehouseTrips); // same words as on the Orders page
        return [
          customer ? customerLink(customer) : <span className="strong">Unknown customer</span>,
          <PhoneCell phone={customer?.phone} name={customer?.name} />,
          <>
            <button type="button" className="link-btn" onClick={() => ui.openOrder(order.id)}>{orderCode(order)}</button>
            <div className="cell-sub">{order.totals.pieces} pcs{shownKg(order) ? `, ${shownKg(order)} kg` : ''}</div>
            <div className={`cell-sub ${due > 0 ? 'text-red strong' : ''}`}>{due > 0 ? `${formatCurrency(due)} to pay` : 'Paid'}</div>
          </>,
          <>
            <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
            <div className="cell-sub">{{ ready: 'At warehouse', at_store: 'At store' }[order.status] ?? 'At washing'}</div>
          </>,
          !leg || leg.selfPick
            ? <>Collects from shop{leg?.selfPick && <div className="cell-sub">Self pick</div>}</>
            : (
              <>
                {leg.date ? dayText(leg.date) : 'Day not set'}
                {leg.slot && <div className="cell-sub">{formatSlot(leg.slot)}</div>}
                <div className="cell-sub">{rider ? `Rider: ${rider}` : 'No rider yet'}</div>
              </>
            ),
          <LastCall call={call} staffName={staffName} today={today} urgent />,
          <span className="call-actions">{customer && logButton(customer)}</span>,
        ];
      },
      empty: { title: 'No washed clothes waiting', text: 'An order shows here once its wash is completed, until it goes out for delivery or is handed over.' },
    },
    plans: {
      columns: [{ label: 'Customer', width: '16%' }, { label: 'Phone', width: '14%' }, { label: 'Plan', width: '18%' }, { label: 'Money due', width: '17%' }, { label: 'Last call', width: '22%' }, { label: 'Actions', width: '13%', hidden: true }],
      cells: ({ sub, state, customer, ending, paid, due }) => [
        customerLink(customer),
        <PhoneCell phone={customer.phone} name={customer.name} />,
        <>
          <span className="strong">{sub.planName}</span>
          <div className="cell-sub">Ends {formatDate(sub.endDate)}</div>
          <div className={`cell-sub ${ending ? 'text-red strong' : ''}`}>{state === 'active' ? daysLeft(sub, shopDay) : SUBSCRIPTION_STATE_META[state].label}</div>
        </>,
        <>
          {due > 0 ? <span className="text-red strong">{formatCurrency(due)}</span> : 'Nothing due'}
          <div className="cell-sub">Paid {formatCurrency(paid)} of {formatCurrency(sub.price)}</div>
        </>,
        <LastCall call={customer.calls?.[0]} staffName={staffName} today={today} />,
        <span className="call-actions">{logButton(customer)}</span>,
      ],
      empty: { title: 'No subscriptions to call about', text: `A plan shows here when it has ${PLAN_ENDING_DAYS} days or fewer left, or when money is still due on it.` },
    },
    customers: {
      columns: [{ label: 'Customer', width: '21%' }, { label: 'Phone', width: '17%' }, { label: 'Orders', width: '22%' }, { label: 'Last call', width: '27%' }, { label: 'Actions', width: '13%', hidden: true }],
      cells: (c) => [
        <>{customerLink(c)}{c.area && <div className="cell-sub">{c.area}</div>}</>,
        <PhoneCell phone={c.phone} name={c.name} />,
        c.orders ? (
          <>
            {plural(c.orders, 'order')}, total {formatCurrency(c.totalMoney)}
            <div className="cell-sub">Last order {c.idle === 0 ? 'today' : `${plural(c.idle, 'day')} ago`}</div>
          </>
        ) : <span className="call-quiet">No orders yet</span>,
        <LastCall call={c.calls?.[0]} staffName={staffName} today={today} />,
        <span className="call-actions">{logButton(c)}</span>,
      ],
      empty: { title: filters.customers === 'due' ? 'Nobody to call right now' : 'Nobody here', text: 'Customers who rarely order show here until you log a call.' },
    },
    history: {
      columns: [{ label: 'Called on', width: '15%' }, { label: 'Customer', width: '16%' }, { label: 'Phone', width: '14%' }, { label: 'Result', width: '19%' }, { label: 'What they said', width: '24%' }, { label: 'Call again', width: '12%' }],
      cells: (r) => [
        <>{formatDateTime(r.at)}{r.by && <div className="cell-sub">by {staffName(r.by)}</div>}</>,
        customerLink(r.customer),
        <PhoneCell phone={r.customer.phone} name={r.customer.name} />,
        <ResultBadge outcome={r.outcome} />,
        <>
          {r.note || (!r.pickupDate && <span className="call-quiet">No note</span>)}
          {r.pickupDate && <div className="cell-sub">{pickupText(r)}</div>}
        </>,
        r.followUp ? dayText(r.followUp) : <span className="call-quiet">No</span>,
      ],
      empty: { title: 'No calls logged', text: 'Each call you save with “Log call” shows here with what the customer said.' },
    },
  };
  const view = VIEWS[list];
  const rowKey = (r) => (list === 'ready' ? r.order.id : list === 'plans' ? r.sub.id : list === 'history' ? `${r.customer.id}-${r.id}` : r.id);
  const hiddenByFilter = q && total === 0 && found[list].length > 0;

  // Keep the modal's customer fresh after saving (store updates are optimistic).
  const callingCustomer = calling ? rare.find((c) => c.id === calling) ?? regular.find((c) => c.id === calling) : null;

  return (
    <>
      <PageHeader
        title="Calls"
        subtitle="Choose a list, call the customer, then log what they said."
        actions={(
          <p className="calls-tally">
            <span><strong>{callsToday}</strong> {callsToday === 1 ? 'call' : 'calls'} today</span>
            <span><strong>{bookedThisMonth}</strong> booked this month</span>
          </p>
        )}
      />

      <SearchInput
        className="calls-search"
        value={query}
        onChange={(v) => { setQuery(v); setLimit(PAGE); }}
        placeholder="Search all lists by name, phone, area or customer ID…"
      />

      <Card className="calls-desk">
        <div className="calls-lists" role="tablist" aria-label="Call lists">
          {LISTS.map((key) => {
            const { icon: Icon, label, sub } = LIST_META[key];
            const count = q ? found[key].length : waiting[key];
            return (
              <button
                key={key}
                type="button"
                role="tab"
                id={`calls-tab-${key}`}
                aria-selected={list === key}
                aria-controls="calls-panel"
                className={`calls-list-tab ${list === key ? 'active' : ''}`}
                onClick={() => openList(key)}
              >
                <span className="calls-list-name"><Icon size={17} aria-hidden="true" />{label}</span>
                <span className={`calls-list-count ${count === 0 ? 'is-zero' : ''}`}>{count}</span>
                <span className="calls-list-sub">{q ? 'Found by search' : sub}</span>
              </button>
            );
          })}
        </div>

        <div className="calls-panel" role="tabpanel" id="calls-panel" aria-labelledby={`calls-tab-${list}`}>
          {list !== 'ready' && (
            <div className="orders-toolbar">
              {list === 'requests' && <ChipTabs tabs={chips('requests', REQUEST_TABS)} value={filters.requests} onChange={(v) => setFilter('requests', v)} label="Website requests" />}
              {list === 'plans' && <ChipTabs tabs={chips('plans', PLAN_TABS)} value={filters.plans} onChange={(v) => setFilter('plans', v)} label="Subscription calls" />}
              {list === 'customers' && (
                <>
                  <ChipTabs tabs={chips('customers', CUSTOMER_TABS)} value={filters.customers} onChange={(v) => setFilter('customers', v)} label="Customers" />
                  <div className="calls-tools">
                    <select className="input input-sm auto" value={sort} onChange={(e) => { setSort(e.target.value); setLimit(PAGE); }} aria-label="Sort customers">
                      <option value="default">Sort: call order</option>
                      <option value="az">Name A–Z</option>
                      <option value="za">Name Z–A</option>
                    </select>
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => ui.openCustomerForm()}><UserPlus size={15} /> Add customer</button>
                  </div>
                </>
              )}
              {list === 'history' && (
                <select className="input input-sm auto" value={filters.history} onChange={(e) => setFilter('history', e.target.value)} aria-label="Call result">
                  <option value="all">All results</option>
                  {CALL_OUTCOMES.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
              )}
            </div>
          )}

          {total === 0 ? (
            <EmptyState
              icon={LIST_META[list].icon}
              title={q ? `No match for “${query.trim()}” here` : view.empty.title}
              text={hiddenByFilter ? `${found[list].length} found under another filter.` : q ? 'The numbers on the tabs show which lists have a match.' : view.empty.text}
              action={hiddenByFilter && <button type="button" className="btn btn-sm" onClick={() => setFilter(list, 'all')}>Show all</button>}
            />
          ) : (
            <CallTable columns={view.columns} rows={rows.map((r) => ({ key: rowKey(r), cells: view.cells(r) }))} />
          )}
          {total > limit && (
            <div className="load-more">
              <button type="button" className="btn" onClick={() => setLimit((l) => l + PAGE)}>See more ({total - limit} left)</button>
            </div>
          )}
        </div>
      </Card>

      {callingCustomer && <LogCallModal customer={callingCustomer} staffName={staffName} onClose={() => setCalling(null)} />}
    </>
  );
}
