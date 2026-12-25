import { useState } from 'react';
import { Bike, Pencil } from 'lucide-react';
import Card from '../common/Card';
import FormModal from '../common/FormModal';
import { EmptyState } from '../common/ui';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { RIDER_WORK } from '../../utils/constants';
import { formatCurrency, todayKey } from '../../utils/format';

/** Services & prices > Rider pay: the shop's rates, and for each rider a monthly salary or pay by work. */
export default function RiderPaySettings() {
  const { db, saveRiderPay } = useStore();
  const ui = useUI();
  const [editing, setEditing] = useState(null);
  const [from, setFrom] = useState(todayKey());
  const rates = db.settings.riderPay;
  const riders = db.staff.filter((s) => s.role === 'rider' && s.active);

  const save = async (path, body, message) => {
    try {
      await saveRiderPay(path, body);
      ui.toast(message);
    } catch (err) {
      ui.toast(err.message, 'error');
    }
  };
  const setRate = (work, patch) => save('rates', { [work]: { ...rates[work], ...patch } }, `${RIDER_WORK[work].label} rate saved`);

  const count = async (e) => {
    e.preventDefault();
    try {
      const { jobs, amount } = await saveRiderPay('recount', { from });
      ui.toast(`${jobs} ${jobs === 1 ? 'job' : 'jobs'} counted · ${formatCurrency(amount)}`);
    } catch (err) {
      ui.toast(err.message, 'error');
    }
  };

  const saveRider = (v) => {
    if (v.mode === 'salary' && !(v.salary > 0)) return 'Enter the monthly salary.';
    const own = Object.fromEntries(Object.keys(RIDER_WORK).map((work) => [work, v[work] === '' ? null : v[work]]));
    // The own rates are kept while the rider is on a salary, for when they go back to pay by work.
    save(`riders/${editing.id}`, { salary: v.mode === 'salary' ? v.salary : 0, rates: own }, `Pay of ${editing.name} saved`);
    return null;
  };

  return (
    <>
      <Card className="panel">
        <div className="panel-head"><h2 className="panel-title">Rate for each work</h2></div>
        <p className="field-hint">What the shop pays a rider who has no monthly salary, for each kg. 0 means nothing. Changes save instantly and count for work finished from now on.</p>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Work</th><th className="num">Rs per kg</th></tr></thead>
            <tbody>
              {Object.entries(RIDER_WORK).map(([work, { label }]) => (
                <tr key={work}>
                  <td className="strong">{label}</td>
                  <td className="num">
                    <input
                      key={rates[work].rate}
                      className="input input-sm price-input"
                      type="number"
                      min="0"
                      step="0.5"
                      defaultValue={rates[work].rate}
                      aria-label={`${label} rate`}
                      onBlur={(e) => {
                        const rate = Number(e.target.value || 0);
                        if (rate !== rates[work].rate) setRate(work, { rate });
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <form className="recount-row" onSubmit={count}>
          <label htmlFor="recount-from">Count work already done with these rates, from</label>
          <input id="recount-from" className="input input-sm auto" type="date" max={todayKey()} required value={from} onChange={(e) => setFrom(e.target.value)} />
          <button type="submit" className="btn btn-sm">Count again</button>
        </form>
        <p className="field-hint">Use it after you change a rate. Jobs you corrected by hand stay as they are.</p>
      </Card>

      <Card className="panel">
        <div className="panel-head"><h2 className="panel-title">Riders</h2></div>
        <p className="field-hint">A rider gets a monthly salary or is paid by work, never both.</p>
        {riders.length === 0 ? <EmptyState icon={Bike} title="No riders yet" text="Add a staff member with the rider role." /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Rider</th><th>Paid by</th><th>Rates</th><th /></tr></thead>
              <tbody>
                {riders.map((r) => {
                  const own = Object.entries(r.riderRates ?? {}).filter(([work]) => RIDER_WORK[work]);
                  return (
                    <tr key={r.id}>
                      <td className="strong">{r.name}</td>
                      <td>{r.salary > 0 ? `Monthly salary · ${formatCurrency(r.salary)}` : 'By work'}</td>
                      <td style={{ whiteSpace: 'normal' }}>{r.salary > 0 ? '—' : own.length === 0 ? 'Shop rates' : `Own: ${own.map(([work, rate]) => `${RIDER_WORK[work].label} Rs ${rate}`).join(', ')}`}</td>
                      <td className="row-actions"><button type="button" className="btn btn-sm" onClick={() => setEditing(r)}><Pencil size={14} /> Change</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {editing && (
        <FormModal
          title={`Pay of ${editing.name}`}
          fields={[
            { key: 'mode', label: 'Paid by', type: 'select', options: [{ value: 'work', label: 'By work (per kg)' }, { value: 'salary', label: 'Monthly salary' }] },
            { key: 'salary', label: 'Monthly salary (Rs)', type: 'number', min: 0, hint: 'Only used with "Monthly salary"' },
            ...Object.entries(RIDER_WORK).map(([work, { label }]) => ({ key: work, label: `${label} (Rs per kg)`, type: 'number', min: 0, step: 0.5, placeholder: `Shop rate ${rates[work].rate}` })),
          ]}
          subtitle="Leave a rate empty to use the shop rate."
          initial={{ mode: editing.salary > 0 ? 'salary' : 'work', salary: editing.salary || '', ...editing.riderRates }}
          onSubmit={saveRider}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
