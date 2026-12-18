import { Info } from 'lucide-react';
import Card from './Card';

export default function StatCard({
  icon: Icon,
  tone = 'blue',
  label,
  value,
  sub,
  hint,
  pulse = false,
}) {
  return (
    <Card className="stat-card">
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

      {hint && (
        <div className="info-wrap">
          <button type="button" className="info-btn" aria-label={`About ${label}`}>
            <Info size={17} />
          </button>
          <span className="info-tip" role="tooltip">{hint}</span>
        </div>
      )}
    </Card>
  );
}
