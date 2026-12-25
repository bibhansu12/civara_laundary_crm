import { Link, Outlet, useLocation } from 'react-router-dom';
import { ArrowLeft, Bell, Bike, LogOut, RefreshCw, User, Warehouse, WashingMachine } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../hooks/useAuth';
import { PLACE_ROLES } from '../../utils/constants';

const NAMES = { rider: 'Rider', warehouse: 'Warehouse', washing: 'Washing' };
const ICONS = { rider: Bike, warehouse: Warehouse, washing: WashingMachine };

/** The frame of a portal: one narrow column with a small header, made for a phone. The CRM menu is not here. */
export default function PortalLayout() {
  const { db, refresh } = useStore();
  const { user, shop, logout, authDisabled } = useAuth();
  const { pathname } = useLocation();
  const isRider = user.role === 'rider';
  const own = isRider || PLACE_ROLES.includes(user.role) ? user.role : null; // null: the shop looks in
  const home = own && `/portal/${own}`;
  const open = NAMES[pathname.split('/')[2]] ? pathname.split('/')[2] : own;
  const Icon = ICONS[open];
  const unread = db.notifications.filter((n) => !n.read).length;

  return (
    <div className="portal">
      <header className="portal-head">
        <div className="portal-head-row">
          {!own && <Link className="icon-btn" to="/portal" aria-label="Back to the shop" title="Back to the shop"><ArrowLeft size={19} /></Link>}
          {own && pathname !== home && <Link className="icon-btn" to={home} aria-label="Back" title="Back"><ArrowLeft size={19} /></Link>}
          {Icon && <div className="portal-logo" aria-hidden="true"><Icon size={20} /></div>}
          <div className="portal-title">
            <strong>{NAMES[open]}</strong>
            <span>{[own && user.name, shop?.name].filter(Boolean).join(' · ')}</span>
          </div>
          <button type="button" className="icon-btn" onClick={refresh} aria-label="Refresh" title="Refresh"><RefreshCw size={18} /></button>
          {isRider && (
            <Link className="icon-btn" to="/notifications" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} title="Notifications">
              <Bell size={19} />{unread > 0 && <span className="icon-badge">{unread > 99 ? '99+' : unread}</span>}
            </Link>
          )}
          {own && !authDisabled && <Link className="icon-btn" to="/account" aria-label="My account" title="My account"><User size={18} /></Link>}
          {own && <button type="button" className="icon-btn" onClick={logout} aria-label="Sign out" title="Sign out"><LogOut size={18} /></button>}
        </div>
      </header>
      <main className="portal-main"><Outlet /></main>
    </div>
  );
}

/** tabs: [{ key, label, count or icon }], the big buttons on top of every portal. */
export function PortalTabs({ tabs, value, onChange }) {
  return (
    <div className="portal-tabs" role="tablist" aria-label="Lists">
      {tabs.map((t) => (
        <button key={t.key} type="button" role="tab" aria-selected={value === t.key} className={`portal-tab ${value === t.key ? 'active' : ''}`} onClick={() => onChange(t.key)}>
          <b className={t.count === 0 ? 'is-zero' : ''}>{t.icon ? <t.icon size={20} /> : t.count}</b>{t.label}
        </button>
      ))}
    </div>
  );
}

export function PortalGroup({ title, side, children }) {
  return (
    <section className="portal-group">
      <h2><span>{title}</span>{side}</h2>
      {children}
    </section>
  );
}
