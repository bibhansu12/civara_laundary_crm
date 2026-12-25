import { ONLINE_METHODS, PAYMENT_METHODS } from '../../utils/constants';
import { formatCurrency } from '../../utils/format';

/**
 * Payment method buttons: Cash, Online and (unless noWallet) Wallet.
 * Online opens a second row to choose eSewa, Khalti or Bank transfer; the saved method is that key.
 */
export default function MethodPicker({ value, onChange, noWallet = false, wallet = null, small = false }) {
  const online = ONLINE_METHODS.includes(value);
  const top = [
    { key: 'cash', label: 'Cash' },
    { key: 'online', label: 'Online' },
    ...(noWallet ? [] : [{ key: 'wallet', label: 'Wallet' }]),
  ];
  const grid = `method-grid${small ? ' method-grid-sm' : ''}`;
  return (
    <div className="method-picker">
      <div className={grid}>
        {top.map((m) => {
          const active = m.key === 'online' ? online : value === m.key;
          const isWallet = m.key === 'wallet';
          return (
            <button
              key={m.key}
              type="button"
              className={`method-btn ${active ? 'active' : ''}`}
              onClick={() => onChange(m.key === 'online' ? (online ? value : ONLINE_METHODS[0]) : m.key)}
              disabled={isWallet && wallet !== null && wallet <= 0}
              title={isWallet && wallet !== null ? `Wallet balance ${formatCurrency(wallet)}` : undefined}
            >
              {m.label}
              {isWallet && wallet !== null && <small>{formatCurrency(wallet)}</small>}
            </button>
          );
        })}
      </div>
      {online && (
        <div className={`${grid} method-sub`} role="group" aria-label="Online payment">
          {PAYMENT_METHODS.filter((m) => m.online).map((m) => (
            <button key={m.key} type="button" className={`method-btn ${value === m.key ? 'active' : ''}`} onClick={() => onChange(m.key)}>
              {m.key === 'bank' ? 'Bank' : m.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
