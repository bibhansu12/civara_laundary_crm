import { useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, UserCog, Banknote, Power, Phone } from 'lucide-react';
import Card from '../components/common/Card';
import StatusBadge from '../components/common/StatusBadge';
import FormModal from '../components/common/FormModal';
import { PageHeader, ChipTabs, EmptyState, Avatar } from '../components/common/ui';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { useAuth } from '../hooks/useAuth';
import { ROLES, ROLE_LABEL } from '../utils/constants';
import { dateKey, digitsOnly, formatCurrency, formatDate } from '../utils/format';

export default function StaffPage() {
  const { db, add, update, remove } = useStore();
  const ui = useUI();
  const { user } = useAuth();
  const [role, setRole] = useState('all');
  const [form, setForm] = useState(null);
  const month = dateKey().slice(0, 7);

  const stats = useMemo(() => {
    const s = {};
    db.staff.forEach((m) => { s[m.id] = { present: 0, half: 0, leave: 0, absent: 0, handled: 0, salaryPaid: 0 }; });
    db.attendance.filter((a) => a.date.startsWith(month)).forEach((a) => { if (s[a.staffId]) s[a.staffId][a.status] += 1; });
    db.orders.forEach((o) => o.history.forEach((h) => { if (s[h.by] && dateKey(h.at).startsWith(month)) s[h.by].handled += 1; }));
    db.expenses.filter((e) => e.category === 'Salary' && !e.payFor && e.date.startsWith(month) && e.staffId).forEach((e) => { if (s[e.staffId]) s[e.staffId].salaryPaid += e.amount; });
    return s;
  }, [db.staff, db.attendance, db.orders, db.expenses, month]);

  const rows = db.staff.filter((s) => role === 'all' || (role === 'inactive' ? !s.active : s.role === role && s.active));
  const tabs = [
    { key: 'all', label: 'All', count: db.staff.length },
    ...ROLES.map((r) => ({ key: r.key, label: r.label, count: db.staff.filter((s) => s.role === r.key && s.active).length })),
    { key: 'inactive', label: 'Inactive', count: db.staff.filter((s) => !s.active).length },
  ];
  const payroll = db.staff.filter((s) => s.active).reduce((a, s) => a + Number(s.salary || 0), 0);
  const loginCount = db.staff.filter((s) => s.active && s.email).length;

  const fields = [
    { key: 'name', label: 'Full name *', required: true },
    { key: 'phone', label: 'Mobile *', required: true, type: 'tel' },
    { key: 'role', label: 'Role', type: 'select', options: ROLES.filter((r) => r.key !== 'owner' || form?.item?.role === 'owner').map((r) => ({ value: r.key, label: r.label })), hint: 'The role decides what this person can open. Riders, warehouse and washing staff see only their own portal.' },
    { key: 'salary', label: 'Monthly salary (Rs)', type: 'number', min: 0, hint: 'A rider without a salary is paid by work (Services & prices › Rider pay).' },
    { key: 'joinedOn', label: 'Joined on', type: 'date' },
    { key: 'email', label: 'Login email', type: 'email', placeholder: 'name@civara.com', hint: 'Optional — add an email + password to let this person sign in.' },
    { key: 'password', label: form?.item?.email ? 'New password' : 'Login password', type: 'password', placeholder: form?.item?.email ? 'Leave blank to keep current' : 'At least 6 characters', hint: 'Required when adding a login; blank keeps the current password.' },
    { key: 'active', label: 'Active (on the team)', type: 'toggle', span: 2 },
  ];

  const save = (v) => {
    const phone = digitsOnly(v.phone);
    if (phone.length !== 10) return 'Enter a 10-digit mobile number.';
    if (form.item?.id === user.id && !v.active) return 'You cannot deactivate your own account.';
    if (form.item?.role === 'owner' && v.role !== 'owner' && db.staff.filter((s) => s.role === 'owner' && s.active).length === 1) return 'Keep at least one owner.';
    const email = (v.email || '').trim().toLowerCase();
    const password = v.password || '';
    const hadLogin = Boolean(form.item?.email);
    if (form.item?.role === 'owner' && !email) return 'Owner accounts need a login email.';
    if (email && !/^\S+@\S+\.\S{2,}$/.test(email)) return 'Enter a valid email address.';
    if (email && !hadLogin && password.length < 6) return 'Set a password (at least 6 characters) to allow sign-in.';
    if (password && !email) return 'Enter a login email for this password.';
    if (password && password.length < 6) return 'Password must be at least 6 characters.';
    const data = { name: v.name, phone, role: v.role, salary: Number(v.salary || 0), joinedOn: v.joinedOn, active: v.active };
    if (form.item) {
      if (hadLogin && !email) {
        data.email = '';
        data.password = '';
      } else if (email) {
        data.email = email;
        if (password) data.password = password;
      }
      update('staff', form.item.id, data);
      ui.toast('Staff updated');
    } else {
      if (email) {
        data.email = email;
        data.password = password;
      }
      add('staff', data, 'stf');
      ui.toast(`${v.name} added`);
    }
    return null;
  };

  const del = async (s) => {
    if (s.id === user.id) {
      ui.toast('You cannot delete yourself.', 'warning');
      return;
    }
    const used = db.orders.some((o) => o.createdBy === s.id || o.history.some((h) => h.by === s.id));
    if (used) {
      const ok = await ui.confirm({ title: `${s.name} has order history`, message: 'Deactivate instead? They stay on record and can no longer be assigned new work.', confirmLabel: 'Deactivate', tone: 'primary' });
      if (ok) update('staff', s.id, { active: false });
      return;
    }
    const ok = await ui.confirm({ title: `Delete ${s.name}?`, confirmLabel: 'Delete' });
    if (!ok) return;
    remove('staff', s.id);
    ui.toast('Staff deleted', 'warning');
  };

  const paySalary = async (s) => {
    const st = stats[s.id];
    const days = st.present + st.half * 0.5;
    const amount = await ui.prompt({
      title: `Pay salary · ${s.name}`,
      message: `Monthly ${formatCurrency(s.salary)} · ${days} days worked this month${st.salaryPaid ? ` · ${formatCurrency(st.salaryPaid)} already paid` : ''}.`,
      label: 'Amount (Rs)',
      defaultValue: String(Math.max(0, s.salary - st.salaryPaid)),
      confirmLabel: 'Record payment',
      required: true,
    });
    if (!amount) return;
    const value = Number(amount);
    if (!value || value <= 0) {
      ui.toast('Enter a valid amount.', 'error');
      return;
    }
    add('expenses', { date: dateKey(), category: 'Salary', amount: value, method: 'bank', paidTo: s.name, staffId: s.id, note: `Salary ${month}` }, 'exp');
    ui.toast(`${formatCurrency(value)} salary recorded for ${s.name}`);
  };

  return (
    <>
      <PageHeader
        title="Staff"
        subtitle={`${db.staff.filter((s) => s.active).length} active · ${loginCount} logins · monthly payroll ${formatCurrency(payroll)}`}
        actions={<button type="button" className="btn btn-primary" onClick={() => setForm({ item: null })}><Plus size={16} /> Add staff</button>}
      />
      <Card>
        <div className="orders-toolbar"><ChipTabs tabs={tabs} value={role} onChange={setRole} /></div>
        {rows.length === 0 ? <EmptyState icon={UserCog} title="Nobody here" /> : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Name</th><th>Phone</th><th>Role</th><th>Login</th><th className="num">Salary</th><th>Joined</th><th className="num">Days this month</th><th className="num">Order updates</th><th>Status</th><th /></tr>
              </thead>
              <tbody>
                {rows.map((s) => {
                  const st = stats[s.id];
                  return (
                    <tr key={s.id}>
                      <td>
                        <div className="cell-person">
                          <Avatar name={s.name} size="sm" />
                          <div>
                            <span className="strong">{s.name}</span>{s.id === user.id && <span className="mini-tag">You</span>}
                          </div>
                        </div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>{s.phone ? <a href={`tel:${s.phone}`}><Phone size={11} /> {s.phone}</a> : '—'}</td>
                      <td>{ROLE_LABEL[s.role]}</td>
                      <td>{s.email ? (<><span className="strong">{s.email}</span><div className="cell-sub">Can sign in</div></>) : (<span className="cell-sub">No login</span>)}</td>
                      <td className="num">{s.salary ? formatCurrency(s.salary) : '—'}{st.salaryPaid > 0 && <div className="cell-sub text-green">Paid {formatCurrency(st.salaryPaid)}</div>}</td>
                      <td>{formatDate(s.joinedOn)}</td>
                      <td className="num">{st.present + st.half * 0.5}{st.leave + st.absent > 0 && <div className="cell-sub">{st.leave} leave · {st.absent} absent</div>}</td>
                      <td className="num">{st.handled}</td>
                      <td><StatusBadge tone={s.active ? 'green' : 'gray'}>{s.active ? 'Active' : 'Inactive'}</StatusBadge></td>
                      <td className="row-actions">
                        {s.salary > 0 && s.active && <button type="button" className="btn btn-sm btn-soft" onClick={() => paySalary(s)}><Banknote size={14} /> Pay</button>}
                        <button type="button" className="icon-btn icon-btn-sm" title={s.active ? 'Deactivate' : 'Activate'} aria-label={s.active ? 'Deactivate' : 'Activate'} disabled={s.id === user.id} onClick={() => { update('staff', s.id, { active: !s.active }); ui.toast(s.active ? `${s.name} deactivated` : `${s.name} activated`); }}><Power size={14} /></button>
                        <button type="button" className="icon-btn icon-btn-sm" onClick={() => setForm({ item: s })} aria-label="Edit"><Pencil size={14} /></button>
                        <button type="button" className="icon-btn icon-btn-sm" onClick={() => del(s)} aria-label="Delete"><Trash2 size={14} /></button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {form && (
        <FormModal
          title={form.item ? `Edit ${form.item.name}` : 'Add staff member'}
          subtitle="Add a login email + password to create a user for this role. Each login gets its own separate workspace."
          fields={fields}
          initial={form.item ? { ...form.item, password: '' } : { role: 'counter', active: true, joinedOn: dateKey(), salary: 0, email: '', password: '' }}
          onSubmit={save}
          onClose={() => setForm(null)}
        />
      )}
    </>
  );
}
