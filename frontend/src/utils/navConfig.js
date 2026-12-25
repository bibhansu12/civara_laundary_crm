import {
  LayoutDashboard, PlusCircle, ShoppingBag, Users, Shirt, UserCog, CalendarCheck,
  ListChecks, Wallet, Receipt, BarChart3, Settings, Boxes, Repeat, Bike, PhoneCall, History, Smartphone, Warehouse, WashingMachine,
} from 'lucide-react';

// `key` doubles as the permission key (see PERMISSION_KEYS) unless `permission` is set. badgeKey maps to live counts in the layout.
export const navSections = [
  {
    title: null,
    items: [
      { key: 'dashboard', label: 'Dashboard', path: '/', icon: LayoutDashboard },
      { key: 'pos', label: 'New order', path: '/pos', icon: PlusCircle },
    ],
  },
  {
    title: 'Operations',
    items: [
      { key: 'orders', label: 'Orders', path: '/orders', icon: ShoppingBag, badgeKey: 'overdue' },
      { key: 'warehouse', permission: 'orders', label: 'Warehouse', path: '/warehouse', icon: Warehouse },
      { key: 'washing', permission: 'orders', label: 'Washing', path: '/washing', icon: WashingMachine },
      { key: 'rider', permission: 'rider', label: 'Riders', path: '/rider', icon: Bike, badgeKey: 'runs' },
      { key: 'portals', permission: 'orders', label: 'Portals', path: '/portal', icon: Smartphone },
      { key: 'customers', label: 'Customers', path: '/customers', icon: Users },
      { key: 'calls', permission: 'customers', label: 'Calls', path: '/calls', icon: PhoneCall },
      { key: 'subscriptions', permission: 'customers', label: 'Subscriptions', path: '/subscriptions', icon: Repeat },
    ],
  },
  {
    title: 'Shop',
    items: [
      { key: 'services', label: 'Services & prices', path: '/services', icon: Shirt },
      { key: 'inventory', label: 'Inventory', path: '/inventory', icon: Boxes, badgeKey: 'lowStock' },
    ],
  },
  {
    title: 'Team',
    items: [
      { key: 'staff', label: 'Staff', path: '/staff', icon: UserCog },
      { key: 'attendance', label: 'Attendance', path: '/attendance', icon: CalendarCheck },
      { key: 'tasks', label: 'Tasks', path: '/tasks', icon: ListChecks, badgeKey: 'tasks' },
    ],
  },
  {
    title: 'Finance',
    items: [
      { key: 'payments', label: 'Payments & dues', path: '/payments', icon: Wallet },
      { key: 'expenses', label: 'Expenses', path: '/expenses', icon: Receipt },
      { key: 'reports', label: 'Reports', path: '/reports', icon: BarChart3 },
      { key: 'activity', permission: 'reports', label: 'Activity', path: '/activity', icon: History },
    ],
  },
  {
    title: 'System',
    items: [{ key: 'settings', label: 'Settings', path: '/settings', icon: Settings }],
  },
];

export const navItems = navSections.flatMap((s) => s.items.map((i) => ({ ...i, section: s.title ?? 'General' })));
