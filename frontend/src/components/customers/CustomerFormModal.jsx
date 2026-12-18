import { useState } from 'react';
import { Modal } from '../common/Modal';
import { Field } from '../common/ui';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { digitsOnly } from '../../utils/format';

const TAGS = ['VIP', 'Corporate', 'Hotel / bulk', 'Student'];

export default function CustomerFormModal({ customer, defaults = {}, onSaved, onClose }) {
  const { db, add, update } = useStore();
  const { toast } = useUI();
  const isEdit = Boolean(customer);
  const [form, setForm] = useState(() => ({
    name: customer?.name ?? defaults.name ?? '',
    phone: customer?.phone ?? defaults.phone ?? '',
    email: customer?.email ?? '',
    address: customer?.address ?? '',
    area: customer?.area ?? '',
    notes: customer?.notes ?? '',
    tags: customer?.tags ?? [],
  }));
  const [errors, setErrors] = useState({});
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = (e) => {
    e.preventDefault();
    const next = {};
    const phone = digitsOnly(form.phone);
    if (!form.name.trim()) next.name = 'Name is required.';
    if (phone.length !== 10) next.phone = 'Enter a 10-digit mobile number.';
    else if (db.customers.some((c) => c.phone === phone && c.id !== customer?.id)) next.phone = 'Another customer already uses this number.';
    if (form.email && !/^\S+@\S+\.\S+$/.test(form.email)) next.email = 'This email looks wrong.';
    setErrors(next);
    if (Object.keys(next).length) return;

    const data = { ...form, name: form.name.trim(), phone, email: form.email.trim() };
    let saved;
    if (isEdit) {
      saved = update('customers', customer.id, data);
      toast('Customer updated');
    } else {
      saved = add('customers', { ...data, wallet: 0, points: 0, createdAt: new Date().toISOString() }, 'cus');
      toast(`${saved.name} added`);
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
          <button type="submit" form="customer-form" className="btn btn-primary">{isEdit ? 'Save changes' : 'Add customer'}</button>
        </>
      }
    >
      <form id="customer-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label="Full name *" error={errors.name}>
          <input className="input" value={form.name} onChange={set('name')} placeholder="e.g. Aarav Sharma" />
        </Field>
        <Field label="Mobile number *" error={errors.phone}>
          <input className="input" inputMode="numeric" value={form.phone} onChange={set('phone')} placeholder="10-digit number" maxLength={14} />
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
