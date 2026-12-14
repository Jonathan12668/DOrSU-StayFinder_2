import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Info, Loader2, ShieldCheck } from 'lucide-react';

// Single reusable confirmation modal for the whole app (replaces every
// native browser confirmation/alert/prompt dialog). Usage:
//
//   const { confirm } = useConfirm();
//   await confirm({
//     title: 'Delete this listing?',
//     message: <>Delete <strong>{name}</strong>? This cannot be undone.</>,
//     confirmLabel: 'Delete listing',
//     tone: 'danger',               // 'default' | 'danger' | 'success'
//     requireReason: true,          // optional textarea, validated non-empty
//     reasonLabel: 'Reason',
//     action: async (reason) => { ...existing work... },  // optional
//   });
//
// Without `action`, confirm() resolves true (or the reason string / null
// when requireReason is set). With `action`, the confirm button shows a
// loading state and both buttons are disabled while it runs; the promise
// resolves true only after the action completes (false on cancel). If the
// action throws, the dialog stays open and shows the error inline.
const ConfirmContext = createContext(null);

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm must be used within <ConfirmProvider>.');
  return ctx;
}

const TONE_ICONS = { danger: AlertTriangle, success: ShieldCheck, default: Info };

export function ConfirmProvider({ children }) {
  const [current, setCurrent] = useState(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [actionError, setActionError] = useState('');

  const resolveRef = useRef(null);
  const prevFocusRef = useRef(null);
  const dialogRef = useRef(null);
  const confirmBtnRef = useRef(null);
  const cancelBtnRef = useRef(null);
  const reasonRef = useRef(null);

  const finish = useCallback((value) => {
    const resolve = resolveRef.current;
    resolveRef.current = null;
    setCurrent(null);
    setBusy(false);
    setReason('');
    setReasonError('');
    setActionError('');
    resolve?.(value);
    const prev = prevFocusRef.current;
    if (prev && typeof prev.focus === 'function') {
      window.setTimeout(() => prev.focus(), 0);
    }
  }, []);

  const confirm = useCallback((opts = {}) => new Promise((resolve) => {
    prevFocusRef.current = document.activeElement;
    resolveRef.current = resolve;
    setBusy(false);
    setReason('');
    setReasonError('');
    setActionError('');
    setCurrent({
      title: opts.title || 'Are you sure?',
      message: opts.message || '',
      details: opts.details || null,
      confirmLabel: opts.confirmLabel || 'Confirm',
      cancelLabel: opts.cancelLabel || 'Cancel',
      tone: ['danger', 'success'].includes(opts.tone) ? opts.tone : 'default',
      requireReason: Boolean(opts.requireReason),
      reasonLabel: opts.reasonLabel || 'Reason',
      reasonPlaceholder: opts.reasonPlaceholder || '',
      action: typeof opts.action === 'function' ? opts.action : null,
    });
  }), []);

  const cancel = useCallback(() => {
    if (busy || !resolveRef.current) return;
    finish(false);
  }, [busy, finish]);

  const handleConfirm = useCallback(async () => {
    if (busy || !current) return;
    const reasonValue = reason.trim();
    if (current.requireReason && !reasonValue) {
      setReasonError(`Please enter ${current.reasonLabel.toLowerCase()}.`);
      reasonRef.current?.focus();
      return;
    }
    if (current.action) {
      setBusy(true);
      setActionError('');
      try {
        await current.action(current.requireReason ? reasonValue : undefined);
      } catch (error) {
        setBusy(false);
        setActionError(error?.message || 'Something went wrong. Please try again.');
        return;
      }
    }
    finish(current.requireReason ? reasonValue : true);
  }, [busy, current, reason, finish]);

  // Move focus into the dialog when it opens.
  useEffect(() => {
    if (!current) return undefined;
    const timer = window.setTimeout(() => {
      if (current.requireReason) reasonRef.current?.focus();
      else if (current.tone === 'danger') cancelBtnRef.current?.focus();
      else confirmBtnRef.current?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [current]);

  function onKeyDown(event) {
    if (event.key === 'Escape') {
      if (!busy) {
        event.preventDefault();
        cancel();
      }
      return;
    }
    if (event.key !== 'Tab' || !dialogRef.current) return;
    const focusable = [...dialogRef.current.querySelectorAll(
      'button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )].filter((el) => el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function onBackdropMouseDown(event) {
    if (event.target === event.currentTarget && !busy) cancel();
  }

  const value = useMemo(() => ({ confirm }), [confirm]);

  const Icon = current ? (TONE_ICONS[current.tone] || Info) : Info;

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      {current && (
        <div className="sf-confirm-overlay" onMouseDown={onBackdropMouseDown} onKeyDown={onKeyDown}>
          <div
            ref={dialogRef}
            className="sf-confirm-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sf-confirm-title"
            aria-describedby="sf-confirm-message"
          >
            <div className={`sf-confirm-icon sf-confirm-icon-${current.tone}`} aria-hidden="true">
              <Icon size={22} />
            </div>
            <h2 id="sf-confirm-title" className="sf-confirm-title">{current.title}</h2>
            <div id="sf-confirm-message" className="sf-confirm-message">{current.message}</div>
            {current.details && <div className="sf-confirm-details">{current.details}</div>}
            {current.requireReason && (
              <label className="sf-confirm-reason" htmlFor="sf-confirm-reason-input">
                <span>{current.reasonLabel} <span aria-hidden="true">*</span></span>
                <textarea
                  id="sf-confirm-reason-input"
                  ref={reasonRef}
                  rows={3}
                  maxLength={500}
                  value={reason}
                  disabled={busy}
                  placeholder={current.reasonPlaceholder}
                  aria-invalid={Boolean(reasonError)}
                  aria-describedby={reasonError ? 'sf-confirm-reason-error' : undefined}
                  onChange={(event) => { setReason(event.target.value); if (reasonError) setReasonError(''); }}
                />
              </label>
            )}
            {reasonError && (
              <p id="sf-confirm-reason-error" className="sf-confirm-error" role="alert">{reasonError}</p>
            )}
            {actionError && (
              <p className="sf-confirm-error" role="alert">{actionError}</p>
            )}
            <div className="sf-confirm-actions">
              <button
                type="button"
                ref={cancelBtnRef}
                className="sf-confirm-btn sf-confirm-btn-cancel"
                disabled={busy}
                onClick={cancel}
              >
                {current.cancelLabel}
              </button>
              <button
                type="button"
                ref={confirmBtnRef}
                className={`sf-confirm-btn sf-confirm-btn-${current.tone}`}
                disabled={busy}
                onClick={handleConfirm}
              >
                {busy ? (
                  <span className="sf-confirm-busy">
                    <Loader2 className="sf-confirm-spinner" size={16} aria-hidden="true" /> Working…
                  </span>
                ) : current.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}
