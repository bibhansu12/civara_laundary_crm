import { useMemo, useState } from 'react';
import { Bike, Download } from 'lucide-react';
import Card from '../common/Card';
import StatusBadge from '../common/StatusBadge';
import { Modal } from '../common/Modal';
import { EmptyState } from '../common/ui';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { TRIP_META, describeOrderItems, orderAddress, pickupPieces, shownKg } from '../../utils/constants';
import { dateKey, formatCurrency, formatDate, formatDateTime, formatNumber } from '../../utils/format';
import { inRange, rangeLabel } from '../../utils/dateRange';
import { downloadPDF } from '../../utils/pdf';
import { KINDS } from '../../utils/riderRuns';

const PAGE = 50;
/** Orders given to a rider in one go get their times within this many milliseconds. */
const SAME_BULK = 2000;
const RUN_TYPES = { pickup: { type: 'Pickup from customer', tone: 'blue' }, delivery: { type: 'Delivery to customer', tone: 'teal' } };

const kgText = (kg) => (kg ? `${formatNumber(kg, 2)} kg` : '—');
const total = (list, key) => Math.round(list.reduce((a, x) => a + Number(x[key] || 0), 0) * 100) / 100;

/** Each order a rider was given, once for its pickup, its delivery and every warehouse or washing trip. */
function riderItems(db) {
  const today = dateKey();
  const orders = new Map(db.orders.map((o) => [o.id, o]));
  const earned = new Map(db.riderEarnings.map((e) => [`${e.riderId}-${e.tripId || e.work}-${e.orderId}`, e]));
  const runs = Object.values(KINDS).flatMap(({ leg, has, day, state, riderId }) => db.orders.filter((o) => has(o) && riderId(o)).map((o) => {
    const job = earned.get(`${riderId(o)}-${leg}-${o.id}`);
    const now = state(o, today);
    return {
      key: `${leg}-${o.id}`, order: o, customerId: o.customerId, riderId: riderId(o), leg, ...RUN_TYPES[leg],
      day: job ? dateKey(job.at) : day(o) || dateKey(o.createdAt),
      state: now, done: now.group === 'done', cancelled: now.group === 'cancelled',
      kg: Number(job?.kg || shownKg(o) || o.pickup?.kg || 0),
      pieces: o.items.length ? Number(o.totals?.pieces || 0) : pickupPieces(o) ?? 0,
      job, assignedAt: o[leg].assignedAt,
    };
  }));
  const trips = db.warehouseTrips.flatMap((t) => t.items.map((x) => {
    const order = orders.get(x.orderId);
    const job = earned.get(`${t.riderId}-${t.id}-${x.orderId}`);
    const meta = TRIP_META[t.direction];
    return {
      key: `trip-${t.id}`, trip: t, order, customerId: x.customerId, riderId: t.riderId, leg: t.direction,
      // Clothes go to the warehouse twice: before washing, and washed.
      type: `Taking to ${meta.place}${t.direction === 'from_washing' ? ' (washed clothes)' : ''}`,
      tone: meta.tone,
      day: dateKey(t.doneAt || t.date || t.assignedAt),
      state: x.left ? { label: 'Not brought', tone: 'red' } : t.doneAt ? { label: meta.done, tone: 'green' } : t.acceptedAt ? { label: 'Accepted · not dropped yet', tone: 'blue' } : { label: 'Waiting for rider', tone: 'amber' },
      done: Boolean(t.doneAt), cancelled: Boolean(x.left),
      kg: x.left ? 0 : Number(job?.kg || x.kg || shownKg(order) || 0),
      pieces: x.left ? 0 : Number(x.brought ?? x.pieces ?? 0),
      job, assignedAt: t.assignedAt,
    };
  }));
  return [...runs, ...trips];
}

/** One row for each time a rider was given work: a trip, or the pickups or deliveries assigned together, by day. */
function groupItems(items) {
  const rows = [];
  const last = new Map();
  [...items].sort((a, b) => (a.assignedAt ?? '').localeCompare(b.assignedAt ?? '')).forEach((x) => {
    const key = x.trip ? x.key : `${x.leg}-${x.riderId}-${x.day}`;
    const row = last.get(key);
    const together = row && (x.trip || (x.assignedAt && row.at && new Date(x.assignedAt) - new Date(row.at) <= SAME_BULK));
    if (together) { row.items.push(x); row.at = x.assignedAt; return; }
    const { type, tone, riderId, day, trip } = x;
    const next = { id: `${x.key}-${x.assignedAt ?? ''}`, type, tone, riderId, day, trip, at: x.assignedAt, items: [x] };
    last.set(key, next);
    rows.push(next);
  });
  return rows.map((r) => {
    const live = r.items.filter((x) => !x.cancelled);
    const jobs = r.items.filter((x) => x.job).map((x) => x.job);
    return {
      ...r,
      cancelled: live.length === 0,
      open: live.filter((x) => !x.done).length,
      kg: total(live, 'kg'),
      doneKg: total(live.filter((x) => x.done), 'kg'),
      jobs,
      money: total(jobs, 'amount'),
    };
  }).sort((a, b) => b.day.localeCompare(a.day) || (b.at ?? '').localeCompare(a.at ?? ''));
}

/** The rider's money for a row, or why there is none yet. */
function moneyText(r) {
  if (r.jobs.length === 0) return r.cancelled ? 'Cancelled' : r.open > 0 ? 'Not done yet' : '—';
  if (r.jobs.every((e) => e.onSalary)) return 'Salary';
  return formatCurrency(r.money);
}
const jobMoney = (x) => (!x.job ? '—' : x.job.onSalary ? 'Salary' : x.job.rate > 0 && !x.job.kg ? 'No weight' : formatCurrency(x.job.amount));

/** Whose clothes were in one row: every order with its customer, kg and money. A click opens the order. */
function WorkDetails({ row, riderName, money, onClose }) {
  const { db, orderCode } = useStore();
  const ui = useUI();
  const services = Object.fromEntries((db.services ?? []).map((s) => [s.id, s.name]));
  const { trip } = row;
  const facts = [
    ['Rider', riderName],
    ['Date', formatDate(`${row.day}T12:00:00`)],
    ['Assigned', row.at && formatDateTime(row.at)],
    ['Accepted', trip?.acceptedAt && formatDateTime(trip.acceptedAt)],
    ['Dropped', trip?.doneAt && formatDateTime(trip.doneAt)],
    ['Orders', row.items.length],
    ['Pieces', total(row.items, 'pieces')],
    ['Total kg', row.kg ? kgText(row.kg) : 'No weight yet'],
    ['Total money', money && moneyText(row)],
  ].filter(([, value]) => value);
  // This window closes first, so the order does not open behind it.
  const open = (id) => { onClose(); ui.openOrder(id); };

  return (
    <Modal open onClose={onClose} size="lg" title={row.type} subtitle="Click an order to open it." footer={<button type="button" className="btn" onClick={onClose}>Close</button>}>
      <div className="form-stack">
        <div className="pay-summary">{facts.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
        <div className="table-wrap">
          <table className="table table-click">
            <thead><tr><th>Customer</th><th className="num">Kg</th>{money && <th className="num">Money</th>}<th className="num">Pieces</th><th>Status</th><th>Clothes</th><th>Address</th></tr></thead>
            <tbody>
              {row.items.map((x) => {
                const customer = db.customers.find((c) => c.id === x.customerId);
                const address = (!trip && x.order[x.leg].address) || (x.order && orderAddress(x.order, customer)) || customer?.address;
                return (
                  <tr key={x.order?.id ?? x.customerId} onClick={x.order ? () => open(x.order.id) : undefined}>
                    <td>
                      <span className="strong">{customer?.name ?? 'Customer'}</span>
                      <div className="stage-line muted-text">{x.order && <button type="button" className="link-btn">{orderCode(x.order)}</button>}{customer?.phone && ` · ${customer.phone}`}</div>
                    </td>
                    <td className="num strong">{kgText(x.kg)}</td>
                    {money && <td className="num">{jobMoney(x)}</td>}
                    <td className="num">{x.pieces || '—'}</td>
                    <td><StatusBadge tone={x.state.tone}>{x.state.label}</StatusBadge></td>
                    <td className="order-type">{(x.order && describeOrderItems(x.order, services)) || '—'}</td>
                    <td><div className="sub-address">{address || <span className="muted-text">No address</span>}</div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}

/**
 * All work given to riders, one row for each time it was given. riderId: one rider, or null for all.
 * range: the dates of the page. A done job counts on the day it was done, an open one on its planned day.
 * pick: { label, keys, onClear }: only these orders and trips, whatever dates, for a card of the Riders page.
 * money: show what the rider earned.
 */
export default function RiderWork({ riderId = null, range, pick = null, money }) {
  const { db } = useStore();
  const ui = useUI();
  const [limit, setLimit] = useState(PAGE);
  const [openId, setOpenId] = useState(null);
  const items = useMemo(() => riderItems(db), [db]);
  const rows = groupItems(items.filter((x) => (pick ? pick.keys.has(x.key) : inRange(x.day, range) && (!riderId || x.riderId === riderId))));
  const riderName = (r) => db.staff.find((s) => s.id === r.riderId)?.name ?? 'Removed rider';
  const shown = rows.find((r) => r.id === openId);
  const doneKg = total(rows, 'doneKg');
  const openKg = Math.round((total(rows, 'kg') - doneKg) * 100) / 100;

  const exportPdf = () => {
    downloadPDF(`rider-work-${dateKey()}.pdf`, rows, [
      { label: 'Date', value: (r) => r.day },
      { label: 'Type', value: (r) => r.type },
      { label: 'Kg', value: (r) => r.kg || '' },
      { label: 'Rider', value: riderName },
      ...(money ? [{ label: 'Total money', value: moneyText }] : []),
    ], { title: `Rider work · ${pick?.label ?? rangeLabel(range)}`, shop: db.settings.shop });
    ui.toast(`Exported ${rows.length} rows`);
  };

  return (
    <Card>
      {pick && <div className="card-filter"><span>Showing <strong>{pick.label}</strong></span><button type="button" className="link-btn" onClick={pick.onClear}>Show all work</button></div>}
      <div className="panel-head">
        <h2 className="panel-title">All work{pick ? '' : ` · ${rangeLabel(range)}`}</h2>
        <button type="button" className="btn btn-sm" onClick={exportPdf} disabled={rows.length === 0}><Download size={15} /> Export</button>
      </div>
      {rows.length === 0 ? <EmptyState icon={Bike} title="No rider work here" text="Pickups, deliveries and warehouse or washing trips given to a rider appear here. Try other dates or another rider." /> : (
        <div className="table-wrap">
          <table className="table table-click">
            <thead><tr><th>Date</th><th>Type</th><th className="num">Kg</th><th>Rider</th>{money && <th className="num">Total money</th>}</tr></thead>
            <tbody>
              {rows.slice(0, limit).map((r) => (
                <tr key={r.id} onClick={() => setOpenId(r.id)}>
                  <td><button type="button" className="link-btn" title="Show whose clothes">{formatDate(`${r.day}T12:00:00`)}</button></td>
                  <td><StatusBadge tone={r.tone}>{r.type}</StatusBadge></td>
                  <td className="num strong">{kgText(r.kg)}</td>
                  <td>{riderName(r)}</td>
                  {money && <td className={`num ${r.jobs.length ? 'strong' : 'muted-text'}`}>{moneyText(r)}</td>}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2}>Total</td>
                <td className="num">{kgText(doneKg)}{openKg > 0 && <div className="stage-line muted-text">+ {kgText(openKg)} not done yet</div>}</td>
                <td />
                {money && <td className="num">{formatCurrency(total(rows, 'money'))}</td>}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {rows.length > limit && <div className="load-more"><button type="button" className="btn" onClick={() => setLimit((l) => l + PAGE)}>Show more ({rows.length - limit} left)</button></div>}
      {shown && <WorkDetails row={shown} riderName={riderName(shown)} money={money} onClose={() => setOpenId(null)} />}
    </Card>
  );
}
