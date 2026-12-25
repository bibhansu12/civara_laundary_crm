export const layoutCounts = {
  tasks: 3,
  messages: 2,
  announcements: 12,
  notifications: 3,
};

// Header popovers
export const notifications = [
  {
    id: 'n1',
    title: 'New pickup request',
    body: 'Aarav Sharma booked a pickup for today at 4:30 pm.',
    time: '5 min ago',
    tone: 'blue',
    unread: true,
  },
  {
    id: 'n2',
    title: 'Order ready for delivery',
    body: 'ORD-1039 for Sneha Iyer is packed and waiting.',
    time: '22 min ago',
    tone: 'teal',
    unread: true,
  },
  {
    id: 'n3',
    title: 'Payment received',
    body: 'Rs 780 collected against order ORD-1037.',
    time: '1 hr ago',
    tone: 'green',
    unread: true,
  },
  {
    id: 'n4',
    title: 'Detergent stock is low',
    body: 'Liquid detergent is below the reorder level.',
    time: '3 hr ago',
    tone: 'amber',
    unread: false,
  },
];

export const messages = [
  { id: 'm1', name: 'Priya Patel', text: 'Is my dry cleaning ready for pickup?', time: '9:02 am', unread: true },
  { id: 'm2', name: 'Vikram Singh', text: 'Please deliver after 6 pm today.', time: '8:41 am', unread: true },
  { id: 'm3', name: 'Sneha Iyer', text: 'Thanks! The steam press looks great.', time: 'Yesterday', unread: false },
];

const dateFromToday = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
};

// Orders used while VITE_USE_MOCK !== 'false'.
export const orders = [
  {
    id: 'ORD-1042',
    customer: 'Aarav Sharma',
    service: 'Wash & Fold',
    items: 8,
    type: 'pickup',
    status: 'pickup',
    amount: 640,
    date: dateFromToday(0),
    dueDate: dateFromToday(0),
  },
  {
    id: 'ORD-1041',
    customer: 'Priya Patel',
    service: 'Dry Cleaning',
    items: 4,
    type: 'delivery',
    status: 'processing',
    amount: 1450,
    date: dateFromToday(0),
    dueDate: dateFromToday(0),
  },
  {
    id: 'ORD-1040',
    customer: 'Rohan Mehta',
    service: 'Wash & Iron',
    items: 12,
    type: 'pickup',
    status: 'processing',
    amount: 960,
    date: dateFromToday(0),
    dueDate: dateFromToday(1),
  },
  {
    id: 'ORD-1039',
    customer: 'Sneha Iyer',
    service: 'Steam Press',
    items: 6,
    type: 'delivery',
    status: 'ready',
    amount: 420,
    date: dateFromToday(-1),
    dueDate: dateFromToday(0),
  },
  {
    id: 'ORD-1038',
    customer: 'Vikram Singh',
    service: 'Dry Cleaning',
    items: 3,
    type: 'pickup',
    status: 'out_for_delivery',
    amount: 1180,
    date: dateFromToday(-1),
    dueDate: dateFromToday(0),
  },
  {
    id: 'ORD-1037',
    customer: 'Ananya Rao',
    service: 'Wash & Fold',
    items: 10,
    type: 'delivery',
    status: 'delivered',
    amount: 780,
    date: dateFromToday(-1),
    dueDate: dateFromToday(0),
  },
  {
    id: 'ORD-1036',
    customer: 'Karan Verma',
    service: 'Wash & Iron',
    items: 9,
    type: 'pickup',
    status: 'delivered',
    amount: 720,
    date: dateFromToday(-3),
    dueDate: dateFromToday(-2),
  },
  {
    id: 'ORD-1035',
    customer: 'Meera Nair',
    service: 'Stain Removal',
    items: 2,
    type: 'delivery',
    status: 'cancelled',
    amount: 550,
    date: dateFromToday(-4),
    dueDate: dateFromToday(-3),
  },
];
