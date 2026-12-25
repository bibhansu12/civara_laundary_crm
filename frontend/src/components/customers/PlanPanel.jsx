import { Link } from 'react-router-dom';
import { Repeat } from 'lucide-react';
import PlanUsage from './PlanUsage';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../hooks/useAuth';
import { formatCurrency, formatDate } from '../../utils/format';
import { daysLeft, latestSubscription, renewalReason, subscriptionMoney, subscriptionState, subscriptionUsage } from '../../utils/subscriptions';

/**
 * Where a customer stands on their monthly plan, with the next step: renew it, or sell one.
 * Pass `sub` to show a specific plan (for example the one an order was made on).
 */
export default function PlanPanel({ customerId, sub: fixedSub = null, exceptOrderId = null }) {
  const { db } = useStore();
  const ui = useUI();
  const { can } = useAuth();
  const sell = can('payments');
  const plans = db.plans.filter((p) => p.active);
  const sub = fixedSub ?? latestSubscription(db.subscriptions, customerId);
  const state = sub ? subscriptionState(sub) : null;
  const upcoming = db.subscriptions
    .filter((s) => s.customerId === customerId && subscriptionState(s) === 'upcoming')
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];

  const money = sub ? subscriptionMoney(sub, db.payments) : null;
  const moneyRow = sub && sell && (
    <div className="plan-money">
      <span>Plan money {formatCurrency(sub.price)} · paid {formatCurrency(money.paid)}{money.due > 0 && <strong className="text-red"> · due {formatCurrency(money.due)}</strong>}</span>
      {money.due > 0
        ? <button type="button" className="btn btn-sm" onClick={() => ui.openPayment({ mode: 'plan', subscriptionId: sub.id, customerId })}>Receive money</button>
        : <button type="button" className="btn btn-sm" onClick={() => ui.openPayment({ mode: 'topup', customerId })}>Add advance</button>}
    </div>
  );

  if (sub && (state === 'active' || fixedSub)) {
    const reason = renewalReason(sub, db.subscriptions, db.orders);
    return (
      <div className="plan-panel">
        <div className="row-between">
          <strong><Repeat size={15} className="inline-icon" /> {sub.planName}</strong>
          <span className="muted-text">{state === 'active' ? `Until ${formatDate(sub.endDate)} · ${daysLeft(sub)}` : 'No longer running'}</span>
        </div>
        <PlanUsage sub={sub} usage={subscriptionUsage(sub, db.orders, exceptOrderId)} />
        {moneyRow}
        {upcoming && <span className="muted-text">Next: {upcoming.planName} from {formatDate(upcoming.startDate)}</span>}
        {reason && <div className="callout tone-amber">{reason}. Ask the customer to renew.</div>}
        {sell && state === 'active' && <button type="button" className="link-btn" onClick={() => ui.openSubscribe({ customerId, planId: sub.planId })}>Renew or change plan</button>}
      </div>
    );
  }

  return (
    <div className="plan-panel">
      <strong><Repeat size={15} className="inline-icon" /> {sub ? `${sub.planName} ended on ${formatDate(sub.endDate)}` : 'No monthly plan'}</strong>
      {money?.due > 0 && moneyRow}
      {upcoming && <span className="muted-text">{upcoming.planName} starts on {formatDate(upcoming.startDate)}. Until then, orders are billed normally.</span>}
      {!upcoming && plans.length === 0 && (
        <span className="muted-text">No plans are on sale. {can('services') && <Link className="link-btn" to="/services?tab=plans">Set up plans</Link>}</span>
      )}
      {!upcoming && plans.length > 0 && !sell && <span className="muted-text">Orders are billed normally. Ask the counter to start a plan.</span>}
      {!upcoming && plans.length > 0 && sell && (
        <>
          <span className="muted-text">{sub ? 'Renew' : 'Start'} a plan now, or continue and bill this customer per order.</span>
          <div className="plan-options">
            {plans.map((p) => (
              <button key={p.id} type="button" className={`plan-option ${sub?.planId === p.id ? 'active' : ''}`} onClick={() => ui.openSubscribe({ customerId, planId: p.id })}>
                <span>{p.name}</span>
                <strong>{formatCurrency(p.price)}</strong>
                <small>{p.kgLimit} kg · {p.pickupLimit} pickups</small>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
