import { formatCurrency, formatDateTime, formatDate, formatTime } from './format';
import { lineTotal, balanceDue, tripFees } from './pricing';
import { paymentBadge, lineTags, shownKg, PAYMENT_METHOD_LABEL } from './constants';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function openPrint(title, body, css) {
  const win = window.open('', '_blank', 'width=420,height=720');
  if (!win) return false;
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Segoe UI', system-ui, sans-serif; color: #111; padding: 16px; font-size: 12px; }
  h1 { font-size: 16px; } .muted { color: #555; } .center { text-align: center; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  td, th { padding: 4px 2px; text-align: left; vertical-align: top; }
  th { border-bottom: 1px dashed #999; font-size: 11px; }
  .r { text-align: right; } hr { border: 0; border-top: 1px dashed #999; margin: 8px 0; }
  .tot td { font-weight: 700; font-size: 13px; }
  .toolbar { margin-bottom: 12px; display: flex; gap: 8px; }
  .toolbar button { padding: 6px 12px; border: 1px solid #333; background: #fff; border-radius: 6px; cursor: pointer; }
  @media print { .toolbar { display: none; } body { padding: 0; } }
  ${css ?? ''}
</style></head><body>
<div class="toolbar"><button onclick="window.print()">Print</button><button onclick="window.close()">Close</button></div>
${body}</body></html>`);
  win.document.close();
  win.focus();
  return true;
}

/** `code` is the ID shown for the order (its customer's ID, from the store's `orderCode`). */
export function printReceipt(order, { code = order.number, customer, services, addons, settings, plan = null }) {
  const shop = settings.shop;
  const rows = order.items.map((line, li) => {
    const svc = services.find((s) => s.id === line.serviceId);
    const qty = svc?.unit === 'kg' ? `${line.weight} kg` : `${line.qty}`;
    const extras = (line.addonIds ?? []).map((id) => addons.find((a) => a.id === id)?.name).filter(Boolean).join(', ');
    return `<tr><td>${esc(line.name)}<div class="muted">${esc(svc?.name ?? '')}${extras ? ` · ${esc(extras)}` : ''}</div></td>
      <td class="r">${qty}</td><td class="r">${formatCurrency(lineTotal(line, svc, addons))}</td></tr>
      ${lineTags(line, li, code).map((c, i) => `<tr class="muted"><td>${i + 1}. ${esc(c.name || 'Clothes')}</td><td class="r" colspan="2">Tag ${esc(c.tag)}</td></tr>`).join('')}`;
  }).join('');

  const t = order.totals;
  const fees = tripFees(order);
  const status = paymentBadge(order).label;
  const body = `
  <div class="center"><h1>${esc(shop.name)}</h1>
    <div class="muted">${esc(shop.address)}</div>
    <div class="muted">${esc(shop.phone)}${shop.gstin ? ` · PAN/VAT ${esc(shop.gstin)}` : ''}</div></div>
  <hr/>
  <div><b>Order ${esc(code)}</b>${order.express ? ' · EXPRESS' : ''}</div>
  <div>Date: ${formatDateTime(order.createdAt)}</div>
  <div>Due: ${formatDate(order.dueAt)}, ${formatTime(order.dueAt)}</div>
  <div>Customer: ${esc(customer?.name ?? 'Walk-in')} ${customer?.phone ? `(${esc(customer.phone)})` : ''}</div>
  <table><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Amount</th></tr></thead><tbody>${rows}</tbody></table>
  <hr/>
  <table>
    <tr><td>Subtotal</td><td class="r">${formatCurrency(t.subtotal)}</td></tr>
    ${t.express ? `<tr><td>Express charge</td><td class="r">${formatCurrency(t.express)}</td></tr>` : ''}
    ${t.planDiscount ? `<tr><td>Monthly plan (${t.planWeight} kg)</td><td class="r">−${formatCurrency(t.planDiscount)}</td></tr>` : ''}
    ${t.discount ? `<tr><td>Discount${order.couponCode ? ` (${esc(order.couponCode)})` : ''}</td><td class="r">−${formatCurrency(t.discount)}</td></tr>` : ''}
    ${fees.pickup ? `<tr><td>Pickup charge</td><td class="r">${formatCurrency(fees.pickup)}</td></tr>` : ''}
    ${fees.delivery ? `<tr><td>Delivery charge</td><td class="r">${formatCurrency(fees.delivery)}</td></tr>` : ''}
    ${t.extra ? `<tr><td>Extra service charge</td><td class="r">${formatCurrency(t.extra)}</td></tr>` : ''}
    ${t.tax ? `<tr><td>Tax</td><td class="r">${formatCurrency(t.tax)}</td></tr>` : ''}
    <tr class="tot"><td>Total</td><td class="r">${formatCurrency(order.total)}</td></tr>
    <tr><td>Paid</td><td class="r">${formatCurrency(order.paid)}</td></tr>
    <tr class="tot"><td>Balance due</td><td class="r">${formatCurrency(balanceDue(order))}</td></tr>
  </table>
  <div style="margin-top:6px">Payment: <b>${status}</b></div>
  ${plan ? `<hr/><div><b>${esc(plan.sub.planName)}</b> · valid until ${formatDate(plan.sub.endDate)}</div>
  <table>
    <tr><td>Used on this order</td><td class="r">${t.planWeight || 0} kg${t.planPickup ? ', 1 pickup' : ''}</td></tr>
    <tr><td>Plan balance</td><td class="r">${plan.usage.kgLeft} kg, ${plan.usage.pickupsLeft} pickups</td></tr>
  </table>` : ''}
  ${order.notes ? `<hr/><div>Note: ${esc(order.notes)}</div>` : ''}
  <hr/><div class="center muted">${esc(settings.receiptFooter ?? '')}</div>`;
  return openPrint(`Receipt ${code}`, body);
}

export function printTags(order, { code = order.number, customer, services }) {
  const tags = [];
  order.items.forEach((line, li) => {
    const svc = services.find((s) => s.id === line.serviceId);
    // A by-weight line with named clothes prints each name on its own tags.
    for (const { name, tag } of lineTags(line, li, code)) {
      tags.push(`<div class="tag">
        <div class="tag-no">${esc(tag)}</div>
        <div>${esc(name || line.name)} · ${esc(svc?.code ?? '')}</div>
        <div>${esc(customer?.name ?? '')}</div>
        <div>Due ${formatDateTime(order.dueAt)}${order.express ? ' · EXP' : ''}</div>
        ${line.color ? `<div>${esc(line.color)}</div>` : ''}
      </div>`);
    }
  });
  const css = `.tags { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; }
    .tag { border: 1px dashed #333; padding: 6px; border-radius: 4px; font-size: 11px; page-break-inside: avoid; }
    .tag-no { font-weight: 800; font-size: 14px; }`;
  return openPrint(`Tags ${code}`, `<h1>Garment tags · ${esc(code)}</h1><div class="muted">${tags.length} tags</div><br/><div class="tags">${tags.join('')}</div>`, css);
}

/**
 * details (optional, from the Payments page): serviceType, kg, plan ({ name, total, paid, due }),
 * by (who recorded it), cash (rider cash line).
 */
export function printPaymentSlip(payment, { customer, order, code = order?.number, settings, details = {} }) {
  const shop = settings.shop;
  const row = (label, value) => (value === null || value === undefined || value === '' ? '' : `<tr><td>${label}</td><td class="r">${esc(value)}</td></tr>`);
  const plan = details.plan;
  const forLine = order ? `Order ${code}` : payment.kind === 'subscription' ? `Monthly plan${plan?.name || payment.note ? `: ${plan?.name ?? payment.note}` : ''}` : payment.kind === 'topup' ? 'Wallet top-up' : '—';
  const kg = details.kg ?? (shownKg(order) || null);
  const money = order
    ? { total: order.total, paid: order.paid, due: order.status === 'cancelled' ? 0 : balanceDue(order) }
    : plan ? { total: plan.total, paid: plan.paid, due: plan.due } : null;
  const body = `<div class="center"><h1>${esc(shop.name)}</h1>
    ${shop.address ? `<div class="muted">${esc(shop.address)}</div>` : ''}
    ${shop.phone ? `<div class="muted">${esc(shop.phone)}</div>` : ''}
    <div class="muted">Payment receipt</div></div><hr/>
    <table>
      ${row('Date', formatDateTime(payment.at))}
      ${row('Received from', customer?.name ?? '—')}
      ${row('Phone', customer?.phone)}
      ${row('For', forLine)}
      ${order ? row('Order status', order.status === 'scheduled' ? 'Pickup' : order.status.replace(/_/g, ' ')) : ''}
      ${row('Service type', details.serviceType)}
      ${row('Weight', kg != null ? `${kg} kg` : null)}
      ${row('Method', PAYMENT_METHOD_LABEL[payment.method] ?? payment.method)}
      ${row('Recorded by', details.by)}
      ${row('Cash', details.cash)}
      ${row('Note', payment.note)}
    </table>
    <hr/><table>
      <tr class="tot"><td>Amount paid</td><td class="r">${formatCurrency(payment.amount)}</td></tr>
      ${money ? `<tr><td>${order ? 'Order total' : 'Plan price'}</td><td class="r">${formatCurrency(money.total)}</td></tr>
      <tr><td>Total paid so far</td><td class="r">${formatCurrency(money.paid)}</td></tr>
      <tr class="tot"><td>Due</td><td class="r">${money.due > 0 ? formatCurrency(money.due) : 'Paid'}</td></tr>` : ''}
    </table>
    ${settings.receiptFooter ? `<hr/><div class="center muted">${esc(settings.receiptFooter)}</div>` : ''}`;
  return openPrint('Payment receipt', body);
}
