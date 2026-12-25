import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';

const EVERYDAY = ['T-shirt', 'Shirt', 'Pant', 'Jeans', 'Shorts', 'Kurtha', 'Sweater', 'Hoodie', 'Jacket', 'Undergarment', 'Socks (pair)', 'Towel', 'Bed sheet'];
const KIDS = ['T-shirt', 'Shirt', 'Pant', 'Shorts', 'Frock', 'School uniform', 'Baby suit', 'Sweater', 'Jacket', 'Socks (pair)', 'Towel'];
const MAX_KINDS = 50; // same limit as the server

const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

/** The box may be empty while typing. The last number counts until a new one is typed, and comes back when the box is left empty. */
function QtyInput({ qty, onChange, label }) {
  const [draft, setDraft] = useState(null);
  const type = (text) => {
    const n = Math.min(10000, Math.round(Number(text)));
    setDraft(n > 0 ? null : text);
    if (n > 0) onChange(n);
  };
  return <input type="number" min="1" value={draft ?? qty} onFocus={(e) => e.target.select()} onChange={(e) => type(e.target.value)} onBlur={() => setDraft(null)} aria-label={label} />;
}

/**
 * The clothes inside a wash by weight: value is [{ name, qty }]. Tap a name to add one, or type another.
 * They have no price; the wash is billed by its kg.
 */
export default function ClothesPicker({ value, onChange, service }) {
  const [other, setOther] = useState('');
  const names = /kid/i.test(service?.name ?? '') ? KIDS : EVERYDAY;

  const setQty = (name, qty) => onChange(qty > 0
    ? value.map((c) => (c.name === name ? { ...c, qty } : c))
    : value.filter((c) => c.name !== name));
  const add = (name) => {
    const found = value.find((c) => sameName(c.name, name));
    if (found) setQty(found.name, found.qty + 1);
    else if (value.length < MAX_KINDS) onChange([...value, { name, qty: 1 }]);
  };
  const addOther = () => {
    const name = other.trim();
    if (!name) return;
    add(name);
    setOther('');
  };

  return (
    <div className="clothes-picker">
      <div className="addon-row">
        {names.map((name) => (
          <button key={name} type="button" className={`chip chip-sm ${value.some((c) => sameName(c.name, name)) ? 'active' : ''}`} onClick={() => add(name)}>
            <Plus size={12} /> {name}
          </button>
        ))}
      </div>
      <div className="input-row">
        <input className="input input-sm" value={other} maxLength={60} onChange={(e) => setOther(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addOther()} placeholder="Other clothes, type the name" aria-label="Other clothes" />
        <button type="button" className="btn btn-sm" onClick={addOther}>Add</button>
      </div>
      {value.length > 0 && (
        <div className="clothes-list">
          {value.map((c) => (
            <div key={c.name} className="clothes-row">
              <span>{c.name}</span>
              <div className="stepper-input">
                <button type="button" onClick={() => setQty(c.name, c.qty - 1)} aria-label={`One less ${c.name}`}><Minus size={14} /></button>
                <QtyInput qty={c.qty} onChange={(n) => setQty(c.name, n)} label={`Number of ${c.name}`} />
                <button type="button" onClick={() => setQty(c.name, c.qty + 1)} aria-label={`One more ${c.name}`}><Plus size={14} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
