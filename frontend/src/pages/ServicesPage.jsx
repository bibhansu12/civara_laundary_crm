import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Pencil, Trash2, Download, Shirt, Ticket, Sparkles, Layers, Repeat, Globe } from 'lucide-react';
import Card from '../components/common/Card';
import RiderPaySettings from '../components/riders/RiderPaySettings';
import StatusBadge from '../components/common/StatusBadge';
import FormModal from '../components/common/FormModal';
import { PageHeader, Segmented, SearchInput, ChipTabs, EmptyState } from '../components/common/ui';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { useAuth } from '../hooks/useAuth';
import { GARMENT_CATEGORIES, SERVICE_TONES } from '../utils/constants';
import { formatCurrency, formatDate, todayKey } from '../utils/format';
import { downloadPDF } from '../utils/pdf';

const serviceFields = [
  { key: 'name', label: 'Service name *', required: true, placeholder: 'e.g. Wash & Fold' },
  { key: 'code', label: 'Short code *', required: true, placeholder: 'e.g. WF', hint: 'Printed on tags (2–3 letters)' },
  { key: 'unit', label: 'Charged per', type: 'select', options: [{ value: 'piece', label: 'Piece (price per garment)' }, { value: 'kg', label: 'Kilogram (weight)' }] },
  { key: 'rate', label: 'Rate per kg (Rs)', type: 'number', min: 0, hint: 'Only used for per-kg services' },
  { key: 'turnaround', label: 'Turnaround (days) *', type: 'number', min: 0, required: true },
  { key: 'tone', label: 'Colour', type: 'select', options: SERVICE_TONES },
  { key: 'description', label: 'Description', type: 'textarea', span: 2, rows: 2 },
  { key: 'normalWash', label: 'Normal wash (per kg only)', type: 'toggle', span: 2, hint: 'Covered by monthly plans and counts towards free delivery' },
  { key: 'flatDelivery', label: 'Always charge delivery', type: 'toggle', span: 2, hint: 'Never free by weight, e.g. blankets' },
  { key: 'active', label: 'Available at the counter', type: 'toggle', span: 2 },
];

const planFields = [
  { key: 'name', label: 'Plan name *', required: true, span: 2 },
  { key: 'price', label: 'Price per month (Rs) *', type: 'number', min: 0, step: 1, required: true },
  { key: 'kgLimit', label: 'Clothes per month (kg) *', type: 'number', min: 1, required: true },
  { key: 'pickupLimit', label: 'Pickups per month *', type: 'number', min: 0, step: 1, required: true },
  { key: 'featured', label: 'Most popular', type: 'toggle', span: 2 },
  { key: 'active', label: 'Available to sell', type: 'toggle', span: 2 },
];

const couponFields = [
  { key: 'code', label: 'Code *', required: true, placeholder: 'e.g. SUMMER15' },
  { key: 'type', label: 'Type', type: 'select', options: [{ value: 'percent', label: 'Percent off' }, { value: 'flat', label: 'Flat Rs off' }] },
  { key: 'value', label: 'Value *', type: 'number', min: 1, required: true },
  { key: 'maxDiscount', label: 'Max discount (Rs)', type: 'number', min: 0, hint: '0 = no cap (percent only)' },
  { key: 'minOrder', label: 'Minimum order (Rs)', type: 'number', min: 0 },
  { key: 'expiresOn', label: 'Expires on', type: 'date' },
  { key: 'description', label: 'Description', span: 2 },
  { key: 'active', label: 'Active', type: 'toggle', span: 2 },
];

export default function ServicesPage() {
  const { db, add, update, remove, applyWebsitePrices } = useStore();
  const ui = useUI();
  const { can } = useAuth();
  const [params] = useSearchParams();
  const [tab, setTab] = useState(['plans', 'riders'].includes(params.get('tab')) ? params.get('tab') : 'prices');
  const [form, setForm] = useState(null); // { kind, item }
  const [category, setCategory] = useState('All');
  const [query, setQuery] = useState('');

  // The price list leaves out hidden garments and switched-off services.
  const pieceServices = db.services.filter((s) => s.unit === 'piece' && s.active);
  const shownGarments = db.garments.filter((g) => g.active);
  const usage = useMemo(() => {
    const svc = {};
    const gar = {};
    db.orders.forEach((o) => o.items.forEach((l) => {
      svc[l.serviceId] = (svc[l.serviceId] ?? 0) + 1;
      if (l.garmentId) gar[l.garmentId] = (gar[l.garmentId] ?? 0) + 1;
    }));
    return { svc, gar };
  }, [db.orders]);

  const garments = shownGarments.filter((g) =>
    (category === 'All' || g.category === category) && (!query.trim() || g.name.toLowerCase().includes(query.trim().toLowerCase()))
  );

  const saveService = (v) => {
    const code = v.code.toUpperCase();
    if (db.services.some((s) => s.code === code && s.id !== form.item?.id)) return 'Another service already uses this code.';
    const data = { ...v, code, rate: Number(v.rate || 0) };
    if (form.item) update('services', form.item.id, data);
    else add('services', data, 'svc');
    ui.toast(form.item ? 'Service updated' : 'Service added');
    return null;
  };

  const deleteService = async (s) => {
    if (usage.svc[s.id]) {
      const ok = await ui.confirm({ title: `${s.name} is used in ${usage.svc[s.id]} order lines`, message: 'It cannot be deleted, but you can switch it off so it no longer shows at the counter.', confirmLabel: 'Switch off', tone: 'primary' });
      if (ok) update('services', s.id, { active: false });
      return;
    }
    const ok = await ui.confirm({ title: `Delete ${s.name}?`, message: 'Prices for this service are removed from every garment.', confirmLabel: 'Delete' });
    if (!ok) return;
    remove('services', s.id);
    db.garments.forEach((g) => {
      if (g.prices[s.id] !== undefined) {
        const { [s.id]: _drop, ...rest } = g.prices;
        update('garments', g.id, { prices: rest });
      }
    });
    ui.toast('Service deleted', 'warning');
  };

  const setPrice = (g, serviceId, value) => {
    const prices = { ...g.prices };
    if (value === '' || Number(value) <= 0) delete prices[serviceId];
    else prices[serviceId] = Number(value);
    update('garments', g.id, { prices });
  };

  const saveGarment = (v) => {
    const same = db.garments.filter((g) => g.name.toLowerCase() === v.name.toLowerCase() && g.id !== form.item?.id);
    const hidden = same.find((g) => !g.active);
    if (same.some((g) => g.active) || (form.item && hidden)) return 'A garment with this name already exists.';
    if (hidden) {
      // Hidden garments are not listed, so adding the name again brings the old one back.
      update('garments', hidden.id, { name: v.name, category: v.category, active: true });
      ui.toast('Garment is back with its old prices – check them');
      return null;
    }
    if (form.item) update('garments', form.item.id, { name: v.name, category: v.category });
    else add('garments', { name: v.name, category: v.category, active: true, prices: {} }, 'gar');
    ui.toast(form.item ? 'Garment updated' : 'Garment added – now set its prices');
    return null;
  };

  const deleteGarment = async (g) => {
    const ok = await ui.confirm({ title: `Delete ${g.name}?`, message: usage.gar[g.id] ? `Past orders keep their prices; ${g.name} just disappears from the counter.` : 'It will be removed from the price list.', confirmLabel: 'Delete' });
    if (!ok) return;
    remove('garments', g.id);
    ui.toast('Garment deleted', 'warning');
  };

  const saveAddon = (v) => {
    if (form.item) update('addons', form.item.id, v);
    else add('addons', v, 'add');
    ui.toast(form.item ? 'Add-on updated' : 'Add-on added');
    return null;
  };

  const savePlan = (v) => {
    if (!Number.isInteger(v.price) || !Number.isInteger(v.pickupLimit)) return 'Price and pickups must be whole numbers.';
    const data = { ...v, description: form.item?.description ?? '' };
    if (form.item) update('plans', form.item.id, data);
    else add('plans', data, 'pln');
    ui.toast(form.item ? 'Plan updated' : 'Plan added');
    return null;
  };

  const deletePlan = async (p) => {
    const ok = await ui.confirm({ title: `Delete ${p.name}?`, message: 'It can no longer be sold. Customers already on it keep their plan until it ends.', confirmLabel: 'Delete' });
    if (!ok) return;
    remove('plans', p.id);
    ui.toast('Plan deleted', 'warning');
  };

  const loadWebsite = async () => {
    const ok = await ui.confirm({
      title: 'Load shop price list?',
      message: 'This sets the rates, garments and monthly plans from your shop price list, and Rs 150 delivery (free above 10 kg normal wash). Your other services, garments and plans are switched off, not deleted. Past orders do not change.',
      confirmLabel: 'Load price list',
      tone: 'primary',
    });
    if (!ok) return;
    try {
      await applyWebsitePrices();
      ui.toast('Shop price list loaded');
    } catch (err) {
      ui.toast(err.message, 'error');
    }
  };

  const saveCoupon = (v) => {
    const code = v.code.toUpperCase().replace(/\s+/g, '');
    if (db.coupons.some((c) => c.code === code && c.id !== form.item?.id)) return 'This code already exists.';
    if (v.type === 'percent' && v.value > 100) return 'Percent cannot be above 100.';
    const data = { ...v, code, maxDiscount: Number(v.maxDiscount || 0), minOrder: Number(v.minOrder || 0) };
    if (form.item) update('coupons', form.item.id, data);
    else add('coupons', data, 'cpn');
    ui.toast(form.item ? 'Coupon updated' : 'Coupon created');
    return null;
  };

  const couponUses = (code) => db.orders.filter((o) => o.couponCode === code).length;

  const exportPrices = () => {
    downloadPDF('price-list.pdf', shownGarments, [
      { label: 'Garment', value: (g) => g.name },
      { label: 'Category', value: (g) => g.category },
      ...pieceServices.map((s) => ({ label: s.name, value: (g) => g.prices[s.id] ?? '' })),
    ], { title: 'Price list', shop: db.settings.shop });
    ui.toast('Price list exported');
  };

  return (
    <>
      <PageHeader title="Services & prices" subtitle="What you offer, what it costs, monthly plans, add-ons, offers and rider pay." actions={can('settings') && <button type="button" className="btn" onClick={loadWebsite}><Globe size={16} /> Load price list</button>} />

      <Segmented
        label="Section"
        value={tab}
        onChange={setTab}
        options={[
          { key: 'prices', label: 'Price list' },
          { key: 'services', label: 'Services' },
          { key: 'plans', label: 'Monthly plans' },
          { key: 'addons', label: 'Add-ons' },
          { key: 'coupons', label: 'Coupons' },
          ...(can('staff') ? [{ key: 'riders', label: 'Rider pay' }] : []),
        ]}
      />

      {tab === 'riders' && can('staff') && <RiderPaySettings />}

      {tab === 'services' && (
        <>
          <div className="row-between">
            <span className="muted-text">{db.services.length} services · per-kg rates are set here, per-piece prices in the price list</span>
            <button type="button" className="btn btn-primary" onClick={() => setForm({ kind: 'service', item: null })}><Plus size={16} /> Add service</button>
          </div>
          <div className="card-grid">
            {db.services.map((s) => (
              <Card key={s.id} className={`service-card tone-${s.tone} ${s.active ? '' : 'is-off'}`}>
                <div className="service-card-top">
                  <span className="svc-dot svc-dot-lg">{s.code}</span>
                  <div className="grow">
                    <h3>{s.name}</h3>
                    <span className="muted-text">{s.unit === 'kg' ? `${formatCurrency(s.rate)} per kg` : `${shownGarments.filter((g) => g.prices[s.id]).length} garments priced`}</span>
                  </div>
                  {!s.active && <StatusBadge tone="gray">Off</StatusBadge>}
                </div>
                <p className="service-desc">{s.description || 'No description.'}</p>
                <div className="service-meta">
                  <span>Ready in {s.turnaround} {s.turnaround === 1 ? 'day' : 'days'}</span>
                  <span>{usage.svc[s.id] ?? 0} order lines</span>
                </div>
                <div className="card-actions">
                  <button type="button" className="btn btn-sm" onClick={() => update('services', s.id, { active: !s.active })}>{s.active ? 'Switch off' : 'Switch on'}</button>
                  <button type="button" className="btn btn-sm" onClick={() => setForm({ kind: 'service', item: s })}><Pencil size={14} /> Edit</button>
                  <button type="button" className="btn btn-sm btn-ghost-danger" onClick={() => deleteService(s)} aria-label={`Delete ${s.name}`}><Trash2 size={14} /></button>
                </div>
              </Card>
            ))}
          </div>
        </>
      )}

      {tab === 'plans' && (
        <>
          <div className="row-between">
            <span className="muted-text">New prices apply to new sales. Running plans keep the terms they were sold with.</span>
            <button type="button" className="btn btn-primary" onClick={() => setForm({ kind: 'plan', item: null })}><Plus size={16} /> Add plan</button>
          </div>
          {db.plans.length === 0 ? <Card><EmptyState icon={Repeat} title="No monthly plans" text="Add a plan, or load the shop price list." /></Card> : (
            <div className="card-grid">
              {db.plans.map((p) => (
                <Card key={p.id} className={`service-card plan-card ${p.featured ? 'tone-teal' : 'tone-gray'} ${p.active ? '' : 'is-off'}`}>
                  <div className="row-between">
                    <h3>{p.name}</h3>
                    {!p.active ? <StatusBadge tone="gray">Off</StatusBadge> : p.featured && <StatusBadge tone="teal">Most popular</StatusBadge>}
                  </div>
                  <div className="plan-price">{formatCurrency(p.price)} <small>per month</small></div>
                  <p className="service-desc">Up to {p.kgLimit} kg clothes · {p.pickupLimit} pickups a month</p>
                  <div className="card-actions">
                    <button type="button" className="btn btn-sm" onClick={() => update('plans', p.id, { active: !p.active })}>{p.active ? 'Switch off' : 'Switch on'}</button>
                    <button type="button" className="btn btn-sm" onClick={() => setForm({ kind: 'plan', item: p })}><Pencil size={14} /> Edit</button>
                    <button type="button" className="btn btn-sm btn-ghost-danger" onClick={() => deletePlan(p)} aria-label={`Delete ${p.name}`}><Trash2 size={14} /></button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'prices' && (
        <Card>
          <div className="orders-toolbar">
            <ChipTabs tabs={['All', ...GARMENT_CATEGORIES].map((c) => ({ key: c, label: c, count: c === 'All' ? shownGarments.length : shownGarments.filter((g) => g.category === c).length }))} value={category} onChange={setCategory} />
          </div>
          <div className="toolbar-row">
            <SearchInput value={query} onChange={setQuery} placeholder="Find garment…" className="grow" />
            <button type="button" className="btn btn-sm" onClick={exportPrices}><Download size={15} /> Export</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setForm({ kind: 'garment', item: null })}><Plus size={15} /> Add garment</button>
          </div>
          <p className="field-hint">Type a price to offer a service for that garment. Leave blank if not offered. Changes save instantly.</p>
          {garments.length === 0 ? (
            <EmptyState icon={Shirt} title="No garments" text="Add garments to build your price list." />
          ) : (
            <div className="table-wrap">
              <table className="table price-table">
                <thead>
                  <tr>
                    <th>Garment</th>
                    {pieceServices.map((s) => <th key={s.id} className="num"><span className={`svc-dot tone-${s.tone}`}>{s.code}</span> {s.name}</th>)}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {garments.map((g) => (
                    <tr key={g.id}>
                      <td>
                        <span className="strong">{g.name}</span>
                        <div className="cell-sub">{g.category}</div>
                      </td>
                      {pieceServices.map((s) => (
                        <td key={s.id} className="num">
                          <input
                            className="input input-sm price-input"
                            type="number"
                            min="0"
                            defaultValue={g.prices[s.id] ?? ''}
                            placeholder="—"
                            aria-label={`${g.name} ${s.name} price`}
                            onBlur={(e) => {
                              const cur = g.prices[s.id] ?? '';
                              if (String(cur) !== e.target.value) setPrice(g, s.id, e.target.value);
                            }}
                            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                          />
                        </td>
                      ))}
                      <td className="row-actions">
                        <button type="button" className="icon-btn icon-btn-sm" onClick={() => setForm({ kind: 'garment', item: g })} aria-label={`Edit ${g.name}`}><Pencil size={14} /></button>
                        <button type="button" className="icon-btn icon-btn-sm" onClick={() => deleteGarment(g)} aria-label={`Delete ${g.name}`}><Trash2 size={14} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'addons' && (
        <Card>
          <div className="row-between" style={{ marginBottom: 12 }}>
            <span className="muted-text"><Sparkles size={14} className="inline-icon" /> Extras added per garment at the counter (charged once per line on per-kg services).</span>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setForm({ kind: 'addon', item: null })}><Plus size={15} /> Add add-on</button>
          </div>
          {db.addons.length === 0 ? <EmptyState icon={Layers} title="No add-ons" /> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Add-on</th><th className="num">Price</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {db.addons.map((a) => (
                    <tr key={a.id}>
                      <td className="strong">{a.name}</td>
                      <td className="num">{formatCurrency(a.price)}</td>
                      <td><button type="button" className="link-btn" onClick={() => update('addons', a.id, { active: !a.active })}><StatusBadge tone={a.active ? 'green' : 'gray'}>{a.active ? 'Active' : 'Off'}</StatusBadge></button></td>
                      <td className="row-actions">
                        <button type="button" className="icon-btn icon-btn-sm" onClick={() => setForm({ kind: 'addon', item: a })} aria-label="Edit"><Pencil size={14} /></button>
                        <button type="button" className="icon-btn icon-btn-sm" onClick={async () => { if (await ui.confirm({ title: `Delete ${a.name}?`, confirmLabel: 'Delete' })) { remove('addons', a.id); ui.toast('Add-on deleted', 'warning'); } }} aria-label="Delete"><Trash2 size={14} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'coupons' && (
        <Card>
          <div className="row-between" style={{ marginBottom: 12 }}>
            <span className="muted-text"><Ticket size={14} className="inline-icon" /> Codes customers can use at the counter.</span>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setForm({ kind: 'coupon', item: null })}><Plus size={15} /> New coupon</button>
          </div>
          {db.coupons.length === 0 ? <EmptyState icon={Ticket} title="No coupons yet" /> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Code</th><th>Offer</th><th className="num">Min. order</th><th>Expires</th><th className="num">Used</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {db.coupons.map((c) => {
                    const expired = c.expiresOn && c.expiresOn < todayKey();
                    return (
                      <tr key={c.id}>
                        <td><span className="strong code-font">{c.code}</span><div className="cell-sub">{c.description}</div></td>
                        <td>{c.type === 'percent' ? `${c.value}% off${c.maxDiscount ? ` (max ${formatCurrency(c.maxDiscount)})` : ''}` : `${formatCurrency(c.value)} off`}</td>
                        <td className="num">{formatCurrency(c.minOrder)}</td>
                        <td className={expired ? 'text-red' : ''}>{c.expiresOn ? formatDate(c.expiresOn) : 'Never'}</td>
                        <td className="num">{couponUses(c.code)}</td>
                        <td>
                          <button type="button" className="link-btn" onClick={() => update('coupons', c.id, { active: !c.active })}>
                            <StatusBadge tone={expired ? 'red' : c.active ? 'green' : 'gray'}>{expired ? 'Expired' : c.active ? 'Active' : 'Off'}</StatusBadge>
                          </button>
                        </td>
                        <td className="row-actions">
                          <button type="button" className="icon-btn icon-btn-sm" onClick={() => setForm({ kind: 'coupon', item: c })} aria-label="Edit"><Pencil size={14} /></button>
                          <button type="button" className="icon-btn icon-btn-sm" onClick={async () => { if (await ui.confirm({ title: `Delete ${c.code}?`, confirmLabel: 'Delete' })) { remove('coupons', c.id); ui.toast('Coupon deleted', 'warning'); } }} aria-label="Delete"><Trash2 size={14} /></button>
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

      {form?.kind === 'service' && (
        <FormModal title={form.item ? 'Edit service' : 'Add service'} fields={serviceFields} initial={form.item ?? { unit: 'piece', rate: 0, turnaround: 2, tone: 'blue', active: true }} onSubmit={saveService} onClose={() => setForm(null)} />
      )}
      {form?.kind === 'plan' && (
        <FormModal title={form.item ? 'Edit plan' : 'Add plan'} fields={planFields} initial={form.item ?? { active: true }} onSubmit={savePlan} onClose={() => setForm(null)} />
      )}
      {form?.kind === 'garment' && (
        <FormModal
          title={form.item ? 'Edit garment' : 'Add garment'}
          size="sm"
          fields={[
            { key: 'name', label: 'Garment name *', required: true, span: 2, placeholder: 'e.g. Pathani suit' },
            { key: 'category', label: 'Category', type: 'select', options: GARMENT_CATEGORIES, span: 2 },
          ]}
          initial={form.item ?? { category: 'Men' }}
          onSubmit={saveGarment}
          onClose={() => setForm(null)}
        />
      )}
      {form?.kind === 'addon' && (
        <FormModal
          title={form.item ? 'Edit add-on' : 'Add add-on'}
          size="sm"
          fields={[
            { key: 'name', label: 'Name *', required: true, span: 2 },
            { key: 'price', label: 'Price (Rs) *', type: 'number', min: 0, required: true, span: 2 },
            { key: 'active', label: 'Active', type: 'toggle', span: 2 },
          ]}
          initial={form.item ?? { active: true }}
          onSubmit={saveAddon}
          onClose={() => setForm(null)}
        />
      )}
      {form?.kind === 'coupon' && (
        <FormModal title={form.item ? 'Edit coupon' : 'New coupon'} fields={couponFields} initial={form.item ?? { type: 'percent', minOrder: 0, maxDiscount: 0, active: true }} onSubmit={saveCoupon} onClose={() => setForm(null)} />
      )}
    </>
  );
}
