// Order lifecycle, in workflow order. `tone` maps to .tone-* classes in CSS.
export const ORDER_STATUSES = [
  { key: 'scheduled', label: 'Pickup scheduled', short: 'Scheduled', tone: 'gray' },
  { key: 'received', label: 'Received', short: 'Received', tone: 'blue' },
  { key: 'washing', label: 'Washing', short: 'Washing', tone: 'amber' },
  { key: 'wash_completed', label: 'Wash completed', short: 'Wash completed', tone: 'blue' },
  { key: 'ironing', label: 'Ironing & pressing', short: 'Ironing', tone: 'orange' },
  { key: 'ready', label: 'Ready', short: 'Ready', tone: 'purple' },
  { key: 'out_for_delivery', label: 'Out for delivery', short: 'Out', tone: 'teal' },
  { key: 'delivered', label: 'Delivered', short: 'Delivered', tone: 'green' },
  { key: 'completed', label: 'Completed', short: 'Completed', tone: 'teal' },
  { key: 'cancelled', label: 'Cancelled', short: 'Cancelled', tone: 'red' },
];

export const ORDER_STATUS_META = Object.fromEntries(ORDER_STATUSES.map((s) => [s.key, s]));

// Orders still with the shop (not finished, not cancelled).
export const OPEN_STATUSES = ['scheduled', 'received', 'washing', 'wash_completed', 'ironing', 'ready', 'out_for_delivery'];

/** Customer collects the order from the shop instead of a rider delivery. */
export const isSelfPick = (order) => Boolean(order?.delivery?.selfPick);

/** Home delivery with a rider assigned — balance is collected as Cash on Delivery. */
export const isCashOnDelivery = (order) => Boolean(order?.delivery && !order.delivery.selfPick && order.delivery.riderId);

export function nextStatus(order) {
  switch (order.status) {
    case 'scheduled': return 'received';
    case 'received': return 'washing';
    case 'washing': return 'wash_completed';
    case 'wash_completed': return 'ironing';
    case 'ironing': return 'ready';
    case 'ready': return order.delivery && !order.delivery.selfPick ? 'out_for_delivery' : 'delivered';
    case 'out_for_delivery': return 'delivered';
    case 'delivered': return 'completed';
    default: return null;
  }
}

export function prevStatus(order) {
  switch (order.status) {
    case 'washing': return 'received';
    case 'wash_completed': return 'washing';
    case 'ironing': return 'wash_completed';
    case 'ready': return 'ironing';
    case 'out_for_delivery': return 'ready';
    default: return null;
  }
}

export const NEXT_ACTION_LABEL = {
  scheduled: 'Mark picked up',
  received: 'Start washing',
  washing: 'Mark wash completed',
  wash_completed: 'Send to ironing',
  ironing: 'Mark ready',
  ready: 'Dispatch / hand over',
  out_for_delivery: 'Mark delivered',
  delivered: 'Mark completed',
};

export const PAYMENT_METHODS = [
  { key: 'cash', label: 'Cash' },
  { key: 'upi', label: 'UPI' },
  { key: 'card', label: 'Card' },
  { key: 'bank', label: 'Bank transfer' },
  { key: 'wallet', label: 'Wallet' },
];
export const PAYMENT_METHOD_LABEL = Object.fromEntries(PAYMENT_METHODS.map((m) => [m.key, m.label]));

export const PAYMENT_STATUS_META = {
  paid: { label: 'Paid', tone: 'green' },
  partial: { label: 'Partially paid', tone: 'amber' },
  unpaid: { label: 'Unpaid', tone: 'red' },
};

export const ROLES = [
  { key: 'owner', label: 'Owner' },
  { key: 'manager', label: 'Manager' },
  { key: 'counter', label: 'Counter staff' },
  { key: 'operator', label: 'Wash & iron operator' },
  { key: 'rider', label: 'Pickup & delivery rider' },
];
export const ROLE_LABEL = Object.fromEntries(ROLES.map((r) => [r.key, r.label]));

export const GARMENT_CATEGORIES = ['Men', 'Women', 'Kids', 'Household', 'Shoes & bags'];

export const EXPENSE_CATEGORIES = [
  'Rent', 'Electricity', 'Water', 'Salary', 'Supplies', 'Maintenance', 'Fuel & transport', 'Marketing', 'Miscellaneous',
];

export const ATTENDANCE_STATUS = [
  { key: 'present', label: 'Present', tone: 'green' },
  { key: 'half', label: 'Half day', tone: 'amber' },
  { key: 'leave', label: 'On leave', tone: 'blue' },
  { key: 'absent', label: 'Absent', tone: 'red' },
];
export const ATTENDANCE_META = Object.fromEntries(ATTENDANCE_STATUS.map((a) => [a.key, a]));

export const TASK_PRIORITY = [
  { key: 'high', label: 'High', tone: 'red' },
  { key: 'medium', label: 'Medium', tone: 'amber' },
  { key: 'low', label: 'Low', tone: 'gray' },
];
export const TASK_PRIORITY_META = Object.fromEntries(TASK_PRIORITY.map((p) => [p.key, p]));

export const SERVICE_TONES = ['blue', 'teal', 'purple', 'amber', 'green', 'orange', 'red', 'gray'];

// Permission keys match nav item keys. Owners always get everything.
export const PERMISSION_KEYS = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'pos', label: 'New order (counter)' },
  { key: 'orders', label: 'Orders' },
  { key: 'delivery', label: 'Pickup & delivery' },
  { key: 'customers', label: 'Customers' },
  { key: 'messages', label: 'Messages' },
  { key: 'services', label: 'Services & prices' },
  { key: 'inventory', label: 'Inventory' },
  { key: 'staff', label: 'Staff' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'tasks', label: 'Tasks' },
  { key: 'payments', label: 'Payments' },
  { key: 'expenses', label: 'Expenses' },
  { key: 'reports', label: 'Reports' },
  { key: 'settings', label: 'Settings' },
];
