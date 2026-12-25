import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import Card from '../components/common/Card';
import { PageHeader, ChipTabs, EmptyState } from '../components/common/ui';
import { useStore } from '../context/StoreContext';
import { useAuth } from '../hooks/useAuth';
import { useUI } from '../context/UIContext';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { relativeTime } from '../utils/format';

export default function NotificationsPage() {
  const { db, markNotification, markAllNotifications, clearNotifications } = useStore();
  const isRider = useAuth().user.role === 'rider';
  const ui = useUI();
  const navigate = useNavigate();
  const [filter, setFilter] = useState('all');
  useAutoRefresh();

  const unread = db.notifications.filter((n) => !n.read);
  const rows = filter === 'unread' ? unread : db.notifications;
  const tabs = [
    { key: 'all', label: 'All', count: db.notifications.length },
    { key: 'unread', label: 'Unread', count: unread.length },
  ];

  const openItem = (n) => {
    if (!n.read) markNotification(n.id);
    if (n.link) navigate(n.link);
  };

  const clearAll = async () => {
    if (await ui.confirm({ title: 'Clear all notifications?', confirmLabel: 'Clear' })) {
      clearNotifications();
      ui.toast('Notifications cleared', 'warning');
    }
  };

  return (
    <>
      <PageHeader
        back={!isRider}
        title="Notifications"
        subtitle={isRider ? 'Pickups, deliveries and tasks the shop gives you.' : 'New orders, subscriptions, money received, pickups, deliveries and low stock.'}
        actions={db.notifications.length > 0 && (
          <>
            {unread.length > 0 && <button type="button" className="btn" onClick={markAllNotifications}><CheckCheck size={16} /> Mark all read</button>}
            <button type="button" className="btn" onClick={clearAll}><Trash2 size={16} /> Clear all</button>
          </>
        )}
      />
      <Card>
        <div className="orders-toolbar"><ChipTabs tabs={tabs} value={filter} onChange={setFilter} /></div>
        {rows.length === 0 ? (
          <EmptyState icon={Bell} title={filter === 'unread' ? 'No unread notifications' : 'No notifications'} text={isRider ? 'Work the shop gives you shows up here.' : 'New activity in the shop shows up here.'} />
        ) : rows.map((n) => (
          <button key={n.id} type="button" className={`pop-item ${n.read ? '' : 'is-unread'}`} onClick={() => openItem(n)}>
            <span className={`pop-icon tone-${n.tone}`}><Bell size={15} /></span>
            <span className="pop-body">
              <span className="pop-title">{n.title}</span>
              <span className="pop-text">{n.body}</span>
              <span className="pop-time">{relativeTime(n.at)}</span>
            </span>
          </button>
        ))}
      </Card>
    </>
  );
}
