import { useState } from 'react';
import { Modal } from '../common/Modal';
import { Field } from '../common/ui';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { pickupPieces } from '../../utils/constants';

/** The rider brings the customer's clothes to the store; the order then reads "Pickup arrived". */
export default function DropPickupModal({ order, customer, rider, onClose }) {
  const { orderCode, riderAction } = useStore();
  const ui = useUI();
  const [pieces, setPieces] = useState(String(pickupPieces(order) ?? ''));
  const [kg, setKg] = useState(order.pickup.kg ? String(order.pickup.kg) : '');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async (e) => {
    e.preventDefault();
    const count = Number(pieces);
    if (!Number.isInteger(count) || count < 1 || count > 10000) return setError('Enter the number of clothes, from 1 to 10000.');
    if (kg !== '' && !(Number(kg) >= 0.1 && Number(kg) <= 10000)) return setError('Enter the weight in kg, or leave it empty.');
    setSaving(true);
    setError('');
    try {
      await riderAction(order.id, 'dropped', { pieces: count, kg: kg === '' ? null : Number(kg), note: note.trim() });
      ui.toast(`${orderCode(order)} · pickup arrived · ${count} clothes`);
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
      size="sm"
      title="Drop pickup clothes"
      subtitle={`${orderCode(order)} · ${customer?.name ?? 'Customer'}`}
      footer={<button type="submit" form="drop-pickup-form" className="btn btn-primary" disabled={saving}>Dropped at store</button>}
    >
      <form id="drop-pickup-form" className="form-stack" onSubmit={save} noValidate>
        <div className="leg-sub">{[customer?.phone, order.pickup.address, rider && `Rider: ${rider}`].filter(Boolean).join(' · ')}</div>
        <Field label="Number of clothes">
          <input className="input" type="number" inputMode="numeric" min="1" step="1" value={pieces} onChange={(e) => { setPieces(e.target.value); setError(''); }} />
        </Field>
        <Field label="Weight in kg (optional)" hint="About how much. The store weighs the clothes for the bill.">
          <input className="input" type="number" inputMode="decimal" min="0.1" step="0.1" value={kg} onChange={(e) => { setKg(e.target.value); setError(''); }} />
        </Field>
        <Field label="Details (optional)">
          <input className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="e.g. 2 bags, one shirt has a stain" />
        </Field>
        {error && <div className="form-error" role="alert">{error}</div>}
      </form>
    </Modal>
  );
}
