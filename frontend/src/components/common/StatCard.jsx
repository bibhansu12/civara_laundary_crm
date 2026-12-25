import { Info } from 'lucide-react';
import { Link } from 'react-router-dom';
import Card from './Card';

const PREVIEW_ROWS = 5;

/**
 * to: page the whole card opens. onClick: for a card whose list is on the same page (the element with
 * id "card-list"), which is then scrolled into view. Without either the card is not clickable.
 * preview: { title, empty, rows: [{ id, text, value }] } listed when the info icon is hovered;
 * without it the icon shows `hint` as text.
 */
export default function StatCard({
  icon: Icon,
  tone = 'blue',
  label,
  value,
  sub,
  hint,
  to = null,
  onClick = null,
  preview = null,
  pulse = false,
}) {
  const more = preview ? preview.rows.length - PREVIEW_ROWS : 0;
  const foot = [more > 0 && `+${more} more`, to && (more > 0 ? 'click for all' : 'Click to open')].filter(Boolean).join(' · ');
  const content = preview && (
    <>
      <span className="stat-preview-head"><Icon size={17} /> {preview.title}</span>
      {preview.rows.length === 0 && (
        <span className="stat-preview-empty"><strong>{preview.empty}</strong>{hint}</span>
      )}
      {preview.rows.slice(0, PREVIEW_ROWS).map((r) => (
        <span key={r.id} className="stat-preview-row">
          <span className="stat-preview-text">{r.text}</span>
          <span className="stat-preview-value">{r.value}</span>
        </span>
      ))}
      {foot && <span className="stat-preview-foot">{foot}</span>}
    </>
  );

  const showList = () => {
    onClick();
    window.setTimeout(() => document.getElementById('card-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  return (
    <Card className={`stat-card tone-${tone} ${to || onClick ? 'is-link' : ''}`}>
      {onClick && <button type="button" className="stat-link" aria-label={`Show ${label}`} onClick={showList} />}
      {to && <Link to={to} className="stat-link" aria-label={`Open ${label}`} />}
      <div className="stat-icon-wrap">
        <span className={`stat-icon tone-${tone}`}>
          <Icon size={22} />
        </span>
        {pulse && <span className="stat-pulse" aria-hidden="true" />}
      </div>

      <div className="stat-body">
        <div className="stat-label">{label}</div>
        <div className="stat-value">{value}</div>
        {sub && <div className="stat-sub">{sub}</div>}
      </div>

      {(hint || preview) && (
        <div className={`info-wrap ${preview ? 'has-preview' : ''}`}>
          <button type="button" className="info-btn" aria-label={`About ${label}${hint ? `: ${hint}` : ''}`}>
            <Info size={17} />
          </button>
          {!preview && <span className="info-tip" role="tooltip">{hint}</span>}
          {preview && (to
            ? <Link to={to} className="stat-preview" tabIndex={-1}>{content}</Link>
            : <div className="stat-preview">{content}</div>)}
        </div>
      )}
    </Card>
  );
}
