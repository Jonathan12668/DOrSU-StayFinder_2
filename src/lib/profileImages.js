// Helpers for profile avatar/cover editing: crop geometry, highlight
// list parsing, and Storage uploads (reusing the room-photo transport).
import { supabase } from './supabase';
import { uploadObjectWithProgress, validateImageFile } from './imageProcessing';

export { validateImageFile };

export const AVATAR_OUTPUT = { width: 512, height: 512 };
export const COVER_OUTPUT = { width: 1500, height: 500 };
export const MAX_HIGHLIGHTS = 5;
export const MAX_HIGHLIGHT_LENGTH = 40;

/**
 * Source rectangle (in image pixels) visible inside a crop box of
 * boxW x boxH when the image is cover-fitted at `zoom` and shifted by
 * (offsetX, offsetY) from the centered position. Offsets are clamped
 * here so callers can pass raw drag deltas safely.
 */
export function cropSourceRect({ imgW, imgH, boxW, boxH, offsetX = 0, offsetY = 0, zoom = 1 }) {
  const baseScale = Math.max(boxW / imgW, boxH / imgH);
  const eff = baseScale * Math.max(1, zoom);
  const dispW = imgW * eff;
  const dispH = imgH * eff;
  const maxShiftX = Math.max(0, (dispW - boxW) / 2);
  const maxShiftY = Math.max(0, (dispH - boxH) / 2);
  const clampedX = Math.min(maxShiftX, Math.max(-maxShiftX, offsetX));
  const clampedY = Math.min(maxShiftY, Math.max(-maxShiftY, offsetY));
  const sw = boxW / eff;
  const sh = boxH / eff;
  const sx = Math.min(imgW - sw, Math.max(0, (imgW - sw) / 2 - clampedX / eff));
  const sy = Math.min(imgH - sh, Math.max(0, (imgH - sh) / 2 - clampedY / eff));
  return { sx, sy, sw, sh, eff, offsetX: clampedX, offsetY: clampedY, maxShiftX, maxShiftY };
}

/**
 * Center-crop an image file to the output aspect and resize to the
 * exact output size (WebP). Automatic framing only — no positioning
 * UI. Falls back to the original file if processing is unavailable.
 */
export async function prepareProfileImage(file, output = AVATAR_OUTPUT) {
  try {
    if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return file;
    const bitmap = await createImageBitmap(file);
    const { sx, sy, sw, sh } = cropSourceRect({ imgW: bitmap.width, imgH: bitmap.height, boxW: output.width, boxH: output.height });
    const canvas = document.createElement('canvas');
    canvas.width = output.width;
    canvas.height = output.height;
    canvas.getContext('2d').drawImage(bitmap, sx, sy, sw, sh, 0, 0, output.width, output.height);
    bitmap.close?.();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85));
    return blob || file;
  } catch {
    return file;
  }
}

export function parseHighlights(text) {
  return String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

export function validateHighlights(list) {
  if (!Array.isArray(list)) return 'Highlights must be a list of short lines.';
  if (list.length > MAX_HIGHLIGHTS) return `You can add up to ${MAX_HIGHLIGHTS} highlights.`;
  if (list.some((item) => item.length > MAX_HIGHLIGHT_LENGTH)) {
    return `Each highlight must be ${MAX_HIGHLIGHT_LENGTH} characters or fewer.`;
  }
  return null;
}

/** Extract the in-bucket path from a Supabase public object URL. */
export function storagePathFromPublicUrl(url, bucket) {
  if (!url || !bucket) return null;
  const marker = `/${bucket}/`;
  const index = url.indexOf(marker);
  if (index === -1) return null;
  return decodeURIComponent(url.slice(index + marker.length).split('?')[0]);
}

function isMissingSchemaOrBucket(error) {
  const message = `${error?.message || ''} ${error?.code || ''}`.toLowerCase();
  return /bucket not found|does not exist|42703|42p01|schema cache|row-level security|permission denied|unauthorized/.test(message);
}

/**
 * Upload a cropped profile/BH-cover blob and return its public URL.
 * Maps missing-bucket/schema failures to an actionable message that
 * names migration #22 (the app stays usable before it is applied).
 */
export async function uploadProfileBlob({ bucket, path, blob, onProgress }) {
  if (!supabase) throw new Error('Supabase is not configured.');
  try {
    await uploadObjectWithProgress({ bucket, path, blob, contentType: blob.type, onProgress });
  } catch (error) {
    if (isMissingSchemaOrBucket(error)) {
      throw new Error('Image uploads need the profile redesign database migration. Run supabase/profile_redesign_migration.sql (#22) in the Supabase SQL Editor, then try again.', { cause: error });
    }
    throw error;
  }
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data?.publicUrl || null;
}

export async function removeStorageObjects(bucket, paths) {
  const clean = (paths || []).filter(Boolean);
  if (!supabase || !clean.length) return;
  try {
    await supabase.storage.from(bucket).remove(clean);
  } catch {
    // Cleanup is best-effort; a leftover object is harmless.
  }
}
