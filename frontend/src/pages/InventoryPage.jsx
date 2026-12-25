import { useState } from 'react';
import { Plus, Minus, Pencil, Trash2, Boxes, AlertTriangle, History, PackagePlus, Download } from 'lucide-react';
import Card from '../components/common/Card';
import StatCard from '../components/common/StatCard';
import StatusBadge from '../components/common/StatusBadge';
import FormModal from '../components/common/FormModal';
import { Modal } from '../components/common/Modal';
import { PageHeader, Segmented, SearchInput, EmptyState, Field } from '../components/common/ui';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { dateKey, formatCurrency, formatDateTime, formatNumber, uid } from '../utils/format';
import { downloadPDF } from '../utils/pdf';

const UNITS = ['kg', 'g', 'L', 'ml', 'pcs', 'packet', 'bottle', 'can', 'box', 'bag', 'roll', 'dozen'];

// Units already used by other items stay in the list, so an old item keeps its unit.
const itemFields = (inventory) => [
  { key: 'name', label: 'Item name *', required: true, span: 2 },
  { key: 'unit', label: 'Unit *', type: 'select', required: true, placeholderOption: 'Choose unit', options: [...new Set([...UNITS, ...inventory.map((i) => i.unit).filter(Boolean)])], otherOption: 'Other (type it)…', placeholder: 'Type the unit', maxLength: 20 },
  { key: 'qty', label: 'Stock value', type: 'number', min: 0 },
  { key: 'reorderLevel', label: 'Low stock value alert *', type: 'number', min: 0, required: true, hint: 'Alert when stock falls to this level' },
  { key: 'costPerUnit', label: 'Cost per unit (Rs)', type: 'number', min: 0 },
  { key: 'supplier', label: 'Supplier', span: 2 },
];

function StockModal({ item, direction, onClose }) {
  const { stockMove, mutateExpense } = useStockActions();
  const ui = useUI();
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState(direction === 'in' ? 'Purchase' : 'Used in production');
  const [addExpense, setAddExpense] = useState(direction === 'in');
  const [cost, setCost] = useState('');
  const [method, setMethod] = useState('cash');
  const [error, setError] = useState('');
  const amount = Number(qty || 0);
  const autoCost = Math.round(amount * Number(item.costPerUnit || 0));

  const submit = (e) => {
    e.preventDefault();
    if (!amount || amount <= 0) return setError('Enter a quantity above zero.');
    if (direction === 'out' && amount > item.qty) return setError(`Only ${item.qty} ${item.unit} in stock.`);
    stockMove(item.id, direction === 'in' ? amount : -amount, reason);
    if (direction === 'in' && addExpense) {
      const value = Number(cost || autoCost);
      if (value > 0) mutateExpense({ date: dateKey(), category: 'Supplies', amount: value, method, paidTo: item.supplier || 'Supplier', note: `${amount} ${item.unit} ${item.name}` });
    }
    ui.toast(direction === 'in' ? `Added ${amount} ${item.unit} of ${item.name}` : `Used ${amount} ${item.unit} of ${item.name}`);
    onClose();
    return undefined;
  };

  return (
    <Modal
      open
      size="sm"
      onClose={onClose}
      title={direction === 'in' ? `Stock in · ${item.name}` : `Use stock · ${item.name}`}
      subtitle={`In stock: ${item.qty} ${item.unit}`}
      footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" form="stock-form" className="btn btn-primary">Save</button></>}
    >
      <form id="stock-form" className="form-stack" onSubmit={submit} noValidate>
        <Field label={`Quantity (${item.unit})`}>
          <input className="input" type="number" min="0" step="0.1" value={qty} onChange={(e) => { setQty(e.target.value); setError(''); }} />
        </Field>
        <Field label="Reason">
          <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
            {(direction === 'in' ? ['Purchase', 'Returned to stock', 'Correction'] : ['Used in production', 'Damaged / spilled', 'Correction']).map((r) => <option key={r}>{r}</option>)}
          </select>
        </Field>
        {direction === 'in' && (
          <>
            <label className="check-row"><input type="checkbox" checked={addExpense} onChange={(e) => setAddExpense(e.target.checked)} /> Record the purchase as an expense</label>
            {addExpense && (
              <div className="form-grid">
                <Field label="Amount paid (Rs)"><input className="input" type="number" min="0" value={cost} placeholder={autoCost ? String(autoCost) : '0'} onChange={(e) => setCost(e.target.value)} /></Field>
                <Field label="Paid by">
                  <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
                    <option value="cash">Cash</option><option value="bank">Bank transfer</option>
                  </select>
                </Field>
              </div>
            )}
          </>
        )}
        {error && <div className="form-error" role="alert">{error}</div>}
      </form>
    </Modal>
  );
}

function useStockActions() {
  const { stockMove, add } = useStore();
  return { stockMove, mutateExpense: (exp) => add('expenses', { id: uid('exp'), ...exp }, 'exp') };
}

export default function InventoryPage() {
  const { db, add, update, remove } = useStore();
  const ui = useUI();
  const [tab, setTab] = useState('stock');
  const [query, setQuery] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [usedOnly, setUsedOnly] = useState(false); // movement log: what was used this month
  const [form, setForm] = useState(null);
  const [stock, setStock] = useState(null); // { item, direction }

  const low = db.inventory.filter((i) => i.qty <= i.reorderLevel);
  const value = db.inventory.reduce((a, i) => a + i.qty * Number(i.costPerUnit || 0), 0);
  const q = query.trim().toLowerCase();
  const rows = db.inventory.filter((i) => (!lowOnly || i.qty <= i.reorderLevel) && (!q || i.name.toLowerCase().includes(q) || i.supplier?.toLowerCase().includes(q)));
  const itemName = (id) => db.inventory.find((i) => i.id === id);
  const isUsedNow = (m) => m.kind === 'out' && dateKey(m.at).slice(0, 7) === dateKey().slice(0, 7);
  const usedThisMonth = db.stockMoves.filter(isUsedNow).length;
  const moves = usedOnly ? db.stockMoves.filter(isUsedNow) : db.stockMoves;
  // A card on top shows its items below.
  const showStock = (onlyLow) => () => { setTab('stock'); setLowOnly(onlyLow); setQuery(''); };

  const save = (v) => {
    if (form.item) update('inventory', form.item.id, v);
    else add('inventory', { ...v, qty: Number(v.qty || 0) }, 'inv');
    ui.toast(form.item ? 'Item updated' : 'Item added');
    return null;
  };

  const del = async (item) => {
    const ok = await ui.confirm({ title: `Delete ${item.name}?`, message: 'Its stock history stays in the log.', confirmLabel: 'Delete' });
    if (!ok) return;
    remove('inventory', item.id);
    ui.toast('Item deleted', 'warning');
  };

  const exportReorder = () => {
    downloadPDF(`reorder-list-${dateKey()}.pdf`, low, [
      { label: 'Item', value: (i) => i.name },
      { label: 'In stock', value: (i) => i.qty },
      { label: 'Unit', value: (i) => i.unit },
      { label: 'Low stock value alert', value: (i) => i.reorderLevel },
      { label: 'Suggested order', value: (i) => Math.max(0, i.reorderLevel * 2 - i.qty) },
      { label: 'Supplier', value: (i) => i.supplier },
    ], { title: 'Reorder list', shop: db.settings.shop });
    ui.toast('Reorder list exported');
  };

  return (
    <>
      <PageHeader
        title="Inventory"
        subtitle="Detergents, chemicals and packing supplies."
        actions={
          <>
            {low.length > 0 && <button type="button" className="btn" onClick={exportReorder}><Download size={16} /> Download</button>}
            <button type="button" className="btn btn-primary" onClick={() => setForm({ item: null })}><Plus size={16} /> Add item</button>
          </>
        }
      />

      <div className="grid-4">
        <StatCard icon={Boxes} tone="blue" onClick={showStock(false)} label="Items tracked" value={db.inventory.length} sub={`${db.stockMoves.length} stock movements`} />
        <StatCard icon={AlertTriangle} tone={low.length ? 'amber' : 'gray'} onClick={showStock(true)} label="Low stock" value={low.length} sub={low.length ? low.map((i) => i.name).slice(0, 2).join(', ') : 'All above the alert value'} />
        <StatCard icon={PackagePlus} tone="green" onClick={showStock(false)} label="Stock value" value={formatCurrency(value)} sub="At purchase cost" />
        <StatCard icon={History} tone="gray" onClick={() => { setTab('history'); setUsedOnly(true); }} label="Usage entries" value={usedThisMonth} sub="This month" />
      </div>

      <div id="card-list" />
      <Segmented label="Section" value={tab} onChange={setTab} options={[{ key: 'stock', label: 'Stock' }, { key: 'history', label: 'Movement log' }]} />

      {tab === 'stock' && (
        <Card>
          <div className="toolbar-row">
            <SearchInput value={query} onChange={setQuery} placeholder="Item or supplier…" className="grow" />
            <label className="check-row"><input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} /> Low stock only</label>
          </div>
          {rows.length === 0 ? <EmptyState icon={Boxes} title="No items" text="Add the supplies you want to track." /> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Item</th><th>Stock level</th><th className="num">Cost / unit</th><th className="num">Value</th><th>Supplier</th><th /></tr></thead>
                <tbody>
                  {rows.map((i) => {
                    const isLow = i.qty <= i.reorderLevel;
                    const pct = Math.min(100, (i.qty / Math.max(1, i.reorderLevel * 2)) * 100);
                    return (
                      <tr key={i.id}>
                        <td><span className="strong">{i.name}</span>{isLow && <> <StatusBadge tone="amber">Low</StatusBadge></>}</td>
                        <td style={{ minWidth: 180 }}>
                          <div className="stock-line"><strong>{formatNumber(i.qty, 2)} {i.unit}</strong><span className="cell-sub">low stock alert at {i.reorderLevel}</span></div>
                          <div className={`meter ${isLow ? 'tone-amber' : 'tone-teal'}`}><div style={{ width: `${pct}%` }} /></div>
                        </td>
                        <td className="num">{formatCurrency(i.costPerUnit)}</td>
                        <td className="num">{formatCurrency(i.qty * Number(i.costPerUnit || 0))}</td>
                        <td>{i.supplier || '—'}</td>
                        <td className="row-actions">
                          <button type="button" className="btn btn-sm btn-soft" onClick={() => setStock({ item: i, direction: 'in' })}><Plus size={14} /> In</button>
                          <button type="button" className="btn btn-sm" onClick={() => setStock({ item: i, direction: 'out' })}><Minus size={14} /> Use</button>
                          <button type="button" className="icon-btn icon-btn-sm" onClick={() => setForm({ item: i })} aria-label="Edit"><Pencil size={14} /></button>
                          <button type="button" className="icon-btn icon-btn-sm" onClick={() => del(i)} aria-label="Delete"><Trash2 size={14} /></button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'history' && (
        <Card>
          <div className="toolbar-row"><label className="check-row"><input type="checkbox" checked={usedOnly} onChange={(e) => setUsedOnly(e.target.checked)} /> Used this month only</label></div>
          {moves.length === 0 ? <EmptyState icon={History} title="No movements yet" /> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>When</th><th>Item</th><th className="num">Change</th><th>Reason</th><th>By</th></tr></thead>
                <tbody>
                  {moves.slice(0, 200).map((m) => {
                    const item = itemName(m.itemId);
                    return (
                      <tr key={m.id}>
                        <td>{formatDateTime(m.at)}</td>
                        <td className="strong">{item?.name ?? 'Deleted item'}</td>
                        <td className={`num strong ${m.qty < 0 ? 'text-red' : 'text-green'}`}>{m.qty > 0 ? '+' : ''}{m.qty} {item?.unit}</td>
                        <td>{m.reason}</td>
                        <td>{db.staff.find((s) => s.id === m.by)?.name ?? '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {form && <FormModal title={form.item ? 'Edit item' : 'Add item'} fields={itemFields(db.inventory).filter((f) => !form.item || f.key !== 'qty')} initial={form.item ?? { qty: 0, reorderLevel: 0, costPerUnit: 0 }} onSubmit={save} onClose={() => setForm(null)} />}
      {stock && <StockModal item={stock.item} direction={stock.direction} onClose={() => setStock(null)} />}
    </>
  );
}
