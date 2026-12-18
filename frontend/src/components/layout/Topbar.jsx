import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search, Zap, Bell, MessageCircle, Moon, Sun, Maximize, Minimize, Menu, LogOut, Settings,
  Plus, CalendarPlus, UserPlus, IndianRupee, Receipt, CheckCheck, ChevronRight, Inbox, ShoppingBag, User, Trash2,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useTheme } from '../../hooks/useTheme';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { getInitials, relativeTime, digitsOnly, formatCurrency } from '../../utils/format';
import { navItems } from '../../utils/navConfig';
import { ORDER_STATUS_META } from '../../utils/constants';

const formatCount = (n) => (n > 99 ? '99+' : n);

export default function Topbar({ onMenu }) {
  const { user, logout, can } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { db, markNotification, markAllNotifications, clearNotifications } = useStore();
  const ui = useUI();
  const navigate = useNavigate();

  const [open, setOpen] = useState(null); // 'search' | 'quick' | 'notifications' | 'messages' | 'profile'
  const [query, setQuery] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const headerRef = useRef(null);
  const inputRef = useRef(null);

  const notifications = db.notifications;
  const unreadNotifications = notifications.filter((n) => !n.read).length;
  const inbox = useMemo(() => {
    const latest = new Map();
    db.messages.filter((m) => m.direction === 'in').forEach((m) => {
      const cur = latest.get(m.customerId);
      if (!cur || m.at > cur.at) latest.set(m.customerId, m);
    });
    return [...latest.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6);
  }, [db.messages]);
  const unreadMessages = db.messages.filter((m) => m.direction === 'in' && !m.read).length;

  const pages = useMemo(() => navItems.filter((p) => can(p.key)), [can]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return { pages, orders: [], customers: [] };
    const digits = digitsOnly(q);
    const customerById = Object.fromEntries(db.customers.map((c) => [c.id, c]));
    const customers = db.customers
      .filter((c) => c.name.toLowerCase().includes(q) || (digits.length >= 3 && c.phone.includes(digits)))
      .slice(0, 5);
    const orders = db.orders
      .filter((o) => {
        const c = customerById[o.customerId];
        return o.number.toLowerCase().includes(q) || (digits.length >= 3 && o.number.includes(digits)) || c?.name.toLowerCase().includes(q) || (digits.length >= 3 && c?.phone.includes(digits));
      })
      .slice(0, 6)
      .map((o) => ({ ...o, customer: customerById[o.customerId] }));
    return {
      pages: pages.filter((p) => p.label.toLowerCase().includes(q) || p.section.toLowerCase().includes(q)),
      orders: can('orders') ? orders : [],
      customers: can('customers') ? customers : [],
    };
  }, [query, pages, db.customers, db.orders, can]);

  const flat = [
    ...results.orders.map((o) => ({ type: 'order', id: o.id })),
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
    if (r.type === 'order') ui.openOrder(r.id);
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
    { key: 'delivery', label: 'Book a pickup', icon: CalendarPlus, run: () => go('/delivery?book=1') },
    { key: 'customers', label: 'Add customer', icon: UserPlus, run: () => { close(); ui.openCustomerForm(); } },
    { key: 'payments', label: 'Collect payment', icon: IndianRupee, run: () => { close(); ui.openPayment({}); } },
    { key: 'expenses', label: 'Record expense', icon: Receipt, run: () => go('/expenses?new=1') },
  ].filter((a) => can(a.key));

  const customerName = (id) => db.customers.find((c) => c.id === id)?.name ?? 'Customer';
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
            placeholder="Search orders, customers, phone, pages…"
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
                <button key={o.id} type="button" role="option" aria-selected="false" className={`search-option ${resultIndex === 0 ? 'is-first' : ''}`} onClick={() => pickResult({ type: 'order', id: o.id })}>
                  <span className={`search-option-icon tone-${meta.tone}`}><ShoppingBag size={16} /></span>
                  <span className="search-option-label">{o.number} · {o.customer?.name}<small>{formatCurrency(o.total)}</small></span>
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

        <button type="button" className={`icon-btn hide-sm ${open === 'quick' ? 'is-active' : ''}`} aria-label="Quick actions" title="Quick actions" aria-haspopup="true" aria-expanded={open === 'quick'} onClick={() => toggleMenu('quick')}>
          <Zap size={19} />
        </button>

        <button type="button" className={`icon-btn ${open === 'notifications' ? 'is-active' : ''}`} aria-label={`Notifications${unreadNotifications ? `, ${unreadNotifications} unread` : ''}`} title="Notifications" aria-haspopup="true" aria-expanded={open === 'notifications'} onClick={() => toggleMenu('notifications')}>
          <Bell size={19} />
          {unreadNotifications > 0 && <span className="icon-badge">{formatCount(unreadNotifications)}</span>}
        </button>

        {can('messages') && (
          <button type="button" className={`icon-btn ${open === 'messages' ? 'is-active' : ''}`} aria-label={`Messages${unreadMessages ? `, ${unreadMessages} unread` : ''}`} title="Messages" aria-haspopup="true" aria-expanded={open === 'messages'} onClick={() => toggleMenu('messages')}>
            <MessageCircle size={19} />
            {unreadMessages > 0 && <span className="icon-badge">{formatCount(unreadMessages)}</span>}
          </button>
        )}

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

        {open === 'notifications' && (
          <div className="popover" role="dialog" aria-label="Notifications">
            <div className="popover-head">
              <span className="popover-title">Notifications</span>
              <span className="popover-actions">
                {unreadNotifications > 0 && (
                  <button type="button" className="popover-link" onClick={markAllNotifications}><CheckCheck size={14} /> Mark all read</button>
                )}
                {notifications.length > 0 && (
                  <button type="button" className="popover-link" onClick={clearNotifications} aria-label="Clear all notifications" title="Clear all"><Trash2 size={14} /></button>
                )}
              </span>
            </div>
            <div className="popover-scroll">
              {notifications.length === 0 ? (
                <div className="pop-empty">Nothing new right now.</div>
              ) : (
                notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    className={`pop-item ${!n.read ? 'is-unread' : ''}`}
                    onClick={() => { markNotification(n.id); if (n.link) go(n.link); }}
                  >
                    <span className={`pop-icon tone-${n.tone}`}><Bell size={15} /></span>
                    <span className="pop-body">
                      <span className="pop-title">{n.title}</span>
                      <span className="pop-text">{n.body}</span>
                      <span className="pop-time">{relativeTime(n.at)}</span>
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {open === 'messages' && (
          <div className="popover" role="dialog" aria-label="Messages">
            <div className="popover-head">
              <span className="popover-title">Messages</span>
              <button type="button" className="popover-link" onClick={() => go('/messages')}>Open inbox <ChevronRight size={14} /></button>
            </div>
            {inbox.length === 0 ? (
              <div className="pop-empty"><Inbox size={20} /><div>No messages yet.</div></div>
            ) : (
              inbox.map((m) => (
                <button key={m.id} type="button" className={`pop-item ${!m.read ? 'is-unread' : ''}`} onClick={() => go(`/messages?c=${m.customerId}`)}>
                  <span className="pop-icon tone-teal">{getInitials(customerName(m.customerId))}</span>
                  <span className="pop-body">
                    <span className="pop-title">{customerName(m.customerId)}</span>
                    <span className="pop-text">{m.text}</span>
                    <span className="pop-time">{relativeTime(m.at)}</span>
                  </span>
                </button>
              ))
            )}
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
            <button type="button" role="menuitem" className="menu-item" onClick={() => go('/account')}><User size={17} /> My account</button>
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
