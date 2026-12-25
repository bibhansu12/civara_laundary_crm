import { useState } from 'react';
import { Modal } from '../common/Modal';
import { Field } from '../common/ui';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { addDays, dateKey, formatShortDate, todayKey } from '../../utils/format';

const MISS_REASONS = ['Nobody at home', 'Customer asked for another day', 'Could not reach on phone', 'Wrong or unclear address', 'Customer refused to take it'];

/** The rider came back without handing the clothes over; the order goes back to ready for another try. */
export default function MissedDeliveryModal({ order, customer, onClose }) {
  const { orderCode, riderAction } = useStore();
  const ui = useUI();
  const [reason, setReason] = useState(MISS_REASONS[0]);
  const [other, setOther] = useState('');
  const [date, setDate] = useState(() => dateKey(addDays(new Date(), 1)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    const text = reason === 'other' ? other.trim() : reason;
    if (!text) return setError('Write why it was not delivered.');
    if (!date || date < todayKey()) return setError('Choose the next try from today on.');
    setSaving(true);
    setError('');
    try {
      await riderAction(order.id, 'not-delivered', { reason: text, date });
      ui.toast(`${orderCode(order)} not delivered · next try ${formatShortDate(date)}`, 'warning');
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
      title="Not delivered"
      subtitle={`${orderCode(order)} · ${customer?.name ?? ''}. The order goes back to Ready and stays on this rider's list.`}
      footer={<button type="button" className="btn btn-primary" disabled={saving} onClick={save}>Save</button>}
    >
      <div className="form-stack">
        <Field label="Why not?">
          <select className="input" value={reason} onChange={(e) => { setReason(e.target.value); setError(''); }}>
            {MISS_REASONS.map((r) => <option key={r}>{r}</option>)}
            <option value="other">Other…</option>
          </select>
        </Field>
        {reason === 'other' && (
          <Field label="Reason"><input className="input" maxLength={200} value={other} onChange={(e) => { setOther(e.target.value); setError(''); }} /></Field>
        )}
        <Field label="Try again on"><input className="input" type="date" min={todayKey()} value={date} onChange={(e) => { setDate(e.target.value); setError(''); }} /></Field>
        {error && <div className="form-error" role="alert">{error}</div>}
      </div>
    </Modal>
  );
}
