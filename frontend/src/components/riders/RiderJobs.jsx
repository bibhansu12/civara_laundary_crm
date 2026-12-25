import { useState } from 'react';
import { Coins, Download, Pencil } from 'lucide-react';
import Card from '../common/Card';
import FormModal from '../common/FormModal';
import { ChipTabs, EmptyState } from '../common/ui';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../hooks/useAuth';
import { RIDER_WORK } from '../../utils/constants';
import { dateKey, formatCurrency, formatDateTime, formatNumber } from '../../utils/format';
import { downloadPDF } from '../../utils/pdf';

const PAGE = 40;
const sum = (list) => list.reduce((a, x) => a + Number(x.amount || 0), 0);
const total = (list, key) => list.reduce((a, x) => a + Number(x[key] || 0), 0);
const kgText = (kg) => (kg ? `${formatNumber(kg, 2)} kg` : '—');
const missing = (e) => e.rate > 0 && !e.kg;

/** 'trips' is every trip between store, warehouse and washing together. */
export const inWork = (e, work) => work === 'all' || e.work === work || (work === 'trips' && !['pickup', 'delivery'].includes(e.work));

/** Kg, money and number of jobs of a list, in the words of a figure card. onSalary: the chosen rider has a salary. */
export function kgSummary(jobs, onSalary = false) {
  const add = (key) => jobs.reduce((a, e) => a + Number(e[key] || 0), 0);
  const earned = (jobs.length > 0 ? jobs.every((e) => e.onSalary) : onSalary) ? 'On salary' : `Earned ${formatCurrency(add('amount'))}`;
  return { value: `${formatNumber(add('kg'), 2)} kg`, sub: `${earned} · ${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'}` };
}

/** Finished rider jobs (riderEarnings) with kg, rate and money. work: the chosen chip. label: the dates, in words. */
export default function RiderJobs({ jobs, label, work, onWork }) {
  const { db, orderCode, saveRiderPay } = useStore();
  const ui = useUI();
  const { user, can } = useAuth();
  const isRider = user.role === 'rider';
  const [limit, setLimit] = useState(PAGE);
  const [editing, setEditing] = useState(null);

  const rows = jobs.filter((e) => inWork(e, work));
  const tabs = [{ key: 'all', label: 'All', count: jobs.length }, { key: 'trips', label: 'Warehouse & washing', count: jobs.filter((e) => inWork(e, 'trips')).length }, ...Object.entries(RIDER_WORK).map(([key, w]) => ({ key, label: w.label, count: jobs.filter((e) => e.work === key).length }))];
  const noWeight = jobs.filter(missing).length;
  const staffName = (id) => db.staff.find((s) => s.id === id)?.name ?? 'Rider';
  const customerOf = (e) => db.customers.find((c) => c.id === e.customerId);
  const codeOf = (e) => { const order = db.orders.find((o) => o.id === e.orderId); return order ? orderCode(order) : ''; };

  const correct = (v) => {
    saveRiderPay(`earnings/${editing.id}`, { qty: Number(v.qty || 0), rate: Number(v.rate || 0) }, true)
      .then(() => ui.toast('Job corrected'))
      .catch((err) => ui.toast(err.message, 'error'));
    return null;
  };

  const exportPdf = () => {
    downloadPDF(`rider-earnings-${dateKey()}.pdf`, rows, [
      { label: 'Date', value: (e) => formatDateTime(e.at) },
      { label: 'Rider', value: (e) => staffName(e.riderId) },
      { label: 'Work', value: (e) => RIDER_WORK[e.work]?.label ?? e.work },
      { label: 'Order', value: codeOf },
      { label: 'Customer', value: (e) => customerOf(e)?.name },
      { label: 'Kg', value: (e) => e.kg ?? '' },
      { label: 'Pieces', value: (e) => e.pieces ?? '' },
      { label: 'Rate', value: (e) => (e.onSalary ? 'Salary' : `Rs ${e.rate} per ${e.unit}`) },
      { label: 'Earned (Rs)', value: (e) => e.amount },
    ], { title: `Rider earnings · ${label} · total ${formatCurrency(sum(rows))}`, shop: db.settings.shop });
    ui.toast(`Exported ${rows.length} rows`);
  };

  return (
    <>
      <Card>
        <div className="orders-toolbar">
          <ChipTabs tabs={tabs} value={work} onChange={(k) => { onWork(k); setLimit(PAGE); }} label="Work" />
          <button type="button" className="btn btn-sm" onClick={exportPdf} disabled={rows.length === 0}><Download size={15} /> Export</button>
        </div>
        {noWeight > 0 && <div className="callout tone-amber" style={{ marginBottom: 12 }}>{noWeight} {noWeight === 1 ? 'job has' : 'jobs have'} no weight, so nothing is earned on {noWeight === 1 ? 'it' : 'them'} yet.{can('staff') && !isRider && ' Press the pencil to enter it.'}</div>}
        {rows.length === 0 ? <EmptyState icon={Coins} title="No finished work" text="A job shows here once the rider drops or delivers the clothes. Riders with a monthly salary earn nothing per job, only their kg is counted." /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Date</th>{!isRider && <th>Rider</th>}<th>Work</th><th>Customer</th><th className="num">Kg</th><th className="num">Pieces</th><th className="num">Rate</th><th className="num">Earned</th>{can('staff') && !isRider && <th />}</tr></thead>
              <tbody>
                {rows.slice(0, limit).map((e) => (
                  <tr key={e.id}>
                    <td>{formatDateTime(e.at)}</td>
                    {!isRider && <td className="strong">{staffName(e.riderId)}</td>}
                    <td>{RIDER_WORK[e.work]?.label ?? e.work}</td>
                    <td><span className="strong">{customerOf(e)?.name ?? '—'}</span><div className="cell-sub">{codeOf(e)}</div></td>
                    <td className="num">{missing(e) ? <span className="text-red">No weight</span> : kgText(e.kg)}</td>
                    <td className="num">{e.pieces ?? '—'}</td>
                    <td className="num">{e.onSalary ? 'Salary' : `Rs ${e.rate} / ${e.unit}`}</td>
                    <td className="num strong">{e.onSalary ? '—' : formatCurrency(e.amount)}</td>
                    {can('staff') && !isRider && <td className="row-actions"><button type="button" className="icon-btn icon-btn-sm" onClick={() => setEditing(e)} aria-label="Correct this job" title="Correct this job"><Pencil size={14} /></button></td>}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={isRider ? 3 : 4}>Total</td>
                  <td className="num">{kgText(total(rows, 'kg'))}</td>
                  <td className="num">{total(rows, 'pieces')}</td>
                  <td />
                  <td className="num">{formatCurrency(sum(rows))}</td>
                  {can('staff') && !isRider && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {rows.length > limit && <div className="load-more"><button type="button" className="btn" onClick={() => setLimit((l) => l + PAGE)}>Show more ({rows.length - limit} left)</button></div>}
      </Card>

      {editing && (
        <FormModal
          title="Correct this job"
          subtitle={`${staffName(editing.riderId)} · ${RIDER_WORK[editing.work]?.label ?? editing.work} · ${customerOf(editing)?.name ?? ''}`}
          size="sm"
          fields={[
            { key: 'qty', label: 'Kg', type: 'number', min: 0, step: 0.1, required: true },
            ...(editing.onSalary ? [] : [{ key: 'rate', label: 'Rate (Rs per kg)', type: 'number', min: 0, step: 0.5, required: true }]),
          ]}
          initial={{ qty: editing.kg ?? '', rate: editing.rate }}
          onSubmit={correct}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
