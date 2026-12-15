import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  ChevronLeft, ChevronRight, ImagePlus, Loader2, RotateCcw, Star, X,
} from 'lucide-react';
import { useConfirm } from './ConfirmDialog';
import { supabase } from '../lib/supabase';
import { friendlyError } from '../lib/errorMessage';
import {
  MAX_ROOM_PHOTOS, ROOM_PHOTO_ACCEPT, compressImage, uploadObjectWithProgress, validateImageFile,
} from '../lib/imageProcessing';
import { ROOM_PHOTOS_BUCKET, roomPhotoUrl } from '../lib/roomPhotos';

// Owner room-photo picker used inside the Workspace room form (design A).
//
// Behaviour:
// - Picks are compressed and held locally (staged) — nothing uploads
//   until the parent form saves, so abandoning the form creates no
//   orphan files. On save the parent calls
//   ref.uploadStagedAndPersist(roomId): staged files upload one by one
//   (per-photo progress), then photo rows are rewritten in order.
// - Existing (already-saved) photos can be removed immediately
//   (row + storage file, after confirmation) or reordered; reordering
//   is persisted on the next save. Position 1 is the cover ("Make cover").
// - The parent remounts/re-sessions this component via `sessionKey`
//   when switching between "new room" and editing a specific room;
//   `existingPhotos` is read at session start.
let itemUid = 0;
const nextItemKey = () => `room-photo-${++itemUid}`;

function newStoragePath(propertyId, roomId, contentType) {
  const ext = contentType === 'image/webp' ? 'webp' : 'jpg';
  const unique = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${propertyId}/${roomId}/${unique}.${ext}`;
}

const RoomPhotoUploader = forwardRef(function RoomPhotoUploader(
  { propertyId, roomId = null, existingPhotos = [], sessionKey = 0, disabled = false, onItemsChange },
  ref,
) {
  const { confirm } = useConfirm();
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [dragIndex, setDragIndex] = useState(null);
  const inputRef = useRef(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // (Re)initialise from saved photos when the parent starts a new
  // "session" (new room, or editing a different room).
  useEffect(() => {
    setError('');
    setItems((existingPhotos || []).map((row) => ({
      key: nextItemKey(),
      kind: 'existing',
      id: row.id,
      storagePath: row.storage_path || row.storagePath,
      url: row.url || roomPhotoUrl(row.storage_path || row.storagePath),
      status: 'ready',
      progress: 0,
    })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionKey]);

  // Report count/upload state so the parent can block Post mid-upload.
  useEffect(() => {
    onItemsChange?.({
      count: items.length,
      uploading: items.some((i) => i.status === 'uploading') || compressing,
    });
  }, [items, compressing, onItemsChange]);

  // Revoke staged preview URLs on unmount.
  useEffect(() => () => {
    itemsRef.current.forEach((item) => {
      if (item.kind === 'staged' && item.url?.startsWith('blob:')) URL.revokeObjectURL(item.url);
    });
  }, []);

  function patchItem(key, patch) {
    setItems((current) => current.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  }

  async function addFiles(fileList) {
    const files = [...(fileList || [])];
    if (!files.length || disabled) return;
    setError('');
    let count = itemsRef.current.length;
    setCompressing(true);
    try {
      for (const file of files) {
        if (count >= MAX_ROOM_PHOTOS) {
          setError(`You can add up to ${MAX_ROOM_PHOTOS} photos.`);
          break;
        }
        const validationError = validateImageFile(file);
        if (validationError) {
          setError(validationError);
          continue;
        }
        try {
          const compressed = await compressImage(file);
          const item = {
            key: nextItemKey(),
            kind: 'staged',
            id: null,
            storagePath: null,
            url: URL.createObjectURL(compressed.blob),
            blob: compressed.blob,
            contentType: compressed.contentType,
            status: 'ready',
            progress: 0,
          };
          setItems((current) => [...current, item]);
          count += 1;
        } catch (compressError) {
          setError(friendlyError(compressError, 'That photo could not be processed. Please try another one.'));
        }
      }
    } finally {
      setCompressing(false);
    }
  }

  function moveItem(index, target) {
    setItems((current) => {
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  }

  async function removeItem(index) {
    const item = itemsRef.current[index];
    if (!item || disabled) return;
    if (item.kind === 'staged') {
      if (item.url?.startsWith('blob:')) URL.revokeObjectURL(item.url);
      setItems((current) => current.filter((i) => i.key !== item.key));
      return;
    }
    const ok = await confirm({
      title: 'Delete this photo?',
      tone: 'danger',
      confirmLabel: 'Delete photo',
      message: 'The photo will be removed from this room.',
    });
    if (!ok || !supabase) return;
    setError('');
    try {
      const { error: deleteError } = await supabase.from('room_photos').delete().eq('id', item.id);
      if (deleteError) throw deleteError;
      if (item.storagePath) {
        await supabase.storage.from(ROOM_PHOTOS_BUCKET).remove([item.storagePath]).catch(() => {});
      }
      setItems((current) => current.filter((i) => i.key !== item.key));
    } catch (err) {
      setError(friendlyError(err, 'Unable to delete that photo.'));
    }
  }

  // Upload every staged file that has no storage path yet, then rewrite
  // the room's photo rows in the current item order (position 1 =
  // cover). Throws on the first failure; already-uploaded files keep
  // their paths so a retry only re-uploads what failed.
  async function uploadStagedAndPersist(targetRoomId) {
    if (!targetRoomId) throw new Error('Save the room first, then add its photos.');
    if (!supabase) throw new Error('Photo storage is not available right now.');
    const snapshot = itemsRef.current.map((i) => ({ ...i }));

    for (const entry of snapshot) {
      if (entry.kind !== 'staged' || entry.storagePath) continue;
      patchItem(entry.key, { status: 'uploading', progress: 0 });
      const path = newStoragePath(propertyId, targetRoomId, entry.contentType);
      try {
        await uploadObjectWithProgress({
          bucket: ROOM_PHOTOS_BUCKET,
          path,
          blob: entry.blob,
          contentType: entry.contentType,
          onProgress: (fraction) => patchItem(entry.key, { progress: fraction }),
        });
      } catch (uploadError) {
        patchItem(entry.key, { status: 'failed', progress: 0 });
        throw uploadError;
      }
      entry.storagePath = path;
      patchItem(entry.key, { storagePath: path, url: roomPhotoUrl(path), status: 'done', progress: 1 });
    }

    // Prefer the latest rendered state (covers a reorder that landed
    // mid-upload), falling back to the snapshot's uploaded paths.
    const rendered = itemsRef.current;
    const finalItems = rendered.length === snapshot.length
      ? rendered.map((item, i) => ({ ...item, storagePath: item.storagePath || snapshot[i].storagePath }))
      : snapshot;
    const { error: deleteError } = await supabase.from('room_photos').delete().eq('room_id', targetRoomId);
    if (deleteError) throw deleteError;
    if (finalItems.length) {
      const rows = finalItems.map((item, index) => ({
        room_id: targetRoomId,
        storage_path: item.storagePath,
        position: index + 1,
      }));
      const { data, error: insertError } = await supabase.from('room_photos').insert(rows).select('id,position');
      if (insertError) throw insertError;
      const idByPosition = new Map((data || []).map((r) => [r.position, r.id]));
      setItems((current) => current.map((item, index) => ({
        ...item,
        id: idByPosition.get(index + 1) || item.id,
        kind: item.storagePath ? 'existing' : item.kind,
        status: 'ready',
        progress: 0,
      })));
    }
  }

  useImperativeHandle(ref, () => ({
    uploadStagedAndPersist,
    hasUnuploaded: () => itemsRef.current.some((i) => i.kind === 'staged' && !i.storagePath),
  }));

  const atLimit = items.length >= MAX_ROOM_PHOTOS;

  function onDrop(event) {
    event.preventDefault();
    setDragActive(false);
    addFiles(event.dataTransfer?.files);
  }

  return (
    <div className="sf-room-photo-uploader">
      <div
        className={`sf-room-photo-dropzone${dragActive ? ' is-dragover' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
        onDragLeave={() => setDragActive(false)}
        onDrop={onDrop}
      >
        <ImagePlus size={22} aria-hidden="true" />
        <span><strong>Drag &amp; drop photos here</strong> or</span>
        <button
          type="button"
          className="btn primary"
          disabled={disabled || atLimit || compressing}
          onClick={() => inputRef.current?.click()}
        >
          {compressing ? <Loader2 size={16} className="sf-spin" aria-hidden="true" /> : <ImagePlus size={16} aria-hidden="true" />}
          {atLimit ? 'Photo limit reached' : 'Add photos'}
        </button>
        <small>JPG, PNG or WebP · 5 MB max each · auto-compressed</small>
        <input
          ref={inputRef}
          type="file"
          accept={ROOM_PHOTO_ACCEPT}
          multiple
          className="sf-avatar-input"
          aria-label="Add room photos"
          onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }}
        />
      </div>

      <div className="sf-room-photo-meta" aria-live="polite">
        <span className="sf-room-photo-count">{items.length} / {MAX_ROOM_PHOTOS} photos</span>
        <span className="sf-room-photo-hint">
          {atLimit
            ? `You can add up to ${MAX_ROOM_PHOTOS} photos.`
            : 'First photo is the cover — drag to reorder, or use “Make cover”.'}
        </span>
      </div>

      {error && <p className="sf-location-message" role="alert">{error}</p>}

      {items.length > 0 && (
        <div className="sf-room-photo-grid">
          {items.map((item, index) => (
            <figure
              key={item.key}
              className={`sf-room-photo-thumb${dragIndex === index ? ' is-dragging' : ''}`}
              draggable={!disabled}
              onDragStart={() => setDragIndex(index)}
              onDragEnd={() => setDragIndex(null)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); if (dragIndex !== null && dragIndex !== index) moveItem(dragIndex, index); setDragIndex(null); }}
            >
              <img src={item.url} alt={`Room photo ${index + 1}`} loading="lazy" draggable={false} />
              {index === 0 && <span className="sf-room-photo-cover-badge">Cover</span>}
              <button
                type="button"
                className="sf-room-photo-remove"
                disabled={disabled || item.status === 'uploading'}
                onClick={() => removeItem(index)}
                aria-label={`Remove photo ${index + 1}`}
              >
                <X size={14} aria-hidden="true" />
              </button>
              {item.status === 'uploading' && (
                <span className="sf-room-photo-progress" role="status" aria-label="Uploading">
                  <i style={{ width: `${Math.round((item.progress || 0) * 100)}%` }} />
                </span>
              )}
              {item.status === 'failed' && (
                <span className="sf-room-photo-failed">
                  Upload failed
                  <button
                    type="button"
                    disabled={disabled || !roomId}
                    onClick={() => uploadStagedAndPersist(roomId).catch((err) => setError(friendlyError(err, 'Upload failed. Please retry.')))}
                  >
                    <RotateCcw size={13} aria-hidden="true" /> Retry
                  </button>
                </span>
              )}
              <figcaption className="sf-room-photo-actions">
                <button type="button" disabled={disabled || index === 0} onClick={() => moveItem(index, index - 1)} aria-label={`Move photo ${index + 1} earlier`}>
                  <ChevronLeft size={15} aria-hidden="true" />
                </button>
                <button type="button" disabled={disabled || index === items.length - 1} onClick={() => moveItem(index, index + 1)} aria-label={`Move photo ${index + 1} later`}>
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
                {index > 0 && (
                  <button
                    type="button"
                    className="sf-room-photo-make-cover"
                    disabled={disabled}
                    onClick={() => moveItem(index, 0)}
                    aria-label={`Make photo ${index + 1} the cover photo`}
                  >
                    <Star size={13} aria-hidden="true" /> Make cover
                  </button>
                )}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </div>
  );
});

export default RoomPhotoUploader;
