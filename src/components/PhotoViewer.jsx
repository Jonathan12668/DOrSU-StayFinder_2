import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ImageOff, X } from 'lucide-react';

/**
 * Full-screen photo viewer for the property gallery.
 * Keyboard: ←/→ navigate, Esc closes. Focus is trapped among the
 * viewer's buttons and restored to the opener on close.
 */
export default function PhotoViewer({ photos, index, title, onClose, onNavigate }) {
  const [broken, setBroken] = useState(() => new Set());
  const viewerRef = useRef(null);
  const returnFocusRef = useRef(null);
  const count = photos.length;
  const safeIndex = Math.min(Math.max(index, 0), Math.max(count - 1, 0));

  useEffect(() => {
    returnFocusRef.current = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const keyHandler = event => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowRight') onNavigate((safeIndex + 1) % count);
      if (event.key === 'ArrowLeft') onNavigate((safeIndex - 1 + count) % count);
      if (event.key === 'Tab') {
        const focusable = viewerRef.current?.querySelectorAll('button:not([disabled])');
        if (!focusable?.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', keyHandler);
    viewerRef.current?.querySelector('[data-viewer-close]')?.focus();
    return () => {
      document.removeEventListener('keydown', keyHandler);
      document.body.style.overflow = prevOverflow;
      returnFocusRef.current?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, safeIndex]);

  if (!count) return null;
  const src = photos[safeIndex];
  const isBroken = broken.has(src);

  return (
    <div className="sf-photo-viewer-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <section
        ref={viewerRef}
        className="sf-photo-viewer"
        role="dialog"
        aria-modal="true"
        aria-label={`Photo viewer — ${title}`}
      >
        <div className="sf-photo-viewer-head">
          <span aria-live="polite">{safeIndex + 1} / {count}</span>
          <button type="button" data-viewer-close className="sf-photo-viewer-btn" onClick={onClose} aria-label="Close photo viewer">
            <X size={22} />
          </button>
        </div>
        <div className="sf-photo-viewer-stage">
          <button
            type="button"
            className="sf-photo-viewer-btn sf-photo-viewer-nav"
            onClick={() => onNavigate((safeIndex - 1 + count) % count)}
            aria-label="Previous photo"
            disabled={count < 2}
          >
            <ChevronLeft size={26} />
          </button>
          {isBroken ? (
            <div className="sf-photo-viewer-broken" role="img" aria-label="Photo failed to load">
              <ImageOff size={44} />
              <span>This photo could not be loaded.</span>
            </div>
          ) : (
            <img
              src={src}
              alt={`${title} — photo ${safeIndex + 1} of ${count}`}
              onError={() => setBroken(prev => new Set(prev).add(src))}
            />
          )}
          <button
            type="button"
            className="sf-photo-viewer-btn sf-photo-viewer-nav"
            onClick={() => onNavigate((safeIndex + 1) % count)}
            aria-label="Next photo"
            disabled={count < 2}
          >
            <ChevronRight size={26} />
          </button>
        </div>
        <p className="sf-photo-viewer-hint">Use ← → arrow keys to browse, Esc to close.</p>
      </section>
    </div>
  );
}
