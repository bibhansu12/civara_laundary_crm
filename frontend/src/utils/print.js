import { formatCurrency, formatDateTime, formatDate } from './format';
import { lineTotal, balanceDue, paymentStatus } from './pricing';
import { PAYMENT_STATUS_META, PAYMENT_METHOD_LABEL } from './constants';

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

export function printReceipt(order, { customer, services, addons, settings }) {
  const shop = settings.shop;
  const rows = order.items.map((line) => {
    const svc = services.find((s) => s.id === line.serviceId);
    const qty = svc?.unit === 'kg' ? `${line.weight} kg` : `${line.qty}`;
    const extras = (line.addonIds ?? []).map((id) => addons.find((a) => a.id === id)?.name).filter(Boolean).join(', ');
    return `<tr><td>${esc(line.name)}<div class="muted">${esc(svc?.name ?? '')}${extras ? ` · ${esc(extras)}` : ''}</div></td>
      <td class="r">${qty}</td><td class="r">${formatCurrency(lineTotal(line, svc, addons))}</td></tr>`;
  }).join('');

  const t = order.totals;
  const status = PAYMENT_STATUS_META[paymentStatus(order)].label;
  const body = `
  <div class="center"><h1>${esc(shop.name)}</h1>
    <div class="muted">${esc(shop.address)}</div>
    <div class="muted">${esc(shop.phone)}${shop.gstin ? ` · GSTIN ${esc(shop.gstin)}` : ''}</div></div>
  <hr/>
  <div><b>Order ${esc(order.number)}</b>${order.express ? ' · EXPRESS' : ''}</div>
  <div>Date: ${formatDateTime(order.createdAt)}</div>
  <div>Due: ${formatDate(order.dueAt)}</div>
  <div>Customer: ${esc(customer?.name ?? 'Walk-in')} ${customer?.phone ? `(${esc(customer.phone)})` : ''}</div>
  <table><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Amount</th></tr></thead><tbody>${rows}</tbody></table>
  <hr/>
  <table>
    <tr><td>Subtotal</td><td class="r">${formatCurrency(t.subtotal)}</td></tr>
    ${t.express ? `<tr><td>Express charge</td><td class="r">${formatCurrency(t.express)}</td></tr>` : ''}
    ${t.discount ? `<tr><td>Discount${order.couponCode ? ` (${esc(order.couponCode)})` : ''}</td><td class="r">−${formatCurrency(t.discount)}</td></tr>` : ''}
    ${t.delivery ? `<tr><td>Pickup / delivery</td><td class="r">${formatCurrency(t.delivery)}</td></tr>` : ''}
    ${t.tax ? `<tr><td>${esc(settings.billing.taxLabel)} ${settings.billing.taxRate}%</td><td class="r">${formatCurrency(t.tax)}</td></tr>` : ''}
    <tr class="tot"><td>Total</td><td class="r">${formatCurrency(order.total)}</td></tr>
    <tr><td>Paid</td><td class="r">${formatCurrency(order.paid)}</td></tr>
    <tr class="tot"><td>Balance due</td><td class="r">${formatCurrency(balanceDue(order))}</td></tr>
  </table>
  <div style="margin-top:6px">Payment: <b>${status}</b></div>
  ${order.notes ? `<hr/><div>Note: ${esc(order.notes)}</div>` : ''}
  <hr/><div class="center muted">${esc(settings.receiptFooter ?? '')}</div>`;
  return openPrint(`Receipt ${order.number}`, body);
}

export function printTags(order, { customer, services }) {
  const tags = [];
  order.items.forEach((line, li) => {
    const count = Math.max(1, Number(line.qty || 1));
    const svc = services.find((s) => s.id === line.serviceId);
    for (let i = 0; i < count; i += 1) {
      tags.push(`<div class="tag">
        <div class="tag-no">${esc(order.number)}-${li + 1}.${i + 1}</div>
        <div>${esc(line.name)} · ${esc(svc?.code ?? '')}</div>
        <div>${esc(customer?.name ?? '')}</div>
        <div>Due ${formatDate(order.dueAt)}${order.express ? ' · EXP' : ''}</div>
        ${line.color ? `<div>${esc(line.color)}</div>` : ''}
      </div>`);
    }
  });
  const css = `.tags { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; }
    .tag { border: 1px dashed #333; padding: 6px; border-radius: 4px; font-size: 11px; page-break-inside: avoid; }
    .tag-no { font-weight: 800; font-size: 14px; }`;
  return openPrint(`Tags ${order.number}`, `<h1>Garment tags · ${esc(order.number)}</h1><div class="muted">${tags.length} tags</div><br/><div class="tags">${tags.join('')}</div>`, css);
}

export function printPaymentSlip(payment, { customer, order, settings }) {
  const body = `<div class="center"><h1>${esc(settings.shop.name)}</h1><div class="muted">Payment receipt</div></div><hr/>
    <div>Date: ${formatDateTime(payment.at)}</div>
    <div>Received from: ${esc(customer?.name ?? '—')}</div>
    ${order ? `<div>Against order: ${esc(order.number)}</div>` : '<div>Wallet top-up</div>'}
    <div>Method: ${esc(PAYMENT_METHOD_LABEL[payment.method] ?? payment.method)}</div>
    <hr/><table><tr class="tot"><td>Amount</td><td class="r">${formatCurrency(payment.amount)}</td></tr></table>`;
  return openPrint('Payment receipt', body);
}
