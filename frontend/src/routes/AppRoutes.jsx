import { Navigate, Route, Routes } from 'react-router-dom';
import AppLayout from '../components/layout/AppLayout';
import { useAuth } from '../hooks/useAuth';
import LoginPage from '../pages/LoginPage';
import DashboardPage from '../pages/DashboardPage';
import PosPage from '../pages/PosPage';
import OrdersPage from '../pages/OrdersPage';
import WarehousePage from '../pages/WarehousePage';
import RiderPage from '../pages/RiderPage';
import RiderKgPage from '../pages/RiderKgPage';
import CustomersPage from '../pages/CustomersPage';
import CallsPage from '../pages/CallsPage';
import SubscriptionsPage from '../pages/SubscriptionsPage';
import ServicesPage from '../pages/ServicesPage';
import InventoryPage from '../pages/InventoryPage';
import StaffPage from '../pages/StaffPage';
import AttendancePage from '../pages/AttendancePage';
import TasksPage from '../pages/TasksPage';
import PaymentsPage from '../pages/PaymentsPage';
import ExpensesPage from '../pages/ExpensesPage';
import ReportsPage from '../pages/ReportsPage';
import SettingsPage from '../pages/SettingsPage';
import ActivityPage from '../pages/ActivityPage';
import AccountPage from '../pages/AccountPage';
import NotificationsPage from '../pages/NotificationsPage';
import NoAccessPage from '../pages/NoAccessPage';
import PortalLayout from '../components/portal/PortalLayout';
import PortalHomePage from '../pages/portal/PortalHomePage';
import PlacePortal from '../pages/portal/PlacePortal';
import RiderPortal from '../pages/portal/RiderPortal';
import { PLACE_ROLES } from '../utils/constants';

const ROUTES = [
  { key: null, path: '/account', element: <AccountPage /> },
  { key: null, path: '/notifications', element: <NotificationsPage /> },
  { key: 'dashboard', path: '/', element: <DashboardPage /> },
  { key: 'pos', path: '/pos', element: <PosPage /> },
  { key: 'pos', path: '/pos/:orderId', element: <PosPage /> },
  { key: 'orders', path: '/orders', element: <OrdersPage /> },
  { key: 'orders', path: '/warehouse', element: <WarehousePage key="warehouse" place="warehouse" /> },
  { key: 'orders', path: '/washing', element: <WarehousePage key="washing" place="washing" /> },
  { key: 'rider', path: '/rider', element: <RiderPage /> },
  { key: 'rider', path: '/rider/kg', element: <RiderKgPage /> },
  { key: 'orders', path: '/portal', element: <PortalHomePage /> },
  { key: 'customers', path: '/customers', element: <CustomersPage /> },
  { key: 'customers', path: '/calls', element: <CallsPage /> },
  { key: 'customers', path: '/subscriptions', element: <SubscriptionsPage /> },
  { key: 'services', path: '/services', element: <ServicesPage /> },
  { key: 'inventory', path: '/inventory', element: <InventoryPage /> },
  { key: 'staff', path: '/staff', element: <StaffPage /> },
  { key: 'attendance', path: '/attendance', element: <AttendancePage /> },
  { key: 'tasks', path: '/tasks', element: <TasksPage /> },
  { key: 'payments', path: '/payments', element: <PaymentsPage /> },
  { key: 'expenses', path: '/expenses', element: <ExpensesPage /> },
  { key: 'reports', path: '/reports', element: <ReportsPage /> },
  { key: 'reports', path: '/reports/:section', element: <ReportsPage /> },
  { key: 'reports', path: '/reports/:section/:view', element: <ReportsPage /> },
  { key: 'reports', path: '/activity', element: <ActivityPage /> },
  { key: 'settings', path: '/settings', element: <SettingsPage /> },
];

/** Phone screens outside the CRM layout. role: the login that has only this one. */
const PORTALS = [
  { role: 'rider', key: 'rider', path: '/portal/rider', element: <RiderPortal /> },
  { role: 'warehouse', key: 'orders', path: '/portal/warehouse', element: <PlacePortal key="warehouse" place="warehouse" /> },
  { role: 'washing', key: 'orders', path: '/portal/washing', element: <PlacePortal key="washing" place="washing" /> },
];

export default function AppRoutes() {
  const { user, can, ready, authDisabled, loginRequired } = useAuth();

  // The login page shows only when the server says login is on; otherwise wait for the API.
  if (!ready || (!user && loginRequired !== true)) {
    return (
      <div className="login-screen">
        <div className="login-card">
          <p className="login-sub">{ready ? 'Connecting to the server...' : 'Loading workspace...'}</p>
        </div>
      </div>
    );
  }
  if (!user) return <LoginPage />;

  // Riders, warehouse and washing staff have only their own portal, plus their account (and a rider's notifications).
  if (user.role === 'rider' || PLACE_ROLES.includes(user.role)) {
    const home = PORTALS.find((p) => p.role === user.role);
    return (
      <Routes>
        <Route element={<PortalLayout />}>
          <Route path={home.path} element={home.element} />
          {user.role === 'rider' && <Route path="/notifications" element={<NotificationsPage />} />}
          <Route path="/account" element={<AccountPage />} />
          <Route path="*" element={<Navigate to={home.path} replace />} />
        </Route>
      </Routes>
    );
  }
  // While login is switched off there is no account to edit.
  const routes = authDisabled ? ROUTES.filter((r) => r.path !== '/account') : ROUTES;

  return (
    <Routes>
      <Route element={<PortalLayout />}>
        {PORTALS.map((p) => <Route key={p.path} path={p.path} element={can(p.key) ? p.element : <NoAccessPage />} />)}
      </Route>
      <Route element={<AppLayout />}>
        {routes.map((r) => (
          <Route key={r.path} path={r.path} element={r.key === null || can(r.key) ? r.element : <NoAccessPage />} />
        ))}
        {/* The old Delivery page: saved notifications still link to it. */}
        <Route path="/delivery" element={<Navigate to="/rider" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
