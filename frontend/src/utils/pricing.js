// Order pricing rules shared by the counter (POS), order edits and receipts.

export function lineTotal(line, service, addons = []) {
  const isKg = service?.unit === 'kg';
  const base = isKg ? Number(line.weight || 0) * Number(line.unitPrice || 0) : Number(line.qty || 0) * Number(line.unitPrice || 0);
  const addonPerUnit = (line.addonIds ?? []).reduce((sum, id) => {
    const addon = addons.find((a) => a.id === id);
    return sum + Number(addon?.price || 0);
  }, 0);
  const addonTotal = isKg ? addonPerUnit : addonPerUnit * Number(line.qty || 0);
  return Math.round(base + addonTotal);
}

export function couponDiscount(coupon, subtotal) {
  if (!coupon || !coupon.active) return 0;
  if (subtotal < Number(coupon.minOrder || 0)) return 0;
  if (coupon.type === 'percent') {
    const value = (subtotal * Number(coupon.value)) / 100;
    return Math.round(coupon.maxDiscount ? Math.min(value, Number(coupon.maxDiscount)) : value);
  }
  return Math.min(subtotal, Number(coupon.value));
}

export function couponProblem(coupon, subtotal) {
  if (!coupon) return 'No coupon with that code.';
  if (!coupon.active) return 'This coupon is switched off.';
  if (coupon.expiresOn && new Date(coupon.expiresOn) < new Date(new Date().toDateString())) return 'This coupon has expired.';
  if (subtotal < Number(coupon.minOrder || 0)) return `Needs a minimum order of Rs ${coupon.minOrder}.`;
  return null;
}

/** Kilos of everyday clothes: what plans cover and what earns free delivery. */
export function normalWashWeight(items, services) {
  return items.reduce((sum, line) => {
    const svc = services.find((s) => s.id === line.serviceId);
    return svc?.unit === 'kg' && svc.normalWash ? sum + Number(line.weight || 0) : sum;
  }, 0);
}

/** Splits normal wash between the plan's remaining kg and the customer's bill. */
function planCover(items, services, kgLeft) {
  let left = Math.max(0, Number(kgLeft || 0));
  let weight = 0;
  let value = 0;
  items.forEach((line) => {
    const svc = services.find((s) => s.id === line.serviceId);
    if (svc?.unit !== 'kg' || !svc.normalWash) return;
    const kg = Math.min(left, Number(line.weight || 0));
    left -= kg;
    weight += kg;
    value += Math.round(kg * Number(line.unitPrice || 0));
  });
  return { weight: Math.round(weight * 100) / 100, value };
}

function standardDelivery(items, services, billing, subtotal) {
  const charge = Number(billing.deliveryCharge || 0);
  if (billing.deliveryRule !== 'weight') return subtotal >= Number(billing.freeDeliveryAbove || 0) ? 0 : charge;
  if (items.some((line) => services.find((s) => s.id === line.serviceId)?.flatDelivery)) return charge;
  return normalWashWeight(items, services) > Number(billing.freeDeliveryAboveKg || 0) ? 0 : charge;
}

/**
 * items: order lines; services / addons: catalog; billing: settings.billing
 * opts: { express, discountType, discountValue, coupon, deliveryCharge (number|null = auto), hasDelivery,
 *         plan: { kgLeft, pickupsLeft } | null }
 * opts.hasDelivery: any trip; opts.hasPickup / opts.hasHome: which runs; opts.pickupCharge / opts.homeCharge:
 * charge typed on that run (empty = usual); opts.deliveryCharge: old single charge that replaces the usual one.
 * opts.extraCharge: flat charge typed on the order; never discounted or covered by a plan.
 * A plan covers normal wash up to its remaining kg and one pickup/delivery trip. Extra kg,
 * other services, add-ons and express are billed at the usual rates.
 */
export function computeTotals(items, { services, addons, billing }, opts = {}) {
  const subtotal = items.reduce(
    (sum, line) => sum + lineTotal(line, services.find((s) => s.id === line.serviceId), addons),
    0
  );
  const pieces = items.reduce((sum, line) => sum + Number(line.qty || 0), 0);
  const weight = items.reduce((sum, line) => sum + Number(line.weight || 0), 0);

  const express = opts.express ? Math.round((subtotal * Number(billing.expressPct || 0)) / 100) : 0;

  const cover = opts.plan ? planCover(items, services, opts.plan.kgLeft) : { weight: 0, value: 0 };
  const planDiscount = Math.min(subtotal, cover.value);
  const billable = subtotal - planDiscount;

  let discount = 0;
  if (opts.coupon && !couponProblem(opts.coupon, billable)) {
    discount = couponDiscount(opts.coupon, billable);
  } else if (opts.discountValue) {
    discount = opts.discountType === 'percent'
      ? Math.round((billable * Math.min(100, Number(opts.discountValue))) / 100)
      : Math.min(billable, Number(opts.discountValue));
  }

  const planPickup = Boolean(opts.hasDelivery && opts.plan && opts.plan.pickupsLeft > 0);
  let base = 0;
  if (opts.hasDelivery) {
    if (opts.deliveryCharge !== null && opts.deliveryCharge !== undefined && opts.deliveryCharge !== '') {
      base = Number(opts.deliveryCharge);
    } else if (!planPickup) {
      base = standardDelivery(items, services, billing, subtotal);
    }
  }
  // The usual charge is taken once: on the delivery when there is one, else on the pickup.
  // A charge typed on either run replaces only that run's own part.
  const typed = (value, usual) => (value === null || value === undefined || value === '' ? usual : Number(value));
  const hasHome = opts.hasHome ?? Boolean(opts.hasDelivery && !opts.hasPickup);
  const pickupCharge = opts.hasPickup ? typed(opts.pickupCharge, hasHome ? 0 : base) : 0;
  const deliveryCharge = hasHome ? typed(opts.homeCharge, base) : 0;
  const delivery = pickupCharge + deliveryCharge;

  const extra = Math.round(Math.max(0, Number(opts.extraCharge || 0)));
  const total = Math.round(Math.max(0, billable + express - discount + delivery + extra));

  return {
    subtotal, express, discount, delivery, pickupCharge, deliveryCharge, extra, total, pieces, weight, planWeight: cover.weight, planDiscount, planPickup,
  };
}

/** What each run costs. Orders priced before 2026-12-24 have one charge, which belongs to the delivery if there is one. */
export function tripFees(order) {
  const t = order.totals ?? {};
  if (t.deliveryCharge !== undefined) return { pickup: Number(t.pickupCharge || 0), delivery: Number(t.deliveryCharge || 0) };
  const trip = Number(t.delivery || 0);
  return order.delivery ? { pickup: 0, delivery: trip } : { pickup: trip, delivery: 0 };
}

/** Pricing options of an order's runs, for computeTotals. */
export const tripOptions = (order) => ({
  hasDelivery: Boolean(order.delivery || order.pickup),
  hasPickup: Boolean(order.pickup),
  hasHome: Boolean(order.delivery),
  pickupCharge: order.pickup?.charge,
  homeCharge: order.delivery?.charge,
  deliveryCharge: order.deliveryChargeOverride,
});

/** The parts of the runs that change the bill: a new rider, date or address does not. */
export const tripKey = (order) => JSON.stringify([Boolean(order.pickup), Boolean(order.delivery), order.pickup?.charge ?? null, order.delivery?.charge ?? null]);

export function paymentStatus(order) {
  if (!order) return 'unpaid';
  const paid = Number(order.paid || 0);
  if (paid >= Number(order.total || 0) && Number(order.total || 0) > 0) return 'paid';
  if (paid > 0) return 'partial';
  if (Number(order.total || 0) === 0) return 'paid';
  return 'unpaid';
}

export function balanceDue(order) {
  if (!order || order.status === 'cancelled') return 0;
  return Math.max(0, Number(order.total || 0) - Number(order.paid || 0));
}
