import { Navigate, Route, Routes } from 'react-router-dom';
import AppLayout from '../components/layout/AppLayout';
import { useAuth } from '../hooks/useAuth';
import LoginPage from '../pages/LoginPage';
import DashboardPage from '../pages/DashboardPage';
import PosPage from '../pages/PosPage';
import OrdersPage from '../pages/OrdersPage';
import DeliveryPage from '../pages/DeliveryPage';
import CustomersPage from '../pages/CustomersPage';
import MessagesPage from '../pages/MessagesPage';
import ServicesPage from '../pages/ServicesPage';
import InventoryPage from '../pages/InventoryPage';
import StaffPage from '../pages/StaffPage';
import AttendancePage from '../pages/AttendancePage';
import TasksPage from '../pages/TasksPage';
import PaymentsPage from '../pages/PaymentsPage';
import ExpensesPage from '../pages/ExpensesPage';
import ReportsPage from '../pages/ReportsPage';
import SettingsPage from '../pages/SettingsPage';
import AccountPage from '../pages/AccountPage';
import NoAccessPage from '../pages/NoAccessPage';

const ROUTES = [
  { key: null, path: '/account', element: <AccountPage /> },
  { key: 'dashboard', path: '/', element: <DashboardPage /> },
  { key: 'pos', path: '/pos', element: <PosPage /> },
  { key: 'pos', path: '/pos/:orderId', element: <PosPage /> },
  { key: 'orders', path: '/orders', element: <OrdersPage /> },
  { key: 'delivery', path: '/delivery', element: <DeliveryPage /> },
  { key: 'customers', path: '/customers', element: <CustomersPage /> },
  { key: 'messages', path: '/messages', element: <MessagesPage /> },
  { key: 'services', path: '/services', element: <ServicesPage /> },
  { key: 'inventory', path: '/inventory', element: <InventoryPage /> },
  { key: 'staff', path: '/staff', element: <StaffPage /> },
  { key: 'attendance', path: '/attendance', element: <AttendancePage /> },
  { key: 'tasks', path: '/tasks', element: <TasksPage /> },
  { key: 'payments', path: '/payments', element: <PaymentsPage /> },
  { key: 'expenses', path: '/expenses', element: <ExpensesPage /> },
  { key: 'reports', path: '/reports', element: <ReportsPage /> },
  { key: 'settings', path: '/settings', element: <SettingsPage /> },
];

export default function AppRoutes() {
  const { user, can, ready } = useAuth();

  if (!ready) {
    return (
      <div className="login-screen">
        <div className="login-card">
          <p className="login-sub">Loading workspace...</p>
        </div>
      </div>
    );
  }
  if (!user) return <LoginPage />;

  return (
    <Routes>
      <Route element={<AppLayout />}>
        {ROUTES.map((r) => (
          <Route key={r.path} path={r.path} element={r.key === null || can(r.key) ? r.element : <NoAccessPage />} />
        ))}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
