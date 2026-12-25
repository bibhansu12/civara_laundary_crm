import NepaliDate from 'nepali-date-converter';
import { addDays, dateKey, formatDate, formatShortDate, todayKey } from './format';

export const BS_MONTHS = ['Baishakh', 'Jestha', 'Ashadh', 'Shrawan', 'Bhadra', 'Ashwin', 'Kartik', 'Mangsir', 'Poush', 'Magh', 'Falgun', 'Chaitra'];
export const AD_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const fromKey = (key) => new Date(`${key}T12:00:00`);

/** Split a YYYY-MM-DD (AD) key into the parts of the chosen calendar; month is 0-based. */
export function toParts(key, calendar) {
  const d = fromKey(key);
  if (calendar === 'AD') return { y: d.getFullYear(), m: d.getMonth(), d: d.getDate() };
  const bs = NepaliDate.fromAD(d);
  return { y: bs.getYear(), m: bs.getMonth(), d: bs.getDate() };
}

const firstOfMonth = (y, m, calendar) => {
  const year = y + Math.floor(m / 12);
  const month = ((m % 12) + 12) % 12;
  return calendar === 'AD' ? new Date(year, month, 1) : new NepaliDate(year, month, 1).toJsDate();
};

export function daysInMonth(y, m, calendar) {
  return Math.round((firstOfMonth(y, m + 1, calendar) - firstOfMonth(y, m, calendar)) / 86400000);
}

/** Back to an AD key. A day past the end of the month becomes its last day. */
export function fromParts({ y, m, d }, calendar) {
  return dateKey(addDays(firstOfMonth(y, m, calendar), Math.min(d, daysInMonth(y, m, calendar)) - 1));
}

export const RANGE_PRESETS = [
  { key: 'all', label: 'All Date' },
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'week', label: 'This Week' },
  { key: 'month', label: 'This Month' },
  { key: 'lastMonth', label: 'Last Month' },
];

/** Months follow the chosen calendar; weeks start on Sunday. `all` has no limits. */
export function presetRange(preset, calendar, today = todayKey()) {
  const now = fromKey(today);
  const { y, m } = toParts(today, calendar);
  if (preset === 'all') return { from: null, to: null };
  if (preset === 'yesterday') {
    const key = dateKey(addDays(now, -1));
    return { from: key, to: key };
  }
  if (preset === 'week') return { from: dateKey(addDays(now, -now.getDay())), to: today };
  if (preset === 'month') return { from: dateKey(firstOfMonth(y, m, calendar)), to: today };
  if (preset === 'lastMonth') {
    return { from: dateKey(firstOfMonth(y, m - 1, calendar)), to: dateKey(addDays(firstOfMonth(y, m, calendar), -1)) };
  }
  return { from: today, to: today };
}

export const inRange = (key, { from, to }) => (!from || key >= from) && (!to || key <= to);

function formatKey(key, calendar) {
  if (calendar === 'AD') return formatDate(fromKey(key));
  const p = toParts(key, 'BS');
  return `${p.d} ${BS_MONTHS[p.m]} ${p.y}`;
}

export function rangeLabel({ preset, from, to, calendar }) {
  const named = RANGE_PRESETS.find((p) => p.key === preset);
  if (named) return named.label;
  return from === to ? formatKey(from, calendar) : `${formatKey(from, calendar)} → ${formatKey(to, calendar)}`;
}

/** A date range as link parameters, so another page opens on the same dates. */
export function rangeQuery(range) {
  const q = new URLSearchParams({ preset: range.preset ?? 'custom', calendar: range.calendar ?? 'BS' });
  if (range.from) q.set('from', range.from);
  if (range.to) q.set('to', range.to);
  return q.toString();
}

/** The range written by rangeQuery, or null when the link has none. */
export function rangeFromParams(params) {
  const preset = params.get('preset');
  if (!preset) return null;
  return {
    preset,
    calendar: params.get('calendar') === 'AD' ? 'AD' : 'BS',
    from: params.get('from') || null,
    to: params.get('to') || null,
  };
}

/** Bars for a money chart: daily, then weekly, then monthly as the range grows. A short range shows 7 days. */
export function chartBuckets(range, payments, today = todayKey()) {
  const keys = payments.map((p) => dateKey(p.at));
  const to = range.to ?? today;
  let from = range.from ?? keys.reduce((min, k) => (k < min ? k : min), to);
  const week = dateKey(addDays(fromKey(to), -6));
  if (from > week) from = week;
  const days = Math.round((fromKey(to) - fromKey(from)) / 86400000) + 1;
  const buckets = [];
  let start = from;
  while (start <= to) {
    const d = fromKey(start);
    let next = new Date(d.getFullYear(), d.getMonth() + 1, 1, 12);
    let label = d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
    if (days <= 92) {
      next = addDays(d, days <= 32 ? 1 : 7);
      if (days <= 7) label = d.toLocaleDateString('en-IN', { weekday: 'short' });
      else label = days <= 32 ? String(d.getDate()) : formatShortDate(d);
    }
    const end = dateKey(addDays(next, -1));
    const last = end < to ? end : to;
    buckets.push({
      label, from: start, to: last, value: 0,
      sub: start === last ? formatDate(d) : `${formatShortDate(d)} – ${formatDate(fromKey(last))}`,
    });
    start = dateKey(next);
  }
  payments.forEach((p, i) => {
    const bucket = buckets.find((x) => keys[i] >= x.from && keys[i] <= x.to);
    if (bucket) bucket.value += p.amount;
  });
  return buckets;
}
