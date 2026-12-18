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
  if (subtotal < Number(coupon.minOrder || 0)) return `Needs a minimum order of ₹${coupon.minOrder}.`;
  return null;
}

/**
 * items: order lines; services / addons: catalog; billing: settings.billing
 * opts: { express, discountType, discountValue, coupon, deliveryCharge (number|null = auto), hasDelivery }
 */
export function computeTotals(items, { services, addons, billing }, opts = {}) {
  const subtotal = items.reduce(
    (sum, line) => sum + lineTotal(line, services.find((s) => s.id === line.serviceId), addons),
    0
  );
  const pieces = items.reduce((sum, line) => sum + Number(line.qty || 0), 0);
  const weight = items.reduce((sum, line) => sum + Number(line.weight || 0), 0);

  const express = opts.express ? Math.round((subtotal * Number(billing.expressPct || 0)) / 100) : 0;

  let discount = 0;
  if (opts.coupon && !couponProblem(opts.coupon, subtotal)) {
    discount = couponDiscount(opts.coupon, subtotal);
  } else if (opts.discountValue) {
    discount = opts.discountType === 'percent'
      ? Math.round((subtotal * Math.min(100, Number(opts.discountValue))) / 100)
      : Math.min(subtotal, Number(opts.discountValue));
  }

  let delivery = 0;
  if (opts.hasDelivery) {
    if (opts.deliveryCharge !== null && opts.deliveryCharge !== undefined && opts.deliveryCharge !== '') {
      delivery = Number(opts.deliveryCharge);
    } else {
      delivery = subtotal >= Number(billing.freeDeliveryAbove || 0) ? 0 : Number(billing.deliveryCharge || 0);
    }
  }

  const taxable = Math.max(0, subtotal + express - discount + delivery);
  const tax = billing.taxEnabled ? Math.round((taxable * Number(billing.taxRate || 0)) / 100) : 0;
  const total = Math.round(taxable + tax);

  return { subtotal, express, discount, delivery, taxable, tax, total, pieces, weight };
}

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
