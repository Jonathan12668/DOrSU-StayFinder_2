// Room photo data helpers: public URLs, tolerant fetching, and the pure
// functions that turn database rows into mosaic tile lists.
//
// `room_photos` (migration #21) may not be applied yet on a given
// project. Every fetch here degrades to "no photos" instead of erroring
// the page (same pattern as notificationsApi), so existing rooms keep
// working pre-migration.
import { supabase } from './supabase';
import { MAX_ROOM_PHOTOS } from './imageProcessing';

export const ROOM_PHOTOS_BUCKET = 'property-photos';

// Public URL for a stored room photo path ({house_id}/{room_id}/{file}).
// Already-public URLs (cover_image mirrors, legacy rows) pass through.
export function roomPhotoUrl(storagePath) {
  if (!storagePath) return '';
  if (/^https?:\/\//i.test(storagePath)) return storagePath;
  if (!supabase) return storagePath;
  const { data } = supabase.storage.from(ROOM_PHOTOS_BUCKET).getPublicUrl(storagePath);
  return data?.publicUrl || storagePath;
}

function byPosition(a, b) {
  return (a.position || 0) - (b.position || 0) || String(a.created_at || '').localeCompare(String(b.created_at || ''));
}

// Fetch room_photos rows for the given rooms and return
// { [room_id]: [{ id, storage_path, position, url }] } sorted by
// position. Any failure (table missing pre-migration, network) yields
// {} — callers treat it as "rooms have no photos yet".
export async function fetchRoomPhotos(roomIds) {
  const ids = [...new Set((roomIds || []).filter(Boolean))];
  if (!supabase || !ids.length) return {};
  try {
    const { data, error } = await supabase
      .from('room_photos')
      .select('id,room_id,storage_path,position,created_at')
      .in('room_id', ids)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true });
    if (error || !data) return {};
    const grouped = {};
    for (const row of data) {
      if (!grouped[row.room_id]) grouped[row.room_id] = [];
      grouped[row.room_id].push({ ...row, url: roomPhotoUrl(row.storage_path) });
    }
    for (const rows of Object.values(grouped)) rows.sort(byPosition);
    return grouped;
  } catch {
    return {};
  }
}

// Mosaic tiles for one room, from its room_photos rows (any order in).
// `title` is the house name used in alt text.
export function roomMosaicPhotos(room, houseName = '') {
  const rows = [...(room?.room_photos || [])].sort(byPosition);
  const total = rows.length;
  return rows.slice(0, MAX_ROOM_PHOTOS).map((row, index) => ({
    src: row.url || roomPhotoUrl(row.storage_path),
    alt: `Room photo ${index + 1} of ${total} at ${houseName || 'this property'}`,
    storagePath: row.storage_path,
    id: row.id,
  }));
}

// Tiles from the house gallery only (cover_image first when set,
// then house_photos in sort order). URLs de-duplicated, capped at
// the room-photo maximum. Returns [] when the house gallery is empty.
export function houseGalleryPhotos(property) {
  if (!property) return [];
  const houseName = property.house_name || '';
  const seen = new Set();
  const tiles = [];
  const push = (src, alt) => {
    if (!src || seen.has(src) || tiles.length >= MAX_ROOM_PHOTOS) return;
    seen.add(src);
    tiles.push({ src, alt });
  };

  const gallery = [...(property.house_photos || [])];
  // house_photos rows carry image_path; when sort_order is present it
  // defines gallery order (cover first), matching the property page.
  if (gallery.some((p) => p.sort_order !== undefined)) {
    gallery.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
  }
  if (property.cover_image) push(property.cover_image, `${houseName} cover photo`);
  for (const photo of gallery) {
    push(roomPhotoUrl(photo.image_path || photo.url || ''), `${houseName} photo`);
  }
  return tiles.map((tile, index) => ({
    ...tile,
    alt: tile.alt === `${houseName} cover photo`
      ? tile.alt
      : `Photo ${index + 1} of ${tiles.length} at ${houseName}`,
  }));
}

// Mosaic tiles for a Discover feed card (one house). Source priority:
// the house gallery, otherwise the first room (in list order) that
// has photos. Returns [] when the house has no photos at all (caller
// shows the placeholder).
export function houseMosaicPhotos(property) {
  if (!property) return [];
  const galleryTiles = houseGalleryPhotos(property);
  if (galleryTiles.length) return galleryTiles;

  for (const room of property.rooms || []) {
    const roomTiles = roomMosaicPhotos(room, property.house_name || '');
    if (roomTiles.length) return roomTiles;
  }
  return [];
}

// Picture for one room post: the room's own photos first, otherwise
// the house gallery (never another room's photos). Returns [] only
// when neither exists (caller renders the placeholder tile).
export function roomPostPhotos(room, property) {
  const own = roomMosaicPhotos(room, property?.house_name || '');
  return own.length ? own : houseGalleryPhotos(property);
}
