import { formatCurrency, formatDate } from './format';
import { balanceDue } from './pricing';

export const TEMPLATE_LABELS = {
  received: 'Order received',
  ready: 'Ready for pickup',
  out: 'Out for delivery',
  delivered: 'Delivered – thank you',
  reminder: 'Payment reminder',
};

export function fillTemplate(template, { customer, order, settings }) {
  const map = {
    name: customer?.name?.split(' ')[0] ?? 'there',
    order: order?.number ?? '',
    total: formatCurrency(order?.total ?? 0),
    balance: formatCurrency(balanceDue(order)),
    due: order?.dueAt ? formatDate(order.dueAt) : '',
    pieces: order?.totals?.pieces ?? '',
    shop: settings?.shop?.name ?? '',
  };
  return String(template ?? '').replace(/\{(\w+)\}/g, (m, key) => (key in map ? map[key] : m));
}

export function templateForStatus(status) {
  if (status === 'received') return 'received';
  if (status === 'ready') return 'ready';
  if (status === 'out_for_delivery') return 'out';
  if (status === 'delivered' || status === 'completed') return 'delivered';
  return 'reminder';
}

export function whatsappLink(phone, text) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  const full = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
}
