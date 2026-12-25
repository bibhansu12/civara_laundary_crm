import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { MapPin, PackageCheck, Truck } from 'lucide-react';
import DateRangeFilter, { initialRange } from '../components/common/DateRangeFilter';
import StatCard from '../components/common/StatCard';
import { PageHeader } from '../components/common/ui';
import RiderPayCards, { RiderPayText } from '../components/riders/RiderPayInfo';
import RiderEarnings from '../components/riders/RiderEarnings';
import RiderJobs, { inWork, kgSummary } from '../components/riders/RiderJobs';
import { useStore } from '../context/StoreContext';
import { useAuth } from '../hooks/useAuth';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { dateKey } from '../utils/format';
import { inRange, rangeFromParams, rangeLabel, rangeQuery } from '../utils/dateRange';
import { isOnSalary } from '../utils/riderPay';

const CARDS = [
  { work: 'delivery', name: 'Delivered', icon: Truck, tone: 'teal' },
  { work: 'pickup', name: 'Picked up', icon: MapPin, tone: 'blue' },
  { work: 'trips', name: 'Warehouse & washing', icon: PackageCheck, tone: 'purple' },
];

/** Opened by the "Total kg" card of the Riders page: kg and money by kind of work, what is still to pay, then the jobs. The rider and dates are in the link. */
export default function RiderKgPage() {
  const { db } = useStore();
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [work, setWork] = useState('all');
  const [toPay, setToPay] = useState(false); // the money card goes to the pay table, the kg cards to the jobs
  useAutoRefresh(true, 30);

  if (!can('staff')) return <Navigate to="/rider" replace />;

  const range = rangeFromParams(params) ?? initialRange();
  const riders = db.staff.filter((s) => s.role === 'rider');
  const asked = params.get('rider');
  const riderId = riders.some((r) => r.id === asked) ? asked : 'all';
  const show = (rider, dates) => setParams(`rider=${rider}&${rangeQuery(dates)}`, { replace: true });

  const ids = new Set(riderId === 'all' ? riders.map((r) => r.id) : [riderId]);
  const jobs = db.riderEarnings.filter((e) => ids.has(e.riderId) && inRange(dateKey(e.at), range));
  const label = rangeLabel(range);
  const rider = riders.find((r) => r.id === riderId);
  const onSalary = !!rider && isOnSalary(rider);
  const { value, sub } = kgSummary(jobs, onSalary);

  return (
    <>
      <PageHeader title={`Total kg · ${value}`} subtitle={`${label} · ${sub}`} actions={<DateRangeFilter value={range} onChange={(r) => show(riderId, r)} />} />
      <div className="rider-select">
        <label htmlFor="kg-rider">Rider</label>
        <select id="kg-rider" className="input" value={riderId} onChange={(e) => show(e.target.value, range)}>
          <option value="all">All riders</option>
          {riders.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </div>
      <RiderPayText rider={rider} />
      <div className="grid-4">
        {CARDS.map((c) => <StatCard key={c.work} icon={c.icon} tone={c.tone} label={`${c.name} · ${label}`} {...kgSummary(jobs.filter((e) => inWork(e, c.work)), onSalary)} onClick={() => { setToPay(false); setWork(c.work); }} />)}
        <RiderPayCards rider={rider} range={range} onClick={() => setToPay(true)} />
      </div>
      <div id={toPay ? 'card-list' : undefined} />
      <RiderEarnings riderId={rider?.id ?? null} range={range} />
      <div id={toPay ? undefined : 'card-list'} />
      <RiderJobs jobs={jobs} label={label} work={work} onWork={setWork} />
    </>
  );
}
