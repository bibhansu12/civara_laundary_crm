import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Minus, Plus, Trash2, ChevronDown, ChevronUp, Zap, Truck, MapPin, Tag, Printer, Tags,
  MessageCircle, CheckCircle2, ShoppingBasket, Scale, Eye, RotateCcw,
} from 'lucide-react';
import Card from '../components/common/Card';
import { Modal } from '../components/common/Modal';
import { Field, SearchInput, Toggle, Segmented, EmptyState } from '../components/common/ui';
import CustomerPicker from '../components/customers/CustomerPicker';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { GARMENT_CATEGORIES, PAYMENT_METHODS } from '../utils/constants';
import { addDays, dateKey, formatCurrency, uid, formatDate } from '../utils/format';
import { computeTotals, couponProblem, lineTotal, balanceDue } from '../utils/pricing';
import { printReceipt, printTags } from '../utils/print';

const emptyLeg = (date, slot, address) => ({ date, slot, address, riderId: '', selfPick: false, done: false });

export default function PosPage() {
  const store = useStore();
  const { db } = store;
  const ui = useUI();
  const navigate = useNavigate();
  const { orderId } = useParams();
  const [params] = useSearchParams();
  const editing = db.orders.find((o) => o.id === orderId) ?? null;
  const { services: allServices, garments, addons, billing } = { ...db, billing: db.settings.billing };
  const services = allServices.filter((s) => s.active);

  const [serviceId, setServiceId] = useState(services[0]?.id);
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [kgWeight, setKgWeight] = useState('');
  const [kgPieces, setKgPieces] = useState('');

  const [customerId, setCustomerId] = useState(null);
  const [lines, setLines] = useState([]);
  const [expanded, setExpanded] = useState(null);
  const [express, setExpress] = useState(false);
  const [dueDate, setDueDate] = useState('');
  const [dueManual, setDueManual] = useState(false);
  const [pickupOn, setPickupOn] = useState(false);
  const [deliveryOn, setDeliveryOn] = useState(false);
  const [pickup, setPickup] = useState(() => emptyLeg(dateKey(new Date()), db.settings.slots[0], ''));
  const [delivery, setDelivery] = useState(() => emptyLeg('', db.settings.slots[0], ''));
  const [discountType, setDiscountType] = useState('percent');
  const [discountValue, setDiscountValue] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [deliveryOverride, setDeliveryOverride] = useState('');
  const [notes, setNotes] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [markReceived, setMarkReceived] = useState(true);
  const [created, setCreated] = useState(null);
  const [error, setError] = useState('');

  // Load an order for editing, or prefill a customer from ?customer=
  useEffect(() => {
    if (editing) {
      setCustomerId(editing.customerId);
      setLines(structuredClone(editing.items));
      setExpress(editing.express);
      setDueDate(dateKey(editing.dueAt));
      setDueManual(true);
      setPickupOn(Boolean(editing.pickup));
      setDeliveryOn(Boolean(editing.delivery));
      if (editing.pickup) setPickup(editing.pickup);
      if (editing.delivery) setDelivery(editing.delivery);
      setDiscountType(editing.discountType ?? 'percent');
      setDiscountValue(editing.discountValue ? String(editing.discountValue) : '');
      setCouponCode(editing.couponCode ?? '');
      setCouponInput(editing.couponCode ?? '');
      setDeliveryOverride(editing.deliveryChargeOverride ?? '');
      setNotes(editing.notes ?? '');
    } else {
      const c = params.get('customer');
      if (c && db.customers.some((x) => x.id === c)) setCustomerId(c);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  const customer = db.customers.find((c) => c.id === customerId);

  // Fill addresses from the customer when they are blank.
  useEffect(() => {
    if (!customer) return;
    setPickup((p) => (p.address ? p : { ...p, address: customer.address }));
    setDelivery((d) => (d.address ? d : { ...d, address: customer.address }));
  }, [customer]);

  const service = services.find((s) => s.id === serviceId);

  const autoDue = useMemo(() => {
    const tat = lines.length
      ? Math.max(...lines.map((l) => allServices.find((s) => s.id === l.serviceId)?.turnaround ?? billing.defaultTurnaround))
      : billing.defaultTurnaround;
    return dateKey(addDays(new Date(), express ? 1 : tat));
  }, [lines, express, allServices, billing.defaultTurnaround]);

  const effectiveDue = dueManual && dueDate ? dueDate : autoDue;

  useEffect(() => {
    if (!deliveryOn) return;
    setDelivery((d) => (d.date && dueManual ? d : { ...d, date: effectiveDue }));
  }, [deliveryOn, effectiveDue, dueManual]);

  const coupon = couponCode ? db.coupons.find((c) => c.code === couponCode) : null;
  const totals = computeTotals(lines, { services: allServices, addons, billing }, {
    express,
    discountType,
    discountValue: Number(discountValue || 0),
    coupon,
    deliveryCharge: deliveryOverride === '' ? null : Number(deliveryOverride),
    hasDelivery: pickupOn || deliveryOn,
  });

  const visibleGarments = useMemo(() => {
    if (!service || service.unit === 'kg') return [];
    const q = search.trim().toLowerCase();
    return garments.filter((g) =>
      g.active && g.prices[service.id] &&
      (category === 'All' || g.category === category) &&
      (!q || g.name.toLowerCase().includes(q))
    );
  }, [garments, service, category, search]);

  const addGarment = (g) => {
    setError('');
    setLines((ls) => {
      const i = ls.findIndex((l) => l.garmentId === g.id && l.serviceId === service.id);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l));
      return [...ls, { id: uid('ln'), serviceId: service.id, garmentId: g.id, name: g.name, qty: 1, weight: 0, unitPrice: g.prices[service.id], addonIds: [], color: '', brand: '', notes: '' }];
    });
  };

  const addKg = () => {
    const w = Number(kgWeight);
    if (!w || w <= 0) {
      setError('Enter the weight in kg.');
      return;
    }
    setError('');
    setLines((ls) => [...ls, { id: uid('ln'), serviceId: service.id, garmentId: null, name: `${service.name} (per kg)`, qty: Number(kgPieces || 0), weight: Math.round(w * 10) / 10, unitPrice: service.rate, addonIds: [], color: '', brand: '', notes: '' }]);
    setKgWeight('');
    setKgPieces('');
  };

  const patchLine = (id, patch) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const removeLine = (id) => setLines((ls) => ls.filter((l) => l.id !== id));

  const applyCoupon = () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    const c = db.coupons.find((x) => x.code === code);
    const problem = couponProblem(c, totals.subtotal);
    if (problem) {
      ui.toast(problem, 'error');
      return;
    }
    setCouponCode(code);
    setCouponInput(code);
    setDiscountValue('');
    ui.toast(`Coupon ${code} applied`);
  };

  const reset = () => {
    setCustomerId(null);
    setLines([]);
    setExpress(false);
    setDueManual(false);
    setDueDate('');
    setPickupOn(false);
    setDeliveryOn(false);
    setPickup(emptyLeg(dateKey(new Date()), db.settings.slots[0], ''));
    setDelivery(emptyLeg('', db.settings.slots[0], ''));
    setDiscountValue('');
    setCouponCode('');
    setCouponInput('');
    setDeliveryOverride('');
    setNotes('');
    setPayAmount('');
    setPayMethod('cash');
    setError('');
  };

  const submit = () => {
    if (!customer) return setError('Choose or add a customer first.');
    if (lines.length === 0) return setError('Add at least one garment.');
    if (lines.some((l) => (allServices.find((s) => s.id === l.serviceId)?.unit === 'kg' ? !(l.weight > 0) : !(l.qty > 0)))) return setError('Every line needs a quantity or weight above zero.');
    if (deliveryOn && !delivery.address.trim()) return setError('Add a delivery address.');
    const pay = Math.round(Number(payAmount || 0));
    if (pay > totals.total) return setError('Payment is more than the order total.');
    if (payMethod === 'wallet' && pay > Number(customer.wallet || 0)) return setError(`Wallet has only ${formatCurrency(customer.wallet)}.`);

    const dueAt = new Date(`${effectiveDue}T18:00:00`).toISOString();
    const patch = {
      customerId,
      items: lines,
      express,
      dueAt,
      discountType,
      discountValue: couponCode ? 0 : Number(discountValue || 0),
      couponCode,
      deliveryChargeOverride: deliveryOverride === '' ? null : Number(deliveryOverride),
      pickup: pickupOn ? { ...pickup, done: editing ? pickup.done : true } : null,
      delivery: deliveryOn ? { ...delivery, date: delivery.date || effectiveDue } : null,
      notes,
    };

    if (editing) {
      store.editOrder(editing.id, patch);
      if (editing.status === 'scheduled' && markReceived) store.setOrderStatus(editing.id, 'received', 'Garments counted at counter');
      if (pay > 0) store.recordPayment({ orderId: editing.id, customerId, amount: Math.min(pay, balanceDue({ ...editing, total: totals.total })), method: payMethod });
      ui.toast(`${editing.number} updated`);
      setCreated(store.db.orders.find((o) => o.id === editing.id) ?? { ...editing, ...patch, totals, total: totals.total });
      return undefined;
    }

    const order = store.createOrder({ ...patch, payment: pay > 0 ? { amount: pay, method: payMethod } : null });
    ui.toast(`Order ${order.number} created`);
    setCreated(order);
    return undefined;
  };

  // The success dialog reads the latest copy of the order from the store.
  const createdOrder = created ? db.orders.find((o) => o.id === created.id) ?? created : null;
  const createdCustomer = createdOrder ? db.customers.find((c) => c.id === createdOrder.customerId) : null;
  const printCtx = { customer: createdCustomer, services: allServices, addons, settings: db.settings };

  const finish = () => {
    setCreated(null);
    reset();
    if (editing) navigate('/pos');
  };

  return (
    <>
      <div className="page-heading row-between">
        <div>
          <h1>{editing ? `Edit ${editing.number}` : 'New order'}</h1>
          <p>{editing ? 'Change garments, dates or pricing. Payments are collected from the order.' : 'Counter billing: pick a customer, add garments, take payment.'}</p>
        </div>
        <div className="page-actions">
          {editing && <button type="button" className="btn" onClick={() => ui.openOrder(editing.id)}><Eye size={16} /> View order</button>}
          {editing && <button type="button" className="btn" onClick={() => { reset(); navigate('/pos'); }}>Start a new order instead</button>}
          {!editing && lines.length > 0 && <button type="button" className="btn" onClick={reset}><RotateCcw size={16} /> Clear</button>}
        </div>
      </div>

      <div className="pos">
        {/* ---------- Catalog ---------- */}
        <Card className="pos-catalog">
          <div className="svc-tabs" role="tablist" aria-label="Service">
            {services.map((s) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={s.id === serviceId}
                className={`svc-tab tone-${s.tone} ${s.id === serviceId ? 'active' : ''}`}
                onClick={() => { setServiceId(s.id); setSearch(''); }}
              >
                <span className="svc-code">{s.code}</span>
                <span className="svc-name">{s.name}</span>
                <span className="svc-unit">{s.unit === 'kg' ? `${formatCurrency(s.rate)}/kg` : 'per piece'}</span>
              </button>
            ))}
          </div>

          {!service ? (
            <EmptyState title="No active services" text="Add services in Services & prices." />
          ) : service.unit === 'kg' ? (
            <div className="kg-box">
              <Scale size={28} className="text-teal" />
              <div>
                <h3>{service.name} by weight</h3>
                <p className="muted-text">{formatCurrency(service.rate)} per kg · ready in {service.turnaround} days</p>
              </div>
              <div className="kg-form">
                <Field label="Weight (kg)">
                  <input className="input" type="number" min="0" step="0.1" value={kgWeight} onChange={(e) => setKgWeight(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addKg()} placeholder="e.g. 4.5" />
                </Field>
                <Field label="No. of pieces">
                  <input className="input" type="number" min="0" value={kgPieces} onChange={(e) => setKgPieces(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addKg()} placeholder="for tagging" />
                </Field>
                <button type="button" className="btn btn-primary" onClick={addKg}><Plus size={16} /> Add {kgWeight ? formatCurrency(Number(kgWeight) * service.rate) : ''}</button>
              </div>
              <div className="kg-quick">
                {[2, 3, 4, 5, 6, 8].map((w) => (
                  <button key={w} type="button" className="chip" onClick={() => setKgWeight(String(w))}>{w} kg</button>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="catalog-tools">
                <div className="filter-tabs">
                  {['All', ...GARMENT_CATEGORIES].map((c) => (
                    <button key={c} type="button" className={`chip ${category === c ? 'active' : ''}`} onClick={() => setCategory(c)}>{c}</button>
                  ))}
                </div>
                <SearchInput value={search} onChange={setSearch} placeholder="Find garment…" />
              </div>
              {visibleGarments.length === 0 ? (
                <div className="empty-state">No garments priced for {service.name}{category !== 'All' ? ` in ${category}` : ''}.</div>
              ) : (
                <div className="garment-grid">
                  {visibleGarments.map((g) => {
                    const inCart = lines.find((l) => l.garmentId === g.id && l.serviceId === service.id);
                    return (
                      <button key={g.id} type="button" className={`garment-tile ${inCart ? 'in-cart' : ''}`} onClick={() => addGarment(g)}>
                        {inCart && <span className="garment-count">{inCart.qty}</span>}
                        <span className="garment-name">{g.name}</span>
                        <span className="garment-cat">{g.category}</span>
                        <span className="garment-price">{formatCurrency(g.prices[service.id])}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </Card>

        {/* ---------- Cart ---------- */}
        <Card className="pos-cart">
          <Field label="Customer">
            <CustomerPicker value={customerId} onChange={(id) => { setCustomerId(id); setError(''); }} />
          </Field>

          <div className="cart-lines">
            {lines.length === 0 ? (
              <EmptyState compact icon={ShoppingBasket} title="Basket is empty" text="Tap garments on the left to add them." />
            ) : (
              lines.map((l) => {
                const svc = allServices.find((s) => s.id === l.serviceId);
                const isKg = svc?.unit === 'kg';
                const open = expanded === l.id;
                return (
                  <div key={l.id} className="cart-line">
                    <div className="cart-line-main">
                      <span className={`svc-dot tone-${svc?.tone}`}>{svc?.code}</span>
                      <div className="cart-line-name">
                        <strong>{l.name}</strong>
                        <span>
                          {isKg ? `${formatCurrency(l.unitPrice)}/kg` : `${formatCurrency(l.unitPrice)} each`}
                          {l.addonIds.length > 0 && ` · ${l.addonIds.map((id) => addons.find((a) => a.id === id)?.name).join(', ')}`}
                          {l.color && ` · ${l.color}`}
                        </span>
                      </div>
                      {isKg ? (
                        <div className="kg-edit">
                          <input className="input input-sm" type="number" min="0" step="0.1" value={l.weight} onChange={(e) => patchLine(l.id, { weight: Number(e.target.value) })} aria-label="Weight in kg" />
                          <span>kg</span>
                        </div>
                      ) : (
                        <div className="stepper-input">
                          <button type="button" onClick={() => (l.qty <= 1 ? removeLine(l.id) : patchLine(l.id, { qty: l.qty - 1 }))} aria-label="Decrease"><Minus size={14} /></button>
                          <input type="number" min="1" value={l.qty} onChange={(e) => patchLine(l.id, { qty: Math.max(0, Number(e.target.value)) })} aria-label="Quantity" />
                          <button type="button" onClick={() => patchLine(l.id, { qty: l.qty + 1 })} aria-label="Increase"><Plus size={14} /></button>
                        </div>
                      )}
                      <strong className="cart-line-total">{formatCurrency(lineTotal(l, svc, addons))}</strong>
                      <button type="button" className="icon-btn icon-btn-sm" onClick={() => setExpanded(open ? null : l.id)} aria-label="Line options" title="Add-ons, colour, notes">
                        {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                      </button>
                    </div>
                    {open && (
                      <div className="cart-line-extra">
                        <div className="addon-row">
                          {addons.filter((a) => a.active).map((a) => {
                            const on = l.addonIds.includes(a.id);
                            return (
                              <button key={a.id} type="button" className={`chip chip-sm ${on ? 'active' : ''}`} onClick={() => patchLine(l.id, { addonIds: on ? l.addonIds.filter((x) => x !== a.id) : [...l.addonIds, a.id] })}>
                                {a.name} +{formatCurrency(a.price)}
                              </button>
                            );
                          })}
                        </div>
                        <div className="form-grid form-grid-3">
                          <Field label="Rate (₹)">
                            <input className="input input-sm" type="number" min="0" value={l.unitPrice} onChange={(e) => patchLine(l.id, { unitPrice: Number(e.target.value) })} />
                          </Field>
                          {isKg && (
                            <Field label="Pieces">
                              <input className="input input-sm" type="number" min="0" value={l.qty} onChange={(e) => patchLine(l.id, { qty: Number(e.target.value) })} />
                            </Field>
                          )}
                          <Field label="Colour">
                            <input className="input input-sm" value={l.color} onChange={(e) => patchLine(l.id, { color: e.target.value })} placeholder="e.g. Navy" />
                          </Field>
                          <Field label="Brand">
                            <input className="input input-sm" value={l.brand} onChange={(e) => patchLine(l.id, { brand: e.target.value })} placeholder="optional" />
                          </Field>
                        </div>
                        <Field label="Condition / instructions">
                          <input className="input input-sm" value={l.notes} onChange={(e) => patchLine(l.id, { notes: e.target.value })} placeholder="e.g. button missing, stain on collar" />
                        </Field>
                        <button type="button" className="link-btn text-red" onClick={() => removeLine(l.id)}><Trash2 size={13} /> Remove line</button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="cart-options">
            <Toggle checked={express} onChange={setExpress} label={<><Zap size={14} /> Express service</>} description={`+${billing.expressPct}% · ready next day`} />
            <Field label="Due date" hint={dueManual ? <button type="button" className="link-btn" onClick={() => setDueManual(false)}>Use automatic date ({formatDate(autoDue)})</button> : 'Set from the slowest service in the basket'}>
              <input className="input input-sm" type="date" value={effectiveDue} min={dateKey(new Date())} onChange={(e) => { setDueDate(e.target.value); setDueManual(true); }} />
            </Field>

            <Toggle checked={pickupOn} onChange={setPickupOn} label={<><MapPin size={14} /> Picked up from customer</>} description="We collected these garments" />
            <Toggle checked={deliveryOn} onChange={setDeliveryOn} label={<><Truck size={14} /> Home delivery</>} description={`${formatCurrency(billing.deliveryCharge)} · free above ${formatCurrency(billing.freeDeliveryAbove)}`} />
            {deliveryOn && (
              <div className="leg-form">
                <div className="form-grid">
                  <Field label="Delivery date">
                    <input className="input input-sm" type="date" value={delivery.date || effectiveDue} onChange={(e) => setDelivery((d) => ({ ...d, date: e.target.value }))} />
                  </Field>
                  <Field label="Slot">
                    <select className="input input-sm" value={delivery.slot} onChange={(e) => setDelivery((d) => ({ ...d, slot: e.target.value }))}>
                      {db.settings.slots.map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </Field>
                </div>
                <Field label="Address">
                  <input className="input input-sm" value={delivery.address} onChange={(e) => setDelivery((d) => ({ ...d, address: e.target.value }))} placeholder="Delivery address" />
                </Field>
              </div>
            )}
            {(pickupOn || deliveryOn) && (
              <Field label="Pickup / delivery charge (₹)" hint="Leave blank to use the standard rule">
                <input className="input input-sm" type="number" min="0" value={deliveryOverride} onChange={(e) => setDeliveryOverride(e.target.value)} placeholder={`Auto: ${formatCurrency(totals.subtotal >= billing.freeDeliveryAbove ? 0 : billing.deliveryCharge)}`} />
              </Field>
            )}

            <div className="discount-row">
              <Field label="Discount">
                <div className="input-row">
                  <select className="input input-sm" style={{ maxWidth: 82 }} value={discountType} onChange={(e) => setDiscountType(e.target.value)} disabled={Boolean(couponCode)}>
                    <option value="percent">%</option>
                    <option value="flat">₹</option>
                  </select>
                  <input className="input input-sm" type="number" min="0" value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} placeholder="0" disabled={Boolean(couponCode)} />
                </div>
              </Field>
              <Field label="Coupon">
                {couponCode ? (
                  <div className="coupon-applied">
                    <Tag size={14} /> {couponCode}
                    <button type="button" className="link-btn text-red" onClick={() => { setCouponCode(''); setCouponInput(''); }}>Remove</button>
                  </div>
                ) : (
                  <div className="input-row">
                    <input className="input input-sm" value={couponInput} onChange={(e) => setCouponInput(e.target.value.toUpperCase())} onKeyDown={(e) => e.key === 'Enter' && applyCoupon()} placeholder="CODE" />
                    <button type="button" className="btn btn-sm" onClick={applyCoupon}>Apply</button>
                  </div>
                )}
              </Field>
            </div>

            <Field label="Order note">
              <input className="input input-sm" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Visible to the whole team" />
            </Field>
          </div>

          <div className="totals">
            <div><span>Subtotal · {totals.pieces} pcs{totals.weight ? ` · ${Math.round(totals.weight * 10) / 10} kg` : ''}</span><span>{formatCurrency(totals.subtotal)}</span></div>
            {totals.express > 0 && <div><span>Express</span><span>{formatCurrency(totals.express)}</span></div>}
            {totals.discount > 0 && <div><span>Discount{couponCode ? ` (${couponCode})` : ''}</span><span>−{formatCurrency(totals.discount)}</span></div>}
            {(pickupOn || deliveryOn) && <div><span>Pickup / delivery</span><span>{formatCurrency(totals.delivery)}</span></div>}
            {totals.tax > 0 && <div><span>{billing.taxLabel} {billing.taxRate}%</span><span>{formatCurrency(totals.tax)}</span></div>}
            <div className="totals-grand"><span>Total</span><span>{formatCurrency(totals.total)}</span></div>
            {editing && <div><span>Already paid</span><span>{formatCurrency(editing.paid)}</span></div>}
          </div>

          <div className="pay-now">
            <div className="pay-now-head">
              <span className="od-h">{editing ? 'Collect now (optional)' : deliveryOn ? 'Payment now (advance)' : 'Payment now'}</span>
              <span className="pay-quick">
                <button type="button" className="link-btn" onClick={() => setPayAmount(String(Math.max(0, totals.total - (editing?.paid ?? 0))))}>Full</button>
                <button type="button" className="link-btn" onClick={() => setPayAmount(String(Math.round((totals.total - (editing?.paid ?? 0)) / 2)))}>Half</button>
                <button type="button" className="link-btn" onClick={() => setPayAmount('')}>{deliveryOn ? 'COD – pay on delivery' : 'Pay later'}</button>
              </span>
            </div>
            {deliveryOn && (
              <div className="field-hint">Home delivery selected — the balance can be collected as Cash on Delivery when the clothes are delivered.</div>
            )}
            <div className="input-row">
              <input className="input" type="number" min="0" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder={deliveryOn ? '₹0 – cash on delivery' : '₹0 – pay at handover'} />
            </div>
            {Number(payAmount) > 0 && (
              <div className="method-grid method-grid-sm">
                {PAYMENT_METHODS.map((m) => (
                  <button key={m.key} type="button" className={`method-btn ${payMethod === m.key ? 'active' : ''}`} onClick={() => setPayMethod(m.key)} disabled={m.key === 'wallet' && !(customer?.wallet > 0)}>
                    {m.label}{m.key === 'wallet' && customer ? <small>{formatCurrency(customer.wallet)}</small> : null}
                  </button>
                ))}
              </div>
            )}
          </div>

          {editing?.status === 'scheduled' && (
            <label className="check-row">
              <input type="checkbox" checked={markReceived} onChange={(e) => setMarkReceived(e.target.checked)} />
              Mark as received (garments are at the shop now)
            </label>
          )}

          {error && <div className="form-error" role="alert">{error}</div>}

          <button type="button" className="btn btn-primary btn-block btn-lg" onClick={submit}>
            <CheckCircle2 size={18} /> {editing ? 'Save changes' : `Create order · ${formatCurrency(totals.total)}`}
          </button>
        </Card>
      </div>

      {createdOrder && (
        <Modal
          open
          onClose={finish}
          size="sm"
          title={editing ? 'Order updated' : 'Order created'}
          footer={
            <>
              <button type="button" className="btn" onClick={() => { const id = createdOrder.id; finish(); ui.openOrder(id); }}><Eye size={15} /> View</button>
              <button type="button" className="btn btn-primary" onClick={finish}><Plus size={15} /> {editing ? 'Done' : 'Next order'}</button>
            </>
          }
        >
          <div className="success-box">
            <CheckCircle2 size={40} className="text-green" />
            <div className="success-number">{createdOrder.number}</div>
            <div className="muted-text">{createdCustomer?.name} · due {formatDate(createdOrder.dueAt)}</div>
            <div className="pay-summary">
              <div><span>Total</span><strong>{formatCurrency(createdOrder.total)}</strong></div>
              <div><span>Paid</span><strong>{formatCurrency(createdOrder.paid)}</strong></div>
              <div className="is-due"><span>Balance</span><strong>{formatCurrency(balanceDue(createdOrder))}</strong></div>
            </div>
            <div className="success-actions">
              <button type="button" className="btn" onClick={() => printReceipt(createdOrder, printCtx) || ui.toast('Allow pop-ups to print.', 'error')}><Printer size={15} /> Receipt</button>
              <button type="button" className="btn" onClick={() => printTags(createdOrder, printCtx) || ui.toast('Allow pop-ups to print.', 'error')}><Tags size={15} /> Tags</button>
              <button type="button" className="btn" onClick={() => ui.openComposer({ customerId: createdOrder.customerId, orderId: createdOrder.id, template: 'received' })}><MessageCircle size={15} /> Notify</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
