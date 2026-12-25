import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Pencil, Trash2, Download, Receipt } from 'lucide-react';
import Card from '../components/common/Card';
import FormModal from '../components/common/FormModal';
import { HBarList } from '../components/common/Charts';
import { PageHeader, SearchInput, EmptyState, MiniStat } from '../components/common/ui';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { EXPENSE_CATEGORIES, PAYMENT_METHOD_LABEL, shopReceivedAt } from '../utils/constants';
import { dateKey, formatCurrency, formatDate, todayKey } from '../utils/format';
import { inRange, rangeFromParams, rangeLabel } from '../utils/dateRange';
import { collectedMoney } from '../utils/money';
import { downloadPDF } from '../utils/pdf';

const methodOptions = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank', label: 'Bank transfer' },
];

const fields = [
  { key: 'date', label: 'Date *', type: 'date', required: true },
  { key: 'category', label: 'Category', type: 'select', options: EXPENSE_CATEGORIES },
  { key: 'amount', label: 'Amount (Rs) *', type: 'number', min: 1, required: true },
  { key: 'method', label: 'Paid by', type: 'select', options: methodOptions, hint: 'Cash expenses reduce the day-book cash' },
  { key: 'paidTo', label: 'Paid to', span: 2, placeholder: 'e.g. CleanChem Supplies' },
  { key: 'note', label: 'Note', type: 'textarea', rows: 2, span: 2 },
];

export default function ExpensesPage() {
  const { db, add, update, remove } = useStore();
  const ui = useUI();
  const [params, setParams] = useSearchParams();
  // Dates that came with the link (dashboard Expenses card); they are one more choice in the month list.
  const [linkRange] = useState(() => rangeFromParams(params));
  const [month, setMonth] = useState(linkRange ? (linkRange.preset === 'all' ? 'all' : 'link') : todayKey().slice(0, 7));
  const inPeriod = (key) => month === 'all' || (month === 'link' ? inRange(key, linkRange) : key.startsWith(month));
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(null);
  const creating = params.get('new') === '1';

  const months = useMemo(() => [...new Set([todayKey().slice(0, 7), ...db.expenses.map((e) => e.date.slice(0, 7))])].sort().reverse(), [db.expenses]);
  const q = query.trim().toLowerCase();
  const inMonth = db.expenses.filter((e) => inPeriod(e.date));
  const rows = inMonth
    .filter((e) => (category === 'all' || e.category === category) && (!q || e.paidTo?.toLowerCase().includes(q) || e.note?.toLowerCase().includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date));

  const total = inMonth.reduce((a, e) => a + e.amount, 0);
  const revenue = collectedMoney(db).filter((p) => inPeriod(dateKey(shopReceivedAt(p)))).reduce((a, p) => a + p.amount, 0);
  const byCat = EXPENSE_CATEGORIES.map((c) => ({ label: c, value: inMonth.filter((e) => e.category === c).reduce((a, e) => a + e.amount, 0) }))
    .filter((c) => c.value > 0)
    .sort((a, b) => b.value - a.value);

  const save = (v) => {
    if (editing) update('expenses', editing.id, v);
    else add('expenses', v, 'exp');
    ui.toast(editing ? 'Expense updated' : `${formatCurrency(v.amount)} expense recorded`);
    return null;
  };

  const close = () => {
    setEditing(null);
    if (creating) setParams({}, { replace: true });
  };

  const exportCsv = () => {
    downloadPDF(`expenses-${month === 'link' ? dateKey() : month}.pdf`, rows, [
      { label: 'Date', value: (e) => e.date },
      { label: 'Category', value: (e) => e.category },
      { label: 'Paid to', value: (e) => e.paidTo },
      { label: 'Method', value: (e) => PAYMENT_METHOD_LABEL[e.method] },
      { label: 'Amount', value: (e) => e.amount },
      { label: 'Note', value: (e) => e.note },
    ], { title: 'Expenses', shop: db.settings.shop });
    ui.toast('Expenses exported');
  };

  const monthLabel = (m) => (m === 'all' ? 'All time' : m === 'link' ? rangeLabel(linkRange) : new Date(`${m}-01T12:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }));

  return (
    <>
      <PageHeader
        title="Expenses"
        subtitle="Rent, bills, salaries, supplies and everything else going out."
        actions={
          <>
            <button type="button" className="btn" onClick={exportCsv}><Download size={16} /> Export</button>
            <button type="button" className="btn btn-primary" onClick={() => setParams({ new: '1' }, { replace: true })}><Plus size={16} /> Add expense</button>
          </>
        }
      />

      <div className="mini-stats mini-stats-wide">
        <MiniStat label={`Spent · ${monthLabel(month)}`} value={formatCurrency(total)} />
        <MiniStat label="Collected (same period)" value={formatCurrency(revenue)} />
        <MiniStat label="Net cash flow" value={formatCurrency(revenue - total)} tone={revenue - total < 0 ? 'red' : 'green'} />
        <MiniStat label="Entries" value={inMonth.length} />
      </div>

      <div className="grid-2-1 reverse">
        <Card>
          <div className="toolbar-row">
            <select className="input input-sm auto" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month">
              {linkRange && linkRange.preset !== 'all' && <option value="link">{monthLabel('link')}</option>}
              {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
              <option value="all">All time</option>
            </select>
            <select className="input input-sm auto" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
              <option value="all">All categories</option>
              {EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
            <SearchInput value={query} onChange={setQuery} placeholder="Paid to or note…" className="grow" />
          </div>
          {rows.length === 0 ? <EmptyState icon={Receipt} title="No expenses" text="Record expenses to see true profit." /> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Date</th><th>Category</th><th>Paid to</th><th>Method</th><th className="num">Amount</th><th /></tr></thead>
                <tbody>
                  {rows.map((e) => (
                    <tr key={e.id}>
                      <td>{formatDate(e.date)}</td>
                      <td><span className="mini-tag">{e.category}</span></td>
                      <td><span className="strong">{e.paidTo || '—'}</span>{e.note && <div className="cell-sub">{e.note}</div>}</td>
                      <td>{PAYMENT_METHOD_LABEL[e.method] ?? e.method}</td>
                      <td className="num strong">{formatCurrency(e.amount)}</td>
                      <td className="row-actions">
                        <button type="button" className="icon-btn icon-btn-sm" onClick={() => setEditing(e)} aria-label="Edit"><Pencil size={14} /></button>
                        <button type="button" className="icon-btn icon-btn-sm" onClick={async () => { if (await ui.confirm({ title: `Delete ${formatCurrency(e.amount)} expense?`, confirmLabel: 'Delete' })) { remove('expenses', e.id); ui.toast('Expense deleted', 'warning'); } }} aria-label="Delete"><Trash2 size={14} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card className="panel">
          <div className="panel-head"><h2 className="panel-title">By category</h2></div>
          <HBarList data={byCat} format={formatCurrency} />
        </Card>
      </div>

      {(creating || editing) && (
        <FormModal title={editing ? 'Edit expense' : 'Add expense'} fields={fields} initial={editing ?? { date: todayKey(), category: 'Supplies', method: 'cash' }} onSubmit={save} onClose={close} />
      )}
    </>
  );
}
