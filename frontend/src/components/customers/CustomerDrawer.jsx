import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Wallet, MessageCircle, Pencil, Trash2, Phone, Mail, MapPin, Star, IndianRupee } from 'lucide-react';
import { Drawer } from '../common/Modal';
import StatusBadge from '../common/StatusBadge';
import { Avatar, MiniStat, Segmented } from '../common/ui';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../hooks/useAuth';
import { ORDER_STATUS_META, PAYMENT_METHOD_LABEL, PAYMENT_STATUS_META } from '../../utils/constants';
import { formatCurrency, formatDate, formatDateTime } from '../../utils/format';
import { balanceDue, paymentStatus } from '../../utils/pricing';

export default function CustomerDrawer({ customerId, onClose }) {
  const store = useStore();
  const { db } = store;
  const ui = useUI();
  const { can } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState('orders');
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
  const live = orders.filter((o) => o.status !== 'cancelled');
  const spent = live.reduce((s, o) => s + o.total, 0);
  const dues = orders.reduce((s, o) => s + balanceDue(o), 0);
  const lastOrder = orders.reduce((latest, o) => (!latest || o.createdAt > latest ? o.createdAt : latest), null);
  const pointValue = Number(db.settings.billing.pointValue || 0);

  const remove = async () => {
    if (orders.length) {
      ui.toast('Customers with orders cannot be deleted. Remove their orders first.', 'warning');
      return;
    }
    const ok = await ui.confirm({ title: `Delete ${customer.name}?`, message: 'This removes the customer and their messages.', confirmLabel: 'Delete customer' });
    if (!ok) return;
    store.deleteCustomer(customer.id);
    ui.toast('Customer deleted', 'warning');
    onClose();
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
          {can('payments') && dues > 0 && <button type="button" className="btn btn-sm" onClick={() => ui.openPayment({ customerId: customer.id })}><IndianRupee size={15} /> Collect dues</button>}
          {can('payments') && <button type="button" className="btn btn-sm" onClick={() => ui.openPayment({ customerId: customer.id, mode: 'topup' })}><Wallet size={15} /> Top up</button>}
          <button type="button" className="btn btn-sm" onClick={() => ui.openComposer({ customerId: customer.id })}><MessageCircle size={15} /> Message</button>
          <span className="spacer" />
          <button type="button" className="btn btn-sm" onClick={() => ui.openCustomerForm({ customer })} aria-label="Edit customer" title="Edit"><Pencil size={15} /></button>
          {can('settings') && <button type="button" className="btn btn-sm btn-ghost-danger" onClick={remove} aria-label="Delete customer" title="Delete"><Trash2 size={15} /></button>}
        </div>
      }
    >
      <div className="cd-head">
        <Avatar name={customer.name} size="lg" />
        <div className="cd-contact">
          <a href={`tel:${customer.phone}`}><Phone size={14} /> {customer.phone}</a>
          {customer.email && <a href={`mailto:${customer.email}`}><Mail size={14} /> {customer.email}</a>}
          {customer.address && <span><MapPin size={14} /> {customer.address}</span>}
          <div className="cd-tags">{customer.tags?.map((t) => <span key={t} className="mini-tag">{t}</span>)}</div>
        </div>
      </div>

      {customer.notes && <div className="callout tone-amber">{customer.notes}</div>}

      <div className="mini-stats">
        <MiniStat label="Orders" value={live.length} sub={lastOrder ? `Last ${formatDate(lastOrder)}` : 'No orders yet'} />
        <MiniStat label="Lifetime spend" value={formatCurrency(spent)} sub={live.length ? `Avg ${formatCurrency(spent / live.length)}` : ''} />
        <MiniStat label="Dues" value={formatCurrency(dues)} tone={dues > 0 ? 'red' : undefined} />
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
        options={[{ key: 'orders', label: `Orders (${orders.length})` }, { key: 'payments', label: `Payments (${payments.length})` }]}
      />

      {tab === 'orders' && (
        orders.length === 0 ? <div className="empty-state">No orders yet.</div> : (
          <div className="panel-list">
            {orders.map((o) => {
              const meta = ORDER_STATUS_META[o.status];
              const ps = PAYMENT_STATUS_META[paymentStatus(o)];
              return (
                <button key={o.id} type="button" className="panel-row" onClick={() => ui.openOrder(o.id)}>
                  <span className="row-main">
                    <span className="row-title">{o.number} · {formatCurrency(o.total)}</span>
                    <span className="row-sub">{formatDate(o.createdAt)} · {o.totals.pieces} pcs · {ps.label}</span>
                  </span>
                  <StatusBadge tone={meta.tone}>{meta.short}</StatusBadge>
                </button>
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
                    <span className="row-sub">{formatDateTime(p.at)} · {p.kind === 'topup' ? 'Wallet top-up' : o?.number ?? 'Order removed'}</span>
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
