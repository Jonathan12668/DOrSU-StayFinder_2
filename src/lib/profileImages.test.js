import { describe, expect, it } from 'vitest';
import {
  cropSourceRect, parseHighlights, storagePathFromPublicUrl, validateHighlights,
} from './profileImages';

describe('cropSourceRect', () => {
  it('centers the visible rect at zoom 1 with cover fit', () => {
    // 1000x500 image in a 300x300 box: scale = max(0.3, 0.6) = 0.6,
    // visible width = 300/0.6 = 500, centered -> sx = 250.
    const r = cropSourceRect({ imgW: 1000, imgH: 500, boxW: 300, boxH: 300 });
    expect(r.sw).toBeCloseTo(500);
    expect(r.sh).toBeCloseTo(500);
    expect(r.sx).toBeCloseTo(250);
    expect(r.sy).toBeCloseTo(0);
  });

  it('shifts the rect with offsets and clamps beyond the edges', () => {
    const centered = cropSourceRect({ imgW: 1000, imgH: 500, boxW: 300, boxH: 300 });
    const moved = cropSourceRect({ imgW: 1000, imgH: 500, boxW: 300, boxH: 300, offsetX: 60 });
    expect(moved.sx).toBeCloseTo(centered.sx - 100); // 60px at 0.6 scale = 100 image px
    const clamped = cropSourceRect({ imgW: 1000, imgH: 500, boxW: 300, boxH: 300, offsetX: 100000 });
    expect(clamped.sx).toBeCloseTo(0);
    expect(clamped.offsetX).toBeCloseTo(clamped.maxShiftX);
  });

  it('zooms in around the center', () => {
    const r = cropSourceRect({ imgW: 1000, imgH: 500, boxW: 300, boxH: 300, zoom: 2 });
    expect(r.sw).toBeCloseTo(250);
    expect(r.sx).toBeCloseTo(375);
  });
});

describe('highlights helpers', () => {
  it('parses non-empty trimmed lines', () => {
    expect(parseHighlights('  Quiet spot \n\nFast Wi-Fi\n')).toEqual(['Quiet spot', 'Fast Wi-Fi']);
    expect(parseHighlights('')).toEqual([]);
  });

  it('validates count and length', () => {
    expect(validateHighlights(['a', 'b'])).toBeNull();
    expect(validateHighlights(['1', '2', '3', '4', '5', '6'])).toMatch(/up to 5/);
    expect(validateHighlights(['x'.repeat(41)])).toMatch(/40 characters/);
  });
});

describe('storagePathFromPublicUrl', () => {
  it('extracts the object path for a bucket', () => {
    const url = 'https://proj.supabase.co/storage/v1/object/public/profile-images/u1/avatar-1.webp';
    expect(storagePathFromPublicUrl(url, 'profile-images')).toBe('u1/avatar-1.webp');
  });

  it('returns null for foreign or empty urls', () => {
    expect(storagePathFromPublicUrl('https://example.com/a.jpg', 'profile-images')).toBeNull();
    expect(storagePathFromPublicUrl('', 'profile-images')).toBeNull();
    expect(storagePathFromPublicUrl(null, 'profile-images')).toBeNull();
  });
});
