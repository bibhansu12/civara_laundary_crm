import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Check, ChevronDown } from 'lucide-react';
import { Segmented } from './ui';
import { formatDate, todayKey } from '../../utils/format';
import {
  AD_MONTHS, BS_MONTHS, RANGE_PRESETS, daysInMonth, fromParts, presetRange, rangeLabel, toParts,
} from '../../utils/dateRange';

const CALENDAR_KEY = 'civara-calendar';
const PANEL_WIDTH = 560; // .range-pop

export function initialRange() {
  let calendar = 'BS';
  try {
    if (window.localStorage.getItem(CALENDAR_KEY) === 'AD') calendar = 'AD';
  } catch {
    // Storage blocked: keep the default calendar.
  }
  return { preset: 'today', calendar, ...presetRange('today', calendar) };
}

function DateSelects({ value, calendar, onChange, label }) {
  const parts = toParts(value, calendar);
  const thisYear = toParts(todayKey(), calendar).y;
  const years = Array.from({ length: 8 }, (_, i) => thisYear + 1 - i);
  if (!years.includes(parts.y)) years.push(parts.y);
  const months = calendar === 'BS' ? BS_MONTHS : AD_MONTHS;
  const set = (patch) => onChange(fromParts({ ...parts, ...patch }, calendar));
  return (
    <div className="range-selects">
      <select className="input" aria-label={`${label} year`} value={parts.y} onChange={(e) => set({ y: Number(e.target.value) })}>
        {years.map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
      <select className="input" aria-label={`${label} month`} value={parts.m} onChange={(e) => set({ m: Number(e.target.value) })}>
        {months.map((m, i) => <option key={m} value={i}>{m}</option>)}
      </select>
      <select className="input" aria-label={`${label} day`} value={parts.d} onChange={(e) => set({ d: Number(e.target.value) })}>
        {Array.from({ length: daysInMonth(parts.y, parts.m, calendar) }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
      </select>
    </div>
  );
}

/** value: { preset, calendar: 'AD' | 'BS', from, to } with AD date keys; from/to are null for all dates. */
export default function DateRangeFilter({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [alignLeft, setAlignLeft] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const today = todayKey();
  const from = draft.from ?? today;
  const to = draft.to ?? today;
  const invalid = from > to;
  const summary = draft.preset === 'all' ? 'All dates' : `${formatDate(`${from}T12:00:00`)} → ${formatDate(`${to}T12:00:00`)}`;

  const setCalendar = (calendar) => setDraft((d) => ({ ...d, calendar, ...(d.preset === 'custom' ? {} : presetRange(d.preset, calendar)) }));
  const setDate = (patch) => setDraft((d) => ({ ...d, preset: 'custom', from, to, ...patch }));
  const apply = () => {
    try {
      window.localStorage.setItem(CALENDAR_KEY, draft.calendar);
    } catch {
      // Storage blocked: the choice lasts for this visit.
    }
    onChange(draft);
    setOpen(false);
  };

  // Open towards whichever side has room for the panel.
  const toggle = () => {
    setDraft(value);
    setAlignLeft(ref.current.getBoundingClientRect().left + PANEL_WIDTH <= window.innerWidth - 16);
    setOpen((o) => !o);
  };

  return (
    <div className="range-filter" ref={ref}>
      <button type="button" className="btn" aria-haspopup="dialog" aria-expanded={open} onClick={toggle}>
        <CalendarDays size={16} /> {rangeLabel(value)} <ChevronDown size={15} />
      </button>
      {open && (
        <div className={`range-pop ${alignLeft ? 'is-left' : ''}`} role="dialog" aria-label="Choose dates">
          <div className="range-presets">
            {RANGE_PRESETS.map((p) => (
              <button
                key={p.key}
                type="button"
                aria-pressed={draft.preset === p.key}
                className={draft.preset === p.key ? 'active' : ''}
                onClick={() => setDraft((d) => ({ ...d, preset: p.key, ...presetRange(p.key, d.calendar) }))}
              >
                <Check size={16} /> {p.label}
              </button>
            ))}
          </div>
          <div className="range-custom">
            <Segmented small label="Calendar" value={draft.calendar} onChange={setCalendar} options={[{ key: 'AD', label: 'AD' }, { key: 'BS', label: 'BS' }]} />
            <DateSelects label="From" value={from} calendar={draft.calendar} onChange={(key) => setDate({ from: key })} />
            <span className="range-arrow" aria-hidden="true">→</span>
            <DateSelects label="To" value={to} calendar={draft.calendar} onChange={(key) => setDate({ to: key })} />
            <div className={invalid ? 'field-error' : 'muted-text'}>{invalid ? 'The end date is before the start date.' : summary}</div>
            <div className="range-foot">
              <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={apply} disabled={invalid}>Apply</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
