import { describe, expect, it } from 'vitest';
import {
  ACCEPTED_IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  MAX_LONG_EDGE,
  MAX_ROOM_PHOTOS,
  resizedDimensions,
  validateImageFile,
} from './imageProcessing';

const file = (over = {}) => ({ type: 'image/jpeg', size: 1024, ...over });

describe('validateImageFile', () => {
  it('accepts JPG, PNG and WebP at or under the size limit', () => {
    for (const type of ACCEPTED_IMAGE_TYPES) {
      expect(validateImageFile(file({ type }))).toBeNull();
    }
    expect(validateImageFile(file({ size: MAX_IMAGE_BYTES }))).toBeNull();
  });

  it('rejects other types (including HEIC camera files) with a friendly message', () => {
    expect(validateImageFile(file({ type: 'image/heic' }))).toBe('Photos must be JPG, PNG or WebP images.');
    expect(validateImageFile(file({ type: 'image/gif' }))).toContain('JPG, PNG or WebP');
    expect(validateImageFile(file({ type: 'application/pdf' }))).toContain('JPG, PNG or WebP');
  });

  it('rejects files over 5 MB', () => {
    expect(validateImageFile(file({ size: MAX_IMAGE_BYTES + 1 }))).toBe('Each photo must be 5 MB or smaller.');
  });

  it('rejects a missing file', () => {
    expect(validateImageFile(null)).toBe('Please choose a photo to add.');
    expect(validateImageFile(undefined)).toBeTruthy();
  });
});

describe('resizedDimensions', () => {
  it('scales a large landscape photo so the long edge is 1600px', () => {
    expect(resizedDimensions(4000, 3000)).toEqual({ width: 1600, height: 1200, scaled: true });
  });

  it('scales a large portrait photo by its height', () => {
    expect(resizedDimensions(3000, 4000)).toEqual({ width: 1200, height: 1600, scaled: true });
  });

  it('never upscales small photos', () => {
    expect(resizedDimensions(800, 600)).toEqual({ width: 800, height: 600, scaled: false });
    expect(resizedDimensions(MAX_LONG_EDGE, 100)).toEqual({ width: 1600, height: 100, scaled: false });
  });

  it('always returns positive integer dimensions', () => {
    const tiny = resizedDimensions(1, 1);
    expect(tiny.width).toBeGreaterThanOrEqual(1);
    expect(tiny.height).toBeGreaterThanOrEqual(1);
    expect(resizedDimensions(0, 0).width).toBe(1);
  });

  it('honours a custom max edge', () => {
    expect(resizedDimensions(2000, 1000, 500)).toEqual({ width: 500, height: 250, scaled: true });
  });
});

describe('constants', () => {
  it('match the product limits (6 photos, 5 MB, 1600px)', () => {
    expect(MAX_ROOM_PHOTOS).toBe(6);
    expect(MAX_IMAGE_BYTES).toBe(5 * 1024 * 1024);
    expect(MAX_LONG_EDGE).toBe(1600);
  });
});
