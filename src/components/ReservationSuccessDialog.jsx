import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';

// Success confirmation for a submitted reservation request. Rendered as a
// centered dialog on wider screens and a bottom sheet on phones (≤760px).
// Accessibility follows the app's ConfirmDialog pattern: role="dialog",
// aria-modal, labelled title, message in an aria-live region, Escape and
// backdrop dismissal, a Tab trap, initial focus on the primary action, and
// focus restoration handled by the parent's onClose (the submit button may
// have been replaced by the pending state, so the parent decides where
// focus lands).
export default function ReservationSuccessDialog({ open, roomName, propertyName, onClose }) {
  const dialogRef = useRef(null);
  const primaryRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const timer = window.setTimeout(() => primaryRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  if (!open) return null;

  function onKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || !dialogRef.current) return;
    const focusable = [...dialogRef.current.querySelectorAll(
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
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
    if (event.target === event.currentTarget) onClose();
  }

  return (
    <div className="sf-reserve-success-overlay" onMouseDown={onBackdropMouseDown} onKeyDown={onKeyDown}>
      <div
        ref={dialogRef}
        className="sf-reserve-success-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sf-reserve-success-title"
        aria-describedby="sf-reserve-success-message"
      >
        <div className="sf-confirm-icon sf-confirm-icon-success" aria-hidden="true">
          <CheckCircle2 size={28} />
        </div>
        <h2 id="sf-reserve-success-title">Reservation requested</h2>
        <p id="sf-reserve-success-message" className="sf-reserve-success-message" aria-live="polite">
          Your request for <strong>{roomName || 'your room'}</strong> at{' '}
          <strong>{propertyName || 'this property'}</strong> has been sent to the owner. We will
          notify you when they respond.
        </p>
        <div className="sf-reserve-success-actions">
          <Link ref={primaryRef} className="btn primary" to="/my-reservations">
            View my reservations
          </Link>
          <button type="button" className="btn ghost" onClick={onClose}>
            Keep browsing
          </button>
        </div>
      </div>
    </div>
  );
}
