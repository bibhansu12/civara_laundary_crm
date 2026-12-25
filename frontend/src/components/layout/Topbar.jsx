import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Search, Zap, Bell, Moon, Sun, Maximize, Minimize, Menu, LogOut, Settings,
  Plus, CalendarPlus, UserPlus, Banknote, Receipt, ShoppingBag, User,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useTheme } from '../../hooks/useTheme';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { getInitials, digitsOnly, formatCurrency, formatDate } from '../../utils/format';
import { navItems } from '../../utils/navConfig';
import { OPEN_STATUSES, ORDER_STATUS_META, hasTag, isTagSearch } from '../../utils/constants';

const formatCount = (n) => (n > 99 ? '99+' : n);

export default function Topbar({ onMenu }) {
  const { user, logout, can, authDisabled } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { db, orderCode } = useStore();
  const ui = useUI();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const [open, setOpen] = useState(null); // 'search' | 'quick' | 'profile'
  const [query, setQuery] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const headerRef = useRef(null);
  const inputRef = useRef(null);

  const unreadNotifications = db.notifications.filter((n) => !n.read).length;

  const pages = useMemo(() => navItems.filter((p) => can(p.permission ?? p.key)), [can]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return { pages, orders: [], customers: [] };
    const digits = digitsOnly(q);
    const customerById = Object.fromEntries(db.customers.map((c) => [c.id, c]));
    // A tag number (C004-1.3) finds only the orders with that piece, those still open first.
    if (isTagSearch(q)) {
      const tagged = db.orders
        .filter((o) => hasTag(o, orderCode(o), q))
        .sort((a, b) => OPEN_STATUSES.includes(b.status) - OPEN_STATUSES.includes(a.status) || b.createdAt.localeCompare(a.createdAt))
        .map((o) => ({ ...o, customer: customerById[o.customerId], tag: q }));
      return { pages: [], orders: can('orders') ? tagged : [], customers: [] };
    }
    const customers = db.customers
      .filter((c) => c.name.toLowerCase().includes(q) || (digits.length >= 3 && c.phone.includes(digits)))
      .slice(0, 5);
    const orders = db.orders
      .filter((o) => {
        const c = customerById[o.customerId];
        return orderCode(o).toLowerCase() === q || o.number.toLowerCase().includes(q) || (digits.length >= 3 && o.number.includes(digits)) || c?.name.toLowerCase().includes(q) || (digits.length >= 3 && c?.phone.includes(digits));
      })
      .slice(0, 6)
      .map((o) => ({ ...o, customer: customerById[o.customerId] }));
    return {
      pages: pages.filter((p) => p.label.toLowerCase().includes(q) || p.section.toLowerCase().includes(q)),
      orders: can('orders') ? orders : [],
      customers: can('customers') ? customers : [],
    };
  }, [query, pages, db.customers, db.orders, can, orderCode]);

  const flat = [
    ...results.orders.map((o) => ({ type: 'order', id: o.id, tag: o.tag })),
    ...results.customers.map((c) => ({ type: 'customer', id: c.id })),
    ...results.pages.map((p) => ({ type: 'page', path: p.path })),
  ];

  const close = () => setOpen(null);
  const go = (path) => {
    close();
    setQuery('');
    inputRef.current?.blur();
    navigate(path);
  };
  const pickResult = (r) => {
    close();
    setQuery('');
    inputRef.current?.blur();
    if (r.type === 'order') ui.openOrder(r.id, r.tag);
    else if (r.type === 'customer') ui.openCustomer(r.id);
    else navigate(r.path);
  };

  // Press "/" anywhere to focus the search (ignored while typing in a field).
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!headerRef.current?.contains(e.target)) setOpen(null);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(null);
        inputRef.current?.blur();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
    else document.exitFullscreen?.();
  };
  const toggleMenu = (name) => setOpen((current) => (current === name ? null : name));

  const quickActions = [
    { key: 'pos', label: 'New order', icon: Plus, run: () => go('/pos') },
    { key: 'rider', label: 'Assign a pickup', icon: CalendarPlus, run: () => go('/rider?add=pickup') },
    { key: 'customers', label: 'Add customer', icon: UserPlus, run: () => { close(); ui.openCustomerForm(); } },
    { key: 'payments', label: 'Collect payment', icon: Banknote, run: () => { close(); ui.openPayment({}); } },
    { key: 'expenses', label: 'Record expense', icon: Receipt, run: () => go('/expenses?new=1') },
  ].filter((a) => can(a.key));

  const initials = getInitials(user?.name);
  let resultIndex = -1;

  return (
    <header className="topbar" ref={headerRef}>
      <button type="button" className="icon-btn menu-btn" aria-label="Open navigation" onClick={onMenu}>
        <Menu size={19} />
      </button>

      <div className="search-wrap">
        <div className="search-box">
          <Search size={18} className="muted-icon" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setOpen('search'); }}
            onFocus={() => setOpen('search')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && flat.length > 0) {
                e.preventDefault();
                pickResult(flat[0]);
              }
            }}
            placeholder="Search orders, tags, customers, phone, pages…"
            aria-label="Search"
            aria-expanded={open === 'search'}
            aria-controls="search-panel"
            autoComplete="off"
          />
          <kbd aria-hidden="true">/</kbd>
        </div>

        {open === 'search' && (
          <div className="search-panel" id="search-panel" role="listbox" aria-label="Search results">
            {flat.length === 0 && <div className="pop-empty">Nothing matches “{query.trim()}”.</div>}
            {results.orders.length > 0 && <div className="search-panel-title">Orders</div>}
            {results.orders.map((o) => {
              resultIndex += 1;
              const meta = ORDER_STATUS_META[o.status];
              return (
                <button key={o.id} type="button" role="option" aria-selected="false" className={`search-option ${resultIndex === 0 ? 'is-first' : ''}`} onClick={() => pickResult({ type: 'order', id: o.id, tag: o.tag })}>
                  <span className={`search-option-icon tone-${meta.tone}`}><ShoppingBag size={16} /></span>
                  <span className="search-option-label">{orderCode(o)} · {o.customer?.name}<small>{o.tag ? `Tag ${o.tag.toUpperCase()} · ${formatDate(o.createdAt)}` : formatCurrency(o.total)}</small></span>
                  <span className="search-option-section">{meta.short}</span>
                </button>
              );
            })}
            {results.customers.length > 0 && <div className="search-panel-title">Customers</div>}
            {results.customers.map((c) => {
              resultIndex += 1;
              return (
                <button key={c.id} type="button" role="option" aria-selected="false" className={`search-option ${resultIndex === 0 ? 'is-first' : ''}`} onClick={() => pickResult({ type: 'customer', id: c.id })}>
                  <span className="search-option-icon"><User size={16} /></span>
                  <span className="search-option-label">{c.name}<small>{c.phone}</small></span>
                  <span className="search-option-section">{c.area}</span>
                </button>
              );
            })}
            {results.pages.length > 0 && <div className="search-panel-title">{query.trim() ? 'Pages' : 'Jump to'}</div>}
            {results.pages.map((page) => {
              resultIndex += 1;
              const Icon = page.icon;
              return (
                <button key={page.path} type="button" role="option" aria-selected="false" className={`search-option ${resultIndex === 0 ? 'is-first' : ''}`} onClick={() => pickResult({ type: 'page', path: page.path })}>
                  <span className="search-option-icon"><Icon size={16} /></span>
                  <span className="search-option-label">{page.label}</span>
                  <span className="search-option-section">{page.section}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="topbar-actions">
        {can('pos') && (
          <button type="button" className="btn btn-primary btn-sm hide-sm" onClick={() => go('/pos')}>
            <Plus size={16} /> New order
          </button>
        )}

        {quickActions.length > 0 && <button type="button" className={`icon-btn hide-sm ${open === 'quick' ? 'is-active' : ''}`} aria-label="Quick actions" title="Quick actions" aria-haspopup="true" aria-expanded={open === 'quick'} onClick={() => toggleMenu('quick')}>
          <Zap size={19} />
        </button>}

        <button type="button" className={`icon-btn ${pathname === '/notifications' ? 'is-active' : ''}`} aria-label={`Notifications${unreadNotifications ? `, ${unreadNotifications} unread` : ''}`} title="Notifications" onClick={() => go('/notifications')}>
          <Bell size={19} />
          {unreadNotifications > 0 && <span className="icon-badge">{formatCount(unreadNotifications)}</span>}
        </button>

        <button type="button" className="icon-btn hide-xs" aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'} title={theme === 'light' ? 'Dark theme' : 'Light theme'} aria-pressed={theme === 'dark'} onClick={toggleTheme}>
          {theme === 'light' ? <Moon size={19} /> : <Sun size={19} />}
        </button>

        <button type="button" className="icon-btn hide-sm" aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'} onClick={toggleFullscreen}>
          {isFullscreen ? <Minimize size={19} /> : <Maximize size={19} />}
        </button>

        <button type="button" className={`avatar-btn ${open === 'profile' ? 'is-active' : ''}`} aria-label="Account menu" title={user?.name} aria-haspopup="menu" aria-expanded={open === 'profile'} onClick={() => toggleMenu('profile')}>
          <span className="avatar avatar-md">{initials}</span>
        </button>

        {open === 'quick' && (
          <div className="popover" role="menu" aria-label="Quick actions">
            <div className="popover-head"><span className="popover-title">Quick actions</span></div>
            {quickActions.map(({ key, label, icon: Icon, run }) => (
              <button key={key} type="button" role="menuitem" className="menu-item" onClick={run}>
                <Icon size={17} /> {label}
              </button>
            ))}
          </div>
        )}

        {open === 'profile' && (
          <div className="popover" role="menu" aria-label="Account">
            <div className="profile-card">
              <span className="avatar avatar-md">{initials}</span>
              <div className="pop-body">
                <div className="profile-name">{user?.name}</div>
                <div className="profile-mail">{user?.roleLabel} · {user?.phone}</div>
              </div>
            </div>
            <div className="menu-divider" />
            {!authDisabled && (
              <button type="button" role="menuitem" className="menu-item" onClick={() => go('/account')}><User size={17} /> My account</button>
            )}
            {can('settings') && (
              <button type="button" role="menuitem" className="menu-item" onClick={() => go('/settings')}><Settings size={17} /> Settings</button>
            )}
            <button type="button" role="menuitem" className="menu-item danger" onClick={() => { close(); logout(); }}><LogOut size={17} /> Sign out / switch user</button>
          </div>
        )}
      </div>
    </header>
  );
}
