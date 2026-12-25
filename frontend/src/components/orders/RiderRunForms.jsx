import { useState } from 'react';
import { Modal } from '../common/Modal';
import { Field, Toggle } from '../common/ui';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { digitsOnly, formatTime, tenDigitPhone, todayKey, uid, formatSlot } from '../../utils/format';
import CustomerNameInput from '../customers/CustomerNameInput';

/**
 * A rider's own login: a customer called them directly, often with the clothes already in hand.
 * The shop (assign): sends the rider to collect from the customer; the rider marks it picked up later.
 * Only the number of clothes is known; the shop weighs and prices them.
 */
export function AddPickupModal({ riderId, riders, assign = false, initial = {}, onSaved, onClose }) {
  const { db, orderCode, addRiderRun } = useStore();
  const ui = useUI();
  const [id] = useState(() => uid('ord')); // the same id on a retry, so weak signal never books it twice
  const [form, setForm] = useState({
    name: '', address: '', pieces: '', kg: '', charge: '', collected: !assign, date: todayKey(), slot: db.settings.slots[0] ?? '', deliverBack: true, notes: '',
    ...initial, // phone, name, date and slot from a confirmed call; address, kg and notes from a website request
    phone: tenDigitPhone(initial.phone ?? ''),
  });
  // riders: the shop can send any rider; the one chosen on the Riders page is filled in.
  const [rider, setRider] = useState(riderId ?? (riders?.length === 1 ? riders[0].id : ''));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setError(''); };
  // The server attaches the pickup to the saved customer with this number, so show who that is.
  const saved = form.phone.length === 10 ? db.customers.find((c) => c.phone === form.phone) : null;
  const setPhone = (value) => {
    const phone = tenDigitPhone(value);
    const match = phone.length === 10 ? db.customers.find((c) => c.phone === phone) : null;
    set(match && !form.name.trim() ? { phone, name: match.name } : { phone });
  };

  const submit = async (e) => {
    e.preventDefault();
    const pieces = form.pieces === '' ? null : Number(form.pieces);
    const phone = digitsOnly(form.phone);
    if (!rider) return setError('Choose the rider.');
    if (phone.length !== 10) return setError('Enter a 10-digit mobile number.');
    if (!form.name.trim()) return setError('Enter the customer name.');
    if (form.collected && pieces === null) return setError('Count the clothes with the customer and enter the number.');
    if (pieces !== null && (!Number.isInteger(pieces) || pieces < 1 || pieces > 10000)) return setError('Enter the number of clothes as a whole number from 1 to 10000.');
    const kg = form.kg === '' ? null : Number(form.kg);
    if (kg !== null && (!Number.isFinite(kg) || kg < 0.1 || kg > 10000)) return setError('Enter the weight in kg, from 0.1 to 10000.');
    const charge = form.charge === '' ? null : Number(form.charge);
    if (charge !== null && (!Number.isFinite(charge) || charge < 0 || charge > 100000)) return setError('Enter the pickup charge from 0 to 100000.');
    if (!form.collected && !form.date) return setError('Choose the pickup date.');
    setSaving(true);
    setError('');
    try {
      const order = await addRiderRun('pickups', {
        ...form,
        id,
        riderId: rider,
        phone,
        pieces,
        kg,
        charge,
        ...(form.collected ? { date: todayKey(), slot: formatTime(new Date()) } : {}),
      });
      ui.toast(`${assign ? 'Pickup assigned' : 'Pickup added'} · ${orderCode(order)}`);
      onSaved?.(order);
      onClose();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
    return undefined;
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={assign ? 'Assign pickup' : 'Add pickup'}
      subtitle={assign ? 'The rider collects the clothes from this address and counts them. The shop adds the weight later.' : 'No weight needed. The shop weighs and prices the clothes.'}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" form="rider-pickup-form" className="btn btn-primary" disabled={saving}>{assign ? 'Assign pickup' : 'Add pickup'}</button>
        </>
      }
    >
      <form id="rider-pickup-form" className="form-stack" onSubmit={submit} noValidate>
        {riders && (
          <Field label="Rider">
            <select className="input" value={rider} onChange={(e) => { setRider(e.target.value); setError(''); }}>
              <option value="">Choose a rider</option>
              {riders.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </Field>
        )}
        <div className="form-grid">
          <Field
            label="Customer phone"
            hint={saved
              ? `Saved customer: ${saved.name}${saved.address ? ` · ${saved.address}` : ''}`
              : form.phone.length === 10 ? 'New customer: saved with this pickup.' : undefined}
          >
            <input className="input" type="tel" inputMode="numeric" value={form.phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit number" />
          </Field>
          <Field label="Customer name">
            <CustomerNameInput maxLength={80} value={form.name} onChange={(name) => set({ name })} onPick={(c) => set({ name: c.name, ...(c.phone ? { phone: tenDigitPhone(c.phone) } : {}) })} />
          </Field>
        </div>
        <Field label="Address" hint="Leave empty to use the saved address.">
          <input className="input" maxLength={300} value={form.address} onChange={(e) => set({ address: e.target.value })} />
        </Field>
        <div className="form-grid">
          <Field label="Number of clothes" hint={assign ? 'Optional: what the customer said. The rider counts them.' : undefined}>
            <input className="input" type="number" inputMode="numeric" min="1" step="1" value={form.pieces} onChange={(e) => set({ pieces: e.target.value })} placeholder="e.g. 12" />
          </Field>
          {assign && (
            <Field label="Weight (kg)" hint="Optional: what the customer said. The shop weighs them.">
              <input className="input" type="number" inputMode="decimal" min="0.1" step="0.1" value={form.kg} onChange={(e) => set({ kg: e.target.value })} placeholder="e.g. 5" />
            </Field>
          )}
        </div>
        {assign && (
          <Field label="Pickup charge" hint="Only for this pickup. The delivery has its own charge.">
            <input className="input" type="number" inputMode="numeric" min="0" step="1" value={form.charge} onChange={(e) => set({ charge: e.target.value })} placeholder="Rs 0" />
          </Field>
        )}
        {!assign && <Toggle checked={form.collected} onChange={(collected) => set({ collected })} label="Clothes already collected" description="Turn off to pick them up later" />}
        {!form.collected && (
          <div className="form-grid">
            <Field label="Date"><input className="input" type="date" min={todayKey()} value={form.date} onChange={(e) => set({ date: e.target.value })} /></Field>
            <Field label="Time slot">
              <select className="input" value={form.slot} onChange={(e) => set({ slot: e.target.value })}>
                {db.settings.slots.map((s) => <option key={s} value={s}>{formatSlot(s)}</option>)}
              </select>
            </Field>
          </div>
        )}
        {!assign && <Toggle checked={form.deliverBack} onChange={(deliverBack) => set({ deliverBack })} label="Same rider delivers it back" description="The delivery shows here after the shop receives the clothes" />}
        <Field label="Notes"><input className="input" maxLength={1000} value={form.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="e.g. 2 blankets, one stain" /></Field>
        {error && <div className="form-error" role="alert">{error}</div>}
      </form>
    </Modal>
  );
}

