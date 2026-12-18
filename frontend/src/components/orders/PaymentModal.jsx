import { useMemo, useState } from 'react';
import { Modal } from '../common/Modal';
import { Field } from '../common/ui';
import CustomerPicker from '../customers/CustomerPicker';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { PAYMENT_METHODS } from '../../utils/constants';
import { formatCurrency } from '../../utils/format';
import { balanceDue } from '../../utils/pricing';
import { printPaymentSlip } from '../../utils/print';

/**
 * mode 'order': collect against an order (orderId) or pick one of a customer's unpaid orders.
 * mode 'topup': add prepaid balance to a customer's wallet.
 */
export default function PaymentModal({ orderId: initialOrderId = null, customerId: initialCustomerId = null, mode = 'order', requireFull = false, cod = false, onClose, onDone }) {
  const { db, recordPayment } = useStore();
  const { toast } = useUI();
  const initialOrder = db.orders.find((o) => o.id === initialOrderId);
  const [customerId, setCustomerId] = useState(initialOrder?.customerId ?? initialCustomerId);
  const [orderId, setOrderId] = useState(initialOrderId);
  const order = db.orders.find((o) => o.id === orderId);
  const customer = db.customers.find((c) => c.id === customerId);
  const due = balanceDue(order);
  const [amount, setAmount] = useState(mode === 'topup' ? '' : String(due || ''));
  const [method, setMethod] = useState('cash');
  const [note, setNote] = useState('');
  const [printSlip, setPrintSlip] = useState(false);
  const [error, setError] = useState('');

  const unpaidOrders = useMemo(
    () => db.orders.filter((o) => o.customerId === customerId && balanceDue(o) > 0),
    [db.orders, customerId]
  );

  const methods = PAYMENT_METHODS.filter((m) => mode === 'order' || m.key !== 'wallet');
  const wallet = Number(customer?.wallet || 0);

  const submit = (e) => {
    e.preventDefault();
    const value = Math.round(Number(amount));
    if (!customer) return setError('Choose a customer first.');
    if (!value || value <= 0) return setError('Enter an amount above zero.');
    if (mode === 'order') {
      if (!order) return setError('Choose the order this payment is for.');
      if (value > due) return setError(`Amount is more than the balance due (${formatCurrency(due)}).`);
      if (requireFull && value !== due) return setError(`Collect the full balance of ${formatCurrency(due)}.`);
      if (method === 'wallet' && value > wallet) return setError(`Wallet has only ${formatCurrency(wallet)}.`);
    }
    const payment = recordPayment({
      orderId: mode === 'order' ? order.id : null,
      customerId: customer.id,
      amount: value,
      method,
      note,
      kind: mode === 'topup' ? 'topup' : 'order',
    });
    toast(
      mode === 'topup'
        ? `${formatCurrency(value)} added to ${customer.name}'s wallet`
        : cod
          ? `${formatCurrency(value)} collected as Cash on Delivery for ${order.number}`
          : `${formatCurrency(value)} received for ${order.number}`
    );
    if (printSlip && payment) printPaymentSlip(payment, { customer, order: mode === 'order' ? order : null, settings: db.settings });
    onDone?.(payment);
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={mode === 'topup' ? 'Add wallet balance' : cod ? 'Cash on Delivery' : 'Collect payment'}
      subtitle={order ? `${order.number} · ${customer?.name ?? ''}${cod ? ' · collect at delivery' : requireFull ? ' · full balance required' : ''}` : undefined}
      size="sm"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" form="payment-form" className="btn btn-primary">
            {mode === 'topup' ? 'Add balance' : cod ? 'Collect Cash on Delivery' : 'Record payment'}
          </button>
        </>
      }
    >
      <form id="payment-form" className="form-stack" onSubmit={submit} noValidate>
        {!initialOrderId && (
          <Field label="Customer">
            <CustomerPicker value={customerId} onChange={(id) => { setCustomerId(id); setOrderId(null); setAmount(''); setError(''); }} />
          </Field>
        )}

        {mode === 'order' && !initialOrderId && customer && (
          <Field label="Order">
            {unpaidOrders.length === 0 ? (
              <div className="field-hint">This customer has no unpaid orders.</div>
            ) : (
              <select
                className="input"
                value={orderId ?? ''}
                onChange={(e) => {
                  setOrderId(e.target.value || null);
                  const o = db.orders.find((x) => x.id === e.target.value);
                  setAmount(String(balanceDue(o) || ''));
                }}
              >
                <option value="">Choose an order…</option>
                {unpaidOrders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.number} · due {formatCurrency(balanceDue(o))}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}

        {mode === 'order' && order && (
          <div className="pay-summary">
            <div><span>Order total</span><strong>{formatCurrency(order.total)}</strong></div>
            <div><span>Already paid</span><strong>{formatCurrency(order.paid)}</strong></div>
            <div className="is-due"><span>Balance due</span><strong>{formatCurrency(due)}</strong></div>
          </div>
        )}

        <Field label={requireFull ? 'Amount (₹) · full balance' : 'Amount (₹)'}>
          <div className="input-row">
            <input
              className="input"
              type="number"
              min="1"
              inputMode="numeric"
              value={amount}
              readOnly={requireFull}
              onChange={(e) => { setAmount(e.target.value); setError(''); }}
              placeholder="0"
            />
            {mode === 'order' && due > 0 && !requireFull && (
              <button type="button" className="btn btn-soft" onClick={() => setAmount(String(due))}>Full</button>
            )}
          </div>
        </Field>

        <Field label="Method">
          <div className="method-grid">
            {methods.map((m) => (
              <button
                key={m.key}
                type="button"
                className={`method-btn ${method === m.key ? 'active' : ''}`}
                onClick={() => setMethod(m.key)}
                disabled={m.key === 'wallet' && wallet <= 0}
                title={m.key === 'wallet' ? `Wallet balance ${formatCurrency(wallet)}` : undefined}
              >
                {m.label}
                {m.key === 'wallet' && <small>{formatCurrency(wallet)}</small>}
              </button>
            ))}
          </div>
        </Field>

        <Field label="Note (optional)">
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. UPI ref 4521…" />
        </Field>

        <label className="check-row">
          <input type="checkbox" checked={printSlip} onChange={(e) => setPrintSlip(e.target.checked)} />
          Print a payment receipt
        </label>

        {error && <div className="form-error" role="alert">{error}</div>}
      </form>
    </Modal>
  );
}
