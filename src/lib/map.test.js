import { describe, expect, it, vi } from 'vitest';
import {
  DORSU_CENTER,
  availabilitySummary,
  boundsEqual,
  enrichProperty,
  formatDistance,
  formatPeso,
  haversineKm,
  initialsFor,
  isInsideBounds,
  isValidLatLng,
  parseCoordinatePair,
  priceRange,
  ratingSummary,
  routeToDorsuUrl,
  timeAgo,
  CARTO_DARK_RASTER_BASEMAP_URL,
  CARTO_RASTER_BASEMAP_URL,
  CARTO_VECTOR_BASEMAP_URL,
  withCartoKey,
} from './map';

// Real campus-adjacent point in Dahican (about 200 m from the DOrSU marker).
const NEAR_CAMPUS = { latitude: 6.9333, longitude: 126.2528 };

describe('coordinates', () => {
  it('accepts in-range coordinates and rejects junk', () => {
    expect(isValidLatLng(6.95, 126.21)).toBe(true);
    expect(isValidLatLng(null, 126.21)).toBe(false);
    expect(isValidLatLng('', 126.21)).toBe(false);
    expect(isValidLatLng(91, 126.21)).toBe(false);
    expect(isValidLatLng(6.95, 181)).toBe(false);
    expect(isValidLatLng('abc', 126.21)).toBe(false);
    expect(isValidLatLng(0, 0)).toBe(false);
  });

  it('parses typed coordinate pairs with friendly errors', () => {
    expect(parseCoordinatePair('6.9333', '126.2528').point).toEqual([6.9333, 126.2528]);
    expect(parseCoordinatePair('', '126').error).toMatch(/both/);
    expect(parseCoordinatePair('999', '126').error).toMatch(/Latitude/);
    expect(parseCoordinatePair('6.9', '999').error).toMatch(/Longitude/);
  });
});

describe('haversine distance', () => {
  it('measures one degree of latitude at about 111.2 km', () => {
    expect(haversineKm([6, 126], [7, 126])).toBeCloseTo(111.19, 1);
  });

  it('returns near-zero for the campus point itself', () => {
    expect(haversineKm(DORSU_CENTER, DORSU_CENTER)).toBeCloseTo(0, 5);
  });

  it('returns null for invalid points', () => {
    expect(haversineKm([999, 126], DORSU_CENTER)).toBeNull();
    expect(haversineKm(null, DORSU_CENTER)).toBeNull();
  });

  it('formats meters and kilometers', () => {
    expect(formatDistance(0.42)).toBe('420 m');
    expect(formatDistance(1.4)).toBe('1.4 km');
    expect(formatDistance(12.6)).toBe('13 km');
    expect(formatDistance(null)).toBe('Location not set');
  });
});

describe('property summaries', () => {
  it('finds the lowest and highest room prices', () => {
    expect(priceRange({ rooms: [{ price: 2500 }, { price: 1800 }, { price: 0 }] }))
      .toEqual({ lowest: 1800, highest: 2500 });
    expect(priceRange({ rooms: [] })).toEqual({ lowest: null, highest: null });
  });

  it('averages visible ratings only', () => {
    const summary = ratingSummary({
      reviews: [
        { rating: 5, review_status: 'visible' },
        { rating: 3 },
        { rating: 1, review_status: 'hidden' },
      ],
    });
    expect(summary.count).toBe(2);
    expect(summary.average).toBeCloseTo(4);
  });

  it('classifies availability from recorded unit counts', () => {
    expect(availabilitySummary({ rooms: [] }).status).toBe('unknown');
    expect(availabilitySummary({
      rooms: [{ total_units: 4, external_occupied_units: 1 }],
    }).status).toBe('available');
    expect(availabilitySummary({
      rooms: [{ total_units: 2, external_occupied_units: 2 }],
    }).status).toBe('unavailable');
  });

  it('enriches a row with distance, price, rating and image', () => {
    const enriched = enrichProperty({
      ...NEAR_CAMPUS,
      cover_image: 'cover.jpg',
      rooms: [{ price: 2000, total_units: 3, external_occupied_units: 0 }],
      reviews: [{ rating: 4 }],
    });
    expect(enriched.hasCoordinates).toBe(true);
    expect(enriched.distanceKm).toBeGreaterThan(0);
    expect(enriched.distanceKm).toBeLessThan(1);
    expect(enriched.lowestPrice).toBe(2000);
    expect(enriched.ratingAverage).toBe(4);
    expect(enriched.availabilityStatus).toBe('available');
    expect(enriched.image).toBe('cover.jpg');
  });
});

describe('bounds and routing', () => {
  const bounds = { north: 6.94, south: 6.92, east: 126.26, west: 126.24 };

  it('tests containment and approximate equality', () => {
    expect(isInsideBounds(NEAR_CAMPUS, bounds)).toBe(true);
    expect(isInsideBounds({ latitude: 7.1, longitude: 126.25 }, bounds)).toBe(false);
    expect(boundsEqual(bounds, { ...bounds, north: 6.94001 })).toBe(true);
    expect(boundsEqual(bounds, { ...bounds, north: 6.95 })).toBe(false);
    expect(boundsEqual(null, bounds)).toBe(false);
  });

  it('builds a free OpenStreetMap directions link to campus', () => {
    const url = routeToDorsuUrl(NEAR_CAMPUS);
    expect(url).toContain('openstreetmap.org/directions');
    expect(url).toContain(encodeURIComponent('6.9333,126.2528'));
    expect(routeToDorsuUrl({ latitude: null, longitude: null })).toBeNull();
  });

  it('formats peso amounts for price-tag markers', () => {
    expect(formatPeso(2500)).toBe('₱2,500');
    expect(formatPeso(null)).toBe('Price on request');
  });
});

describe('four-state availability levels', () => {
  const house = (available, total) => ({
    rooms: [{ total_units: total, external_occupied_units: total - available }],
  });

  it('classifies available, limited, full and unavailable', () => {
    expect(availabilitySummary(house(5, 8)).level).toBe('available');
    expect(availabilitySummary(house(3, 8)).level).toBe('available');
    expect(availabilitySummary(house(2, 8)).level).toBe('limited');
    expect(availabilitySummary(house(1, 8)).level).toBe('limited');
    expect(availabilitySummary(house(0, 8)).level).toBe('full');
    expect(availabilitySummary({ rooms: [] }).level).toBe('unavailable');
  });

  it('keeps the legacy status field in sync', () => {
    expect(availabilitySummary(house(1, 4)).status).toBe('available');
    expect(availabilitySummary(house(0, 4)).status).toBe('unavailable');
    expect(availabilitySummary({ rooms: [] }).status).toBe('unknown');
  });

  it('sums units across room types, not room-type count', () => {
    const summary = availabilitySummary({
      rooms: [
        { total_units: 2, external_occupied_units: 2 },
        { total_units: 4, external_occupied_units: 3 },
      ],
    });
    expect(summary.availableUnits).toBe(1);
    expect(summary.level).toBe('limited');
  });
});

describe('initials and relative time', () => {
  it('builds one or two-letter initials', () => {
    expect(initialsFor('Sunrise Boarding House')).toBe('SB');
    expect(initialsFor('two words')).toBe('TW');
    expect(initialsFor('Solo')).toBe('S');
    expect(initialsFor('')).toBe('?');
    expect(initialsFor(null)).toBe('?');
  });

  it('formats relative post times', () => {
    const now = new Date('2026-06-15T12:00:00Z').getTime();
    expect(timeAgo('2026-06-15T11:59:30Z', now)).toBe('just now');
    expect(timeAgo('2026-06-15T11:30:00Z', now)).toBe('30m ago');
    expect(timeAgo('2026-06-15T09:00:00Z', now)).toBe('3h ago');
    expect(timeAgo('2026-06-13T12:00:00Z', now)).toBe('2d ago');
    expect(timeAgo('2026-05-01T12:00:00Z', now)).toContain('2026');
    expect(timeAgo('not-a-date', now)).toBe('');
  });
});

describe('CARTO basemap configuration', () => {
  const RASTER = 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png';

  it('appends the configured key to the raster URL exactly once', () => {
    expect(withCartoKey(RASTER, 'test-key-123'))
      .toBe(`${RASTER}?key=test-key-123`);
  });

  it('uses & when the URL already has a query string and URL-encodes the key', () => {
    expect(withCartoKey('https://example.com/style.json?raw=1', 'a b&c'))
      .toBe('https://example.com/style.json?raw=1&key=a%20b%26c');
  });

  it('returns the URL unchanged when no key is configured', async () => {
    expect(withCartoKey(RASTER, '')).toBe(RASTER);
    expect(withCartoKey(RASTER, null)).toBe(RASTER);
    // Environment-independent: with the env key stubbed empty, the module's
    // default key is empty even on machines that have a real key configured
    // (passing `undefined` would fall back to that env key by design).
    vi.stubEnv('VITE_CARTO_API_KEY', '');
    vi.resetModules();
    const fresh = await import('./map.js');
    expect(fresh.withCartoKey(RASTER)).toBe(RASTER);
    expect(fresh.CARTO_KEY_MISSING).toBe(true);
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('appends the env-configured key by default when one is configured', async () => {
    vi.stubEnv('VITE_CARTO_API_KEY', 'env-test-key');
    vi.resetModules();
    const fresh = await import('./map.js');
    expect(fresh.withCartoKey(RASTER)).toBe(`${RASTER}?key=env-test-key`);
    expect(fresh.CARTO_KEY_MISSING).toBe(false);
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('points the primary raster, dark raster, and future vector configs at CARTO', () => {
    expect(CARTO_RASTER_BASEMAP_URL).toContain('basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png');
    expect(CARTO_DARK_RASTER_BASEMAP_URL).toContain('basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png');
    expect(CARTO_VECTOR_BASEMAP_URL).toContain('basemaps.cartocdn.com/gl/voyager-gl-style/style.json');
  });
});
