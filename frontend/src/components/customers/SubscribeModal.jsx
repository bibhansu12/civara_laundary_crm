import { useState } from 'react';
import { Modal } from '../common/Modal';
import { Field } from '../common/ui';
import CustomerPicker from './CustomerPicker';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import MethodPicker from '../common/MethodPicker';
import { formatCurrency, formatDate, uid } from '../../utils/format';
import { currentSubscription, planEndDate, shiftDateKey, shopToday, subscriptionUsage } from '../../utils/subscriptions';
import { printPaymentSlip } from '../../utils/print';

/** Sell or renew a monthly plan. Part of the money can stay due and be received later. */
export default function SubscribeModal({ customerId: initialCustomerId = null, planId: initialPlanId = null, onClose }) {
  const { db, createSubscription } = useStore();
  const ui = useUI();
  const plans = db.plans.filter((p) => p.active);
  const today = shopToday();
  const [customerId, setCustomerId] = useState(initialCustomerId);
  const [planId, setPlanId] = useState(() => (plans.find((p) => p.id === initialPlanId) ?? plans.find((p) => p.featured) ?? plans[0])?.id ?? null);
  const [chosenPrice, setPrice] = useState(null); // null = the plan's own price
  const [chosenAmount, setAmount] = useState(null); // null = paid in full
  const [ids] = useState(() => ({ id: uid('sub'), paymentId: uid('pay') })); // reused on retry, so a lost answer never sells twice
  const [chosenStartMode, setStartMode] = useState(null);
  const [startDate, setStartDate] = useState(today);
  const [method, setMethod] = useState('cash');
  const [printSlip, setPrintSlip] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const customer = db.customers.find((c) => c.id === customerId);
  const plan = plans.find((p) => p.id === planId);
  const priceText = chosenPrice ?? String(plan?.price ?? '');
  const amountText = chosenAmount ?? priceText;
  const price = Number(priceText);
  const amount = Number(amountText || 0);
  const current = currentSubscription(db.subscriptions, customerId, today);
  const usage = current ? subscriptionUsage(current, db.orders) : null;
  const lastEnd = db.subscriptions
    .filter((s) => s.customerId === customerId && s.status === 'active' && s.endDate >= today)
    .map((s) => s.endDate).sort().at(-1);
  // A plan with no kg left is renewed from today; otherwise the new month follows the current one.
  const startMode = chosenStartMode ?? (usage && usage.kgLeft <= 0 ? 'now' : 'after');
  const start = !lastEnd || startMode === 'date' ? startDate : startMode === 'after' ? shiftDateKey(lastEnd, 1) : today;
  // Starting on or before the current plan's last day ends the current plan (the server ends every plan it overlaps).
  const replaces = Boolean(lastEnd) && (startMode === 'now' || (startMode === 'date' && Boolean(start) && start <= lastEnd));
  const wallet = Number(customer?.wallet || 0);

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!customer) { setError('Choose a customer first.'); return; }
    if (!plan) { setError('Choose a plan.'); return; }
    if (!start) { setError('Choose a start date.'); return; }
    if (priceText === '' || !Number.isInteger(price) || price < 0) { setError('Enter the plan money as a whole number.'); return; }
    if (!Number.isInteger(amount) || amount < 0 || amount > price) { setError(`Received money must be a whole amount up to ${formatCurrency(price)}.`); return; }
    if (method === 'wallet' && amount > wallet) { setError(`Wallet has only ${formatCurrency(wallet)}.`); return; }
    setSaving(true);
    setError('');
    try {
      const { payment } = await createSubscription({
        ...ids, price, amount, customerId, planId, startDate: start, replaceCurrent: replaces, method,
      });
      ui.toast(`${customer.name} is on the ${plan.name} until ${formatDate(planEndDate(start))}`);
      if (printSlip && payment && !printPaymentSlip(payment, { customer, order: null, settings: db.settings })) {
        ui.toast('Allow pop-ups to print.', 'error');
      }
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
      title={lastEnd ? 'Renew or change plan' : 'Start a monthly plan'}
      subtitle="Runs for one month"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" form="subscribe-form" className="btn btn-primary" disabled={saving || !plan}>
            {saving ? 'Saving…' : amount > 0 ? `Collect ${formatCurrency(amount)} & start` : 'Start, pay later'}
          </button>
        </>
      }
    >
      <form id="subscribe-form" className="form-stack" onSubmit={submit} noValidate>
        <Field label="Customer">
          <CustomerPicker value={customerId} onChange={(id) => { setCustomerId(id); setStartMode(null); setError(''); }} />
        </Field>

        {plans.length === 0 ? (
          <div className="callout tone-amber">No plans are available. Add them in Services &amp; prices first.</div>
        ) : (
          <Field label="Plan">
            <div className="plan-options">
              {plans.map((p) => (
                <button key={p.id} type="button" aria-pressed={p.id === planId} className={`plan-option ${p.id === planId ? 'active' : ''}`} onClick={() => { setPlanId(p.id); setPrice(null); setAmount(null); setError(''); }}>
                  <span>{p.name}</span>
                  <strong>{formatCurrency(p.price)}</strong>
                  <small>{p.kgLimit} kg · {p.pickupLimit} pickups</small>
                </button>
              ))}
            </div>
          </Field>
        )}

        {plan && (
          <div className="form-grid">
            <Field label="Plan money (Rs)" hint={price !== plan.price ? `Usual price ${formatCurrency(plan.price)}` : 'Change it for this customer if agreed'}>
              <input className="input" type="number" min="0" value={priceText} onChange={(e) => { setPrice(e.target.value); setError(''); }} aria-label="Plan money" />
            </Field>
            <Field label="Received now (Rs)" hint={price > amount ? `${formatCurrency(price - amount)} stays due on the plan` : 'Paid in full'}>
              <input className="input" type="number" min="0" value={amountText} onChange={(e) => { setAmount(e.target.value); setError(''); }} aria-label="Received now" />
            </Field>
          </div>
        )}

        {lastEnd ? (
          <div className="form-grid">
            <Field label="When should it start?" className={startMode === 'date' ? undefined : 'span-2'} hint={startMode !== 'date' && start ? `Runs until ${formatDate(planEndDate(start))}` : undefined}>
              <select className="input" value={startMode} onChange={(e) => { setStartMode(e.target.value); setError(''); }}>
                <option value="after">After the current plan, on {formatDate(shiftDateKey(lastEnd, 1))}</option>
                <option value="now">Today, ending the current plan now</option>
                <option value="date">On a date I choose</option>
              </select>
            </Field>
            {startMode === 'date' && (
              <Field label="Start date" hint={start ? `Runs until ${formatDate(planEndDate(start))}` : undefined}>
                <input className="input" type="date" value={startDate} onChange={(e) => { setStartDate(e.target.value); setError(''); }} aria-label="Start date" />
              </Field>
            )}
          </div>
        ) : (
          <Field label="Start date" hint={start ? `Runs until ${formatDate(planEndDate(start))}` : undefined}>
            <input className="input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
        )}
        {current && replaces && (usage.kgLeft > 0 || usage.pickupsLeft > 0) && (
          <div className="callout tone-amber">
            The unused {usage.kgLeft} kg and {usage.pickupsLeft} pickups on the {current.planName} will be lost, because the new plan starts before it ends.
          </div>
        )}

        <Field label="Payment method">
          <MethodPicker value={method} onChange={setMethod} wallet={wallet} />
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
