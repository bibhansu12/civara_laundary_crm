import { useMemo, useRef, useState } from 'react';
import {
  Store, Receipt, Clock, MessageSquare, ShieldCheck, Database, Plus, Trash2, Download, Upload, RotateCcw, Eraser, Lock, KeyRound,
} from 'lucide-react';
import Card from '../components/common/Card';
import { PageHeader, ChipTabs, Field, Toggle, MiniStat } from '../components/common/ui';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { useAuth } from '../hooks/useAuth';
import { DEFAULT_SETTINGS } from '../data/seed';
import { ROLES, ROLE_LABEL, PERMISSION_KEYS } from '../utils/constants';
import { TEMPLATE_LABELS, fillTemplate } from '../utils/messages';
import { dateKey, formatDate, todayKey } from '../utils/format';
import { downloadJSON } from '../utils/csv';
import { apiGet } from '../services/api';

const TABS = [
  { key: 'shop', label: 'Shop details' },
  { key: 'billing', label: 'Billing & tax' },
  { key: 'slots', label: 'Pickup slots' },
  { key: 'templates', label: 'Message templates' },
  { key: 'access', label: 'Roles & access' },
  { key: 'account', label: 'My account' },
  { key: 'backup', label: 'Backup & data' },
];

const TEMPLATE_KEYS = ['received', 'ready', 'out', 'delivered', 'reminder'];
const TEMPLATE_HINT = 'Placeholders: {name}, {order}, {total}, {balance}, {due}, {pieces}, {shop}';

/* ------------------------------------------------------------------ */
/* Shop details                                                        */
/* ------------------------------------------------------------------ */
function ShopForm() {
  const { db, updateSettings } = useStore();
  const ui = useUI();
  const saved = db.settings.shop;
  const [draft, setDraft] = useState(() => ({ ...saved }));
  const [errors, setErrors] = useState({});

  const set = (key, value) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const discard = () => {
    setDraft({ ...db.settings.shop });
    setErrors({});
  };

  const save = (e) => {
    e.preventDefault();
    const next = {};
    if (!draft.name?.trim()) next.name = 'Shop name is required.';
    if (draft.email?.trim() && !/^\S+@\S+\.\S+$/.test(draft.email.trim())) next.email = 'Enter a valid email address.';
    if (draft.openAt && draft.closeAt && draft.closeAt <= draft.openAt) next.closeAt = 'Closing time must be after opening time.';
    setErrors(next);
    if (Object.keys(next).length) return;
    updateSettings('shop', {
      ...draft,
      name: draft.name.trim(),
      branch: (draft.branch ?? '').trim(),
      phone: (draft.phone ?? '').trim(),
      email: (draft.email ?? '').trim(),
      address: (draft.address ?? '').trim(),
      gstin: (draft.gstin ?? '').trim().toUpperCase(),
    });
    ui.toast('Shop details saved');
  };

  return (
    <form className="form-stack" onSubmit={save} noValidate>
      <div className="form-grid">
        <Field label="Shop name *" htmlFor="shop-name" error={errors.name}>
          <input id="shop-name" className="input" value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="Civara Laundry" />
        </Field>
        <Field label="Branch / outlet" htmlFor="shop-branch">
          <input id="shop-branch" className="input" value={draft.branch} onChange={(e) => set('branch', e.target.value)} placeholder="Koramangala" />
        </Field>
        <Field label="Phone" htmlFor="shop-phone">
          <input id="shop-phone" className="input" type="tel" value={draft.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+91 80 4567 8910" />
        </Field>
        <Field label="Email" htmlFor="shop-email" error={errors.email}>
          <input id="shop-email" className="input" type="email" value={draft.email} onChange={(e) => set('email', e.target.value)} placeholder="hello@civaralaundry.com" />
        </Field>
        <Field label="Address" htmlFor="shop-address" className="span-2">
          <textarea id="shop-address" className="input textarea" rows={2} value={draft.address} onChange={(e) => set('address', e.target.value)} placeholder="Street, area, city, PIN" />
        </Field>
        <Field label="GSTIN" htmlFor="shop-gstin" hint="Printed on receipts and invoices.">
          <input id="shop-gstin" className="input code-font" value={draft.gstin} onChange={(e) => set('gstin', e.target.value)} placeholder="29ABCDE1234F1Z5" />
        </Field>
        <div className="form-grid">
          <Field label="Opens at" htmlFor="shop-open">
            <input id="shop-open" className="input" type="time" value={draft.openAt} onChange={(e) => set('openAt', e.target.value)} />
          </Field>
          <Field label="Closes at" htmlFor="shop-close" error={errors.closeAt}>
            <input id="shop-close" className="input" type="time" value={draft.closeAt} onChange={(e) => set('closeAt', e.target.value)} />
          </Field>
        </div>
      </div>
      <div className="form-actions">
        <button type="button" className="btn" onClick={discard}>Discard</button>
        <button type="submit" className="btn btn-primary">Save shop details</button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Billing & tax                                                       */
/* ------------------------------------------------------------------ */
const BILLING_NUMBERS = [
  { key: 'nextNumber', label: 'Next order number', min: 1, step: 1, hint: 'Used for the next order created at the counter.' },
  { key: 'taxRate', label: 'Tax rate (%)', min: 0, max: 100, step: 0.1 },
  { key: 'expressPct', label: 'Express surcharge (%)', min: 0, max: 100, step: 1, hint: 'Added on top of the order subtotal for express orders.' },
  { key: 'deliveryCharge', label: 'Delivery charge', min: 0, step: 1, hint: 'Applied when an order has pickup or delivery.' },
  { key: 'freeDeliveryAbove', label: 'Free delivery above', min: 0, step: 1, hint: 'Subtotal at which delivery becomes free.' },
  { key: 'defaultTurnaround', label: 'Default turnaround (days)', min: 1, max: 30, step: 1 },
  { key: 'loyaltyEarnPer100', label: 'Loyalty points per 100 spent', min: 0, step: 1 },
  { key: 'pointValue', label: 'Value of 1 point', min: 0, step: 1 },
];

function BillingForm() {
  const { db, updateSettings } = useStore();
  const ui = useUI();
  const saved = db.settings.billing;
  const initDraft = () => {
    const d = { ...saved };
    BILLING_NUMBERS.forEach((f) => { d[f.key] = String(saved[f.key] ?? ''); });
    return d;
  };
  const [draft, setDraft] = useState(initDraft);
  const [errors, setErrors] = useState({});

  const set = (key, value) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const discard = () => {
    setDraft(initDraft());
    setErrors({});
  };

  const save = (e) => {
    e.preventDefault();
    const next = {};
    const prefix = (draft.prefix ?? '').trim().toUpperCase();
    if (!prefix) next.prefix = 'Order prefix is required.';
    if (!/^[A-Z0-9]+$/.test(prefix) && prefix) next.prefix = 'Use letters and numbers only.';
    BILLING_NUMBERS.forEach((f) => {
      const raw = String(draft[f.key] ?? '').trim();
      const value = Number(raw);
      if (raw === '' || Number.isNaN(value)) next[f.key] = 'Enter a number.';
      else if (f.min !== undefined && value < f.min) next[f.key] = `Must be at least ${f.min}.`;
      else if (f.max !== undefined && value > f.max) next[f.key] = `Must be at most ${f.max}.`;
    });
    setErrors(next);
    if (Object.keys(next).length) return;
    const patch = {
      prefix,
      taxEnabled: Boolean(draft.taxEnabled),
      taxLabel: (draft.taxLabel ?? '').trim() || 'GST',
    };
    BILLING_NUMBERS.forEach((f) => {
      const value = Number(draft[f.key]);
      patch[f.key] = f.key === 'nextNumber' || f.key === 'defaultTurnaround' ? Math.round(value) : value;
    });
    updateSettings('billing', patch);
    setDraft((d) => ({
      ...d,
      prefix,
      taxLabel: patch.taxLabel,
      ...Object.fromEntries(BILLING_NUMBERS.map((f) => [f.key, String(patch[f.key])])),
    }));
    ui.toast('Billing settings saved');
  };

  return (
    <form className="form-stack" onSubmit={save} noValidate>
      <div className="form-grid">
        <Field label="Order prefix *" htmlFor="bill-prefix" error={errors.prefix} hint={`Next order: ${(draft.prefix || 'CIV').toUpperCase()}-${draft.nextNumber || '1001'}`}>
          <input id="bill-prefix" className="input code-font" value={draft.prefix} onChange={(e) => set('prefix', e.target.value)} placeholder="CIV" />
        </Field>
        <Field label="Tax label" htmlFor="bill-taxlabel" hint="Shown on bills, e.g. GST or VAT.">
          <input id="bill-taxlabel" className="input" value={draft.taxLabel} onChange={(e) => set('taxLabel', e.target.value)} placeholder="GST" />
        </Field>
        <div className="span-2">
          <Toggle
            checked={draft.taxEnabled}
            onChange={(v) => set('taxEnabled', v)}
            label="Charge tax on orders"
            description="When off, no tax line is added to new orders and receipts."
          />
        </div>
        {BILLING_NUMBERS.map((f) => (
          <Field key={f.key} label={f.label} htmlFor={`bill-${f.key}`} error={errors[f.key]} hint={f.hint}>
            <input
              id={`bill-${f.key}`}
              className="input"
              type="number"
              inputMode="decimal"
              min={f.min}
              max={f.max}
              step={f.step}
              value={draft[f.key]}
              onChange={(e) => set(f.key, e.target.value)}
            />
          </Field>
        ))}
      </div>
      <div className="form-actions">
        <button type="button" className="btn" onClick={discard}>Discard</button>
        <button type="submit" className="btn btn-primary">Save billing settings</button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Pickup slots                                                        */
/* ------------------------------------------------------------------ */
function SlotsForm() {
  const { db, updateSettings } = useStore();
  const ui = useUI();
  const [slots, setSlots] = useState(() => [...(db.settings.slots ?? [])]);
  const [error, setError] = useState('');

  const change = (index, value) => {
    setSlots((list) => list.map((s, i) => (i === index ? value : s)));
    setError('');
  };
  const add = () => {
    setSlots((list) => [...list, '']);
    setError('');
  };
  const remove = (index) => {
    setSlots((list) => list.filter((_, i) => i !== index));
    setError('');
  };

  const discard = () => {
    setSlots([...(db.settings.slots ?? [])]);
    setError('');
  };

  const save = (e) => {
    e.preventDefault();
    const cleaned = slots.map((s) => s.trim()).filter(Boolean);
    if (cleaned.length === 0) {
      setError('Add at least one pickup slot.');
      return;
    }
    if (new Set(cleaned).size !== cleaned.length) {
      setError('Each slot should be unique.');
      return;
    }
    updateSettings('slots', cleaned);
    setSlots(cleaned);
    setError('');
    ui.toast('Pickup slots saved');
  };

  return (
    <form className="form-stack" onSubmit={save} noValidate>
      <p className="settings-note">These time windows appear when booking pickups and deliveries. Use a clear format like <strong>10:00 - 12:00</strong>.</p>
      <div className="slot-list">
        {slots.map((slot, index) => (
          <div className="input-row" key={index}>
            <input
              className="input grow"
              value={slot}
              onChange={(e) => change(index, e.target.value)}
              placeholder="e.g. 14:00 - 16:00"
              aria-label={`Pickup slot ${index + 1}`}
            />
            <button
              type="button"
              className="icon-btn btn-ghost-danger"
              onClick={() => remove(index)}
              aria-label={`Remove slot ${index + 1}`}
              title="Remove slot"
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
        {slots.length === 0 && <div className="empty-state">No pickup slots yet. Add one to start taking bookings.</div>}
      </div>
      {error && <span className="field-error">{error}</span>}
      <div className="form-actions">
        <button type="button" className="btn" onClick={add}><Plus size={16} /> Add slot</button>
        <span className="spacer" />
        <button type="button" className="btn" onClick={discard}>Discard</button>
        <button type="submit" className="btn btn-primary">Save pickup slots</button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Message templates                                                   */
/* ------------------------------------------------------------------ */
function TemplatesForm() {
  const { db, updateSettings } = useStore();
  const ui = useUI();
  const savedTemplates = db.settings.templates ?? {};
  const savedFooter = db.settings.receiptFooter ?? '';
  const [templates, setTemplates] = useState(() => Object.fromEntries(TEMPLATE_KEYS.map((k) => [k, savedTemplates[k] ?? ''])));
  const [footer, setFooter] = useState(savedFooter);
  const [errors, setErrors] = useState({});

  const sampleOrder = {
    number: `${db.settings.billing.prefix}-${db.settings.billing.nextNumber}`,
    total: 640,
    paid: 200,
    dueAt: new Date().toISOString(),
    totals: { pieces: 4 },
  };
  const preview = (key, text) => fillTemplate(text, {
    customer: { name: 'Priya Sharma' },
    order: sampleOrder,
    settings: db.settings,
  });

  const set = (key, value) => {
    setTemplates((t) => ({ ...t, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const discard = () => {
    const current = db.settings.templates ?? {};
    setTemplates(Object.fromEntries(TEMPLATE_KEYS.map((k) => [k, current[k] ?? ''])));
    setFooter(db.settings.receiptFooter ?? '');
    setErrors({});
  };

  const save = (e) => {
    e.preventDefault();
    const next = {};
    TEMPLATE_KEYS.forEach((k) => {
      if (!templates[k]?.trim()) next[k] = 'Template cannot be empty.';
    });
    setErrors(next);
    if (Object.keys(next).length) return;
    const cleaned = Object.fromEntries(TEMPLATE_KEYS.map((k) => [k, templates[k].trim()]));
    updateSettings('templates', cleaned);
    updateSettings(null, { receiptFooter: footer.trim() });
    setTemplates(cleaned);
    setFooter(footer.trim());
    ui.toast('Message templates saved');
  };

  return (
    <form className="form-stack" onSubmit={save} noValidate>
      <p className="settings-note">Templates are pre-filled when you message a customer. {TEMPLATE_HINT}</p>
      {TEMPLATE_KEYS.map((key) => (
        <Field key={key} label={TEMPLATE_LABELS[key]} htmlFor={`tpl-${key}`} error={errors[key]}>
          <textarea
            id={`tpl-${key}`}
            className="input textarea"
            rows={2}
            value={templates[key]}
            onChange={(e) => set(key, e.target.value)}
          />
          {templates[key]?.trim() && (
            <div className="template-preview">
              <span>Preview</span>
              <p>{preview(key, templates[key])}</p>
            </div>
          )}
        </Field>
      ))}
      <Field label="Receipt footer" htmlFor="tpl-footer" hint="Printed at the bottom of every bill and receipt.">
        <textarea id="tpl-footer" className="input textarea" rows={2} value={footer} onChange={(e) => setFooter(e.target.value)} placeholder="Thank you for your business!" />
      </Field>
      <div className="form-actions">
        <button type="button" className="btn" onClick={discard}>Discard</button>
        <button type="submit" className="btn btn-primary">Save templates</button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Roles & access                                                      */
/* ------------------------------------------------------------------ */
function AccessPanel() {
  const { db, updateSettings } = useStore();
  const ui = useUI();
  const { user } = useAuth();
  const roles = useMemo(() => ROLES.filter((r) => r.key !== 'owner'), []);
  const savedSnapshot = () => {
    const p = db.settings.permissions ?? {};
    return Object.fromEntries(roles.map((r) => [r.key, Array.isArray(p[r.key]) ? [...p[r.key]].sort() : []]));
  };
  const [perms, setPerms] = useState(savedSnapshot);
  const dirty = JSON.stringify(Object.fromEntries(roles.map((r) => [r.key, [...(perms[r.key] ?? [])].sort()]))) !== JSON.stringify(savedSnapshot());

  const toggle = (role, key) => {
    setPerms((p) => {
      const cur = new Set(p[role] ?? []);
      if (cur.has(key)) cur.delete(key);
      else cur.add(key);
      return { ...p, [role]: [...cur] };
    });
  };

  const restoreDefaults = async () => {
    const ok = await ui.confirm({
      title: 'Restore default access?',
      message: 'Role permissions go back to the recommended defaults. Nothing changes until you press Save access.',
      confirmLabel: 'Restore defaults',
      tone: 'primary',
    });
    if (!ok) return;
    const defaults = DEFAULT_SETTINGS.permissions;
    setPerms(Object.fromEntries(roles.map((r) => [r.key, [...(defaults[r.key] ?? [])]])));
  };

  const save = async (e) => {
    e.preventDefault();
    if (user && user.role !== 'owner') {
      const nextKeys = perms[user.role] ?? [];
      if (!nextKeys.includes('settings')) {
        const ok = await ui.confirm({
          title: 'Remove your own Settings access?',
          message: 'After saving, you will no longer be able to open Settings or change access. The owner can restore it for your role.',
          confirmLabel: 'Save anyway',
          tone: 'danger',
        });
        if (!ok) return;
      }
    }
    const next = { owner: ['*'] };
    roles.forEach((r) => {
      const allowed = new Set(perms[r.key] ?? []);
      next[r.key] = PERMISSION_KEYS.map((p) => p.key).filter((key) => allowed.has(key));
    });
    updateSettings('permissions', next);
    setPerms(savedSnapshot);
    ui.toast('Roles & access saved');
  };

  return (
    <form className="form-stack" onSubmit={save}>
      <p className="settings-note">
        Choose which modules each role can open. Every login has its own separate workspace and data; the role decides which modules this user can open. Owners always have full access. Changes take effect immediately.
      </p>
      <div className="table-wrap">
        <table className="table perm-table">
          <thead>
            <tr>
              <th>Module</th>
              {roles.map((r) => (
                <th key={r.key} className="perm-role-head">
                  {r.label}
                  {user?.role === r.key && <span className="mini-tag">You</span>}
                </th>
              ))}
              <th className="perm-role-head">Owner</th>
            </tr>
          </thead>
          <tbody>
            {PERMISSION_KEYS.map((p) => (
              <tr key={p.key}>
                <td className="strong">{p.label}</td>
                {roles.map((r) => (
                  <td key={r.key} className="perm-cell">
                    <input
                      type="checkbox"
                      checked={(perms[r.key] ?? []).includes(p.key)}
                      onChange={() => toggle(r.key, p.key)}
                      aria-label={`${r.label}: ${p.label}`}
                    />
                  </td>
                ))}
                <td className="perm-cell">
                  <input type="checkbox" checked disabled readOnly aria-label={`Owner: ${p.label} (always allowed)`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="form-actions">
        <button type="button" className="btn" onClick={restoreDefaults}>Restore defaults</button>
        <span className="spacer" />
        {dirty && <span className="muted-text">Unsaved changes</span>}
        <button type="submit" className="btn btn-primary" disabled={!dirty}>Save access</button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Admin account                                                       */
/* ------------------------------------------------------------------ */
export function AccountPanel() {
  const { user, updateAccount } = useAuth();
  const ui = useUI();
  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    if (busy) return;
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (cleanName.length < 2) return setError('Enter your full name.');
    if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) return setError('Enter a valid email address.');
    const payload = {};
    if (cleanName !== user.name) payload.name = cleanName;
    if (cleanEmail !== (user.email ?? '').toLowerCase()) payload.email = cleanEmail;
    if (newPassword || confirm) {
      if (newPassword.length < 6) return setError('New password must be at least 6 characters.');
      if (newPassword !== confirm) return setError('New passwords do not match.');
      payload.newPassword = newPassword;
    }
    if (!Object.keys(payload).length) {
      setError('');
      ui.toast('Nothing to update', 'info');
      return undefined;
    }
    if (payload.email || payload.newPassword) {
      if (!currentPassword) return setError('Enter your current password to change your email or password.');
      payload.currentPassword = currentPassword;
    }
    setBusy(true);
    setError('');
    try {
      await updateAccount(payload);
      setCurrentPassword('');
      setNewPassword('');
      setConfirm('');
      ui.toast('Account updated');
    } catch (err) {
      setError(err?.message || 'Could not update account.');
    } finally {
      setBusy(false);
    }
    return undefined;
  };

  return (
    <form className="form-stack" onSubmit={save} noValidate>
      <p className="settings-note">
        Signed in as {user?.name} — {user?.roleLabel} ({user?.email}). Your name, email and password are used for signing in.
      </p>
      <div className="form-grid">
        <Field label="Full name *" htmlFor="acc-name">
          <input id="acc-name" className="input" value={name} onChange={(e) => { setName(e.target.value); setError(''); }} autoComplete="name" />
        </Field>
        <Field label="Email *" htmlFor="acc-email">
          <input id="acc-email" className="input" type="email" value={email} onChange={(e) => { setEmail(e.target.value); setError(''); }} autoComplete="email" />
        </Field>
        <Field label="Current password" htmlFor="acc-current" hint="Required to change your email or password.">
          <input id="acc-current" className="input" type="password" value={currentPassword} onChange={(e) => { setCurrentPassword(e.target.value); setError(''); }} autoComplete="current-password" />
        </Field>
        <div />
        <Field label="New password" htmlFor="acc-new" hint="At least 6 characters. Leave blank to keep your password.">
          <input id="acc-new" className="input" type="password" value={newPassword} onChange={(e) => { setNewPassword(e.target.value); setError(''); }} autoComplete="new-password" />
        </Field>
        <Field label="Confirm new password" htmlFor="acc-confirm">
          <input id="acc-confirm" className="input" type="password" value={confirm} onChange={(e) => { setConfirm(e.target.value); setError(''); }} autoComplete="new-password" />
        </Field>
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Save account'}</button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Backup & data                                                       */
/* ------------------------------------------------------------------ */
function BackupPanel() {
  const { db, importData, resetDemo, clearAll } = useStore();
  const ui = useUI();
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);

  const exportBackup = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const data = await apiGet('/admin/backup');
      downloadJSON(`civara-backup-${todayKey()}.json`, data);
      ui.toast('Backup downloaded');
    } catch (err) {
      ui.toast(err?.message || 'Could not export the backup.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      ui.toast('That file is not valid JSON.', 'error');
      return;
    }
    if (!data || data.version !== 2 || !Array.isArray(data.orders)) {
      ui.toast('This file is not a Civara backup.', 'error');
      return;
    }
    const ok = await ui.confirm({
      title: 'Import this backup?',
      message: `"${file.name}" will replace all data in your workspace - orders, customers, payments, staff and settings. Other accounts and logins are not affected.`,
      confirmLabel: 'Import backup',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await importData(data);
      ui.toast('Backup imported');
    } catch (err) {
      ui.toast(err?.message || 'Could not import this file.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const doReset = async () => {
    const ok = await ui.confirm({
      title: 'Reset to demo data?',
      message: 'Your workspace is replaced with a fresh set of demo orders, customers, payments and settings. Other accounts and login details are not changed. Download a backup first if you need it.',
      confirmLabel: 'Reset to demo',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await resetDemo();
      ui.toast('Demo data restored');
    } catch (err) {
      ui.toast(err?.message || 'Could not reset the demo data.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const doClear = async () => {
    const ok = await ui.confirm({
      title: 'Erase all business data?',
      message: 'Orders, customers, payments, expenses, attendance, tasks and messages are removed permanently from your workspace. Staff, services, prices, inventory and settings are kept. Other accounts are not affected.',
      confirmLabel: 'Erase everything',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await clearAll();
      ui.toast('All business data erased', 'warning');
    } catch (err) {
      ui.toast(err?.message || 'Could not erase the data.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="form-stack">
      <p className="settings-note">
        Your workspace data is stored on the Civara server in the MySQL database, separate from other accounts and not in this browser. Download a backup regularly, or export one before resetting, erasing or moving to another computer.
      </p>

      <div className="mini-stats mini-stats-wide">
        <MiniStat label="Orders" value={db.orders.length} />
        <MiniStat label="Customers" value={db.customers.length} />
        <MiniStat label="Payments" value={db.payments.length} />
        <MiniStat label="Expenses" value={db.expenses.length} />
        <MiniStat label="Staff" value={db.staff.length} />
      </div>

      <Card className="backup-card">
        <div className="panel-head">
          <h2 className="panel-title"><Download size={17} className="inline-icon" /> Backup</h2>
        </div>
        <p className="settings-note">
          Export a full JSON snapshot of your workspace ({formatDate(dateKey())}), or restore from a previous backup file. Backups contain workspace data only, never login passwords.
        </p>
        <div className="toolbar-row">
          <button type="button" className="btn btn-primary" onClick={exportBackup} disabled={busy}><Download size={16} /> Export backup</button>
          <button type="button" className="btn" onClick={() => fileRef.current?.click()} disabled={busy}><Upload size={16} /> Import backup</button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={onFile} />
        </div>
      </Card>

      <Card className="backup-card tone-red">
        <div className="panel-head">
          <h2 className="panel-title"><Lock size={17} className="inline-icon" /> Reset & erase</h2>
        </div>
        <p className="settings-note">These actions cannot be undone. Export a backup first if you might need the current data.</p>
        <div className="toolbar-row">
          <button type="button" className="btn" onClick={doReset} disabled={busy}><RotateCcw size={16} /> Reset to demo data</button>
          <button type="button" className="btn btn-ghost-danger" onClick={doClear} disabled={busy}><Eraser size={16} /> Erase all business data</button>
        </div>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */
const TAB_ICON = {
  shop: Store,
  billing: Receipt,
  slots: Clock,
  templates: MessageSquare,
  access: ShieldCheck,
  account: KeyRound,
  backup: Database,
};

export default function SettingsPage() {
  const [tab, setTab] = useState('shop');

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Shop details, billing rules, message templates, access and backups."
      />

      <div className="filter-tabs settings-tabs" role="tablist" aria-label="Settings sections">
        {TABS.map((t) => {
          const Icon = TAB_ICON[t.key];
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              className={`chip ${tab === t.key ? 'active' : ''}`}
              onClick={() => setTab(t.key)}
            >
              <Icon size={15} /> {t.label}
            </button>
          );
        })}
      </div>

      <Card>
        {tab === 'shop' && <ShopForm />}
        {tab === 'billing' && <BillingForm />}
        {tab === 'slots' && <SlotsForm />}
        {tab === 'templates' && <TemplatesForm />}
        {tab === 'access' && <AccessPanel />}
        {tab === 'account' && <AccountPanel />}
        {tab === 'backup' && <BackupPanel />}
      </Card>
    </>
  );
}
