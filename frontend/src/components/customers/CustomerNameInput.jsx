import { useEffect, useRef, useState } from 'react';
import { useStore } from '../../context/StoreContext';

/**
 * A name box that lists saved customers whose name matches what is typed,
 * so staff can see the name is already used (and pick that customer).
 */
export default function CustomerNameInput({ value, onChange, onPick, excludeId, ...props }) {
  const { db } = useStore();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const query = value.trim().toLowerCase();
  const matches = query.length < 2 ? [] : db.customers
    .filter((c) => c.id !== excludeId && c.name?.toLowerCase().includes(query))
    .sort((a, b) => Number(!a.name.toLowerCase().startsWith(query)) - Number(!b.name.toLowerCase().startsWith(query)))
    .slice(0, 6);

  useEffect(() => {
    const close = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  return (
    <div className="picker" ref={wrapRef}>
      <input
        className="input"
        autoComplete="off"
        value={value}
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}
        {...props}
      />
      {open && matches.length > 0 && (
        <div className="picker-menu">
          <div className="picker-menu-note">Already saved with this name</div>
          {matches.map((c) => (
            <button
              key={c.id}
              type="button"
              className="picker-option"
              onClick={() => { onPick(c); setOpen(false); }}
            >
              <span className="picker-option-main">
                <strong>{c.name}</strong>
                <span>{[c.phone || 'No phone', c.area || c.address].filter(Boolean).join(' · ')}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
