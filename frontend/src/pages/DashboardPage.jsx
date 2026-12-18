import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ShoppingBag, IndianRupee, AlertTriangle, ShieldCheck, Plus, CalendarPlus, UserPlus, Receipt,
  Truck, MapPin, Boxes, ArrowRight, Zap, Users, Wallet,
} from 'lucide-react';
import StatCard from '../components/common/StatCard';
import Card from '../components/common/Card';
import StatusBadge from '../components/common/StatusBadge';
import { BarChart } from '../components/common/Charts';
import { EmptyState, Segmented } from '../components/common/ui';
import { useAuth } from '../hooks/useAuth';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { ORDER_STATUS_META } from '../utils/constants';
import { addDays, dateKey, formatCurrency, formatShortDate, todayKey } from '../utils/format';
import { balanceDue } from '../utils/pricing';

const greetingFor = (hour) => (hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening');

export default function DashboardPage() {
  const { user, can } = useAuth();
  const { db } = useStore();
  const ui = useUI();
  const navigate = useNavigate();
  const [chartRange, setChartRange] = useState('7');
  const today = todayKey();
  const now = new Date();
  const customer = (id) => db.customers.find((c) => c.id === id);
  const showMoney = can('payments') || can('reports');

  const s = useMemo(() => {
    const live = db.orders.filter((o) => o.status !== 'cancelled');
    const todays = live.filter((o) => dateKey(o.createdAt) === today && o.status !== 'scheduled');
    const collected = db.payments.filter((p) => dateKey(p.at) === today && p.kind !== 'refund');
    const collectedTotal = collected.reduce((a, p) => a + p.amount, 0);
    const byMethod = collected.reduce((acc, p) => ({ ...acc, [p.method]: (acc[p.method] ?? 0) + p.amount }), {});
    const inProcess = live.filter((o) => ['received', 'washing', 'wash_completed', 'ironing'].includes(o.status));
    const ready = live.filter((o) => o.status === 'ready');
    // Unpaid = open orders still carrying a balance (completed orders are closed and excluded).
    const unpaid = live
      .filter((o) => o.status !== 'completed' && balanceDue(o) > 0)
      .sort((a, b) => `${a.dueAt}`.localeCompare(`${b.dueAt}`));
    const dues = unpaid.reduce((a, o) => a + balanceDue(o), 0);
    const pickups = live.filter((o) => o.status === 'scheduled' && o.pickup?.date <= today);
    const deliveries = live.filter((o) => o.delivery && ['ready', 'out_for_delivery'].includes(o.status) && o.delivery.date <= today);
    return { todays, collectedTotal, byMethod, inProcess, ready, unpaid, dues, pickups, deliveries, billedToday: todays.reduce((a, o) => a + o.total, 0) };
  }, [db.orders, db.payments, today]);

  const chart = useMemo(() => {
    const days = Number(chartRange);
    return Array.from({ length: days }, (_, i) => {
      const d = addDays(now, i - days + 1);
      const key = dateKey(d);
      const value = db.payments.filter((p) => dateKey(p.at) === key).reduce((a, p) => a + p.amount, 0);
      return { label: days > 7 ? String(d.getDate()) : d.toLocaleDateString('en-IN', { weekday: 'short' }), value, sub: formatShortDate(d) };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.payments, chartRange, today]);

  const pipeline = ['scheduled', 'received', 'washing', 'wash_completed', 'ironing', 'ready', 'out_for_delivery'].map((key) => ({
    key,
    ...ORDER_STATUS_META[key],
    count: db.orders.filter((o) => o.status === key).length,
  }));
  const pipelineTotal = pipeline.reduce((a, p) => a + p.count, 0);

  const lowStock = db.inventory.filter((i) => i.qty <= i.reorderLevel);
  const visibleUnpaid = showMoney ? s.unpaid : [];
  const visibleLowStock = can('inventory') ? lowStock : [];
  const attentionCount = visibleUnpaid.length + visibleLowStock.length;
  const staffActive = db.staff.filter((x) => x.active && x.role !== 'owner');
  const presentToday = db.attendance.filter((a) => a.date === today && (a.status === 'present' || a.status === 'half')).length;
  const myTasks = db.tasks.filter((t) => !t.done && (t.assigneeId === user?.id || ['owner', 'manager'].includes(user?.role))).slice(0, 4);

  const quick = [
    { key: 'pos', label: 'New order', icon: Plus, run: () => navigate('/pos'), primary: true },
    { key: 'delivery', label: 'Book pickup', icon: CalendarPlus, run: () => navigate('/delivery?book=1') },
    { key: 'customers', label: 'Add customer', icon: UserPlus, run: () => ui.openCustomerForm() },
    { key: 'payments', label: 'Collect payment', icon: IndianRupee, run: () => ui.openPayment({}) },
    { key: 'expenses', label: 'Add expense', icon: Receipt, run: () => navigate('/expenses?new=1') },
  ].filter((q) => can(q.key));

  return (
    <>
      <div className="dash-top">
        <div className="dash-greeting">
          <h1>{greetingFor(now.getHours())}, {user?.name?.split(' ')[0]}</h1>
          <p>{now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · {db.settings.shop.branch}</p>
        </div>
        <div className="quick-row">
          {quick.map(({ key, label, icon: Icon, run, primary }) => (
            <button key={key} type="button" className={`btn ${primary ? 'btn-primary' : ''}`} onClick={run}>
              <Icon size={16} /> {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid-3">
        {showMoney ? (
          <>
        <StatCard icon={ShoppingBag} tone="blue" label="Orders today" value={s.todays.length} sub={`${formatCurrency(s.billedToday)} billed`} hint="Orders booked at the counter or picked up today." />
        <StatCard icon={IndianRupee} tone="green" label="Collected today" value={formatCurrency(s.collectedTotal)} sub={Object.entries(s.byMethod).map(([m, v]) => `${m.toUpperCase()} ${formatCurrency(v)}`).join(' · ') || 'No payments yet'} hint="All payments received today, any method, including wallet top-ups." />
        <StatCard icon={AlertTriangle} tone={s.dues > 0 ? 'red' : 'gray'} label="Unpaid" value={formatCurrency(s.dues)} sub={`${s.unpaid.length} unpaid order${s.unpaid.length === 1 ? '' : 's'}`} hint="Total balance still to collect from orders." />
          </>
        ) : (
          <>
            <StatCard icon={ShoppingBag} tone="blue" label="Orders today" value={s.todays.length} sub={`${s.todays.length} booked or picked up today`} hint="Orders booked at the counter or picked up today." />
            <StatCard icon={Zap} tone="amber" label="In process" value={s.inProcess.length} sub="Washing, ironing & pressing" hint="Orders currently being processed in the shop." />
            <StatCard icon={Truck} tone="teal" label="Ready orders" value={s.ready.length} sub={`${s.deliveries.length} delivery${s.deliveries.length === 1 ? '' : 's'} due today`} hint="Orders ready for collection or delivery." />
          </>
        )}
      </div>

      <div className="grid-3">
        <Card className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Today's runs</h2>
            {can('delivery') && <Link to="/delivery" className="section-link">Open <ArrowRight size={14} /></Link>}
          </div>
          {s.pickups.length + s.deliveries.length === 0 ? (
            <EmptyState icon={Truck} title="No runs pending" text="Pickups and deliveries for today appear here." />
          ) : (
            <div className="panel-list">
              {[...s.pickups.map((o) => ({ o, kind: 'pickup' })), ...s.deliveries.map((o) => ({ o, kind: 'delivery' }))].slice(0, 6).map(({ o, kind }) => (
                <button key={`${kind}-${o.id}`} type="button" className="panel-row" onClick={() => ui.openOrder(o.id)}>
                  <span className={`row-icon tone-${kind === 'pickup' ? 'blue' : 'teal'}`}>{kind === 'pickup' ? <MapPin size={17} /> : <Truck size={17} />}</span>
                  <span className="row-main">
                    <span className="row-title">{customer(o.customerId)?.name}</span>
                    <span className="row-sub">{kind === 'pickup' ? 'Pickup' : 'Delivery'} · {o[kind].slot} · {o[kind].riderId ? db.staff.find((x) => x.id === o[kind].riderId)?.name : 'No rider'}</span>
                  </span>
                  <StatusBadge tone={ORDER_STATUS_META[o.status].tone}>{ORDER_STATUS_META[o.status].short}</StatusBadge>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Needs attention</h2>
            <span className="panel-count">{attentionCount}</span>
          </div>
          {attentionCount === 0 ? (
            <EmptyState icon={ShieldCheck} title="All clear" text="Nothing needs you right now." />
          ) : (
            <div className="panel-list">
              {visibleUnpaid.slice(0, 4).map((o) => (
                <button key={o.id} type="button" className="panel-row" onClick={() => ui.openOrder(o.id)}>
                  <span className="row-icon tone-red"><Wallet size={17} /></span>
                  <span className="row-main">
                    <span className="row-title">{o.number} unpaid · {customer(o.customerId)?.name}</span>
                    <span className="row-sub">{formatCurrency(balanceDue(o))} due · {ORDER_STATUS_META[o.status].label}</span>
                  </span>
                </button>
              ))}
              {visibleLowStock.slice(0, 3).map((i) => (
                <Link key={i.id} to="/inventory" className="panel-row">
                  <span className="row-icon tone-amber"><Boxes size={17} /></span>
                  <span className="row-main">
                    <span className="row-title">{i.name} is low</span>
                    <span className="row-sub">{i.qty} {i.unit} left · reorder at {i.reorderLevel}</span>
                  </span>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Order pipeline</h2>
            {can('orders') && <Link to="/orders" className="section-link">Orders <ArrowRight size={14} /></Link>}
          </div>
          <div className="pipeline">
            {pipeline.map((stage) => {
              const row = (
                <>
                  <span className="pipeline-label"><span className="pipeline-dot" />{stage.label}</span>
                  <span className="pipeline-count">{stage.count}</span>
                  <div className="pipeline-track">
                    <div className="pipeline-fill" style={{ width: stage.count ? `${Math.max((stage.count / Math.max(pipelineTotal, 1)) * 100, 5)}%` : '0%' }} />
                  </div>
                </>
              );
              return can('orders') ? (
                <Link key={stage.key} to={`/orders?filter=${stage.key}`} className={`pipeline-row tone-${stage.tone}`}>{row}</Link>
              ) : (
                <div key={stage.key} className={`pipeline-row tone-${stage.tone}`}>{row}</div>
              );
            })}
          </div>
        </Card>
      </div>

      <div className="grid-2-1">
        {showMoney ? (
          <Card className="panel">
            <div className="panel-head">
              <h2 className="panel-title">Collections</h2>
              <Segmented small label="Range" value={chartRange} onChange={setChartRange} options={[{ key: '7', label: '7 days' }, { key: '30', label: '30 days' }]} />
            </div>
            <BarChart data={chart} format={formatCurrency} height={220} labelEvery={chartRange === '30' ? 3 : 1} />
          </Card>
        ) : (
          <Card className="panel">
            <div className="panel-head"><h2 className="panel-title">Ready orders</h2></div>
            <div className="panel-list">
              {s.ready.slice(0, 6).map((o) => (
                <button key={o.id} type="button" className="panel-row" onClick={() => ui.openOrder(o.id)}>
                  <span className="row-main">
                    <span className="row-title">{o.number} · {customer(o.customerId)?.name}</span>
                    <span className="row-sub">Rack {o.rack || '—'}</span>
                  </span>
                </button>
              ))}
            </div>
          </Card>
        )}

        <Card className="panel">
          <div className="panel-head"><h2 className="panel-title">Shop today</h2></div>
          <div className="today-list">
            {can('attendance') && (
              <Link to="/attendance" className="today-item">
                <Users size={17} /> <span>Staff present</span> <strong>{presentToday}/{staffActive.length}</strong>
              </Link>
            )}
            {showMoney && (
              <Link to="/payments?tab=dues" className="today-item">
                <Wallet size={17} /> <span>Pending dues</span> <strong>{formatCurrency(s.dues)}</strong>
              </Link>
            )}
            {can('orders') && (
              <Link to="/orders?filter=express" className="today-item">
                <Zap size={17} /> <span>Express in process</span> <strong>{db.orders.filter((o) => o.express && ['received', 'washing', 'wash_completed', 'ironing'].includes(o.status)).length}</strong>
              </Link>
            )}
          </div>
          {myTasks.length > 0 && (
            <>
              <div className="od-h" style={{ marginTop: 4 }}>Open tasks</div>
              <div className="panel-list">
                {myTasks.map((t) => (
                  <Link key={t.id} to="/tasks" className="panel-row">
                    <span className="row-main">
                      <span className="row-title">{t.title}</span>
                      <span className="row-sub">Due {formatShortDate(t.due)} · {db.staff.find((x) => x.id === t.assigneeId)?.name ?? 'Unassigned'}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </>
          )}
        </Card>
      </div>
    </>
  );
}
