import { NavLink, useNavigate } from 'react-router-dom';
import { ChevronsLeft, ChevronsRight, LogOut } from 'lucide-react';
import { navSections } from '../../utils/navConfig';
import { useAuth } from '../../hooks/useAuth';
import { getInitials } from '../../utils/format';

// What the red number beside a menu item counts.
const BADGE_TITLE = { overdue: 'Overdue orders', runs: 'Pickups and deliveries due today or late', lowStock: 'Items low in stock', tasks: 'Open tasks' };
const formatCount = (n) => (n > 99 ? '99+' : n);

export default function Sidebar({ collapsed = false, onToggle, counts = {}, onNavigate }) {
  const { user, shop, can, logout, authDisabled } = useAuth();
  const navigate = useNavigate();

  const sections = navSections
    .map((s) => ({ ...s, items: s.items.filter((i) => can(i.permission ?? i.key)) }))
    .filter((s) => s.items.length > 0);

  return (
    <aside className="sidebar" aria-label="Sidebar">
      <div className="brand">
        <span className="brand-logo" aria-hidden="true">
          <span className="mono-c">C</span>
          <span className="mono-l">L</span>
        </span>
        <div className="brand-text">
          <div className="brand-name">{shop?.name ?? 'Civara Laundry'}</div>
          <div className="brand-sub">{shop?.branch}</div>
        </div>
        <button
          type="button"
          className="collapse-btn"
          onClick={onToggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronsRight size={18} /> : <ChevronsLeft size={18} />}
        </button>
      </div>

      <nav className="sidebar-nav">
        {sections.map((section, index) => (
          <div className="nav-section" key={section.title ?? `section-${index}`}>
            {section.title && <div className="nav-title">{section.title}</div>}
            {section.items.map((item) => {
              const Icon = item.icon;
              const badge = item.badgeKey ? counts[item.badgeKey] : 0;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === '/'}
                  title={collapsed ? item.label : undefined}
                  onClick={() => onNavigate?.()}
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''} ${item.key === 'pos' ? 'nav-cta' : ''}`}
                >
                  <Icon size={18} />
                  <span className="nav-label">{item.label}</span>
                  {badge > 0 && <span className="nav-badge" title={BADGE_TITLE[item.badgeKey]}>{formatCount(badge)}</span>}
                </NavLink>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="sidebar-user">
        <button type="button" className="sidebar-user-main" onClick={() => { if (!authDisabled) navigate('/account'); }} title={authDisabled ? user?.name : 'My account'}>
          <span className="avatar">{getInitials(user?.name)}</span>
          <span className="user-meta">
            <span className="user-name">{user?.name ?? 'Guest'}</span>
            <span className="user-role">{user?.roleLabel ?? ''}</span>
          </span>
        </button>
        <button type="button" className="collapse-btn user-switch" onClick={logout} aria-label="Sign out" title="Sign out / switch user">
          <LogOut size={16} />
        </button>
      </div>
    </aside>
  );
}
