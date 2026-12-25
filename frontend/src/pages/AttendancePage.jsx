import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, LogIn, LogOut, CheckCheck, Download } from 'lucide-react';
import Card from '../components/common/Card';
import { PageHeader, Segmented, Avatar, MiniStat } from '../components/common/ui';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { useAuth } from '../hooks/useAuth';
import { ATTENDANCE_STATUS, ATTENDANCE_META, ROLE_LABEL } from '../utils/constants';
import { addDays, dateKey, formatDate, todayKey } from '../utils/format';
import { downloadPDF } from '../utils/pdf';

const nowHHMM = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export default function AttendancePage() {
  const { db, setAttendance } = useStore();
  const ui = useUI();
  const { user, can } = useAuth();
  const [view, setView] = useState('day');
  const [date, setDate] = useState(todayKey());
  const [month, setMonth] = useState(todayKey().slice(0, 7));
  const isManager = can('staff');
  const staff = db.staff.filter((s) => s.active && s.role !== 'owner' && (isManager || s.id === user.id));
  const rec = (staffId, d) => db.attendance.find((a) => a.staffId === staffId && a.date === d);

  const dayCounts = ATTENDANCE_STATUS.map((s) => ({ ...s, n: staff.filter((m) => rec(m.id, date)?.status === s.key).length }));
  const unmarked = staff.filter((m) => !rec(m.id, date)).length;

  const days = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    const count = new Date(y, m, 0).getDate();
    return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  }, [month]);

  const shiftMonth = (delta) => {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    setMonth(dateKey(d).slice(0, 7));
  };

  const markAll = () => {
    staff.forEach((m) => { if (!rec(m.id, date)) setAttendance(m.id, date, { status: 'present', in: date === todayKey() ? nowHHMM() : '09:00' }); });
    ui.toast('Everyone unmarked is now present');
  };

  const exportMonth = () => {
    downloadPDF(`attendance-${month}.pdf`, staff, [
      { label: 'Staff', value: (s) => s.name },
      { label: 'Role', value: (s) => ROLE_LABEL[s.role] },
      ...days.map((d) => ({ label: d.slice(8), value: (s) => ({ present: 'P', half: 'H', leave: 'L', absent: 'A' }[rec(s.id, d)?.status] ?? '') })),
      { label: 'Days worked', value: (s) => days.reduce((a, d) => a + ({ present: 1, half: 0.5 }[rec(s.id, d)?.status] ?? 0), 0) },
    ], { title: 'Attendance', shop: db.settings.shop });
    ui.toast('Attendance exported');
  };

  return (
    <>
      <PageHeader
        title="Attendance"
        subtitle="Daily check-in and check-out for the team."
        actions={<Segmented label="View" value={view} onChange={setView} options={[{ key: 'day', label: 'Daily' }, { key: 'month', label: 'Monthly' }]} />}
      />

      {view === 'day' && (
        <>
          <div className="toolbar-row">
            <div className="date-nav">
              <button type="button" className="icon-btn icon-btn-sm" onClick={() => setDate(dateKey(addDays(new Date(`${date}T12:00:00`), -1)))} aria-label="Previous day"><ChevronLeft size={16} /></button>
              <input type="date" className="input input-sm auto" value={date} max={todayKey()} onChange={(e) => e.target.value && setDate(e.target.value)} />
              <button type="button" className="icon-btn icon-btn-sm" disabled={date >= todayKey()} onClick={() => setDate(dateKey(addDays(new Date(`${date}T12:00:00`), 1)))} aria-label="Next day"><ChevronRight size={16} /></button>
              {date !== todayKey() && <button type="button" className="link-btn" onClick={() => setDate(todayKey())}>Today</button>}
            </div>
            <span className="grow" />
            {isManager && unmarked > 0 && <button type="button" className="btn btn-sm" onClick={markAll}><CheckCheck size={15} /> Mark {unmarked} unmarked present</button>}
          </div>

          <div className="mini-stats mini-stats-wide">
            {dayCounts.map((c) => <MiniStat key={c.key} label={c.label} value={c.n} tone={c.n ? c.tone : undefined} />)}
            <MiniStat label="Not marked" value={unmarked} />
          </div>

          <Card>
            <div className="att-list">
              {staff.map((m) => {
                const r = rec(m.id, date);
                return (
                  <div key={m.id} className="att-row">
                    <div className="cell-person grow">
                      <Avatar name={m.name} size="sm" />
                      <div>
                        <span className="strong">{m.name}</span>
                        <div className="cell-sub">{ROLE_LABEL[m.role]}</div>
                      </div>
                    </div>
                    <div className="att-status">
                      {ATTENDANCE_STATUS.map((s) => (
                        <button
                          key={s.key}
                          type="button"
                          disabled={!isManager}
                          className={`chip chip-sm ${r?.status === s.key ? `active tone-${s.tone} chip-tone` : ''}`}
                          onClick={() => setAttendance(m.id, date, { status: s.key, ...(s.key === 'leave' || s.key === 'absent' ? { in: '', out: '' } : {}) })}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                    <div className="att-times">
                      <label>In <input type="time" className="input input-sm" value={r?.in ?? ''} disabled={!isManager && m.id !== user.id} onChange={(e) => setAttendance(m.id, date, { in: e.target.value, status: r?.status ?? 'present' })} /></label>
                      <label>Out <input type="time" className="input input-sm" value={r?.out ?? ''} disabled={!isManager && m.id !== user.id} onChange={(e) => setAttendance(m.id, date, { out: e.target.value })} /></label>
                    </div>
                    {date === todayKey() && (
                      <div className="att-actions">
                        {!r?.in ? (
                          <button type="button" className="btn btn-sm btn-soft" onClick={() => { setAttendance(m.id, date, { status: 'present', in: nowHHMM() }); ui.toast(`${m.name} checked in`); }}><LogIn size={14} /> Check in</button>
                        ) : !r?.out ? (
                          <button type="button" className="btn btn-sm" onClick={() => { setAttendance(m.id, date, { out: nowHHMM() }); ui.toast(`${m.name} checked out`); }}><LogOut size={14} /> Check out</button>
                        ) : (
                          <span className="muted-text">Done</span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              {staff.length === 0 && <div className="empty-state">No staff to mark.</div>}
            </div>
          </Card>
        </>
      )}

      {view === 'month' && (
        <Card>
          <div className="toolbar-row">
            <div className="date-nav">
              <button type="button" className="icon-btn icon-btn-sm" onClick={() => shiftMonth(-1)} aria-label="Previous month"><ChevronLeft size={16} /></button>
              <strong>{new Date(`${month}-01T12:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</strong>
              <button type="button" className="icon-btn icon-btn-sm" onClick={() => shiftMonth(1)} disabled={month >= todayKey().slice(0, 7)} aria-label="Next month"><ChevronRight size={16} /></button>
            </div>
            <span className="grow" />
            <div className="legend">
              {ATTENDANCE_STATUS.map((s) => <span key={s.key} className={`legend-item tone-${s.tone}`}><span className="att-cell is-filled" />{s.label}</span>)}
            </div>
            <button type="button" className="btn btn-sm" onClick={exportMonth}><Download size={15} /> Export</button>
          </div>
          <div className="table-wrap">
            <table className="table att-grid">
              <thead>
                <tr>
                  <th>Staff</th>
                  {days.map((d) => <th key={d} className="att-day">{Number(d.slice(8))}</th>)}
                  <th className="num">Worked</th>
                </tr>
              </thead>
              <tbody>
                {staff.map((m) => {
                  const worked = days.reduce((a, d) => a + ({ present: 1, half: 0.5 }[rec(m.id, d)?.status] ?? 0), 0);
                  return (
                    <tr key={m.id}>
                      <td className="strong">{m.name}</td>
                      {days.map((d) => {
                        const r = rec(m.id, d);
                        const meta = r ? ATTENDANCE_META[r.status] : null;
                        return (
                          <td key={d} className="att-day">
                            <button
                              type="button"
                              className={`att-cell ${meta ? `is-filled tone-${meta.tone}` : ''}`}
                              title={`${formatDate(d)} · ${meta?.label ?? 'Not marked'}${r?.in ? ` · ${r.in}–${r.out || '…'}` : ''}`}
                              disabled={d > todayKey()}
                              onClick={() => { setView('day'); setDate(d); }}
                              aria-label={`${m.name} ${d} ${meta?.label ?? 'not marked'}`}
                            />
                          </td>
                        );
                      })}
                      <td className="num strong">{worked}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
