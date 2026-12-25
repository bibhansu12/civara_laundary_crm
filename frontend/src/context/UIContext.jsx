import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-react';
import { Modal } from '../components/common/Modal';
import OrderModal from '../components/orders/OrderModal';
import CustomerDrawer from '../components/customers/CustomerDrawer';
import PaymentModal from '../components/orders/PaymentModal';
import CustomerFormModal from '../components/customers/CustomerFormModal';
import SubscribeModal from '../components/customers/SubscribeModal';

const UIContext = createContext(null);

const TOAST_ICON = { success: CheckCircle2, error: XCircle, warning: AlertTriangle, info: Info };

export function UIProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [dialog, setDialog] = useState(null); // { kind: 'confirm'|'prompt', ...opts, resolve }
  const [promptValue, setPromptValue] = useState('');
  const [orderId, setOrderId] = useState(null);
  const [orderTag, setOrderTag] = useState(''); // tag number to point out in the order window
  const [customerId, setCustomerId] = useState(null);
  const [payment, setPayment] = useState(null); // { orderId?, customerId?, mode }
  const [customerForm, setCustomerForm] = useState(null); // { customer?, onSaved? }
  const [subscribe, setSubscribe] = useState(null); // { customerId?, planId? }
  const toastId = useRef(0);

  const toast = useCallback((message, tone = 'success') => {
    toastId.current += 1;
    const id = toastId.current;
    setToasts((list) => [...list.slice(-3), { id, message, tone }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 3200);
  }, []);

  // Surface failed backend writes (permission, validation, conflict errors).
  useEffect(() => {
    const onApiError = (e) => toast(e.detail?.message || 'The server rejected that change.', 'error');
    window.addEventListener('civara:api-error', onApiError);
    return () => window.removeEventListener('civara:api-error', onApiError);
  }, [toast]);

  const confirm = useCallback((opts) => new Promise((resolve) => {
    setDialog({ kind: 'confirm', confirmLabel: 'Confirm', tone: 'danger', ...opts, resolve });
  }), []);

  const prompt = useCallback((opts) => new Promise((resolve) => {
    setPromptValue(opts.defaultValue ?? '');
    setDialog({ kind: 'prompt', confirmLabel: 'Save', ...opts, resolve });
  }), []);

  const closeDialog = (result) => {
    dialog?.resolve(result);
    setDialog(null);
  };

  const value = useMemo(() => ({
    toast,
    confirm,
    prompt,
    openOrder: (id, tag = '') => { setOrderId(id); setOrderTag(tag); },
    closeOrder: () => setOrderId(null),
    openCustomer: (id) => setCustomerId(id),
    closeCustomer: () => setCustomerId(null),
    openPayment: (opts) => setPayment({ mode: 'order', ...opts }),
    openCustomerForm: (opts = {}) => setCustomerForm(opts),
    openSubscribe: (opts = {}) => setSubscribe(opts),
  }), [toast, confirm, prompt]);

  return (
    <UIContext.Provider value={value}>
      {children}

      {orderId && <OrderModal key={orderId} orderId={orderId} tag={orderTag} onClose={() => setOrderId(null)} />}
      {customerId && <CustomerDrawer key={customerId} customerId={customerId} onClose={() => setCustomerId(null)} />}
      {payment && <PaymentModal {...payment} onClose={() => setPayment(null)} />}
      {customerForm && <CustomerFormModal {...customerForm} onClose={() => setCustomerForm(null)} />}
      {subscribe && <SubscribeModal {...subscribe} onClose={() => setSubscribe(null)} />}

      <Modal
        open={Boolean(dialog)}
        onClose={() => closeDialog(dialog?.kind === 'prompt' ? null : dialog?.dismissValue === undefined ? false : dialog.dismissValue)}
        title={dialog?.title ?? ''}
        size="sm"
        footer={
          <>
            <button type="button" className="btn" onClick={() => closeDialog(dialog?.kind === 'prompt' ? null : false)}>
              {dialog?.cancelLabel ?? 'Cancel'}
            </button>
            <button
              type="button"
              className={`btn ${dialog?.tone === 'danger' ? 'btn-danger' : 'btn-primary'}`}
              disabled={dialog?.kind === 'prompt' && dialog?.required && !promptValue.trim()}
              onClick={() => closeDialog(dialog?.kind === 'prompt' ? promptValue.trim() : true)}
            >
              {dialog?.confirmLabel}
            </button>
          </>
        }
      >
        {dialog?.message && <p className="dialog-text">{dialog.message}</p>}
        {dialog?.kind === 'prompt' && (
          <div className="field" style={{ marginTop: dialog?.message ? 12 : 0 }}>
            {dialog.label && <label htmlFor="ui-prompt">{dialog.label}</label>}
            <input
              id="ui-prompt"
              className="input"
              value={promptValue}
              placeholder={dialog.placeholder}
              onChange={(e) => setPromptValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (!dialog.required || promptValue.trim())) closeDialog(promptValue.trim());
              }}
            />
          </div>
        )}
      </Modal>

      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => {
          const Icon = TOAST_ICON[t.tone] ?? Info;
          return (
            <div key={t.id} className={`toast toast-${t.tone}`}>
              <Icon size={18} />
              <span>{t.message}</span>
              <button type="button" aria-label="Dismiss" onClick={() => setToasts((l) => l.filter((x) => x.id !== t.id))}>
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </UIContext.Provider>
  );
}

export function useUI() {
  const ctx = useContext(UIContext);
  if (!ctx) throw new Error('useUI must be used within UIProvider');
  return ctx;
}
