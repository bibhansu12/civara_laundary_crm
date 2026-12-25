import { useState } from 'react';
import { Plus, Trash2, Pencil, ListChecks, Calendar } from 'lucide-react';
import Card from '../components/common/Card';
import StatusBadge from '../components/common/StatusBadge';
import FormModal from '../components/common/FormModal';
import { PageHeader, ChipTabs, EmptyState, SearchInput } from '../components/common/ui';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { useAuth } from '../hooks/useAuth';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { TASK_PRIORITY, TASK_PRIORITY_META, taskNeedsAccept } from '../utils/constants';
import { formatShortDate, todayKey } from '../utils/format';

export default function TasksPage() {
  const { db, add, update, remove } = useStore();
  const ui = useUI();
  const { user, can } = useAuth();
  const isManager = can('staff');
  const [filter, setFilter] = useState(isManager ? 'open' : 'mine');
  const [query, setQuery] = useState('');
  const [form, setForm] = useState(null);
  const today = todayKey();
  useAutoRefresh(); // riders answer on their own phone
  const nameOf = (id) => db.staff.find((s) => s.id === id)?.name;

  const matches = (t, f) => {
    if (f === 'open') return !t.done;
    if (f === 'mine') return !t.done && t.assigneeId === user.id;
    if (f === 'overdue') return !t.done && t.due && t.due < today;
    if (f === 'done') return t.done;
    return true;
  };
  const visibleAll = db.tasks.filter((t) => isManager || t.assigneeId === user.id || !t.assigneeId);
  const tabs = [
    { key: 'open', label: 'Open' },
    { key: 'mine', label: 'Mine' },
    { key: 'overdue', label: 'Overdue' },
    { key: 'done', label: 'Done' },
    { key: 'all', label: 'All' },
  ].map((t) => ({ ...t, count: visibleAll.filter((x) => matches(x, t.key)).length }));

  const q = query.trim().toLowerCase();
  const prioRank = { high: 0, medium: 1, low: 2 };
  const rows = visibleAll
    .filter((t) => matches(t, filter) && (!q || t.title.toLowerCase().includes(q)))
    .sort((a, b) => (a.done - b.done) || (prioRank[a.priority] - prioRank[b.priority]) || (a.due ?? '').localeCompare(b.due ?? ''));

  const staffOptions = [{ value: '', label: 'Unassigned' }, ...db.staff.filter((s) => s.active).map((s) => ({ value: s.id, label: s.name }))];
  const fields = [
    { key: 'title', label: 'Task *', required: true, span: 2, placeholder: 'e.g. Descale the steam boiler' },
    { key: 'assigneeId', label: 'Assign to', type: 'select', options: staffOptions },
    { key: 'due', label: 'Due date', type: 'date' },
    { key: 'priority', label: 'Priority', type: 'select', options: TASK_PRIORITY.map((p) => ({ value: p.key, label: p.label })) },
    { key: 'notes', label: 'Details', type: 'textarea', span: 2, rows: 2 },
  ];

  const save = (v) => {
    // A new rider has to answer first; the server sets the same.
    const fresh = v.assigneeId !== form.item?.assigneeId
      ? { assignedAt: db.staff.find((s) => s.id === v.assigneeId)?.role === 'rider' ? new Date().toISOString() : null, acceptedAt: null, rejected: null } : {};
    if (form.item) update('tasks', form.item.id, { ...v, ...fresh });
    else add('tasks', { ...v, ...fresh, done: false, createdAt: new Date().toISOString(), createdBy: user.id }, 'tsk');
    ui.toast(form.item ? 'Task updated' : 'Task added');
    return null;
  };

  const toggle = (t) => {
    update('tasks', t.id, { done: !t.done, doneAt: !t.done ? new Date().toISOString() : null });
    if (!t.done) ui.toast('Task completed');
  };

  return (
    <>
      <PageHeader
        title="Tasks"
        subtitle="Shop chores and follow-ups for the team."
        actions={<button type="button" className="btn btn-primary" onClick={() => setForm({ item: null })}><Plus size={16} /> Add task</button>}
      />
      <Card>
        <div className="orders-toolbar"><ChipTabs tabs={tabs} value={filter} onChange={setFilter} /></div>
        <div className="toolbar-row">
          <SearchInput value={query} onChange={setQuery} placeholder="Search tasks…" className="grow" />
          {filter === 'done' && rows.length > 0 && isManager && (
            <button type="button" className="btn btn-sm" onClick={async () => {
              if (await ui.confirm({ title: `Clear ${rows.length} completed tasks?`, confirmLabel: 'Clear' })) {
                rows.forEach((t) => remove('tasks', t.id));
                ui.toast('Completed tasks cleared', 'warning');
              }
            }}>Clear completed</button>
          )}
        </div>
        {rows.length === 0 ? <EmptyState icon={ListChecks} title="Nothing to do" text="Add a task to keep the team on track." /> : (
          <div className="task-list">
            {rows.map((t) => {
              const p = TASK_PRIORITY_META[t.priority] ?? TASK_PRIORITY_META.medium;
              const late = !t.done && t.due && t.due < today;
              return (
                <div key={t.id} className={`task-row ${t.done ? 'is-done' : ''}`}>
                  <input type="checkbox" className="task-check" checked={t.done} disabled={taskNeedsAccept(t)} title={taskNeedsAccept(t) ? 'The rider has to accept first' : undefined} onChange={() => toggle(t)} aria-label={`Mark ${t.title} ${t.done ? 'open' : 'done'}`} />
                  <div className="grow">
                    <div className="task-title">{t.title}</div>
                    <div className="cell-sub">
                      {nameOf(t.assigneeId) ?? 'Unassigned'}
                      {t.due && <span className={late ? 'text-red strong' : ''}> · <Calendar size={11} /> {t.due === today ? 'Today' : formatShortDate(t.due)}{late ? ' · overdue' : ''}</span>}
                      {t.notes && ` · ${t.notes}`}
                    </div>
                    {t.rejected && <div className="cell-sub text-red">{nameOf(t.rejected.riderId) ?? 'The rider'} rejected this{t.rejected.reason && `: ${t.rejected.reason}`}. Choose somebody else.</div>}
                  </div>
                  {!t.done && t.assignedAt && <StatusBadge tone={t.acceptedAt ? 'green' : 'amber'}>{t.acceptedAt ? 'Accepted' : 'Waiting for rider'}</StatusBadge>}
                  <StatusBadge tone={p.tone}>{p.label}</StatusBadge>
                  <button type="button" className="icon-btn icon-btn-sm" onClick={() => setForm({ item: t })} aria-label="Edit"><Pencil size={14} /></button>
                  {(isManager || t.createdBy === user.id) && (
                    <button type="button" className="icon-btn icon-btn-sm" onClick={async () => { if (await ui.confirm({ title: 'Delete this task?', confirmLabel: 'Delete' })) { remove('tasks', t.id); ui.toast('Task deleted', 'warning'); } }} aria-label="Delete"><Trash2 size={14} /></button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>
      {form && <FormModal title={form.item ? 'Edit task' : 'New task'} fields={fields} initial={form.item ?? { priority: 'medium', due: today, assigneeId: isManager ? '' : user.id }} onSubmit={save} onClose={() => setForm(null)} />}
    </>
  );
}
