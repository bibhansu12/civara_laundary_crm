import { Link } from 'react-router-dom';
import { Coins, Wallet } from 'lucide-react';
import StatCard from '../common/StatCard';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../hooks/useAuth';
import { RIDER_WORK } from '../../utils/constants';
import { formatCurrency } from '../../utils/format';
import { rangeLabel } from '../../utils/dateRange';
import { isOnSalary, payLines } from '../../utils/riderPay';

/** One sentence on how the chosen rider is paid: the monthly salary, or the rate of each work. For the shop only. */
export function RiderPayText({ rider }) {
  const { db } = useStore();
  const { user, can } = useAuth();
  if (!rider || user.role === 'rider' || !can('staff')) return null;
  const rates = Object.entries(RIDER_WORK).map(([work, { label }]) => {
    return `${label} Rs ${rider.riderRates?.[work] ?? db.settings.riderPay[work].rate}`;
  });
  return (
    <p className="field-hint rider-pay-text">
      <strong>{rider.name} · {isOnSalary(rider) ? 'Monthly salary' : 'Paid per kg'}:</strong>{' '}
      {isOnSalary(rider) ? `${formatCurrency(rider.salary)} a month, nothing extra per kg.` : rates.join(' · ')}{' '}
      {can('services') && <Link to="/services?tab=riders">Change</Link>}
    </p>
  );
}

/**
 * Figure cards for the riders' money. One rider: the salary, or what the work earned and what is still to pay
 * (both when the rider changed from one to the other). All riders: what they earned per kg together.
 */
export default function RiderPayCards({ rider = null, range, to = null, onClick = null }) {
  const { db } = useStore();
  const lines = (rider ? [rider] : db.staff.filter((s) => s.role === 'rider')).flatMap((r) => payLines(db, r, range));
  const work = lines.filter((x) => x.kind === 'work');
  const salary = rider && lines.find((x) => x.kind === 'salary');
  const due = work.reduce((a, x) => a + x.due, 0);
  return (
    <>
      {salary && <StatCard icon={Wallet} tone="blue" to={to} onClick={onClick} label="Monthly salary" value={formatCurrency(salary.earned)} sub={`This month: ${formatCurrency(salary.earned - salary.due)} paid · ${formatCurrency(salary.due)} still to pay`} />}
      {work.length > 0 && <StatCard icon={Coins} tone="amber" to={to} onClick={onClick} label={`${rider ? 'Rider' : 'Riders'} money · ${rangeLabel(range)}`} value={formatCurrency(work.reduce((a, x) => a + x.earned, 0))} sub={due < 0 ? `${formatCurrency(-due)} paid ahead` : `${formatCurrency(due)} still to pay (all dates)`} />}
    </>
  );
}
