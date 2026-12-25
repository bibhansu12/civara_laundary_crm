import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Pencil, Trash2, Phone, Mail, MapPin, Star, User, Banknote, RefreshCw } from 'lucide-react';
import { Drawer } from '../common/Modal';
import StatusBadge from '../common/StatusBadge';
import { Avatar, MiniStat, Segmented } from '../common/ui';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../hooks/useAuth';
import { ORDER_STATUS_META, PAYMENT_METHOD_LABEL, paymentBadge } from '../../utils/constants';
import { formatCurrency, formatDate, formatDateTime } from '../../utils/format';
import { useDeleteCustomer } from '../../hooks/useDeleteCustomer';
import { SUBSCRIPTION_STATE_META, currentSubscription, daysLeft, latestSubscription, subscriptionDues, subscriptionMoney, subscriptionState, subscriptionUsage } from '../../utils/subscriptions';
import { balanceDue } from '../../utils/pricing';
import { customerMoney, moneyOf } from '../../utils/money';

export default function CustomerDrawer({ customerId, onClose }) {
  const store = useStore();
  const { db } = store;
  const ui = useUI();
  const { can } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState('orders');
  const deleteCustomer = useDeleteCustomer();
  const customer = db.customers.find((c) => c.id === customerId);

  if (!customer) {
    return (
      <Drawer open onClose={onClose} title="Customer not found">
        <div className="empty-state">This customer was deleted.</div>
      </Drawer>
    );
  }

  const orders = db.orders.filter((o) => o.customerId === customer.id);
  const payments = db.payments.filter((p) => p.customerId === customer.id);
  const plansBought = db.subscriptions.filter((s) => s.customerId === customer.id);
  const plan = currentSubscription(db.subscriptions, customer.id);
  const planUsage = plan ? subscriptionUsage(plan, db.orders) : null;
  const live = orders.filter((o) => o.status !== 'cancelled');
  const money = moneyOf(customerMoney(orders, plansBought, payments), customer.id);
  const orderDues = orders.reduce((s, o) => s + balanceDue(o), 0);
  const planDues = subscriptionDues(db.subscriptions, db.payments, customer.id);
  const washedKg = Math.round(live.reduce((s, o) => s + Number(o.totals?.weight || 0), 0) * 100) / 100;
  const kgVisits = live.filter((o) => Number(o.totals?.weight || 0) > 0).length;
  const lastOrder = orders.reduce((latest, o) => (!latest || o.createdAt > latest ? o.createdAt : latest), null);
  const pointValue = Number(db.settings.billing.pointValue || 0);

  const remove = async () => {
    if (await deleteCustomer(customer)) onClose();
  };

  const redeem = async () => {
    const value = customer.points * pointValue;
    const ok = await ui.confirm({
      title: 'Redeem loyalty points?',
      message: `${customer.points} points will be converted into ${formatCurrency(value)} wallet balance.`,
      confirmLabel: 'Redeem',
      tone: 'primary',
    });
    if (!ok) return;
    store.update('customers', customer.id, { points: 0, wallet: Number(customer.wallet || 0) + value });
    ui.toast(`${formatCurrency(value)} added to wallet`);
  };

  return (
    <Drawer
      open
      onClose={onClose}
      width={600}
      title={customer.name}
      subtitle={`Customer since ${formatDate(customer.createdAt)}`}
      footer={
        <div className="drawer-actions">
          {can('pos') && <button type="button" className="btn btn-primary btn-sm" onClick={() => { onClose(); navigate(`/pos?customer=${customer.id}`); }}><Plus size={15} /> New order</button>}
          {can('payments') && orderDues > 0 && <button type="button" className="btn btn-sm" onClick={() => ui.openPayment({ customerId: customer.id })}><Banknote size={15} /> Collect dues</button>}
          {can('payments') && db.plans.some((p) => p.active) && (
            <button type="button" className="btn btn-sm" onClick={() => ui.openSubscribe({ customerId: customer.id, planId: latestSubscription(db.subscriptions, customer.id)?.planId })}>
              {plan ? <><RefreshCw size={15} /> Renew plan</> : <><Plus size={15} /> Add plan</>}
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="btn btn-sm" onClick={() => ui.openCustomerForm({ customer })} aria-label="Edit customer" title="Edit"><Pencil size={15} /></button>
          {can('settings') && <button type="button" className="btn btn-sm btn-ghost-danger" onClick={remove} aria-label="Delete customer" title="Delete"><Trash2 size={15} /></button>}
        </div>
      }
    >
      <div className="cd-head">
        <Avatar name={customer.name} size="lg" />
        <div className="cd-contact">
          {customer.phone
            ? <a href={`tel:${customer.phone}`}><Phone size={14} /> {customer.phone}</a>
            : <button type="button" className="link-btn" onClick={() => ui.openCustomerForm({ customer })}><Phone size={14} /> Add phone number</button>}
          <span><User size={14} /> {customer.name}</span>
          {customer.email && <a href={`mailto:${customer.email}`}><Mail size={14} /> {customer.email}</a>}
          {customer.address && <span><MapPin size={14} /> {customer.address}</span>}
          <div className="cd-tags">{customer.tags?.map((t) => <span key={t} className="mini-tag">{t}</span>)}</div>
        </div>
      </div>

      {customer.notes && <div className="callout tone-amber">{customer.notes}</div>}

      {plan && (
        <div className="mini-stats mini-stats-wide cd-plan">
          <MiniStat label="In plan" value={plan.planName} tone="green" />
          <MiniStat label="Plan ends" value={formatDate(plan.endDate)} sub={daysLeft(plan)} tone="green" />
          <MiniStat label="Weight left" value={`${planUsage.kgLeft} kg`} sub={`Used ${planUsage.kgUsed} of ${plan.kgLimit} kg`} tone={planUsage.kgLeft > 0 ? 'green' : 'red'} />
          <MiniStat label="Pickups left" value={planUsage.pickupsLeft} sub={`Used ${planUsage.pickupsUsed} of ${plan.pickupLimit}`} tone={planUsage.pickupsLeft > 0 ? 'green' : 'red'} />
        </div>
      )}

      <div className="mini-stats">
        <MiniStat label="Orders" value={live.length} sub={lastOrder ? `Last ${formatDate(lastOrder)}` : 'No orders yet'} />
        <MiniStat label="Washed" value={`${washedKg} kg`} sub={`${kgVisits} ${kgVisits === 1 ? 'visit' : 'visits'} by weight`} />
        <MiniStat label="Total money" value={formatCurrency(money.total)} sub="Orders and plans" />
        <MiniStat label="Paid" value={formatCurrency(money.paid)} />
        <MiniStat label="Dues" value={formatCurrency(money.due)} sub={planDues > 0 ? `${formatCurrency(planDues)} on plan` : ''} tone={money.due > 0 ? 'red' : undefined} />
        <MiniStat label="Wallet" value={formatCurrency(customer.wallet)} sub={
          <button type="button" className="link-btn" disabled={!customer.points} onClick={redeem}>
            <Star size={11} /> {customer.points} pts{customer.points ? ' · redeem' : ''}
          </button>
        } />
      </div>

      <Segmented
        small
        label="Customer details"
        value={tab}
        onChange={setTab}
        options={[{ key: 'orders', label: `Orders (${orders.length})` }, { key: 'payments', label: `Payments (${payments.length})` }, { key: 'plans', label: `Plans (${plansBought.length})` }]}
      />

      {tab === 'orders' && (
        orders.length === 0 ? <div className="empty-state">No orders yet.</div> : (
          <div className="panel-list">
            {orders.map((o) => {
              const meta = ORDER_STATUS_META[o.status];
              const ps = paymentBadge(o, db.payments);
              return (
                <button key={o.id} type="button" className="panel-row" onClick={() => ui.openOrder(o.id)}>
                  <span className="row-main">
                    <span className="row-title">{store.orderCode(o)} · {formatCurrency(o.total)}</span>
                    <span className="row-sub">{formatDate(o.createdAt)} · {o.totals.pieces} pcs · {ps.label}</span>
                  </span>
                  <StatusBadge tone={meta.tone}>{meta.short}</StatusBadge>
                </button>
              );
            })}
          </div>
        )
      )}

      {tab === 'plans' && (
        plansBought.length === 0 ? <div className="empty-state">No plans yet.</div> : (
          <div className="panel-list">
            {plansBought.map((s) => {
              const state = SUBSCRIPTION_STATE_META[subscriptionState(s)];
              const used = subscriptionUsage(s, db.orders);
              const money = subscriptionMoney(s, db.payments);
              return (
                <div key={s.id} className="panel-row">
                  <span className="row-main">
                    <span className="row-title">{s.planName} · {formatCurrency(s.price)}</span>
                    <span className="row-sub">{formatDate(s.startDate)} to {formatDate(s.endDate)} · used {used.kgUsed} of {s.kgLimit} kg, {used.pickupsUsed} of {s.pickupLimit} pickups</span>
                    <span className="row-sub">Paid {formatCurrency(money.paid)}{money.due > 0 ? ` · due ${formatCurrency(money.due)}` : ''}</span>
                  </span>
                  {money.due > 0 && can('payments') && <button type="button" className="btn btn-sm" onClick={() => ui.openPayment({ mode: 'plan', subscriptionId: s.id, customerId: customer.id })}>Receive</button>}
                  <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
                </div>
              );
            })}
          </div>
        )
      )}

      {tab === 'payments' && (
        payments.length === 0 ? <div className="empty-state">No payments yet.</div> : (
          <div className="panel-list">
            {payments.map((p) => {
              const o = db.orders.find((x) => x.id === p.orderId);
              return (
                <div key={p.id} className="panel-row">
                  <span className="row-main">
                    <span className="row-title">{formatCurrency(p.amount)} · {PAYMENT_METHOD_LABEL[p.method]}</span>
                    <span className="row-sub">{formatDateTime(p.at)} · {p.kind === 'topup' ? 'Wallet top-up' : p.kind === 'subscription' ? `Plan: ${p.note}` : (o ? store.orderCode(o) : 'Order removed')}</span>
                  </span>
                </div>
              );
            })}
          </div>
        )
      )}
    </Drawer>
  );
}
