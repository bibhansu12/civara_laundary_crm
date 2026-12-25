import { useState } from 'react';
import { Banknote, Coins } from 'lucide-react';
import Card from '../common/Card';
import FormModal from '../common/FormModal';
import { EmptyState } from '../common/ui';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../hooks/useAuth';
import { formatCurrency, formatNumber, todayKey } from '../../utils/format';
import { rangeLabel } from '../../utils/dateRange';
import { payLines } from '../../utils/riderPay';

const kgText = (kg) => (kg ? `${formatNumber(kg, 2)} kg` : '—');

/** Money riders earned: one line per rider with what is still to pay, and the Pay button. riderId: one rider, or null for all. */
export default function RiderEarnings({ riderId = null, range }) {
  const { db, add } = useStore();
  const ui = useUI();
  const { user, can } = useAuth();
  const isRider = user.role === 'rider';
  const [paying, setPaying] = useState(null); // { rider, kind, due }

  const label = rangeLabel(range);
  const month = todayKey().slice(0, 7);
  const riders = db.staff.filter((s) => s.role === 'rider' && (!riderId || s.id === riderId));
  const lines = riders.flatMap((rider) => payLines(db, rider, range));
  const pay = (v) => {
    if (!(v.amount > 0)) return 'Enter the amount.';
    const { rider, kind } = paying;
    add('expenses', {
      date: v.date, category: 'Salary', amount: v.amount, method: v.method, paidTo: rider.name, staffId: rider.id, note: v.note || (kind === 'work' ? 'Rider work' : `Salary ${month}`),
      ...(kind === 'work' ? { payFor: 'rider_work' } : {}),
    }, 'exp');
    ui.toast(`${formatCurrency(v.amount)} paid to ${rider.name}`);
    return null;
  };

  return (
    <>
      <Card className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Money earned · {label}</h2>
        </div>
        {lines.length === 0 ? <EmptyState icon={Coins} title="No riders yet" text="Add a staff member with the rider role." /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Rider</th><th>Paid by</th><th className="num">Kg carried</th><th className="num">Earned</th><th className="num">Paid</th><th className="num">Still to pay now</th>{can('expenses') && !isRider && <th />}</tr></thead>
              <tbody>
                {lines.map((x) => (
                  <tr key={`${x.rider.id}-${x.kind}`}>
                    <td className="strong">{x.rider.name}</td>
                    <td>{x.kind === 'work' ? 'Work' : 'Monthly salary'}</td>
                    <td className="num">{kgText(x.kg)}</td>
                    <td className="num strong">{formatCurrency(x.earned)}{x.kind === 'salary' && <span className="muted-text"> a month</span>}</td>
                    <td className="num text-green">{formatCurrency(x.paid)}</td>
                    <td className={`num strong ${x.due > 0 ? 'text-red' : ''}`}>{x.due < 0 ? `${formatCurrency(-x.due)} paid ahead` : formatCurrency(x.due)}</td>
                    {can('expenses') && !isRider && <td className="row-actions"><button type="button" className="btn btn-sm btn-soft" onClick={() => setPaying(x)}><Banknote size={14} /> Pay</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="field-hint">Earned and Paid follow the dates. "Still to pay now" is everything not paid yet; for a salary, what is left of this month.</p>
      </Card>

      {paying && (
        <FormModal
          title={`Pay ${paying.rider.name}`}
          subtitle={`${paying.kind === 'work' ? 'Work' : 'Monthly salary'} · ${formatCurrency(Math.max(0, paying.due))} to pay. It is saved as a Salary expense.`}
          size="sm"
          submitLabel="Paid"
          fields={[
            { key: 'amount', label: 'Amount (Rs) *', type: 'number', min: 1, required: true },
            { key: 'date', label: 'Date *', type: 'date', required: true },
            { key: 'method', label: 'Paid by', type: 'select', options: [{ value: 'cash', label: 'Cash' }, { value: 'bank', label: 'Bank transfer' }] },
            { key: 'note', label: 'Note', placeholder: 'Optional' },
          ]}
          initial={{ amount: paying.due > 0 ? paying.due : '', date: todayKey(), method: 'cash' }}
          onSubmit={pay}
          onClose={() => setPaying(null)}
        />
      )}
    </>
  );
}
