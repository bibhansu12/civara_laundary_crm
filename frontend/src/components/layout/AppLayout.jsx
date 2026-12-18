import { useEffect, useMemo, useState } from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../hooks/useAuth';
import { isOverdue, todayKey } from '../../utils/format';

export default function AppLayout() {
  const { db } = useStore();
  const { user } = useAuth();
  // Starts collapsed on smaller desktop screens so content keeps its room.
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 1100);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth > 900) setMobileOpen(false);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const counts = useMemo(() => {
    const today = todayKey();
    return {
      overdue: db.orders.filter(isOverdue).length,
      runs: db.orders.filter((o) =>
        (o.status === 'scheduled' && o.pickup?.date === today) ||
        (o.delivery && ['ready', 'out_for_delivery'].includes(o.status) && o.delivery.date <= today)
      ).length,
      messages: db.messages.filter((m) => m.direction === 'in' && !m.read).length,
      lowStock: db.inventory.filter((i) => i.qty <= i.reorderLevel).length,
      tasks: db.tasks.filter((t) => !t.done && (user?.role === 'owner' || user?.role === 'manager' || t.assigneeId === user?.id)).length,
    };
  }, [db.orders, db.messages, db.inventory, db.tasks, user]);

  // The mobile drawer always opens expanded, whatever the desktop state is.
  const effectiveCollapsed = mobileOpen ? false : collapsed;

  return (
    <div className={`app-shell ${effectiveCollapsed ? 'is-collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}>
      <Sidebar
        collapsed={effectiveCollapsed}
        onToggle={() => setCollapsed((c) => !c)}
        counts={counts}
        onNavigate={() => setMobileOpen(false)}
      />

      {mobileOpen && (
        <button type="button" className="app-backdrop" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />
      )}

      <div className="app-main">
        <Topbar onMenu={() => setMobileOpen((o) => !o)} />
        <main className="page-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
