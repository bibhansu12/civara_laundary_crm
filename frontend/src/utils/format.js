export function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts.slice(0, 2).map((part) => part[0].toUpperCase()).join('');
}

export function formatCurrency(amount) {
  const value = Number(amount);
  if (Number.isNaN(value)) return '—';
  return `Rs ${Math.round(value).toLocaleString('en-IN')}`;
}

export function formatNumber(n, digits = 0) {
  const value = Number(n);
  if (Number.isNaN(value)) return '—';
  return value.toLocaleString('en-IN', { maximumFractionDigits: digits });
}

const toDate = (value) => (value instanceof Date ? value : new Date(value));

export function formatDate(value) {
  if (!value) return '—';
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatShortDate(value) {
  if (!value) return '—';
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function formatTime(value) {
  if (!value) return '—';
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
}

export function formatDateTime(value) {
  if (!value) return '—';
  return `${formatShortDate(value)}, ${formatTime(value)}`;
}

export function relativeTime(value) {
  if (!value) return '';
  const diff = Date.now() - toDate(value).getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.round(hrs / 24);
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  return formatDate(value);
}

// Local YYYY-MM-DD key (not UTC) for grouping by calendar day.
export function dateKey(value = new Date()) {
  const d = toDate(value);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export const todayKey = () => dateKey(new Date());

export function addDays(value, days) {
  const d = new Date(toDate(value));
  d.setDate(d.getDate() + days);
  return d;
}

export function startOfDay(value = new Date()) {
  const d = new Date(toDate(value));
  d.setHours(0, 0, 0, 0);
  return d;
}

export function endOfDay(value = new Date()) {
  const d = new Date(toDate(value));
  d.setHours(23, 59, 59, 999);
  return d;
}

export function isSameDay(a, b) {
  if (!a || !b) return false;
  return dateKey(a) === dateKey(b);
}

export function isOverdue(order) {
  if (!order?.dueAt) return false;
  if (['delivered', 'completed', 'cancelled', 'scheduled'].includes(order.status)) return false;
  return new Date(order.dueAt) < startOfDay(new Date());
}

// Value for <input type="datetime-local"> from an ISO string.
export function toLocalInput(value) {
  if (!value) return '';
  const d = toDate(value);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Time of day as "HH:MM" for a time box. */
export const toTimeInput = (value) => toLocalInput(value).slice(11);

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export function pluralize(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function digitsOnly(value = '') {
  return String(value).replace(/\D/g, '');
}

/** A mobile number as typed: ten digits at most; a pasted +977 country code is dropped. */
export function tenDigitPhone(value = '') {
  const digits = digitsOnly(value);
  return (digits.length > 10 && digits.startsWith('977') ? digits.slice(3) : digits).slice(0, 10);
}

/**
 * A time slot as shown to people: 24-hour times get AM / PM ("08:00 – 10:00" reads "8:00 AM – 10:00 AM").
 * Only for display: orders and settings keep the slot text as saved.
 */
export function formatSlot(slot) {
  if (!slot) return slot ?? '';
  return String(slot).replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b(?!\s*[ap]\.?\s*m)/gi, (_, h, m) => {
    const hour = Number(h);
    return `${hour % 12 || 12}:${m} ${hour < 12 ? 'AM' : 'PM'}`;
  });
}
