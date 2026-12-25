import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

// Escape closes only the top-most overlay, so stacked dialogs unwind one at a time.
function useEscape(open, onClose, ref) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      const all = document.querySelectorAll('.overlay');
      if (all[all.length - 1] === ref.current) {
        e.stopPropagation();
        onClose?.();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose, ref]);
}

let locks = 0;
function useBodyLock(open) {
  useEffect(() => {
    if (!open) return undefined;
    locks += 1;
    document.body.style.overflow = 'hidden';
    return () => {
      locks -= 1;
      if (locks <= 0) document.body.style.overflow = '';
    };
  }, [open]);
}

const labelOf = (title) => (typeof title === 'string' ? title : undefined);

export function Modal({ open, onClose, title, subtitle, size = 'md', children, footer, className = '', autoFocus = true }) {
  const overlayRef = useRef(null);
  const ref = useRef(null);
  useEscape(open, onClose, overlayRef);
  useBodyLock(open);

  useEffect(() => {
    if (!open || !autoFocus) return;
    const el = ref.current?.querySelector('input:not([type=hidden]):not([type=checkbox]), select, textarea');
    el?.focus();
  }, [open, autoFocus]);

  if (!open) return null;
  return createPortal(
    <div ref={overlayRef} className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div ref={ref} className={`modal modal-${size} ${className}`} role="dialog" aria-modal="true" aria-label={labelOf(title)}>
        <div className="modal-head">
          <div>
            <h2 className="modal-title">{title}</h2>
            {subtitle && <p className="modal-sub">{subtitle}</p>}
          </div>
          <button type="button" className="close-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

export function Drawer({ open, onClose, title, subtitle, children, footer, width = 560, headerExtra }) {
  const overlayRef = useRef(null);
  useEscape(open, onClose, overlayRef);
  useBodyLock(open);
  if (!open) return null;
  return createPortal(
    <div ref={overlayRef} className="overlay overlay-drawer" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <aside className="drawer" style={{ width: `min(${width}px, 100vw)` }} role="dialog" aria-modal="true" aria-label={labelOf(title)}>
        <div className="drawer-head">
          <div className="drawer-head-main">
            <h2 className="modal-title">{title}</h2>
            {subtitle && <div className="modal-sub">{subtitle}</div>}
          </div>
          {headerExtra}
          <button type="button" className="close-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-foot">{footer}</div>}
      </aside>
    </div>,
    document.body
  );
}
