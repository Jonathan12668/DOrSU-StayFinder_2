import { House } from 'lucide-react';

// Facebook-style photo mosaic block (rooms and house galleries).
//
// photos: [{ src, alt }] in display order (position 1 / cover first).
// Layout by count — 1: single tile; 2: side by side; 3: large left +
// two stacked right; 4: 2x2 grid; 5: two stacked left + three stacked
// right; 6+: same 5-tile layout with a "+N" overlay on the last tile
// (N = hidden photos). The whole block keeps a fixed aspect-ratio
// (default 4/3) so feed cards stay a consistent height at any width;
// tiles crop with object-fit: cover, gaps are 3px, and only the outer
// block is rounded. With no photos a tasteful placeholder renders
// instead (existing posts without photos keep working).
//
// onOpen(index) makes tiles real buttons that open a lightbox at the
// tapped photo; without it tiles are plain figures.
export default function PhotoMosaic({
  photos = [],
  aspect = '4 / 3',
  onOpen,
  placeholderLabel = 'No photos yet',
  className = '',
  eager = false,
}) {
  const total = photos.length;

  if (!total) {
    return (
      <div
        className={`sf-mosaic sf-mosaic-empty ${className}`.trim()}
        style={{ aspectRatio: aspect }}
        role="img"
        aria-label={placeholderLabel}
      >
        <House size={30} aria-hidden="true" />
        <span>{placeholderLabel}</span>
      </div>
    );
  }

  const visible = photos.slice(0, 5);
  const hidden = total - visible.length;
  const layout = Math.min(total, 5);

  return (
    <div
      className={`sf-mosaic sf-mosaic-${layout} ${className}`.trim()}
      style={{ aspectRatio: aspect }}
    >
      {visible.map((photo, index) => {
        const showMore = index === visible.length - 1 && hidden > 0;
        const img = (
          <>
            <img
              src={photo.src}
              alt={onOpen ? '' : photo.alt}
              loading={eager && index === 0 ? 'eager' : 'lazy'}
              decoding="async"
            />
            {showMore && (
              <span className="sf-mosaic-more" aria-hidden="true">+{hidden}</span>
            )}
          </>
        );
        if (!onOpen) {
          return (
            <span key={index} className="sf-mosaic-tile">
              {img}
            </span>
          );
        }
        return (
          <button
            key={index}
            type="button"
            className="sf-mosaic-tile sf-mosaic-tile-btn"
            onClick={() => onOpen(index)}
            aria-label={showMore ? `${photo.alt} — view all ${total} photos` : `${photo.alt} — view photo`}
          >
            {img}
          </button>
        );
      })}
    </div>
  );
}
