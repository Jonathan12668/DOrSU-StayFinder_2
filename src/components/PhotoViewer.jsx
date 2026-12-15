import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ImageOff, X } from 'lucide-react';

/**
 * Full-screen photo viewer for the property gallery.
 * Keyboard: ←/→ navigate, Esc closes. Swipe left/right moves between
 * photos; pinch (two fingers) zooms (scale 1–4) and one finger pans.
 * Focus is trapped among the viewer's buttons and restored to the opener on close.
 */
export default function PhotoViewer({ photos, index, title, onClose, onNavigate }) {
  const [broken, setBroken] = useState(() => new Set());
  const [zoom, setZoom] = useState({ scale: 1, x: 0, y: 0 });
  const viewerRef = useRef(null);
  const returnFocusRef = useRef(null);
  // Gesture tracking for swipe / pinch / pan.
  const lastPoint = useRef(null);
  const pinchRef = useRef(null);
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

  // A new photo always starts unzoomed.
  useEffect(() => {
    setZoom({ scale: 1, x: 0, y: 0 });
    pinchRef.current = null;
    lastPoint.current = null;
  }, [safeIndex]);

  function onTouchStart(event) {
    const touch = event.touches[0];
    if (!touch) return;
    if (event.touches.length === 2) {
      const [a, b] = event.touches;
      pinchRef.current = {
        dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
        scale: zoom.scale,
      };
    }
    lastPoint.current = { x: touch.clientX, y: touch.clientY, time: Date.now() };
  }

  function onTouchMove(event) {
    if (event.touches.length === 2 && pinchRef.current) {
      const [a, b] = event.touches;
      const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1;
      const scale = Math.min(4, Math.max(1, pinchRef.current.scale * (dist / pinchRef.current.dist)));
      setZoom((prev) => ({ ...prev, scale }));
      return;
    }
    if (zoom.scale <= 1 || !lastPoint.current || !event.touches[0]) return;
    const touch = event.touches[0];
    const dx = touch.clientX - lastPoint.current.x;
    const dy = touch.clientY - lastPoint.current.y;
    lastPoint.current = { x: touch.clientX, y: touch.clientY, time: Date.now() };
    setZoom((prev) => ({ ...prev, x: prev.x + dx, y: prev.y + dy }));
  }

  function onTouchEnd(event) {
    const endedPinch = pinchRef.current !== null;
    pinchRef.current = null;
    if (endedPinch || zoom.scale > 1) {
      lastPoint.current = null;
      return;
    }
    const touch = event.changedTouches[0];
    const start = lastPoint.current;
    lastPoint.current = null;
    if (!touch || !start || count < 2) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const quick = Date.now() - start.time < 600;
    if (quick && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      onNavigate(dx < 0 ? (safeIndex + 1) % count : (safeIndex - 1 + count) % count);
    }
  }

  function toggleZoom() {
    setZoom((prev) => (prev.scale > 1 ? { scale: 1, x: 0, y: 0 } : { scale: 2.2, x: 0, y: 0 }));
  }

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
              className={`sf-photo-viewer-media${zoom.scale > 1 ? ' is-zoomed' : ''}`}
              src={src}
              alt={`${title} — photo ${safeIndex + 1} of ${count}`}
              style={{ transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})` }}
              draggable={false}
              onTouchStart={onTouchStart}
              onTouchMove={onTouchMove}
              onTouchEnd={onTouchEnd}
              onDoubleClick={toggleZoom}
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
        <p className="sf-photo-viewer-hint">Use ← → arrow keys to browse, Esc to close. On touch screens, swipe to browse, pinch or double-tap to zoom.</p>
      </section>
    </div>
  );
}
