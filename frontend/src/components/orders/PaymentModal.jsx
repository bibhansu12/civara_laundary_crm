import { useMemo, useState } from 'react';
import { Modal } from '../common/Modal';
import { Field } from '../common/ui';
import CustomerPicker from '../customers/CustomerPicker';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { PAYMENT_METHOD_LABEL, canHoldCash } from '../../utils/constants';
import MethodPicker from '../common/MethodPicker';
import { formatCurrency, formatDate } from '../../utils/format';
import { balanceDue } from '../../utils/pricing';
import { subscriptionMoney } from '../../utils/subscriptions';
import { printPaymentSlip } from '../../utils/print';

/**
 * mode 'order': collect against an order (orderId) or pick one of a customer's unpaid orders.
 * mode 'plan': money received on a monthly plan (subscriptionId), in full or in parts.
 * mode 'topup': add prepaid balance to a customer's wallet.
 */
export default function PaymentModal({ orderId: initialOrderId = null, customerId: initialCustomerId = null, subscriptionId = null, mode = 'order', requireFull = false, cod = false, onClose, onDone }) {
  const { db, orderCode, recordPayment } = useStore();
  const { toast } = useUI();
  const initialOrder = db.orders.find((o) => o.id === initialOrderId);
  const [customerId, setCustomerId] = useState(initialOrder?.customerId ?? initialCustomerId);
  const [orderId, setOrderId] = useState(initialOrderId);
  const order = db.orders.find((o) => o.id === orderId);
  const customer = db.customers.find((c) => c.id === customerId);
  const plan = mode === 'plan' ? db.subscriptions.find((s) => s.id === subscriptionId) : null;
  const planMoney = plan ? subscriptionMoney(plan, db.payments) : null;
  const due = plan ? planMoney.due : balanceDue(order);
  const [amount, setAmount] = useState(mode === 'topup' ? '' : String(due || ''));
  const [method, setMethod] = useState('cash');
  const [note, setNote] = useState('');
  const [printSlip, setPrintSlip] = useState(false);
  const [error, setError] = useState('');
  // Only asked once the rider went out with the clothes. Cash on Delivery then stays with the rider until the shop receives it (Payments > Rider cash).
  const [withRider, setWithRider] = useState(true);
  const rider = mode === 'order' && canHoldCash(order) ? db.staff.find((s) => s.id === order.delivery.riderId && s.role === 'rider') : null;
  const heldBy = rider && method === 'cash' && withRider ? rider.id : null;

  const unpaidOrders = useMemo(
    () => db.orders.filter((o) => o.customerId === customerId && balanceDue(o) > 0),
    [db.orders, customerId]
  );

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
    if (mode === 'plan') {
      if (!plan) return setError('This plan no longer exists.');
      if (value > due) return setError(`Amount is more than the plan balance due (${formatCurrency(due)}).`);
      if (method === 'wallet' && value > wallet) return setError(`Wallet has only ${formatCurrency(wallet)}.`);
    }
    const payment = recordPayment({
      orderId: mode === 'order' ? order.id : null,
      customerId: customer.id,
      amount: value,
      method,
      note: plan ? [plan.planName, note].filter(Boolean).join(' · ') : note,
      kind: mode === 'plan' ? 'subscription' : mode,
      subscriptionId: plan?.id,
      heldBy,
    });
    toast(
      mode === 'topup'
        ? `${formatCurrency(value)} added to ${customer.name}'s wallet`
        : plan
          ? `${formatCurrency(value)} received for ${plan.planName}`
        : heldBy
          ? `${formatCurrency(value)} for ${orderCode(order)} is with ${rider.name} until handed to the shop`
        : cod
          ? `${formatCurrency(value)} collected on delivery for ${orderCode(order)} · ${PAYMENT_METHOD_LABEL[method]}`
          : `${formatCurrency(value)} received for ${orderCode(order)}`
    );
    if (printSlip && payment) printPaymentSlip(payment, { customer, order: mode === 'order' ? order : null, code: orderCode(order), settings: db.settings });
    onDone?.(payment);
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={mode === 'topup' ? 'Add wallet balance' : mode === 'plan' ? 'Receive plan money' : cod ? 'Payment on delivery' : 'Collect payment'}
      subtitle={order ? `${orderCode(order)} · ${customer?.name ?? ''}${cod ? ' · cash, online or wallet' : requireFull ? ' · full balance required' : ''}` : plan ? `${plan.planName} · ${customer?.name ?? ''}` : undefined}
      size="sm"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" form="payment-form" className="btn btn-primary">
            {mode === 'topup' ? 'Add balance' : cod ? 'Collect payment' : 'Record payment'}
          </button>
        </>
      }
    >
      <form id="payment-form" className="form-stack" onSubmit={submit} noValidate>
        {!initialOrderId && mode !== 'plan' && (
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
                    {orderCode(o)} · {formatDate(o.createdAt)} · due {formatCurrency(balanceDue(o))}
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

        {plan && (
          <div className="pay-summary">
            <div><span>Plan money</span><strong>{formatCurrency(plan.price)}</strong></div>
            <div><span>Already paid</span><strong>{formatCurrency(planMoney.paid)}</strong></div>
            <div className="is-due"><span>Balance due</span><strong>{formatCurrency(due)}</strong></div>
          </div>
        )}

        <Field label={requireFull ? 'Amount (Rs) · full balance' : 'Amount (Rs)'}>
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
            {mode !== 'topup' && due > 0 && !requireFull && (
              <button type="button" className="btn btn-soft" onClick={() => setAmount(String(due))}>Full</button>
            )}
          </div>
        </Field>

        <Field label="Method">
          <MethodPicker value={method} onChange={setMethod} noWallet={mode === 'topup'} wallet={wallet} />
        </Field>

        {rider && method === 'cash' && (
          <Field label="Who has the cash?" hint={withRider ? `Shown as rider cash to collect from ${rider.name}. It counts as received when you press "Received from rider" in Payments.` : 'The shop already has this cash.'}>
            <div className="method-grid">
              <button type="button" className={`method-btn ${withRider ? 'active' : ''}`} onClick={() => setWithRider(true)}>With {rider.name}</button>
              <button type="button" className={`method-btn ${!withRider ? 'active' : ''}`} onClick={() => setWithRider(false)}>At the shop</button>
            </div>
          </Field>
        )}

        <Field label="Note (optional)">
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. eSewa / bank ref 4521…" />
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
