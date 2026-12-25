import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, UserPlus, X, Wallet, Star } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { Avatar } from '../common/ui';
import { formatCurrency, digitsOnly } from '../../utils/format';
import { customerMoney, moneyOf } from '../../utils/money';
import { customerIds } from '../../utils/constants';
import { currentSubscription, subscriptionUsage } from '../../utils/subscriptions';

export default function CustomerPicker({ value, onChange, autoFocus = false }) {
  const { db } = useStore();
  const { openCustomerForm } = useUI();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const selected = db.customers.find((c) => c.id === value);
  const ids = useMemo(() => customerIds(db.customers, db.subscriptions), [db.customers, db.subscriptions]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = digitsOnly(q);
    const list = q
      ? db.customers.filter((c) => c.name.toLowerCase().includes(q) || (digits && c.phone.includes(digits)))
      : db.customers;
    // The full ID (for example s008) puts that customer first, so Enter picks them.
    const byId = q ? db.customers.find((c) => ids.get(c.id)?.toLowerCase() === q) : null;
    return (byId ? [byId, ...list.filter((c) => c !== byId)] : list);
  }, [db.customers, ids, query]);

  const planLabel = (customerId) => {
    const sub = currentSubscription(db.subscriptions, customerId);
    return sub ? `${sub.planName}, ${subscriptionUsage(sub, db.orders).kgLeft} kg left` : 'No plan';
  };

  if (selected) {
    const dues = moneyOf(customerMoney(db.orders, db.subscriptions, db.payments), selected.id).due;
    return (
      <div className="picked-customer">
        <Avatar name={selected.name} />
        <div className="picked-main">
          <div className="picked-name">
            {selected.name}
            <span className="mini-tag customer-id">{ids.get(selected.id)}</span>
            {selected.tags?.map((t) => <span key={t} className="mini-tag">{t}</span>)}
          </div>
          <div className="picked-sub">
            {selected.phone || 'No phone number'}
            {selected.wallet > 0 && <span><Wallet size={12} /> {formatCurrency(selected.wallet)}</span>}
            {selected.points > 0 && <span><Star size={12} /> {selected.points} pts</span>}
            {dues > 0 && <span className="text-red">Dues {formatCurrency(dues)}</span>}
          </div>
        </div>
        <button type="button" className="icon-btn icon-btn-sm" onClick={() => onChange(null)} aria-label="Change customer" title="Change customer">
          <X size={16} />
        </button>
      </div>
    );
  }

  const addNew = () => {
    const digits = digitsOnly(query);
    setOpen(false);
    openCustomerForm({
      defaults: digits.length >= 6 ? { phone: digits } : { name: query.trim() },
      onSaved: (c) => onChange(c.id),
    });
  };

  return (
    <div className="picker" ref={wrapRef}>
      <div className="picker-input">
        <Search size={16} className="muted-icon" />
        <input
          value={query}
          autoFocus={autoFocus}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (matches[0]) { onChange(matches[0].id); setQuery(''); setOpen(false); } else addNew();
            }
          }}
          placeholder="Search by name, phone or ID…"
          aria-label="Search customer"
        />
        <button type="button" className="btn btn-soft btn-sm" onClick={addNew}>
          <UserPlus size={15} /> New
        </button>
      </div>
      {open && (
        <div className="picker-menu">
          {matches.length === 0 ? (
            <button type="button" className="picker-option" onClick={addNew}>
              <UserPlus size={16} /> Add “{query.trim() || 'new customer'}” as a customer
            </button>
          ) : (
            matches.map((c) => (
              <button
                key={c.id}
                type="button"
                className="picker-option"
                onClick={() => { onChange(c.id); setQuery(''); setOpen(false); }}
              >
                <Avatar name={c.name} size="sm" />
                <span className="picker-option-main">
                  <strong>{c.name} <span className="mini-tag customer-id">{ids.get(c.id)}</span></strong>
                  <span>{[planLabel(c.id), c.phone, c.area].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
