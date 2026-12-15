import { useEffect, useMemo, useRef, useState } from 'react';
import { cropSourceRect } from '../lib/profileImages';

// Drag-to-reposition crop dialog. The parent owns file picking and the
// upload; this component renders the chosen image cover-fitted into a
// box of the target aspect, lets the user drag/zoom, and exports an
// exact-size WebP (JPEG fallback) blob via onConfirm.
export default function ImageCropDialog({
  file,
  aspect = 1,
  outputWidth = 512,
  outputHeight = 512,
  title = 'Reposition photo',
  confirmLabel = 'Use photo',
  onConfirm,
  onClose,
}) {
  const stageRef = useRef(null);
  const imgRef = useRef(null);
  const dragRef = useRef(null);
  const [stageW, setStageW] = useState(0);
  const [natural, setNatural] = useState(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [exporting, setExporting] = useState(false);
  const src = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);

  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);

  useEffect(() => {
    if (!src) return undefined;
    const img = new Image();
    img.onload = () => setNatural({ w: img.naturalWidth, h: img.naturalHeight });
    img.src = src;
    return undefined;
  }, [src]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    const measure = () => setStageW(el.clientWidth || 0);
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener('resize', measure);
    return () => { ro?.disconnect(); window.removeEventListener('resize', measure); };
  }, []);

  useEffect(() => {
    function onKey(event) { if (event.key === 'Escape') onClose(); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const stageH = stageW ? stageW / aspect : 0;
  const geometry = (natural && stageW)
    ? cropSourceRect({
        imgW: natural.w, imgH: natural.h, boxW: stageW, boxH: stageH,
        offsetX: offset.x, offsetY: offset.y, zoom,
      })
    : null;

  const imgStyle = (geometry && natural) ? {
    width: natural.w * geometry.eff,
    height: natural.h * geometry.eff,
    left: (stageW - natural.w * geometry.eff) / 2 + geometry.offsetX,
    top: (stageH - natural.h * geometry.eff) / 2 + geometry.offsetY,
  } : { display: 'none' };

  function onPointerDown(event) {
    dragRef.current = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function onPointerMove(event) {
    if (!dragRef.current) return;
    setOffset({
      x: dragRef.current.ox + (event.clientX - dragRef.current.x),
      y: dragRef.current.oy + (event.clientY - dragRef.current.y),
    });
  }

  function endDrag() { dragRef.current = null; }

  async function confirm() {
    if (!geometry || !imgRef.current || exporting) return;
    setExporting(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = outputWidth;
      canvas.height = outputHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(imgRef.current, geometry.sx, geometry.sy, geometry.sw, geometry.sh, 0, 0, outputWidth, outputHeight);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85))
        || await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
      if (blob) onConfirm(blob);
    } finally {
      setExporting(false);
    }
  }

  if (!file) return null;

  return (
    <div
      className="sf-crop-backdrop"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <section className="sf-crop-dialog" role="dialog" aria-modal="true" aria-labelledby="sf-crop-title">
        <h2 id="sf-crop-title">{title}</h2>
        <p className="muted">Drag the photo to reposition it, then check the framing.</p>
        <div
          ref={stageRef}
          className="sf-crop-stage"
          style={{ aspectRatio: String(aspect) }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          aria-label="Photo preview. Drag to reposition."
        >
          <img ref={imgRef} src={src} alt="" style={imgStyle} draggable={false} />
        </div>
        <label className="sf-crop-zoom">
          Zoom
          <input type="range" min="1" max="2.5" step="0.01" value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
        </label>
        <div className="sf-crop-actions">
          <button type="button" className="btn ghost" onClick={onClose} disabled={exporting}>Cancel</button>
          <button type="button" className="btn primary" onClick={confirm} disabled={exporting || !geometry}>
            {exporting ? 'Preparing…' : confirmLabel}
          </button>
        </div>
      </section>
    </div>
  );
}
