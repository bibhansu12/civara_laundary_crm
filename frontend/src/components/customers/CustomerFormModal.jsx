import { useState } from 'react';
import { Modal } from '../common/Modal';
import { Field } from '../common/ui';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../hooks/useAuth';
import { digitsOnly, formatCurrency, tenDigitPhone, uid } from '../../utils/format';
import CustomerNameInput from './CustomerNameInput';
import MethodPicker from '../common/MethodPicker';
import { shopToday } from '../../utils/subscriptions';

const TAGS = ['VIP', 'Corporate', 'Hotel / bulk', 'Student'];

const cleanPhone = tenDigitPhone;

export default function CustomerFormModal({ customer, defaults = {}, onSaved, onClose }) {
  const { db, add, update, createSubscription } = useStore();
  const { toast } = useUI();
  const { can } = useAuth();
  const isEdit = Boolean(customer);
  const [form, setForm] = useState(() => ({
    name: customer?.name ?? defaults.name ?? '',
    phone: cleanPhone(customer?.phone ?? defaults.phone ?? ''),
    email: customer?.email ?? '',
    address: customer?.address ?? '',
    area: customer?.area ?? '',
    notes: customer?.notes ?? '',
    tags: customer?.tags ?? [],
  }));
  const plans = !isEdit && can('payments') ? db.plans.filter((p) => p.active) : [];
  const [plan, setPlan] = useState({ id: '', price: '', amount: '', method: 'cash' });
  const [subId] = useState(() => uid('sub'));
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const pickPlan = (id) => {
    const price = String(plans.find((p) => p.id === id)?.price ?? '');
    setPlan((p) => ({ ...p, id, price, amount: price }));
  };

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const next = {};
    const phone = digitsOnly(form.phone);
    if (!form.name.trim()) next.name = 'Name is required.';
    if (form.phone.trim() && phone.length !== 10) next.phone = 'Enter a 10-digit mobile number.';
    else if (phone && db.customers.some((c) => c.phone === phone && c.id !== customer?.id)) next.phone = 'Another customer already uses this number.';
    if (form.email && !/^\S+@\S+\.\S+$/.test(form.email)) next.email = 'This email looks wrong.';
    const price = Number(plan.price);
    const amount = Number(plan.amount || 0);
    if (plan.id && (plan.price === '' || !Number.isInteger(price) || price < 0)) next.price = 'Enter the plan money as a whole number.';
    else if (plan.id && (!Number.isInteger(amount) || amount < 0 || amount > price)) next.amount = `Enter a whole amount up to ${formatCurrency(price)}.`;
    setErrors(next);
    if (Object.keys(next).length) return;

    const data = { ...form, name: form.name.trim(), phone, email: form.email.trim() };
    let saved;
    if (isEdit) {
      saved = update('customers', customer.id, data);
      toast('Customer updated');
    } else {
      saved = add('customers', { ...data, wallet: 0, points: 0, createdAt: new Date().toISOString() }, 'cus');
      if (plan.id) {
        setSaving(true);
        try {
          await createSubscription({ id: subId, customerId: saved.id, planId: plan.id, startDate: shopToday(), price, amount, method: plan.method });
          toast(`${saved.name} added with a monthly plan`);
        } catch (err) {
          toast(`Plan not started: ${err.message}`, 'error');
        }
      } else {
        toast(`${saved.name} added`);
      }
    }
    onSaved?.(saved);
    onClose();
  };

  const areas = [...new Set(db.customers.map((c) => c.area).filter(Boolean))];

  return (
    <Modal
      open
      onClose={onClose}
      title={isEdit ? 'Edit customer' : 'New customer'}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" form="customer-form" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : isEdit ? 'Save changes' : plan.id ? 'Add customer & start plan' : 'Add customer'}</button>
        </>
      }
    >
      <form id="customer-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label="Full name *" error={errors.name}>
          <CustomerNameInput value={form.name} excludeId={customer?.id} onChange={(name) => setForm((f) => ({ ...f, name }))} onPick={(c) => setForm((f) => ({ ...f, name: c.name }))} placeholder="e.g. Aarav Sharma" />
        </Field>
        <Field label="Mobile number" error={errors.phone}>
          <input className="input" type="tel" inputMode="numeric" value={form.phone} onChange={(e) => { setErrors((x) => ({ ...x, phone: undefined })); setForm((f) => ({ ...f, phone: cleanPhone(e.target.value) })); }} placeholder="10-digit number, optional" />
        </Field>
        <Field label="Email" error={errors.email}>
          <input className="input" type="email" value={form.email} onChange={set('email')} placeholder="optional" />
        </Field>
        <Field label="Area / locality">
          <input className="input" list="area-list" value={form.area} onChange={set('area')} placeholder="e.g. HSR Layout" />
          <datalist id="area-list">{areas.map((a) => <option key={a} value={a} />)}</datalist>
        </Field>
        <Field label="Address" className="span-2">
          <textarea className="input textarea" rows={2} value={form.address} onChange={set('address')} placeholder="House no., street, landmark" />
        </Field>
        {plans.length > 0 && (
          <Field label="Monthly subscription" className="span-2">
            <div className="plan-options">
              <button type="button" aria-pressed={!plan.id} className={`plan-option ${plan.id ? '' : 'active'}`} onClick={() => pickPlan('')}>
                <span>No subscription</span>
                <strong>Per order</strong>
                <small>Billed normally</small>
              </button>
              {plans.map((p) => (
                <button key={p.id} type="button" aria-pressed={plan.id === p.id} className={`plan-option ${plan.id === p.id ? 'active' : ''}`} onClick={() => pickPlan(p.id)}>
                  <span>{p.name}</span>
                  <strong>{formatCurrency(p.price)}</strong>
                  <small>{p.kgLimit} kg · {p.pickupLimit} pickups</small>
                </button>
              ))}
            </div>
          </Field>
        )}
        {plan.id && (
          <>
            <Field label="Plan money (Rs)" error={errors.price}>
              <input className="input" type="number" min="0" value={plan.price} onChange={(e) => setPlan((p) => ({ ...p, price: e.target.value }))} />
            </Field>
            <Field label="Received now (Rs)" error={errors.amount} hint="The rest stays due on the plan">
              <input className="input" type="number" min="0" value={plan.amount} onChange={(e) => setPlan((p) => ({ ...p, amount: e.target.value }))} placeholder="0" />
            </Field>
            {Number(plan.amount) > 0 && (
              <Field label="Payment method" className="span-2">
                <MethodPicker value={plan.method} onChange={(method) => setPlan((p) => ({ ...p, method }))} noWallet />
              </Field>
            )}
          </>
        )}
        <Field label="Tags" className="span-2">
          <div className="tag-picker">
            {TAGS.map((t) => {
              const on = form.tags.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  className={`chip ${on ? 'active' : ''}`}
                  onClick={() => setForm((f) => ({ ...f, tags: on ? f.tags.filter((x) => x !== t) : [...f.tags, t] }))}
                >
                  {t}
                </button>
              );
            })}
          </div>
        </Field>
        <Field label="Notes" className="span-2">
          <textarea className="input textarea" rows={2} value={form.notes} onChange={set('notes')} placeholder="Preferences, instructions…" />
        </Field>
      </form>
    </Modal>
  );
}
