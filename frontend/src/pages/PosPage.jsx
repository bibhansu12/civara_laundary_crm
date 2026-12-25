import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Minus, Plus, Trash2, ChevronDown, ChevronUp, CalendarDays, Truck, MapPin, Tag, Printer, Tags,
  CheckCircle2, ShoppingBasket, Scale, Eye, RotateCcw, Repeat,
} from 'lucide-react';
import Card from '../components/common/Card';
import BackButton from '../components/common/BackButton';
import { Modal } from '../components/common/Modal';
import { Field, SearchInput, Toggle, Segmented, EmptyState } from '../components/common/ui';
import CustomerPicker from '../components/customers/CustomerPicker';
import PlanPanel from '../components/customers/PlanPanel';
import ClothesPicker from '../components/orders/ClothesPicker';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { useAuth } from '../hooks/useAuth';
import { GARMENT_CATEGORIES, clothesCount, lineClothes, listStatus, orderKg, paymentBadge, pickupPieces, shownKg } from '../utils/constants';
import MethodPicker from '../components/common/MethodPicker';
import { addDays, dateKey, formatCurrency, uid, formatDateTime, formatSlot, toTimeInput } from '../utils/format';
import { computeTotals, couponProblem, lineTotal, balanceDue, normalWashWeight } from '../utils/pricing';
import { currentSubscription, subscriptionMoney, subscriptionUsage } from '../utils/subscriptions';
import { printReceipt, printTags } from '../utils/print';

const emptyLeg = (date, slot, address) => ({ date, slot, address, riderId: '', selfPick: false, done: false });

const DUE_TIME = '18:00'; // until the counter chooses another time

/** Any time of day, saved as "HH:MM"; empty = any time. An older slot such as "08:00 – 10:00" stays until a time is chosen. */
function SlotField({ slot, onChange }) {
  const exact = /^\d\d:\d\d$/.test(slot ?? '');
  return (
    <Field label="Time" hint={slot && !exact ? `Now ${formatSlot(slot)}` : 'Empty = any time'}>
      <input className="input input-sm" type="time" value={exact ? slot : ''} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

export default function PosPage() {
  const store = useStore();
  const { db } = store;
  const ui = useUI();
  const { can } = useAuth();
  const navigate = useNavigate();
  const { orderId } = useParams();
  const [params] = useSearchParams();
  const editing = db.orders.find((o) => o.id === orderId) ?? null;
  const express = Boolean(editing?.express); // new orders are never express; an old express order keeps its charge
  const { services: allServices, garments, addons, billing } = { ...db, billing: db.settings.billing };
  const services = allServices.filter((s) => s.active);

  const [serviceId, setServiceId] = useState('all'); // 'all' = the whole price list
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [kgWeight, setKgWeight] = useState('');
  const [kgPieces, setKgPieces] = useState('');
  const [kgClothes, setKgClothes] = useState([]); // clothes named for the by-weight wash: [{ name, qty }]

  const [customerId, setCustomerId] = useState(null);
  const [planOn, setPlanOn] = useState(true); // charge the customer's monthly plan when there is one
  const [lines, setLines] = useState([]);
  const [expanded, setExpanded] = useState(null);
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState(DUE_TIME);
  const [dueManual, setDueManual] = useState(false);
  const [pickupOn, setPickupOn] = useState(false);
  const [collect, setCollect] = useState(true); // pickup: a rider still has to collect the clothes (else they are at the shop)
  const [deliveryOn, setDeliveryOn] = useState(false);
  const [pickup, setPickup] = useState(() => emptyLeg(dateKey(new Date()), '', ''));
  const [delivery, setDelivery] = useState(() => emptyLeg('', '', ''));
  const [discountType, setDiscountType] = useState('percent');
  const [discountValue, setDiscountValue] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [pickupCharge, setPickupCharge] = useState(''); // empty = usual
  const [homeCharge, setHomeCharge] = useState('');
  const [extraCharge, setExtraCharge] = useState('');
  const [extraChargeNote, setExtraChargeNote] = useState('');
  const [notes, setNotes] = useState('');
  const [rack, setRack] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [planPay, setPlanPay] = useState(''); // money from a plan customer, apart from this order's bill
  const [planMethod, setPlanMethod] = useState('cash');
  const [markReceived, setMarkReceived] = useState(true);
  const [created, setCreated] = useState(null);
  const [error, setError] = useState('');

  // Load an order for editing, or prefill a customer from ?customer=
  useEffect(() => {
    if (editing) {
      setCustomerId(editing.customerId);
      setPlanOn(Boolean(editing.subscriptionId));
      setLines(structuredClone(editing.items));
      setDueDate(dateKey(editing.dueAt));
      setDueTime(toTimeInput(editing.dueAt) || DUE_TIME);
      setDueManual(true);
      setPickupOn(Boolean(editing.pickup));
      setCollect(editing.status === 'scheduled' || (['received', 'at_warehouse'].includes(editing.status) && !editing.pickup));
      // Clothes the rider has not collected yet cannot be at the shop.
      setMarkReceived(!editing.pickup || Boolean(editing.pickup.done));
      setDeliveryOn(Boolean(editing.delivery) && !editing.delivery.selfPick);
      if (editing.pickup) setPickup(editing.pickup);
      if (editing.delivery) setDelivery(editing.delivery);
      setDiscountType(editing.discountType ?? 'percent');
      setDiscountValue(editing.discountValue ? String(editing.discountValue) : '');
      setCouponCode(editing.couponCode ?? '');
      setCouponInput(editing.couponCode ?? '');
      // An older single charge belongs to the delivery, or to the pickup when there is no delivery.
      setPickupCharge(editing.pickup?.charge ?? (editing.delivery ? '' : editing.deliveryChargeOverride) ?? '');
      setHomeCharge(editing.delivery?.charge ?? (editing.delivery ? editing.deliveryChargeOverride : '') ?? '');
      setExtraCharge(editing.extraCharge ? String(editing.extraCharge) : '');
      setExtraChargeNote(editing.extraChargeNote ?? '');
      setNotes(editing.notes ?? '');
      setRack(editing.rack ?? '');
    } else {
      const c = params.get('customer');
      if (c && db.customers.some((x) => x.id === c)) setCustomerId(c);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  const customer = db.customers.find((c) => c.id === customerId);
  // An order keeps the plan it was made on, even after that plan month is over.
  const planSub = (editing?.subscriptionId && editing.customerId === customerId
    ? db.subscriptions.find((s) => s.id === editing.subscriptionId)
    : currentSubscription(db.subscriptions, customerId)) ?? null;
  const planUsage = planSub ? subscriptionUsage(planSub, db.orders, editing?.id) : null;

  const usingPlan = Boolean(planOn && planSub);
  // The plan pays for this trip, so no charge can be typed. A charge already saved on the order stays editable.
  const savedCharge = [editing?.pickup?.charge, editing?.delivery?.charge, editing?.deliveryChargeOverride].some((c) => Number(c) > 0);
  const planTrip = usingPlan && planUsage.pickupsLeft > 0 && !savedCharge;
  const pickupFee = planTrip ? '' : pickupCharge;
  const homeFee = planTrip ? '' : homeCharge;
  const planService = services.find((s) => s.unit === 'kg' && s.normalWash);

  // Plan customers mostly drop off wash by weight, so open the counter on the service their plan covers.
  useEffect(() => {
    if (planSub && planService && !editing) setServiceId(planService.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planSub?.id]);

  // Fill addresses from the customer when they are blank.
  useEffect(() => {
    if (!customer) return;
    setPickup((p) => (p.address ? p : { ...p, address: customer.address }));
    setDelivery((d) => (d.address ? d : { ...d, address: customer.address }));
  }, [customer]);

  // A pickup can only be booked before the wash starts; later the clothes are at the shop for sure.
  const canBook = !editing || ['received', 'at_warehouse'].includes(editing.status);
  const booking = pickupOn && collect && (canBook || editing.status === 'scheduled');
  const arriving = editing?.status === 'scheduled' && markReceived;
  // An order already set to self pick keeps that choice, unless home delivery is switched on.
  const savedSelfPick = !deliveryOn && editing?.delivery?.selfPick ? editing.delivery : null;
  const hasTrip = pickupOn || deliveryOn || Boolean(savedSelfPick);

  const service = services.find((s) => s.id === serviceId);

  const autoDue = useMemo(() => {
    const tat = lines.length
      ? Math.max(...lines.map((l) => allServices.find((s) => s.id === l.serviceId)?.turnaround ?? billing.defaultTurnaround))
      : billing.defaultTurnaround;
    // Washing can only start after the pickup day.
    const from = booking && pickup.date > dateKey(new Date()) ? new Date(`${pickup.date}T12:00:00`) : new Date();
    return dateKey(addDays(from, express ? 1 : tat));
  }, [lines, express, allServices, billing.defaultTurnaround, booking, pickup.date]);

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
    pickupCharge: pickupFee,
    homeCharge: savedSelfPick ? savedSelfPick.charge : homeFee,
    deliveryCharge: savedSelfPick ? editing.deliveryChargeOverride : null,
    hasPickup: pickupOn,
    hasHome: deliveryOn || Boolean(savedSelfPick),
    extraCharge: Number(extraCharge || 0),
    hasDelivery: hasTrip,
    plan: planOn ? planUsage : null,
  });
  const basketKg = shownKg({ totals, items: lines });
  const extraKg = planOn && planSub ? Math.round((normalWashWeight(lines, allServices) - totals.planWeight) * 100) / 100 : 0;
  const planKgLeft = usingPlan ? Math.max(0, Math.round((planUsage.kgLeft - totals.planWeight) * 100) / 100) : 0;
  const toCollect = Math.max(0, totals.total - Number(editing?.paid ?? 0));
  const coveredByPlan = usingPlan && lines.length > 0 && toCollect === 0;
  const planDue = planSub ? subscriptionMoney(planSub, db.payments).due : 0;
  const deliveryHint = billing.deliveryRule === 'weight'
    ? `${formatCurrency(billing.deliveryCharge)} · free above ${billing.freeDeliveryAboveKg} kg normal wash`
    : `${formatCurrency(billing.deliveryCharge)} · free above ${formatCurrency(billing.freeDeliveryAbove)}`;

  const showAll = serviceId === 'all';

  // One tile per garment and service it is priced for.
  const visibleItems = useMemo(() => {
    if (!showAll && (!service || service.unit === 'kg')) return [];
    const q = search.trim().toLowerCase();
    const offered = showAll ? services.filter((s) => s.unit !== 'kg') : [service];
    return offered.flatMap((svc) => garments
      .filter((g) => g.active && g.prices[svc.id]
        && (category === 'All' || g.category === category)
        && (!q || g.name.toLowerCase().includes(q) || (showAll && svc.name.toLowerCase().includes(q))))
      .map((garment) => ({ garment, svc })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [garments, allServices, service, showAll, category, search]);
  const visibleKg = showAll && category === 'All'
    ? services.filter((s) => s.unit === 'kg' && s.name.toLowerCase().includes(search.trim().toLowerCase()))
    : [];

  const addGarment = (g, svc) => {
    setError('');
    setLines((ls) => {
      const i = ls.findIndex((l) => l.garmentId === g.id && l.serviceId === svc.id);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l));
      return [...ls, { id: uid('ln'), serviceId: svc.id, garmentId: g.id, name: g.name, qty: 1, weight: 0, unitPrice: g.prices[svc.id], addonIds: [], color: '', brand: '', notes: '' }];
    });
  };

  const addKg = () => {
    const w = Number(kgWeight);
    if (!w || w <= 0) {
      setError('Enter the weight in kg.');
      return;
    }
    setError('');
    setLines((ls) => [...ls, { id: uid('ln'), serviceId: service.id, garmentId: null, name: `${service.name} (per kg)`, qty: kgClothes.length ? clothesCount(kgClothes) : Number(kgPieces || 0), clothes: kgClothes, weight: Math.round(w * 100) / 100, unitPrice: service.rate, addonIds: [], color: '', brand: '', notes: '' }]);
    setKgWeight('');
    setKgPieces('');
    setKgClothes([]);
  };

  const patchLine = (id, patch) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const removeLine = (id) => setLines((ls) => ls.filter((l) => l.id !== id));

  const applyCoupon = () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    const c = db.coupons.find((x) => x.code === code);
    const problem = couponProblem(c, totals.subtotal - totals.planDiscount);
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
    setKgWeight('');
    setKgPieces('');
    setKgClothes([]);
    setCustomerId(null);
    setPlanOn(true);
    setLines([]);
    setDueManual(false);
    setDueDate('');
    setDueTime(DUE_TIME);
    setPickupOn(false);
    setCollect(true);
    setDeliveryOn(false);
    setPickup(emptyLeg(dateKey(new Date()), '', ''));
    setDelivery(emptyLeg('', '', ''));
    setDiscountValue('');
    setCouponCode('');
    setCouponInput('');
    setPickupCharge('');
    setHomeCharge('');
    setExtraCharge('');
    setExtraChargeNote('');
    setNotes('');
    setRack('');
    setPayAmount('');
    setPayMethod('cash');
    setPlanPay('');
    setPlanMethod('cash');
    setError('');
  };

  // A basket with a weight on every line is weighed already; the server uses that one for the rider too.
  const weighedKg = orderKg([], { items: lines });

  const submit = () => {
    if (!customer) return setError('Choose or add a customer first.');
    // A booked pickup may be saved without clothes: they are counted when they arrive.
    if (lines.length === 0 && (!booking || arriving)) return setError(arriving ? 'Add the garments, or untick "Mark as received".' : 'Add at least one garment.');
    if (booking && !arriving && !pickup.done && !pickup.date) return setError('Choose the pickup date.');
    if (booking && !arriving && !pickup.done && !pickup.address?.trim()) return setError('Add a pickup address.');
    if (lines.some((l) => (allServices.find((s) => s.id === l.serviceId)?.unit === 'kg' ? !(l.weight > 0) : !(l.qty > 0)))) return setError('Every line needs a quantity or weight above zero.');
    if (deliveryOn && !delivery.address.trim()) return setError('Add a delivery address.');
    if (pickupOn && pickup.kg && !(Number(pickup.kg) >= 0.1 && Number(pickup.kg) <= 10000)) return setError('Enter the pickup weight in kg, from 0.1 to 10000, or leave it empty.');
    if ((pickupOn && Number(pickupFee || 0) < 0) || (deliveryOn && Number(homeFee || 0) < 0)) return setError('A charge cannot be negative.');
    if (Number(extraCharge || 0) < 0) return setError('Extra service charge cannot be negative.');
    const pay = coveredByPlan ? 0 : Math.round(Number(payAmount || 0));
    const planMoney = coveredByPlan && can('payments') ? Number(planPay || 0) : 0;
    if (!Number.isInteger(planMoney) || planMoney < 0) return setError('Enter the money received as a whole number.');
    if (pay > totals.total) return setError('Payment is more than the order total.');
    if (payMethod === 'wallet' && pay > Number(customer.wallet || 0)) return setError(`Wallet has only ${formatCurrency(customer.wallet)}.`);

    // Money from a plan customer clears the plan first; anything above that is kept as advance in the wallet.
    const savePlanMoney = () => {
      const toPlan = Math.min(planMoney, planDue);
      if (toPlan > 0) store.recordPayment({ kind: 'subscription', subscriptionId: planSub.id, customerId, amount: toPlan, method: planMethod, note: planSub.planName });
      if (planMoney > toPlan) store.recordPayment({ kind: 'topup', customerId, amount: planMoney - toPlan, method: planMethod, note: 'Advance' });
    };

    const dueAt = new Date(`${effectiveDue}T${dueTime || DUE_TIME}:00`).toISOString();
    const patch = {
      customerId,
      subscriptionId: planOn && planSub ? planSub.id : null,
      items: lines,
      express,
      dueAt,
      discountType,
      discountValue: couponCode ? 0 : Number(discountValue || 0),
      couponCode,
      deliveryChargeOverride: savedSelfPick ? editing.deliveryChargeOverride ?? null : null,
      extraCharge: Math.round(Number(extraCharge || 0)),
      extraChargeNote: Number(extraCharge) > 0 ? extraChargeNote.trim() : '',
      pickup: pickupOn ? { ...pickup, kg: Number(pickup.kg) || null, charge: pickupFee === '' ? null : Number(pickupFee), address: pickup.address?.trim() ?? '', done: booking ? editing?.status === 'scheduled' && Boolean(pickup.done) : true } : null,
      delivery: deliveryOn ? { ...delivery, charge: homeFee === '' ? null : Number(homeFee), selfPick: false, date: delivery.date || effectiveDue } : savedSelfPick,
      rack: rack.trim().toUpperCase(),
      notes,
    };

    if (editing) {
      store.editOrder(editing.id, patch);
      if (arriving) store.setOrderStatus(editing.id, 'received', 'Garments counted at counter');
      else if (booking && editing.status !== 'scheduled') store.setOrderStatus(editing.id, 'scheduled', 'Pickup booked');
      if (pay > 0) store.recordPayment({ orderId: editing.id, customerId, amount: Math.min(pay, balanceDue({ ...editing, total: totals.total })), method: payMethod });
      savePlanMoney();
      ui.toast(`${store.orderCode(editing)} updated`);
      setCreated(store.db.orders.find((o) => o.id === editing.id) ?? { ...editing, ...patch, totals, total: totals.total });
      return undefined;
    }

    const order = store.createOrder({ ...patch, status: booking ? 'scheduled' : 'received', payment: pay > 0 ? { amount: pay, method: payMethod } : null });
    savePlanMoney();
    ui.toast(booking ? `Pickup booked for ${store.orderCode(order)}` : `Order ${store.orderCode(order)} created`);
    setCreated(order);
    return undefined;
  };

  // Clothes expected from a pickup that the counter has not received yet.
  const arrived = editing?.status === 'scheduled' || (editing?.pickup?.dropped && !editing.items.length) ? pickupPieces(editing) : null;

  // The success dialog reads the latest copy of the order from the store.
  const createdOrder = created ? db.orders.find((o) => o.id === created.id) ?? created : null;
  const createdCustomer = createdOrder ? db.customers.find((c) => c.id === createdOrder.customerId) : null;
  const createdSub = createdOrder?.subscriptionId ? db.subscriptions.find((s) => s.id === createdOrder.subscriptionId) : null;
  const createdPlan = createdSub ? { sub: createdSub, usage: subscriptionUsage(createdSub, db.orders) } : null;
  const printCtx = { code: store.orderCode(createdOrder), customer: createdCustomer, services: allServices, addons, settings: db.settings, plan: createdPlan };

  const finish = () => {
    setCreated(null);
    reset();
    if (editing) navigate('/pos', { replace: true });
  };

  return (
    <>
      <div className="page-heading row-between">
        <div>
          <h1 className="page-title"><BackButton />{editing ? `Edit ${store.orderCode(editing)}` : 'New order'}</h1>
          <p>{editing ? 'Change garments, dates or pricing. Payments are collected from the order.' : 'Pick a customer. Wash comes out of their monthly plan; everything else is billed.'}</p>
        </div>
        <div className="page-actions">
          {editing && <button type="button" className="btn" onClick={() => ui.openOrder(editing.id)}><Eye size={16} /> View order</button>}
          {editing && <button type="button" className="btn" onClick={() => { reset(); navigate('/pos', { replace: true }); }}>Start a new order instead</button>}
          {!editing && lines.length > 0 && <button type="button" className="btn" onClick={reset}><RotateCcw size={16} /> Clear</button>}
        </div>
      </div>

      <div className="pos">
        {/* ---------- Catalog ---------- */}
        <Card className="pos-catalog">
          <div className="svc-tabs" role="tablist" aria-label="Service">
            {services.length > 0 && (
              <button type="button" role="tab" aria-selected={showAll} className={`svc-tab tone-teal ${showAll ? 'active' : ''}`} onClick={() => { setServiceId('all'); setSearch(''); }}>
                <span className="svc-code">ALL</span>
                <span className="svc-name">All items</span>
                <span className="svc-unit">full price list</span>
              </button>
            )}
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
                <span className="svc-unit">{usingPlan && s.unit === 'kg' && s.normalWash ? 'In plan' : s.unit === 'kg' ? `${formatCurrency(s.rate)}/kg` : 'per piece'}</span>
              </button>
            ))}
          </div>

          {services.length === 0 || (!service && !showAll) ? (
            <EmptyState title="No active services" text="Add services in Services & prices." />
          ) : !showAll && service.unit === 'kg' ? (
            <div className="kg-box">
              <Scale size={28} className="text-teal" />
              <div>
                <h3>{service.name} by weight</h3>
                <p className="muted-text">{usingPlan && service.normalWash ? `${planKgLeft} kg left on the ${planSub.planName}, extra at ${formatCurrency(service.rate)}/kg` : `${formatCurrency(service.rate)} per kg`} · ready in {service.turnaround} days</p>
              </div>
              <div className="kg-form">
                <Field label="Weight (kg)">
                  <input className="input" type="number" min="0" step="0.1" value={kgWeight} onChange={(e) => setKgWeight(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addKg()} placeholder="e.g. 4.5" />
                </Field>
                <Field label="No. of clothes">
                  <input className="input" type="number" min="0" value={kgClothes.length ? clothesCount(kgClothes) : kgPieces} disabled={kgClothes.length > 0} title={kgClothes.length ? 'Counted from the clothes below' : undefined} onChange={(e) => setKgPieces(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addKg()} placeholder="e.g. 12" />
                </Field>
                <button type="button" className="btn btn-primary" onClick={addKg}><Plus size={16} /> Add {usingPlan && service.normalWash && Number(kgWeight) > 0 ? `${kgWeight} kg` : kgWeight ? formatCurrency(Number(kgWeight) * service.rate) : ''}</button>
              </div>
              <div className="kg-quick">
                {[2, 3, 4, 5, 6, 8].map((w) => (
                  <button key={w} type="button" className="chip" onClick={() => setKgWeight(String(w))}>{w} kg</button>
                ))}
              </div>
              <div className="kg-clothes">
                <h3>Clothes in this wash (optional)</h3>
                <p className="muted-text">Tap to add one. The price stays by weight.</p>
                <ClothesPicker value={kgClothes} onChange={setKgClothes} service={service} />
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
              {visibleItems.length + visibleKg.length === 0 ? (
                <div className="empty-state">No garments priced{showAll ? '' : ` for ${service.name}`}{category !== 'All' ? ` in ${category}` : ''}.</div>
              ) : (
                <div className="garment-grid">
                  {visibleKg.map((s) => (
                    <button key={s.id} type="button" className="garment-tile" onClick={() => setServiceId(s.id)}>
                      <span className="garment-name">{s.name}</span>
                      <span className="garment-cat">By weight</span>
                      <span className="garment-price">{formatCurrency(s.rate)}/kg</span>
                    </button>
                  ))}
                  {visibleItems.map(({ garment: g, svc }) => {
                    const inCart = lines.find((l) => l.garmentId === g.id && l.serviceId === svc.id);
                    return (
                      <button key={`${g.id}-${svc.id}`} type="button" className={`garment-tile ${inCart ? 'in-cart' : ''}`} onClick={() => addGarment(g, svc)}>
                        {inCart && <span className="garment-count">{inCart.qty}</span>}
                        <span className="garment-name">{g.name}</span>
                        <span className="garment-cat">{showAll ? svc.name : g.category}</span>
                        <span className="garment-price">{formatCurrency(g.prices[svc.id])}</span>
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
            <CustomerPicker value={customerId} onChange={(id) => { setCustomerId(id); setPlanOn(true); setError(''); }} />
          </Field>
          {customer && <PlanPanel customerId={customerId} sub={planSub} exceptOrderId={editing?.id} />}
          {planSub && (
            <Toggle
              checked={planOn}
              onChange={setPlanOn}
              label={<><Repeat size={14} /> Use {planSub.planName}</>}
              description={planOn ? 'Wash and one pickup come out of the plan' : 'Off: this order is billed at normal rates'}
            />
          )}
          {usingPlan && !planService && (
            <div className="callout tone-amber">No service is marked as normal wash, so plans cover nothing. Switch it on for your wash service in Services &amp; prices.</div>
          )}
          {extraKg > 0 && <div className="callout tone-amber">{extraKg} kg is over the plan and billed at the normal rate.</div>}
          {planOn && planSub && (pickupOn || deliveryOn) && !totals.planPickup && <div className="callout tone-amber">All plan pickups are used, so the normal delivery charge applies.</div>}

          {arrived && (
            <div className={`callout tone-${totals.pieces > 0 && totals.pieces !== arrived ? 'amber' : 'teal'}`}>
              {editing.pickup.collectedPieces ? `The rider counted ${arrived} clothes` : `The customer said ${arrived} clothes`}
              {editing.pickup.collectedPieces && editing.pickup.pieces ? ` (booked ${editing.pickup.pieces})` : ''}
              {editing.pickup.kg ? `, about ${editing.pickup.kg} kg` : ''}
              {totals.pieces > 0 ? `, the basket has ${totals.pieces}.` : '. Count them and fill the basket.'}
            </div>
          )}

          <section className="pos-section">
            <h2 className="pos-section-title">Basket{lines.length > 0 && <span>{lines.length} {lines.length === 1 ? 'item' : 'items'}</span>}</h2>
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
                          {l.clothes?.length > 0 && <span>{lineClothes(l).join(', ')}</span>}
                        </div>
                        {isKg ? (
                          <div className="kg-edit">
                            <input className="input input-sm" type="number" min="0" step="0.1" value={l.weight} onChange={(e) => patchLine(l.id, { weight: Number(e.target.value) })} aria-label="Weight in kg" />
                            <span>kg</span>
                            <input className="input input-sm" type="number" min="0" step="1" value={l.qty || ''} placeholder="0" disabled={l.clothes?.length > 0} title={l.clothes?.length ? 'Counted from the clothes list' : undefined} onChange={(e) => patchLine(l.id, { qty: Math.max(0, Math.round(Number(e.target.value))) })} aria-label="Number of clothes" />
                            <span>pcs</span>
                          </div>
                        ) : (
                          <div className="piece-edit">
                          <div className="stepper-input">
                            <button type="button" onClick={() => (l.qty <= 1 ? removeLine(l.id) : patchLine(l.id, { qty: l.qty - 1 }))} aria-label="Decrease"><Minus size={14} /></button>
                            <input type="number" min="1" value={l.qty} onChange={(e) => patchLine(l.id, { qty: Math.max(0, Number(e.target.value)) })} aria-label="Quantity" />
                            <button type="button" onClick={() => patchLine(l.id, { qty: l.qty + 1 })} aria-label="Increase"><Plus size={14} /></button>
                          </div>
                          <label title="Weight of all these clothes together. Only for the record, the price stays by piece.">
                            <input className="input input-sm" type="number" min="0" step="0.1" value={l.kg ?? ''} placeholder="0" onChange={(e) => patchLine(l.id, { kg: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) })} aria-label={`Weight of ${l.name} in kg, optional`} />
                            kg
                          </label>
                          </div>
                        )}
                        <strong className="cart-line-total">{formatCurrency(lineTotal(l, svc, addons))}</strong>
                        <div className="cart-line-actions">
                          <button type="button" className="icon-btn icon-btn-sm icon-btn-danger" onClick={() => removeLine(l.id)} aria-label="Remove line" title="Remove line">
                            <Trash2 size={14} />
                          </button>
                          <button type="button" className="icon-btn icon-btn-sm" onClick={() => setExpanded(open ? null : l.id)} aria-label="Line options" title={isKg ? 'Clothes, add-ons, notes' : 'Add-ons, colour, notes'}>
                            {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                          </button>
                        </div>
                      </div>
                      {open && (
                        <div className="cart-line-extra">
                          {isKg && (
                            <Field label="Clothes in this wash">
                              <ClothesPicker value={l.clothes ?? []} onChange={(clothes) => patchLine(l.id, { clothes, qty: clothesCount(clothes) })} service={svc} />
                            </Field>
                          )}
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
                            <Field label="Rate (Rs)">
                              <input className="input input-sm" type="number" min="0" value={l.unitPrice} onChange={(e) => patchLine(l.id, { unitPrice: Number(e.target.value) })} />
                            </Field>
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
          </section>

          <section className="pos-section">
            <h2 className="pos-section-title">Dates &amp; delivery</h2>
            <div className="pos-rows">
              <div className="pos-row">
                <label className="toggle-text" htmlFor="pos-due">
                  <span className="toggle-label"><CalendarDays size={14} /> Due date</span>
                </label>
                <span className="due-boxes">
                  <input id="pos-due" className="input input-sm" type="date" value={dueManual ? dueDate : autoDue} onChange={(e) => { setDueDate(e.target.value); setDueManual(true); }} onBlur={() => { if (!dueDate) setDueManual(false); }} />
                  <input className="input input-sm" type="time" aria-label="Due time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} onBlur={() => { if (!dueTime) setDueTime(DUE_TIME); }} />
                </span>
              </div>
              <Toggle checked={pickupOn} onChange={setPickupOn} label={<><MapPin size={14} /> Pickup from customer</>} description={pickupOn ? 'A rider collects the clothes' : 'Off: the customer brings the clothes'} />
              {pickupOn && (
                <div className="leg-form">
                  {canBook && (
                    <Segmented small label="Where are the clothes" value={collect ? 'collect' : 'here'} onChange={(k) => setCollect(k === 'collect')} options={[{ key: 'collect', label: 'Still with customer' }, { key: 'here', label: 'Already at shop' }]} />
                  )}
                  {booking && (
                    <>
                      <div className="form-grid">
                        <Field label="Pickup date">
                          <input className="input input-sm" type="date" value={pickup.date || ''} onChange={(e) => setPickup((p) => ({ ...p, date: e.target.value }))} />
                        </Field>
                        <SlotField key={editing?.id} slot={pickup.slot} onChange={(slot) => setPickup((p) => ({ ...p, slot }))} />
                      </div>
                      <Field label="Pickup address">
                        <input className="input input-sm" value={pickup.address || ''} maxLength={300} onChange={(e) => { setPickup((p) => ({ ...p, address: e.target.value })); setError(''); }} placeholder="House, street, area" />
                      </Field>
                    </>
                  )}
                  <Field label={booking ? 'Pickup rider' : 'Brought by'}>
                    <select className="input input-sm" value={pickup.riderId || ''} onChange={(e) => setPickup((p) => ({ ...p, riderId: e.target.value }))}>
                      <option value="">{booking ? 'Assign later' : 'No rider chosen'}</option>
                      {db.staff.filter((s) => s.id === pickup.riderId || (s.role === 'rider' && s.active)).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Pickup charge (Rs)" hint={planTrip ? 'Included in the plan' : deliveryOn ? 'Only for the pickup. The delivery has its own charge.' : 'Leave blank for the usual charge'}>
                    <input className="input input-sm" type="number" min="0" disabled={planTrip} value={pickupFee} onChange={(e) => { setPickupCharge(e.target.value); setError(''); }} placeholder={`Auto: ${formatCurrency(totals.pickupCharge)}`} />
                  </Field>
                  <Field label="Weight (kg)" hint={weighedKg ? 'Taken from the basket. It counts for the rider.' : booking ? 'Optional: what the customer said. It counts for the rider.' : 'Counts for the rider, not in the bill. Not known yet? Add it later with "Edit order".'}>
                    <input className="input input-sm" type="number" inputMode="decimal" min="0.1" step="0.1" disabled={Boolean(weighedKg)} value={weighedKg ?? pickup.kg ?? ''} onChange={(e) => { const { value } = e.target; setPickup((p) => ({ ...p, kg: value })); setError(''); }} placeholder="e.g. 5" />
                  </Field>
                  {booking && !arriving && !pickup.done && !pickup.riderId && <div className="callout tone-amber">No rider chosen. This pickup goes to a rider only after you choose one.</div>}
                  {booking && <div className="field-hint">Status after saving: <strong>{arriving ? 'Not washed' : listStatus({ status: 'scheduled', pickup }).label}</strong></div>}
                </div>
              )}
              <div className="pos-row">
                <span className="toggle-text pos-row-wide">
                  <span className="toggle-label"><Truck size={14} /> After washing</span>
                  <span className="toggle-desc">{!deliveryOn ? 'The customer collects from the shop' : planOn && planUsage?.pickupsLeft > 0 ? 'Included in the plan · uses one pickup' : deliveryHint}</span>
                </span>
                <Segmented small label="After washing" value={deliveryOn ? 'home' : 'self'} onChange={(k) => setDeliveryOn(k === 'home')} options={[{ key: 'self', label: 'Self pick' }, { key: 'home', label: 'Home delivery' }]} />
              </div>
              {deliveryOn && (
                <div className="leg-form">
                  <div className="form-grid">
                    <Field label="Delivery date">
                      <input className="input input-sm" type="date" value={delivery.date || effectiveDue} onChange={(e) => setDelivery((d) => ({ ...d, date: e.target.value }))} />
                    </Field>
                    <SlotField key={editing?.id} slot={delivery.slot} onChange={(slot) => setDelivery((d) => ({ ...d, slot }))} />
                  </div>
                  <Field label="Address">
                    <input className="input input-sm" value={delivery.address} onChange={(e) => setDelivery((d) => ({ ...d, address: e.target.value }))} placeholder="Delivery address" />
                  </Field>
                  <Field label="Delivery charge (Rs)" hint={planTrip ? 'Included in the plan' : 'Leave blank for the usual charge'}>
                    <input className="input input-sm" type="number" min="0" disabled={planTrip} value={homeFee} onChange={(e) => { setHomeCharge(e.target.value); setError(''); }} placeholder={`Auto: ${formatCurrency(totals.deliveryCharge)}`} />
                  </Field>
                </div>
              )}
            </div>
          </section>

          <section className="pos-section">
            <h2 className="pos-section-title">Extra service charge</h2>
            <div className="discount-row">
              <Field label="Amount (Rs)">
                <input className="input input-sm" type="number" min="0" step="1" value={extraCharge} onChange={(e) => { setExtraCharge(e.target.value); setError(''); }} placeholder="0" />
              </Field>
              <Field label="Reason (not on the bill)">
                <input className="input input-sm" value={extraChargeNote} maxLength={80} onChange={(e) => setExtraChargeNote(e.target.value)} placeholder="e.g. Heavy stain removal" />
              </Field>
            </div>
          </section>

          <section className="pos-section">
            <h2 className="pos-section-title">Discount &amp; notes</h2>
            <div className="discount-row">
              <Field label="Discount">
                <div className="input-row">
                  <select className="input input-sm" style={{ maxWidth: 82 }} value={discountType} onChange={(e) => setDiscountType(e.target.value)} disabled={Boolean(couponCode)}>
                    <option value="percent">%</option>
                    <option value="flat">Rs</option>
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
              <Field label="Rack / shelf">
                <input className="input input-sm" value={rack} maxLength={20} onChange={(e) => setRack(e.target.value.toUpperCase())} placeholder="e.g. A-12" />
              </Field>
              <Field label="Order note">
                <input className="input input-sm" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Visible to the whole team" />
              </Field>
            </div>
          </section>

          <div className="totals">
            <div><span>Subtotal · {totals.pieces} pcs{basketKg ? ` · ${basketKg} kg` : ''}</span><span>{formatCurrency(totals.subtotal)}</span></div>
            {totals.planDiscount > 0 && <div><span>{planSub?.planName} · {totals.planWeight} kg</span><span>−{formatCurrency(totals.planDiscount)}</span></div>}
            {totals.express > 0 && <div><span>Express</span><span>{formatCurrency(totals.express)}</span></div>}
            {totals.discount > 0 && <div><span>Discount{couponCode ? ` (${couponCode})` : ''}</span><span>−{formatCurrency(totals.discount)}</span></div>}
            {pickupOn && <div><span>Pickup charge</span><span>{formatCurrency(totals.pickupCharge)}</span></div>}
            {(deliveryOn || savedSelfPick) && <div><span>Delivery charge</span><span>{formatCurrency(totals.deliveryCharge)}</span></div>}
            {totals.extra > 0 && <div><span>Extra service charge</span><span>{formatCurrency(totals.extra)}</span></div>}
            {usingPlan && lines.length > 0 && <div><span>Plan balance after this order</span><span>{planKgLeft} kg · {planUsage.pickupsLeft - (totals.planPickup ? 1 : 0)} pickups</span></div>}
            <div className="totals-grand"><span>{usingPlan ? 'To bill, outside plan' : 'Total'}</span><span>{formatCurrency(totals.total)}</span></div>
            {editing && <div><span>Already paid</span><span>{formatCurrency(editing.paid)}</span></div>}
          </div>

          {coveredByPlan ? (
            <>
              <div className="callout tone-teal"><CheckCircle2 size={16} /> The {planSub.planName} covers this order.</div>
              {can('payments') && (
                <div className="pay-now">
                  <div className="pay-now-head">
                    <span className="od-h">Money received now (optional)</span>
                    {planDue > 0 && <span className="pay-quick"><button type="button" className="link-btn" onClick={() => setPlanPay(String(planDue))}>Full plan due</button></span>}
                  </div>
                  <div className="field-hint">
                    {planDue > 0
                      ? `${formatCurrency(planDue)} is due on the plan. Anything above that is kept as advance in the wallet.`
                      : 'The plan is fully paid, so this is kept as advance in the wallet.'}
                  </div>
                  <input className="input" type="number" min="0" value={planPay} onChange={(e) => { setPlanPay(e.target.value); setError(''); }} placeholder="Rs 0" aria-label="Money received now" />
                  {Number(planPay) > 0 && (
                    <MethodPicker value={planMethod} onChange={setPlanMethod} noWallet small />
                  )}
                </div>
              )}
            </>
          ) : (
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
              <div className="field-hint">Home delivery selected — the balance can be paid by cash, online or wallet when the clothes are delivered.</div>
            )}
            <div className="input-row">
              <input className="input" type="number" min="0" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder={deliveryOn ? 'Rs 0 – pay on delivery' : 'Rs 0 – pay at handover'} />
            </div>
            {Number(payAmount) > 0 && (
              <MethodPicker value={payMethod} onChange={setPayMethod} wallet={Number(customer?.wallet || 0)} small />
            )}
          </div>
          )}

          {editing?.status === 'scheduled' && (
            <label className="check-row">
              <input type="checkbox" checked={markReceived} onChange={(e) => setMarkReceived(e.target.checked)} />
              Mark as received (garments are at the shop now)
            </label>
          )}

          <div className="pos-submit">
            {error && <div className="form-error" role="alert">{error}</div>}
            <button type="button" className="btn btn-primary btn-block btn-lg" onClick={submit}>
              <CheckCircle2 size={18} /> {editing ? 'Save changes' : booking ? `Book pickup · ${formatCurrency(totals.total)}` : coveredByPlan ? 'Create order · covered by plan' : `Create order · ${formatCurrency(totals.total)}`}
            </button>
          </div>
        </Card>
      </div>

      {createdOrder && (
        <Modal
          open
          onClose={finish}
          size="sm"
          title={editing ? 'Order updated' : createdOrder.status === 'scheduled' ? 'Pickup booked' : 'Order created'}
          footer={
            <>
              <button type="button" className="btn" onClick={() => { const id = createdOrder.id; finish(); ui.openOrder(id); }}><Eye size={15} /> View</button>
              <button type="button" className="btn btn-primary" onClick={finish}><Plus size={15} /> {editing ? 'Done' : 'Next order'}</button>
            </>
          }
        >
          <div className="success-box">
            <CheckCircle2 size={40} className="text-green" />
            <div className="success-number">{store.orderCode(createdOrder)}</div>
            <div className="muted-text">{createdCustomer?.name} · due {formatDateTime(createdOrder.dueAt)}</div>
            {createdPlan && (
              <div className="pay-summary">
                <div><span>{createdPlan.sub.planName}</span><strong>{createdOrder.totals.planWeight || 0} kg used</strong></div>
                <div><span>Plan balance</span><strong>{createdPlan.usage.kgLeft} kg</strong></div>
                <div><span>Pickups left</span><strong>{createdPlan.usage.pickupsLeft}</strong></div>
              </div>
            )}
            {createdPlan && <div className="muted-text">{paymentBadge(createdOrder).label}</div>}
            <div className="pay-summary">
              <div><span>Total</span><strong>{formatCurrency(createdOrder.total)}</strong></div>
              <div><span>Paid</span><strong>{formatCurrency(createdOrder.paid)}</strong></div>
              <div className="is-due"><span>Balance</span><strong>{formatCurrency(balanceDue(createdOrder))}</strong></div>
            </div>
            <div className="success-actions">
              <button type="button" className="btn" disabled={!createdOrder.items.length} onClick={() => printReceipt(createdOrder, printCtx) || ui.toast('Allow pop-ups to print.', 'error')}><Printer size={15} /> Receipt</button>
              <button type="button" className="btn" disabled={!createdOrder.items.length} onClick={() => printTags(createdOrder, printCtx) || ui.toast('Allow pop-ups to print.', 'error')}><Tags size={15} /> Tags</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
