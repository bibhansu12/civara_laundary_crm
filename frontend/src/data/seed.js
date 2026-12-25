import { addDays, dateKey } from '../utils/format';
import { computeTotals } from '../utils/pricing';

// Small deterministic PRNG so the demo data is the same on every reset.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const DEFAULT_SETTINGS = {
  shop: {
    name: 'Civara Laundry Express',
    branch: 'Kalanki, Bafal',
    phone: '+977 971-2078120',
    email: '',
    address: 'Kalanki, Bafal, Kathmandu, Nepal',
    gstin: '',
    openAt: '08:00',
    closeAt: '21:00',
  },
  billing: {
    prefix: 'CIV',
    nextNumber: 1001,
    expressPct: 50,
    deliveryCharge: 150,
    deliveryRule: 'weight',
    freeDeliveryAboveKg: 10,
    freeDeliveryAbove: 1500,
    defaultTurnaround: 2,
    loyaltyEarnPer100: 1,
    pointValue: 1,
  },
  slots: ['08:00 – 10:00', '10:00 – 12:00', '12:00 – 14:00', '16:00 – 18:00', '18:00 – 20:00'],
  templates: {
    received: 'Hi {name}, we have received your order {order} ({pieces} pcs). It will be ready by {due}. Total {total}. – {shop}',
    ready: 'Hi {name}, your order {order} is ready! Balance due {balance}. Collect from {shop} or reply for home delivery.',
    out: 'Hi {name}, your order {order} is out for delivery and will reach you shortly. – {shop}',
    delivered: 'Hi {name}, order {order} has been delivered. Thank you for choosing {shop}!',
    reminder: 'Hi {name}, a gentle reminder: {balance} is pending on order {order}. You can pay by cash or bank transfer. – {shop}',
    planReceived: 'Hi {name}, we have received your order {order} ({pieces} pcs, {order_kg} kg on your {plan}). Ready by {due}. Plan balance: {plan_left} kg and {plan_pickups} pickups until {plan_end}. To pay: {balance}. – {shop}',
    planStatus: 'Hi {name}, your {plan} runs until {plan_end}. You have {plan_left} kg and {plan_pickups} pickups left. – {shop}',
    planRenew: 'Hi {name}, it is time to renew your {plan}. It has {plan_left} kg left and its end date is {plan_end}. Reply or visit us to renew. – {shop}',
  },
  riderPay: Object.fromEntries(['pickup', 'to_warehouse', 'to_washing', 'from_washing', 'delivery'].map((work) => [work, { unit: 'kg', rate: 0 }])),
  receiptFooter: 'Thank you! Garments not collected within 30 days are not our responsibility.',
  permissions: {
    owner: ['*'],
    manager: ['dashboard', 'pos', 'orders', 'delivery', 'customers', 'messages', 'services', 'inventory', 'staff', 'attendance', 'tasks', 'payments', 'expenses', 'reports'],
    counter: ['dashboard', 'pos', 'orders', 'delivery', 'customers', 'messages', 'payments', 'tasks'],
    operator: ['dashboard', 'orders', 'inventory', 'tasks', 'attendance'],
    rider: ['dashboard', 'delivery', 'orders', 'tasks'],
  },
};

const SERVICES = [
  { id: 'svc_wf', name: 'Wash & Fold', code: 'WF', unit: 'kg', rate: 80, turnaround: 2, tone: 'blue', active: true, description: 'Machine wash, tumble dry and neatly folded.' },
  { id: 'svc_wi', name: 'Wash & Iron', code: 'WI', unit: 'kg', rate: 120, turnaround: 2, tone: 'teal', active: true, description: 'Washed, dried and steam ironed on hangers.' },
  { id: 'svc_dc', name: 'Dry Cleaning', code: 'DC', unit: 'piece', rate: 0, turnaround: 3, tone: 'purple', active: true, description: 'Solvent clean for delicate and formal wear.' },
  { id: 'svc_si', name: 'Steam Iron', code: 'SI', unit: 'piece', rate: 0, turnaround: 1, tone: 'amber', active: true, description: 'Pressing only, garments already clean.' },
  { id: 'svc_pl', name: 'Premium Laundry', code: 'PL', unit: 'piece', rate: 0, turnaround: 2, tone: 'green', active: true, description: 'Hand wash per piece with fabric care.' },
  { id: 'svc_sc', name: 'Shoe & Bag Care', code: 'SC', unit: 'piece', rate: 0, turnaround: 4, tone: 'orange', active: true, description: 'Deep clean, deodorise and polish.' },
];

// [name, category, dryClean, steamIron, premium, shoeCare]
const GARMENT_ROWS = [
  ['Shirt', 'Men', 120, 15, 60], ['T-shirt', 'Men', 100, 12, 50], ['Trousers', 'Men', 130, 15, 60],
  ['Jeans', 'Men', 140, 20, 70], ['Suit (2 pc)', 'Men', 450, 80], ['Blazer', 'Men', 300, 60],
  ['Kurta', 'Men', 130, 20, 60], ['Sherwani', 'Men', 650, 120], ['Jacket', 'Men', 350, 60],
  ['Saree (cotton)', 'Women', 250, 60, 150], ['Saree (silk)', 'Women', 380, 80], ['Lehenga', 'Women', 900, 150],
  ['Salwar suit (3 pc)', 'Women', 220, 40, 110], ['Dress', 'Women', 220, 30, 100], ['Blouse', 'Women', 90, 12, 45],
  ['Top', 'Women', 100, 12, 50], ['Dupatta', 'Women', 90, 15, 40],
  ['Kids wear', 'Kids', 70, 10, 35], ['School uniform', 'Kids', 90, 12, 45],
  ['Bedsheet (single)', 'Household', 120, 30, 70], ['Bedsheet (double)', 'Household', 160, 40, 90],
  ['Blanket', 'Household', 350, null, 250], ['Quilt / Razai', 'Household', 450, null, 300],
  ['Curtain panel', 'Household', 200, 40, 120], ['Pillow cover', 'Household', 40, 8, 25],
  ['Sofa cover', 'Household', 180, null, 120], ['Towel', 'Household', null, null, 30],
  ['Sports shoes', 'Shoes & bags', null, null, null, 350], ['Leather shoes', 'Shoes & bags', null, null, null, 400],
  ['Sneakers (premium)', 'Shoes & bags', null, null, null, 550], ['Handbag', 'Shoes & bags', null, null, null, 600],
];

const GARMENTS = GARMENT_ROWS.map(([name, category, dc, si, pl, sc], i) => {
  const prices = {};
  if (dc) prices.svc_dc = dc;
  if (si) prices.svc_si = si;
  if (pl) prices.svc_pl = pl;
  if (sc) prices.svc_sc = sc;
  return { id: `gar_${i + 1}`, name, category, prices, active: true };
});

const ADDONS = [
  { id: 'add_starch', name: 'Starch', price: 20, active: true },
  { id: 'add_stain', name: 'Stain treatment', price: 60, active: true },
  { id: 'add_fragrance', name: 'Fragrance', price: 15, active: true },
  { id: 'add_hanger', name: 'Hanger packing', price: 10, active: true },
  { id: 'add_repair', name: 'Button / minor repair', price: 40, active: true },
];

const STAFF = [
  { id: 'stf_owner', name: 'Ritika Civara', role: 'owner', phone: '9845012345', salary: 0, joinedOn: '2021-04-01', active: true },
  { id: 'stf_mgr', name: 'Arjun Kulkarni', role: 'manager', phone: '9845023456', salary: 32000, joinedOn: '2022-01-10', active: true },
  { id: 'stf_cnt1', name: 'Neha Joshi', role: 'counter', phone: '9845034567', salary: 18000, joinedOn: '2023-03-15', active: true },
  { id: 'stf_cnt2', name: 'Farhan Ali', role: 'counter', phone: '9845045678', salary: 17000, joinedOn: '2024-06-01', active: true },
  { id: 'stf_op1', name: 'Manjunath Gowda', role: 'operator', phone: '9845056789', salary: 16000, joinedOn: '2022-08-20', active: true },
  { id: 'stf_op2', name: 'Lakshmi Devi', role: 'operator', phone: '9845067890', salary: 15000, joinedOn: '2023-11-05', active: true },
  { id: 'stf_op3', name: 'Suresh Kumar', role: 'operator', phone: '9845078901', salary: 15000, joinedOn: '2024-02-12', active: true },
  { id: 'stf_rdr1', name: 'Ravi Teja', role: 'rider', phone: '9845089012', salary: 14000, joinedOn: '2023-05-18', active: true },
  { id: 'stf_rdr2', name: 'Imran Shaikh', role: 'rider', phone: '9845090123', salary: 14000, joinedOn: '2024-09-01', active: true },
];

const CUSTOMER_NAMES = [
  'Aarav Sharma', 'Priya Patel', 'Rohan Mehta', 'Sneha Iyer', 'Vikram Singh', 'Ananya Rao', 'Karan Verma', 'Meera Nair',
  'Aditya Reddy', 'Kavya Menon', 'Rahul Bhat', 'Isha Kapoor', 'Siddharth Jain', 'Pooja Hegde', 'Nikhil Desai', 'Divya Pillai',
  'Arnav Gupta', 'Tanvi Shetty', 'Harsh Agarwal', 'Riya Banerjee', 'Varun Chopra', 'Shreya Ghosh', 'Kunal Malhotra', 'Aditi Mishra',
  'Yash Thakur', 'Nandini Krishnan', 'Omkar Patil', 'Sanya Arora', 'Dev Bhatia', 'Zoya Khan', 'Gautam Saxena', 'Lavanya Murthy',
];
const AREAS = ['Kalanki', 'HSR Layout', 'BTM Layout', 'Indiranagar', 'Jayanagar', 'Ejipura', 'Bellandur', 'Domlur'];
const STREETS = ['1st Main', '4th Cross', '17th Main', '80 Feet Road', '6th Block', 'Sector 2', '27th Cross', 'Inner Ring Road'];

const INVENTORY = [
  { id: 'inv_1', name: 'Liquid detergent', unit: 'L', qty: 18, reorderLevel: 20, costPerUnit: 210, supplier: 'CleanChem Supplies' },
  { id: 'inv_2', name: 'Powder detergent', unit: 'kg', qty: 45, reorderLevel: 25, costPerUnit: 140, supplier: 'CleanChem Supplies' },
  { id: 'inv_3', name: 'Fabric softener', unit: 'L', qty: 12, reorderLevel: 10, costPerUnit: 260, supplier: 'CleanChem Supplies' },
  { id: 'inv_4', name: 'Stain remover', unit: 'bottle', qty: 4, reorderLevel: 6, costPerUnit: 320, supplier: 'SpotOff Traders' },
  { id: 'inv_5', name: 'Dry-clean solvent', unit: 'L', qty: 60, reorderLevel: 40, costPerUnit: 180, supplier: 'Solvex India' },
  { id: 'inv_6', name: 'Starch', unit: 'kg', qty: 8, reorderLevel: 5, costPerUnit: 90, supplier: 'Local market' },
  { id: 'inv_7', name: 'Hangers', unit: 'pcs', qty: 350, reorderLevel: 200, costPerUnit: 6, supplier: 'PackRight' },
  { id: 'inv_8', name: 'Poly garment covers', unit: 'pcs', qty: 120, reorderLevel: 300, costPerUnit: 3, supplier: 'PackRight' },
  { id: 'inv_9', name: 'Garment tag rolls', unit: 'roll', qty: 6, reorderLevel: 4, costPerUnit: 150, supplier: 'PackRight' },
  { id: 'inv_10', name: 'Carry bags', unit: 'pcs', qty: 400, reorderLevel: 200, costPerUnit: 4, supplier: 'PackRight' },
];

export function createSeed() {
  const rand = rng(20261217);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const int = (min, max) => Math.floor(rand() * (max - min + 1)) + min;
  const now = new Date();
  const atDay = (offset, hour, minute = 0) => {
    const d = addDays(now, offset);
    d.setHours(hour, minute, 0, 0);
    return d;
  };

  const settings = structuredClone(DEFAULT_SETTINGS);
  const services = structuredClone(SERVICES);
  const garments = structuredClone(GARMENTS);
  const addons = structuredClone(ADDONS);
  const staff = structuredClone(STAFF);
  const catalog = { services, addons, billing: settings.billing };

  const customers = CUSTOMER_NAMES.map((name, i) => {
    const area = AREAS[i % AREAS.length];
    return {
      id: `cus_${i + 1}`,
      name,
      phone: `9${String(800000000 + i * 7919 * 13).slice(0, 9)}`,
      email: `${name.split(' ')[0].toLowerCase()}@mail.com`,
      address: `#${int(1, 240)}, ${pick(STREETS)}, ${area}`,
      area,
      notes: i % 7 === 0 ? 'Prefers hanger packing. Call before delivery.' : '',
      tags: i % 6 === 0 ? ['VIP'] : i % 9 === 0 ? ['Corporate'] : [],
      wallet: i % 5 === 0 ? int(2, 10) * 100 : 0,
      points: 0,
      createdAt: atDay(-int(40, 400), 11).toISOString(),
    };
  });

  const counterStaff = ['stf_cnt1', 'stf_cnt2', 'stf_mgr'];
  const riders = ['stf_rdr1', 'stf_rdr2'];
  const orders = [];
  const payments = [];
  let number = settings.billing.nextNumber;

  const makeItems = () => {
    const lines = [];
    const count = int(1, 4);
    for (let i = 0; i < count; i += 1) {
      const r = rand();
      if (r < 0.35) {
        const svc = rand() < 0.6 ? services[0] : services[1];
        if (lines.some((l) => l.serviceId === svc.id)) continue;
        const weight = Math.round((2 + rand() * 6) * 10) / 10;
        lines.push({ id: `ln_${number}_${i}`, serviceId: svc.id, garmentId: null, name: `${svc.name} (per kg)`, qty: int(6, 18), weight, unitPrice: svc.rate, addonIds: rand() < 0.2 ? ['add_fragrance'] : [], color: '', brand: '', notes: '' });
      } else {
        const svcId = rand() < 0.5 ? 'svc_dc' : rand() < 0.6 ? 'svc_si' : rand() < 0.85 ? 'svc_pl' : 'svc_sc';
        const options = garments.filter((g) => g.prices[svcId]);
        const g = pick(options);
        if (lines.some((l) => l.garmentId === g.id && l.serviceId === svcId)) continue;
        lines.push({
          id: `ln_${number}_${i}`, serviceId: svcId, garmentId: g.id, name: g.name,
          qty: svcId === 'svc_si' ? int(3, 12) : int(1, 4), weight: 0, unitPrice: g.prices[svcId],
          addonIds: rand() < 0.15 ? ['add_stain'] : rand() < 0.2 && svcId !== 'svc_sc' ? ['add_starch'] : [],
          color: rand() < 0.4 ? pick(['White', 'Navy', 'Black', 'Maroon', 'Beige', 'Olive']) : '', brand: '', notes: '',
        });
      }
    }
    return lines.length ? lines : [{ id: `ln_${number}_x`, serviceId: 'svc_si', garmentId: 'gar_1', name: 'Shirt', qty: 5, weight: 0, unitPrice: 15, addonIds: [], color: '', brand: '', notes: '' }];
  };

  const statusFor = (offset) => {
    if (offset <= -6) return rand() < 0.95 ? 'delivered' : 'cancelled';
    if (offset <= -3) return pick(['delivered', 'delivered', 'delivered', 'ready', 'out_for_delivery']);
    if (offset <= -1) return pick(['delivered', 'ready', 'ready', 'ironing', 'washing', 'out_for_delivery']);
    return pick(['received', 'received', 'washing', 'ironing', 'ready']);
  };

  for (let offset = -34; offset <= 0; offset += 1) {
    const perDay = offset === 0 ? 7 : int(2, 5);
    for (let k = 0; k < perDay; k += 1) {
      const customer = pick(customers);
      const createdAt = atDay(offset, int(8, 19), int(0, 59));
      if (createdAt > now) createdAt.setTime(now.getTime() - int(5, 240) * 60000);
      const items = makeItems();
      const maxTat = Math.max(...items.map((l) => services.find((s) => s.id === l.serviceId).turnaround));
      const express = rand() < 0.12;
      const dueAt = atDay(offset + (express ? 1 : maxTat), 18);
      const hasPickup = rand() < 0.3;
      const hasDelivery = rand() < 0.45;
      const status = statusFor(offset);
      const totals = computeTotals(items, catalog, { express, hasDelivery: hasDelivery || hasPickup, discountType: 'percent', discountValue: rand() < 0.1 ? 10 : 0 });
      const createdBy = pick(counterStaff);
      const slot = pick(settings.slots);

      const history = [{ at: createdAt.toISOString(), status: 'received', by: createdBy, note: hasPickup ? 'Picked up from customer' : 'Dropped at counter' }];
      const flow = ['washing', 'ironing', 'ready', ...(hasDelivery ? ['out_for_delivery'] : []), 'delivered'];
      const stopAt = status === 'cancelled' ? -1 : flow.indexOf(status);
      for (let s = 0; s <= stopAt; s += 1) {
        const at = new Date(createdAt.getTime() + (s + 1) * 6 * 3600000);
        history.push({ at: (at > now ? new Date(now.getTime() - (stopAt - s + 1) * 600000) : at).toISOString(), status: flow[s], by: flow[s] === 'out_for_delivery' || (flow[s] === 'delivered' && hasDelivery) ? pick(riders) : pick(['stf_op1', 'stf_op2', 'stf_op3', createdBy]), note: '' });
      }
      let finalStatus = status;
      if (status === 'out_for_delivery' && !hasDelivery) finalStatus = 'ready';
      if (status === 'cancelled') history.push({ at: new Date(createdAt.getTime() + 3600000).toISOString(), status: 'cancelled', by: createdBy, note: 'Customer changed plans' });

      const id = `ord_${number}`;
      const order = {
        id,
        number: `${settings.billing.prefix}-${number}`,
        customerId: customer.id,
        createdAt: createdAt.toISOString(),
        dueAt: dueAt.toISOString(),
        status: finalStatus,
        express,
        items,
        totals,
        total: totals.total,
        paid: 0,
        discountType: 'percent',
        discountValue: totals.discount ? 10 : 0,
        couponCode: '',
        deliveryChargeOverride: null,
        pickup: hasPickup ? { date: dateKey(createdAt), slot, address: customer.address, riderId: pick(riders), done: true } : null,
        delivery: hasDelivery ? { date: dateKey(dueAt), slot: pick(settings.slots), address: customer.address, riderId: ['out_for_delivery', 'delivered'].includes(finalStatus) ? pick(riders) : (rand() < 0.5 ? pick(riders) : ''), done: finalStatus === 'delivered' } : null,
        rack: ['ready', 'out_for_delivery'].includes(finalStatus) ? `${pick(['A', 'B', 'C'])}-${String(int(1, 24)).padStart(2, '0')}` : '',
        notes: rand() < 0.12 ? pick(['Handle with care – delicate fabric', 'Customer wants extra starch on collars', 'Check pockets', 'Old stain on sleeve, informed customer']) : '',
        history,
        createdBy,
        cancelReason: finalStatus === 'cancelled' ? 'Customer changed plans' : '',
      };
      number += 1;

      // Payments: advance at counter, rest at delivery.
      const pay = (amount, at, method) => {
        if (amount <= 0) return;
        payments.push({ id: `pay_${payments.length + 1}`, orderId: id, customerId: customer.id, amount, method, at: at.toISOString(), note: '', by: createdBy, kind: 'order' });
        order.paid += amount;
      };
      if (finalStatus !== 'cancelled') {
        const r = rand();
        const method = pick(['cash', 'bank', 'bank', 'bank', 'cash']);
        if (finalStatus === 'delivered') {
          if (r < 0.88) pay(order.total, new Date(history[history.length - 1].at), method);
          else if (r < 0.95) pay(Math.round(order.total / 2), createdAt, method);
        } else if (r < 0.35) pay(order.total, createdAt, method);
        else if (r < 0.6) pay(Math.round(order.total * 0.5), createdAt, method);
      }
      if (finalStatus === 'delivered') customer.points += Math.floor(order.total / 100) * settings.billing.loyaltyEarnPer100;
      // Older delivered orders are archived as completed in the demo data.
      if (finalStatus === 'delivered' && offset <= -10 && rand() < 0.8) {
        const deliveredAt = new Date(history[history.length - 1].at);
        let completedAt = new Date(deliveredAt.getTime() + 2 * 3600000);
        if (completedAt > now) completedAt = new Date(now.getTime() - 15 * 60000);
        order.status = 'completed';
        if (order.delivery) order.delivery.done = true;
        order.rack = '';
        history.push({ at: completedAt.toISOString(), status: 'completed', by: createdBy, note: '' });
      }
      orders.push(order);
    }
  }

  // A couple of pickups booked for today / tomorrow (no items yet).
  [[0, 'cus_3', 1], [0, 'cus_12', 3], [1, 'cus_20', 0]].forEach(([offset, customerId, slotIndex]) => {
    const customer = customers.find((c) => c.id === customerId);
    const createdAt = new Date(now.getTime() - int(30, 300) * 60000);
    const totals = computeTotals([], catalog, {});
    orders.push({
      id: `ord_${number}`, number: `${settings.billing.prefix}-${number}`, customerId, createdAt: createdAt.toISOString(),
      dueAt: atDay(offset + 2, 18).toISOString(), status: 'scheduled', express: false, items: [], totals, total: 0, paid: 0,
      discountType: 'percent', discountValue: 0, couponCode: '', deliveryChargeOverride: null,
      pickup: { date: dateKey(addDays(now, offset)), slot: settings.slots[slotIndex], address: customer.address, riderId: offset === 0 ? 'stf_rdr1' : '', done: false },
      delivery: { date: dateKey(addDays(now, offset + 2)), slot: settings.slots[slotIndex], address: customer.address, riderId: '', done: false },
      rack: '', notes: offset === 1 ? 'Blankets and curtains – bring large bag' : '', history: [{ at: createdAt.toISOString(), status: 'scheduled', by: 'stf_cnt1', note: 'Pickup booked on phone' }],
      createdBy: 'stf_cnt1', cancelReason: '',
    });
    number += 1;
  });
  settings.billing.nextNumber = number;

  // Wallet top-ups as payments too, so the ledger matches balances.
  customers.filter((c) => c.wallet > 0).forEach((c) => {
    payments.push({ id: `pay_${payments.length + 1}`, orderId: null, customerId: c.id, amount: c.wallet, method: 'bank', at: atDay(-int(5, 30), 12).toISOString(), note: 'Prepaid wallet top-up', by: 'stf_cnt1', kind: 'topup' });
  });

  const coupons = [
    { id: 'cpn_1', code: 'WELCOME20', type: 'percent', value: 20, maxDiscount: 200, minOrder: 300, expiresOn: dateKey(addDays(now, 60)), active: true, description: 'First order discount' },
    { id: 'cpn_2', code: 'FLAT100', type: 'flat', value: 100, maxDiscount: 0, minOrder: 999, expiresOn: dateKey(addDays(now, 20)), active: true, description: 'Flat Rs 100 off on Rs 999+' },
    { id: 'cpn_3', code: 'DIWALI25', type: 'percent', value: 25, maxDiscount: 300, minOrder: 500, expiresOn: dateKey(addDays(now, -15)), active: false, description: 'Festive offer (ended)' },
  ];

  const expenses = [];
  for (let offset = -34; offset <= 0; offset += 1) {
    const d = addDays(now, offset);
    if (d.getDate() === 1) {
      expenses.push({ id: `exp_${expenses.length + 1}`, date: dateKey(d), category: 'Rent', amount: 45000, method: 'bank', paidTo: 'Landlord – Mr. Rao', note: 'Monthly shop rent' });
      expenses.push({ id: `exp_${expenses.length + 1}`, date: dateKey(d), category: 'Salary', amount: 141000, method: 'bank', paidTo: 'Staff payroll', note: 'Monthly salaries' });
    }
    if (d.getDate() === 8) expenses.push({ id: `exp_${expenses.length + 1}`, date: dateKey(d), category: 'Electricity', amount: int(9000, 13000), method: 'bank', paidTo: 'BESCOM', note: '' });
    if (d.getDate() === 10) expenses.push({ id: `exp_${expenses.length + 1}`, date: dateKey(d), category: 'Water', amount: int(1500, 2500), method: 'bank', paidTo: 'BWSSB', note: '' });
    if (rand() < 0.35) expenses.push({ id: `exp_${expenses.length + 1}`, date: dateKey(d), category: pick(['Supplies', 'Fuel & transport', 'Miscellaneous', 'Supplies', 'Maintenance']), amount: int(2, 30) * 50, method: pick(['cash', 'cash', 'bank']), paidTo: pick(['CleanChem Supplies', 'Petrol pump', 'Tea & snacks', 'PackRight', 'Electrician']), note: '' });
  }

  const attendance = [];
  for (let offset = -20; offset <= 0; offset += 1) {
    const d = addDays(now, offset);
    if (d.getDay() === 0 && offset !== 0) continue;
    staff.forEach((s) => {
      if (s.role === 'owner') return;
      if (offset === 0) {
        if (rand() < 0.75) attendance.push({ id: `att_${attendance.length + 1}`, staffId: s.id, date: dateKey(d), status: 'present', in: `0${int(8, 9)}:${String(int(0, 45)).padStart(2, '0')}`, out: '' });
        return;
      }
      const r = rand();
      const status = r < 0.86 ? 'present' : r < 0.92 ? 'half' : r < 0.97 ? 'leave' : 'absent';
      attendance.push({ id: `att_${attendance.length + 1}`, staffId: s.id, date: dateKey(d), status, in: status === 'present' || status === 'half' ? `0${int(8, 9)}:${String(int(0, 50)).padStart(2, '0')}` : '', out: status === 'present' ? `${int(18, 20)}:${String(int(0, 59)).padStart(2, '0')}` : status === 'half' ? '13:30' : '' });
    });
  }

  const tasks = [
    { id: 'tsk_1', title: 'Call Dryer 2 service technician – service overdue', assigneeId: 'stf_mgr', due: dateKey(now), priority: 'high', done: false, createdAt: addDays(now, -1).toISOString() },
    { id: 'tsk_2', title: 'Reorder poly garment covers (below level)', assigneeId: 'stf_mgr', due: dateKey(addDays(now, 1)), priority: 'medium', done: false, createdAt: addDays(now, -2).toISOString() },
    { id: 'tsk_3', title: 'Clean lint filters on all dryers', assigneeId: 'stf_op1', due: dateKey(now), priority: 'medium', done: false, createdAt: now.toISOString() },
    { id: 'tsk_4', title: 'Follow up unpaid balances from last week', assigneeId: 'stf_cnt1', due: dateKey(addDays(now, 2)), priority: 'low', done: false, createdAt: now.toISOString() },
    { id: 'tsk_5', title: 'Rearrange rack B by due date', assigneeId: 'stf_op2', due: dateKey(addDays(now, -1)), priority: 'low', done: true, createdAt: addDays(now, -3).toISOString() },
  ];

  const messages = [
    { id: 'msg_1', customerId: 'cus_2', direction: 'in', text: 'Is my dry cleaning ready for pickup?', at: atDay(0, 9, 2).toISOString(), read: false, channel: 'whatsapp' },
    { id: 'msg_2', customerId: 'cus_5', direction: 'in', text: 'Please deliver after 6 pm today.', at: atDay(0, 8, 41).toISOString(), read: false, channel: 'whatsapp' },
    { id: 'msg_3', customerId: 'cus_4', direction: 'out', text: 'Hi Sneha, your order is ready! Collect from Civara Laundry or reply for home delivery.', at: atDay(-1, 17, 10).toISOString(), read: true, channel: 'whatsapp' },
    { id: 'msg_4', customerId: 'cus_4', direction: 'in', text: 'Thanks! The steam press looks great.', at: atDay(-1, 18, 2).toISOString(), read: true, channel: 'whatsapp' },
    { id: 'msg_5', customerId: 'cus_10', direction: 'in', text: 'Can you pick up 2 blankets tomorrow morning?', at: atDay(0, 7, 55).toISOString(), read: false, channel: 'sms' },
  ].filter((m) => new Date(m.at) <= now);

  const notifications = [
    { id: 'ntf_1', title: 'Stock running low', body: 'Liquid detergent, stain remover and poly covers are below reorder level.', at: atDay(0, 8, 0).toISOString(), tone: 'amber', read: false, link: '/inventory' },
  ].filter((n) => new Date(n.at) <= now);

  const stockMoves = INVENTORY.map((item, i) => ({ id: `stk_${i + 1}`, itemId: item.id, qty: item.qty, kind: 'in', reason: 'Opening stock', at: atDay(-30, 10).toISOString(), by: 'stf_mgr' }));

  return {
    version: 2,
    settings,
    services,
    garments,
    addons,
    coupons,
    customers,
    staff,
    orders,
    payments,
    inventory: structuredClone(INVENTORY),
    stockMoves,
    expenses,
    attendance,
    tasks,
    messages,
    notifications,
  };
}
