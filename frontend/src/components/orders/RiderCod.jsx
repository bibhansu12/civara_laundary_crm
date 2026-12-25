import { useState } from 'react';
import { Banknote } from 'lucide-react';
import Card from '../common/Card';
import MethodPicker from '../common/MethodPicker';
import StatusBadge from '../common/StatusBadge';
import { Field } from '../common/ui';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../hooks/useAuth';
import { codToCollect, listStatus, orderAddress } from '../../utils/constants';
import { formatCurrency } from '../../utils/format';

/** Orders whose customer has the clothes come first: the rider should have that money by now. */
const rank = (o) => ({ delivered: 0, completed: 0, out_for_delivery: 1 }[o.status] ?? 2);

/**
 * Cash on Delivery on the Riders page, for the shop.
 * All riders: one row per rider with their open work and money. One rider: their unpaid orders,
 * and boxes to enter the money the rider gives the shop.
 */
export default function RiderCod({ riders, rider, onChoose }) {
  return rider ? <OneRider rider={rider} /> : <AllRiders riders={riders} onChoose={onChoose} />;
}

function AllRiders({ riders, onChoose }) {
  const { db } = useStore();
  const { can } = useAuth();
  const rows = riders.map((r) => {
    const cod = codToCollect(db.orders, r.id, db.payments);
    return {
      rider: r,
      cod,
      pickups: db.orders.filter((o) => o.status === 'scheduled' && o.pickup?.riderId === r.id).length,
      deliveries: db.orders.filter((o) => o.delivery?.riderId === r.id && !o.delivery.selfPick && !['cancelled', 'delivered', 'completed'].includes(o.status)).length,
    };
  });
  return (
    <Card className="panel">
      <div className="panel-head"><h2 className="panel-title">COD to collect by rider</h2></div>
      <div className="table-wrap">
        <table className="table table-click">
          <thead>
            <tr>
              <th>Rider</th><th>Phone</th><th className="money-col">To pick up</th><th className="money-col">To deliver</th>
              <th className="money-col">Unpaid orders</th><th className="money-col">COD to collect</th><th aria-label="Open" />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ rider, cod, pickups, deliveries }) => (
              <tr key={rider.id} onClick={() => onChoose(rider.id)}>
                <td className="strong">{rider.name}</td>
                <td>{rider.phone || '—'}</td>
                <td className="money-col">{pickups}</td>
                <td className="money-col">{deliveries}</td>
                <td className="money-col">{cod.count}</td>
                <td className={`money-col strong ${cod.total > 0 ? 'text-red' : ''}`}>{formatCurrency(cod.total)}</td>
                <td><button type="button" className="btn btn-sm" onClick={(e) => { e.stopPropagation(); onChoose(rider.id); }}>{can('payments') && cod.total > 0 ? 'Enter money' : 'Open'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function OneRider({ rider }) {
  const { db, orderCode, receiveFromRider } = useStore();
  const ui = useUI();
  const { can } = useAuth();
  const canPay = can('payments');
  const [total, setTotal] = useState('');
  const [amounts, setAmounts] = useState({}); // order id: text typed in its box
  const [method, setMethod] = useState('cash');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const names = Object.fromEntries(db.staff.map((s) => [s.id, s.name]));
  const cod = codToCollect(db.orders, rider.id, db.payments);
  const rows = cod.rows
    .map((x) => ({ ...x, order: db.orders.find((o) => o.id === x.orderId) }))
    .filter((x) => x.order)
    .sort((a, b) => rank(a.order) - rank(b.order) || String(a.order.delivery?.date ?? '').localeCompare(String(b.order.delivery?.date ?? '')));

  // The whole sum fills the orders from the top until it is used up.
  const spread = (text) => {
    let left = Math.max(0, Math.floor(Number(text) || 0));
    const next = {};
    rows.forEach((x) => {
      const part = Math.min(left, x.amount);
      if (part > 0) next[x.orderId] = String(part);
      left -= part;
    });
    setTotal(text);
    setAmounts(next);
    setError('');
  };
  const setOne = (orderId, text) => {
    const next = { ...amounts, [orderId]: text };
    const sum = rows.reduce((a, x) => a + (Number(next[x.orderId]) || 0), 0);
    setAmounts(next);
    setTotal(sum ? String(sum) : '');
    setError('');
  };

  const save = async (e) => {
    e.preventDefault();
    const value = Number(total);
    if (!Number.isInteger(value) || value <= 0) { setError('Enter the money received, as a whole amount.'); return; }
    if (value > cod.total) { setError(`${rider.name} has only ${formatCurrency(cod.total)} to collect.`); return; }
    const orders = rows.filter((x) => Number(amounts[x.orderId])).map((x) => ({ orderId: x.orderId, amount: Number(amounts[x.orderId]), most: x.amount, order: x.order }));
    const wrong = orders.find((x) => !Number.isInteger(x.amount) || x.amount < 0 || x.amount > x.most);
    if (wrong) { setError(`${orderCode(wrong.order)}: enter a whole amount up to ${formatCurrency(wrong.most)}.`); return; }
    if (orders.reduce((a, x) => a + x.amount, 0) !== value) { setError('The amounts have changed. Enter the money again.'); return; }
    setSaving(true);
    setError('');
    try {
      await receiveFromRider(rider.id, method, orders.map(({ orderId, amount }) => ({ orderId, amount })));
      ui.toast(`${formatCurrency(value)} received from ${rider.name}`);
      setTotal('');
      setAmounts({});
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="panel">
      <div className="panel-head">
        <h2 className="panel-title">COD to collect · {rider.name}</h2>
        <span className="panel-count">{rows.length} {rows.length === 1 ? 'order' : 'orders'} · {formatCurrency(cod.total)}</span>
      </div>
      {rows.length === 0 ? <div className="muted-text">Nothing to collect from {rider.name}.</div> : (
        <form onSubmit={save} noValidate>
          {canPay && (
            <div className="rider-money-bar">
              <Field label={`Money received from ${rider.name} (Rs)`}>
                <div className="input-row">
                  <input id="rider-money" className="input" type="number" inputMode="numeric" min="1" value={total} placeholder="0" onChange={(e) => spread(e.target.value)} />
                  <button type="button" className="btn btn-soft" onClick={() => spread(String(cod.total))}>Full</button>
                </div>
              </Field>
              <Field label="Method"><MethodPicker value={method} onChange={setMethod} noWallet /></Field>
              <button type="submit" className="btn btn-primary" disabled={saving}><Banknote size={16} /> Receive money</button>
            </div>
          )}
          {error && <div className="form-error" role="alert">{error}</div>}
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Order</th><th>Customer</th><th>Phone</th><th>Address</th><th>Status</th>
                  <th className="money-col">Total</th><th className="money-col">Paid</th><th className="money-col">To collect</th>
                  {canPay && <th className="money-col">Money received</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ order, orderId, amount, held }) => {
                  const customer = db.customers.find((c) => c.id === order.customerId);
                  const status = listStatus(order, names, db.warehouseTrips);
                  return (
                    <tr key={orderId}>
                      <td><button type="button" className="link-btn strong" onClick={() => ui.openOrder(orderId)}>{orderCode(order)}</button></td>
                      <td>{customer?.name ?? 'Customer'}</td>
                      <td>{customer?.phone || '—'}</td>
                      <td className="history-address">{orderAddress(order, customer) || 'No address'}</td>
                      <td><StatusBadge tone={status.tone}>{status.label}</StatusBadge></td>
                      <td className="money-col">{formatCurrency(order.total)}</td>
                      <td className="money-col">{formatCurrency(order.paid)}</td>
                      <td className="money-col"><span className="text-red strong">{formatCurrency(amount)}</span>{held > 0 && <div className="muted-text">{formatCurrency(held)} already with rider</div>}</td>
                      {canPay && <td className="money-col"><input className="input rider-money-input" type="number" inputMode="numeric" min="0" max={amount} placeholder="0" value={amounts[orderId] ?? ''} onChange={(e) => setOne(orderId, e.target.value)} aria-label={`Money received for ${customer?.name ?? orderCode(order)}`} /></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </form>
      )}
    </Card>
  );
}
