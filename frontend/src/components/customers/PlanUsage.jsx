/** Two small meters: kilos and pickups used out of the plan's monthly limits. */
export default function PlanUsage({ sub, usage }) {
  const rows = [
    { label: 'Wash', used: usage.kgUsed, limit: sub.kgLimit, unit: ' kg' },
    { label: 'Pickups', used: usage.pickupsUsed, limit: sub.pickupLimit, unit: '' },
  ];
  return (
    <div className="plan-usage">
      {rows.map((r) => {
        const pct = r.limit > 0 ? Math.min(100, (r.used / r.limit) * 100) : 100;
        return (
          <div key={r.label}>
            <div className="plan-usage-row"><span>{r.label}</span><span>{r.used} of {r.limit}{r.unit}</span></div>
            <div className="plan-track"><div className={pct >= 100 ? 'is-full' : ''} style={{ width: `${pct}%` }} /></div>
          </div>
        );
      })}
    </div>
  );
}
