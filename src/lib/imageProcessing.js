// Client-side image validation, compression and upload helpers for room
// photos (owner upload flow). Files are validated before compression
// (type/size rules match the `property-photos` storage bucket), then
// re-encoded smaller — longest edge 1600px, WebP ~0.8 quality (JPEG
// fallback) — so storage and mobile data stay low. Originals are never
// uploaded.
import { supabase } from './supabase';

export const MAX_ROOM_PHOTOS = 6;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_LONG_EDGE = 1600;
export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const ROOM_PHOTO_ACCEPT = ACCEPTED_IMAGE_TYPES.join(',');

// Friendly, user-facing validation error, or null when the file is fine.
export function validateImageFile(file) {
  if (!file) return 'Please choose a photo to add.';
  if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
    return 'Photos must be JPG, PNG or WebP images.';
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return 'Each photo must be 5 MB or smaller.';
  }
  return null;
}

// Dimensions after fitting inside maxEdge x maxEdge (never upscales).
export function resizedDimensions(width, height, maxEdge = MAX_LONG_EDGE) {
  const w = Math.max(1, Math.round(Number(width) || 0));
  const h = Math.max(1, Math.round(Number(height) || 0));
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
    scaled: scale < 1,
  };
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

// Compress one picked file to a storable blob. Prefers WebP; falls back
// to JPEG where WebP encoding is unavailable (toBlob yields null or a
// different type), then to PNG as a last resort. Returns
// { blob, contentType, width, height }.
export async function compressImage(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const { width, height } = resizedDimensions(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This photo could not be processed on this device.');
    ctx.drawImage(bitmap, 0, 0, width, height);

    const webp = await canvasToBlob(canvas, 'image/webp', 0.8);
    if (webp && webp.type === 'image/webp') {
      return { blob: webp, contentType: 'image/webp', width, height };
    }
    const jpeg = await canvasToBlob(canvas, 'image/jpeg', 0.82);
    if (jpeg) return { blob: jpeg, contentType: 'image/jpeg', width, height };
    const png = await canvasToBlob(canvas, 'image/png');
    if (png) return { blob: png, contentType: 'image/png', width, height };
    throw new Error('This photo could not be compressed. Please try a different photo.');
  } finally {
    bitmap.close?.();
  }
}

// Upload one object to Supabase Storage over XHR so callers get real
// byte-progress callbacks (the supabase-js upload() API has none).
// Resolves on HTTP 2xx; rejects with a friendly Error otherwise.
// `onProgress(fraction 0..1)` is optional.
export async function uploadObjectWithProgress({ bucket, path, blob, contentType, onProgress }) {
  if (!supabase) throw new Error('Photo storage is not available right now.');
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (sessionError || !accessToken) {
    throw new Error('Your session has expired. Please sign in again and retry.');
  }
  const baseUrl = String(supabase.supabaseUrl || '').replace(/\/$/, '');
  const apiKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() || '';
  const url = `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${path
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`;

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    if (apiKey) xhr.setRequestHeader('apikey', apiKey);
    xhr.setRequestHeader('Content-Type', contentType || blob.type || 'application/octet-stream');
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(1);
        resolve();
        return;
      }
      let detail = '';
      try {
        detail = JSON.parse(xhr.responseText || '{}')?.message || '';
      } catch { /* non-JSON error body */ }
      reject(new Error(
        /bucket not found/i.test(detail)
          ? 'Photo storage is not set up yet. Run the storage migrations in the SQL Editor, then try again.'
          : detail || `Upload failed (${xhr.status}). Please retry.`,
      ));
    };
    xhr.onerror = () => reject(new Error('Could not reach photo storage. Please check your connection and retry.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    xhr.send(blob);
  });
}
