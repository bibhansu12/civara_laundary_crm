import {
  LayoutDashboard, PlusCircle, ShoppingBag, Users, Truck, Shirt, UserCog, CalendarCheck,
  ListChecks, Wallet, Receipt, BarChart3, Settings, MessageCircle, Boxes,
} from 'lucide-react';

// `key` doubles as the permission key (see PERMISSION_KEYS). badgeKey maps to live counts in the layout.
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
      { key: 'delivery', label: 'Pickup & delivery', path: '/delivery', icon: Truck, badgeKey: 'runs' },
      { key: 'customers', label: 'Customers', path: '/customers', icon: Users },
      { key: 'messages', label: 'Messages', path: '/messages', icon: MessageCircle, badgeKey: 'messages' },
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
    ],
  },
  {
    title: 'System',
    items: [{ key: 'settings', label: 'Settings', path: '/settings', icon: Settings }],
  },
];

export const navItems = navSections.flatMap((s) => s.items.map((i) => ({ ...i, section: s.title ?? 'General' })));
