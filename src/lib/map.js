// Pure helpers for the interactive map: coordinate validation, straight-line
// distance to DOrSU, price/rating/availability summaries, bounds checks, and
// OpenStreetMap directions links. No DOM or network code lives here so every
// rule can be unit-tested without Leaflet or Supabase.

import { roomAvailability } from './analytics';

// Davao Oriental State University — Main Campus, Guang-guang, Dahican,
// City of Mati. Published coordinates for the university (6.93155, 126.25467).
export const DORSU_CENTER = [6.93155, 126.25467];
export const DORSU_LABEL = 'DOrSU Main Campus';
export const DORSU_ADDRESS = 'Guang-guang, Dahican, City of Mati';

export const MATI_CENTER = [6.9547, 126.2166];

// CARTO basemap configuration. The API key is supplied through the
// environment (VITE_CARTO_API_KEY in .env.local locally, Vercel env vars in
// production) and appended to the basemap URLs automatically — never
// hardcode a real key in source.
export const CARTO_API_KEY = (import.meta.env?.VITE_CARTO_API_KEY || '').trim();
export const CARTO_KEY_MISSING = !CARTO_API_KEY;

export function withCartoKey(url, key = CARTO_API_KEY) {
  if (!key) return url;
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}key=${encodeURIComponent(key)}`;
}

// Primary raster basemap (used as the Leaflet tile layer).
export const CARTO_RASTER_BASEMAP_URL = withCartoKey(
  'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
);
// Dark raster variant used when the OS prefers a dark colour scheme.
export const CARTO_DARK_RASTER_BASEMAP_URL = withCartoKey(
  'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
);
// Vector style kept for future use (e.g. a GL renderer). Leaflet cannot
// consume a vector style JSON as a tile layer, so it is intentionally not
// wired up as a tile layer here.
export const CARTO_VECTOR_BASEMAP_URL = withCartoKey(
  'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json',
);

function toPoint(value) {
  if (Array.isArray(value)) return [Number(value[0]), Number(value[1])];
  if (value && typeof value === 'object') {
    if ('lat' in value || 'lng' in value || 'latitude' in value || 'longitude' in value) {
      return [Number(value.lat ?? value.latitude), Number(value.lng ?? value.longitude)];
    }
  }
  return [NaN, NaN];
}

export function isValidLatLng(latitude, longitude) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  return (
    latitude !== null && latitude !== undefined && latitude !== ''
    && longitude !== null && longitude !== undefined && longitude !== ''
    && Number.isFinite(lat) && Number.isFinite(lng)
    && lat >= -90 && lat <= 90
    && lng >= -180 && lng <= 180
    && !(lat === 0 && lng === 0)
  );
}

export function hasValidCoordinates(property) {
  if (!property) return false;
  return isValidLatLng(property.latitude, property.longitude);
}

export function haversineKm(from, to) {
  const [lat1, lng1] = toPoint(from);
  const [lat2, lng2] = toPoint(to);
  if (!isValidLatLng(lat1, lng1) || !isValidLatLng(lat2, lng2)) return null;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const kilometres = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number.isFinite(kilometres) ? kilometres : null;
}

export function distanceKmToDorsu(property) {
  if (!hasValidCoordinates(property)) return null;
  return haversineKm([Number(property.latitude), Number(property.longitude)], DORSU_CENTER);
}

export function formatDistance(km) {
  if (km === null || km === undefined || !Number.isFinite(Number(km))) return 'Location not set';
  const value = Number(km);
  if (value < 1) return `${Math.max(0, Math.round(value * 1000))} m`;
  return value >= 10 ? `${Math.round(value)} km` : `${value.toFixed(1)} km`;
}

export function formatPeso(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return 'Price on request';
  return `₱${Math.round(value).toLocaleString('en-PH')}`;
}

export function priceRange(property) {
  const prices = (property?.rooms || [])
    .map((room) => Number(room?.price))
    .filter((price) => Number.isFinite(price) && price > 0);
  if (!prices.length) return { lowest: null, highest: null };
  return { lowest: Math.min(...prices), highest: Math.max(...prices) };
}

export function ratingSummary(property) {
  const visible = (property?.reviews || []).filter(
    (review) => review && review.review_status !== 'hidden' && Number.isFinite(Number(review.rating)),
  );
  const count = visible.length;
  const average = count ? visible.reduce((sum, r) => sum + Number(r.rating), 0) / count : null;
  return { average, count };
}

// Four-state availability used by map markers, profile rings and feed
// badges. The theme-aware source of truth is the --map-* tokens in
// src/styles/tokens.css (used by the pin/legend CSS); these values mirror
// the light theme for non-CSS consumers. The text label is always shown
// alongside so meaning never depends on color alone.
// Threshold decision: 1-2 units remaining = limited, 3+ = available.
export const AVAILABILITY_LEVELS = {
  available: { label: 'Available', color: '#1E7A46' },
  limited: { label: 'Limited availability', color: '#B57E10' },
  full: { label: 'Fully occupied', color: '#C93A3A' },
  unavailable: { label: 'Unavailable', color: '#75808C' },
};

export const LIMITED_MAX_UNITS = 2;

export function availabilitySummary(property) {
  const rooms = property?.rooms || [];
  if (!rooms.length) {
    return { status: 'unknown', level: 'unavailable', availableUnits: 0, totalUnits: 0 };
  }
  let availableUnits = 0;
  let totalUnits = 0;
  for (const room of rooms) {
    const summary = roomAvailability(room, []);
    availableUnits += summary.availableUnits;
    totalUnits += summary.totalUnits;
  }
  let level;
  if (totalUnits <= 0) level = 'unavailable';
  else if (availableUnits <= 0) level = 'full';
  else if (availableUnits <= LIMITED_MAX_UNITS) level = 'limited';
  else level = 'available';
  const status = level === 'available' || level === 'limited'
    ? 'available'
    : level === 'full' ? 'unavailable' : 'unknown';
  return { status, level, availableUnits, totalUnits };
}

export function initialsFor(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return words.slice(0, 2).map((word) => word.charAt(0).toUpperCase()).join('');
}

export function timeAgo(value, now = Date.now()) {
  const then = new Date(value).getTime();
  if (!Number.isFinite(then)) return '';
  const seconds = Math.max(0, Math.floor((now - then) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  return new Date(then).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * Adds every derived value the map and cards need to a raw boarding_houses
 * row. The row itself is spread (not mutated) so callers keep the original.
 */
export function enrichProperty(property) {
  const { lowest, highest } = priceRange(property);
  const rating = ratingSummary(property);
  const availability = availabilitySummary(property);
  return {
    ...property,
    hasCoordinates: hasValidCoordinates(property),
    distanceKm: distanceKmToDorsu(property),
    lowestPrice: lowest,
    highestPrice: highest,
    ratingAverage: rating.average,
    ratingCount: rating.count,
    availabilityStatus: availability.status,
    availabilityLevel: availability.level,
    availableUnits: availability.availableUnits,
    totalUnits: availability.totalUnits,
    image: property.cover_image || property.house_photos?.[0]?.image_path || null,
  };
}

export function normalizeBounds(bounds) {
  if (!bounds) return null;
  const north = Number(bounds.north);
  const south = Number(bounds.south);
  const east = Number(bounds.east);
  const west = Number(bounds.west);
  if (![north, south, east, west].every(Number.isFinite)) return null;
  return { north, south, east, west };
}

export function isInsideBounds(property, bounds) {
  const normalized = normalizeBounds(bounds);
  if (!normalized || !hasValidCoordinates(property)) return false;
  const lat = Number(property.latitude);
  const lng = Number(property.longitude);
  return lat <= normalized.north && lat >= normalized.south
    && lng <= normalized.east && lng >= normalized.west;
}

export function boundsEqual(a, b, tolerance = 0.0005) {
  const left = normalizeBounds(a);
  const right = normalizeBounds(b);
  if (!left || !right) return false;
  return ['north', 'south', 'east', 'west'].every(
    (key) => Math.abs(left[key] - right[key]) <= tolerance,
  );
}

export function routeToDorsuUrl(property) {
  if (!hasValidCoordinates(property)) return null;
  const from = `${Number(property.latitude)},${Number(property.longitude)}`;
  const to = `${DORSU_CENTER[0]},${DORSU_CENTER[1]}`;
  return `https://www.openstreetmap.org/directions?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
}

export function parseCoordinatePair(latitude, longitude) {
  const latInput = String(latitude ?? '').trim();
  const lngInput = String(longitude ?? '').trim();
  if (!latInput || !lngInput) return { point: null, error: 'Enter both latitude and longitude.' };
  const lat = Number(latInput);
  const lng = Number(lngInput);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { point: null, error: 'Coordinates must be numbers.' };
  if (lat < -90 || lat > 90) return { point: null, error: 'Latitude must be between -90 and 90.' };
  if (lng < -180 || lng > 180) return { point: null, error: 'Longitude must be between -180 and 180.' };
  if (lat === 0 && lng === 0) return { point: null, error: 'That point is in the ocean — check the coordinates.' };
  return { point: [lat, lng], error: '' };
}
