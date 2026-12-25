import { Search, X } from 'lucide-react';
import BackButton from './BackButton';

/** `back`: true goes to the previous page, a path goes there, false hides the arrow. */
export function PageHeader({ title, subtitle, actions, children, back = true }) {
  return (
    <div className="page-heading row-between">
      <div>
        <h1 className="page-title">
          {back && <BackButton to={back === true ? undefined : back} />}
          {title}
        </h1>
        {subtitle && <p>{subtitle}</p>}
        {children}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, text, action, compact = false }) {
  return (
    <div className={`empty-box ${compact ? 'compact' : ''}`}>
      {Icon && <Icon size={24} className="empty-box-icon" />}
      {title && <strong>{title}</strong>}
      {text && <span>{text}</span>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Search…', className = '', autoFocus }) {
  return (
    <div className={`search-input ${className}`}>
      <Search size={16} className="muted-icon" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        autoFocus={autoFocus}
      />
      {value && (
        <button type="button" className="search-clear" onClick={() => onChange('')} aria-label="Clear search">
          <X size={14} />
        </button>
      )}
    </div>
  );
}

/** tabs: [{ key, label, count }] — chip style filter row */
export function ChipTabs({ tabs, value, onChange, label = 'Filter' }) {
  return (
    <div className="filter-tabs" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={value === t.key}
          className={`chip ${value === t.key ? 'active' : ''}`}
          onClick={() => onChange(t.key)}
        >
          {t.label}
          {t.count !== undefined && <span className="chip-count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Segmented({ options, value, onChange, label = 'Choose', small = false }) {
  return (
    <div className={`segmented ${small ? 'segmented-sm' : ''}`} role="tablist" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          role="tab"
          aria-selected={value === o.key}
          className={value === o.key ? 'active' : ''}
          onClick={() => onChange(o.key)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, hint, error, children, className = '', htmlFor }) {
  return (
    <div className={`field ${className}`}>
      {label && <label htmlFor={htmlFor}>{label}</label>}
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}

export function Toggle({ checked, onChange, label, description, disabled }) {
  return (
    <label className={`toggle-row ${disabled ? 'is-disabled' : ''}`}>
      <span className="toggle-text">
        {label && <span className="toggle-label">{label}</span>}
        {description && <span className="toggle-desc">{description}</span>}
      </span>
      <span className="switch">
        <input type="checkbox" checked={Boolean(checked)} onChange={(e) => onChange(e.target.checked)} disabled={disabled} />
        <span className="switch-track" aria-hidden="true" />
      </span>
    </label>
  );
}

export function MiniStat({ label, value, sub, tone }) {
  return (
    <div className={`mini-stat ${tone ? `tone-${tone}` : ''}`}>
      <div className="mini-stat-label">{label}</div>
      <div className="mini-stat-value">{value}</div>
      {sub && <div className="mini-stat-sub">{sub}</div>}
    </div>
  );
}

export function Avatar({ name, size = 'md', tone }) {
  const initials = String(name ?? '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
  return <span className={`avatar avatar-${size} ${tone ? `avatar-tone tone-${tone}` : ''}`}>{initials}</span>;
}
