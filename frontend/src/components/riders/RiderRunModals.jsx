import { useState } from 'react';
import { Modal } from '../common/Modal';
import { Field } from '../common/ui';
import MethodPicker from '../common/MethodPicker';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { balanceDue } from '../../utils/pricing';
import { formatCurrency, uid } from '../../utils/format';

/** Take Cash on Delivery. While delivering, the rider may also finish with the payment pending. */
export function CollectModal({ order, customer, onClose }) {
  const { orderCode, riderAction } = useStore();
  const ui = useUI();
  const due = balanceDue(order);
  const delivering = order.status === 'out_for_delivery';
  const [paymentId] = useState(() => uid('pay'));
  const [amount, setAmount] = useState(String(due));
  const [method, setMethod] = useState('cash');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async (pay) => {
    const value = Number(amount);
    if (pay && (!Number.isInteger(value) || value <= 0 || value > due)) {
      setError(`Enter a whole amount up to ${formatCurrency(due)}.`);
      return;
    }
    const payment = pay ? { id: paymentId, amount: value, method } : null;
    setSaving(true);
    setError('');
    try {
      await riderAction(order.id, delivering ? 'deliver' : 'collect', delivering ? { payment } : payment);
      ui.toast(`${orderCode(order)}${delivering ? ' delivered' : ''}${pay ? ` · ${formatCurrency(value)} collected` : ' · payment pending'}`);
      onClose();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Collect ${formatCurrency(due)}`}
      subtitle={`${orderCode(order)} · ${customer?.name ?? ''} · payment on delivery`}
      footer={
        <>
          {delivering && <button type="button" className="btn" disabled={saving} onClick={() => save(false)}>Delivered, pay later</button>}
          <button type="button" className="btn btn-primary" disabled={saving} onClick={() => save(true)}>{delivering ? 'Collected & delivered' : 'Save payment'}</button>
        </>
      }
    >
      <div className="form-stack">
        <Field label="Amount received (Rs)">
          <input className="input" type="number" inputMode="numeric" min="1" max={due} value={amount} onChange={(e) => { setAmount(e.target.value); setError(''); }} aria-label="Amount received" />
        </Field>
        <Field label="Method">
          <MethodPicker value={method} onChange={setMethod} noWallet />
        </Field>
        {error && <div className="form-error" role="alert">{error}</div>}
      </div>
    </Modal>
  );
}

/** The rider counts the clothes with the customer, so the shop can check them on arrival. */
export function PickupModal({ order, customer, onClose }) {
  const { orderCode, riderAction } = useStore();
  const ui = useUI();
  const [pieces, setPieces] = useState(order.pickup.pieces ? String(order.pickup.pieces) : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    const count = pieces === '' ? null : Number(pieces);
    if (count !== null && (!Number.isInteger(count) || count < 1 || count > 10000)) {
      setError('Enter a whole number from 1 to 10000.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await riderAction(order.id, 'picked-up', { pieces: count });
      ui.toast(`${orderCode(order)} picked up${count ? ` · ${count} clothes` : ''}`);
      onClose();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Count the clothes"
      subtitle={`${orderCode(order)} · ${customer?.name ?? ''}${order.pickup.pieces ? ` · booked ${order.pickup.pieces}` : ''}`}
      footer={<button type="button" className="btn btn-primary" disabled={saving} onClick={save}>Picked up</button>}
    >
      <div className="form-stack">
        <Field label="Number of clothes" hint="Leave empty if you could not count them.">
          <input className="input" type="number" inputMode="numeric" min="1" step="1" value={pieces} onChange={(e) => { setPieces(e.target.value); setError(''); }} />
        </Field>
        {error && <div className="form-error" role="alert">{error}</div>}
      </div>
    </Modal>
  );
}
