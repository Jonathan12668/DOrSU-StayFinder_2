// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({
  supabase: {
    storage: {
      from: () => ({
        getPublicUrl: (path) => ({ data: { publicUrl: `https://cdn.example/${path}` } }),
      }),
    },
  },
}));

import { houseGalleryPhotos, houseMosaicPhotos, roomMosaicPhotos, roomPostPhotos, roomPhotoUrl } from './roomPhotos';

const photoRow = (over = {}) => ({
  id: `id-${Math.random()}`,
  storage_path: 'house-1/room-1/a.webp',
  position: 1,
  created_at: '2026-01-01T00:00:00Z',
  ...over,
});

describe('roomPhotoUrl', () => {
  it('passes already-public URLs through', () => {
    expect(roomPhotoUrl('https://example.com/x.jpg')).toBe('https://example.com/x.jpg');
    expect(roomPhotoUrl('http://example.com/x.jpg')).toBe('http://example.com/x.jpg');
  });

  it('resolves storage paths to public bucket URLs', () => {
    expect(roomPhotoUrl('h/r/a.webp')).toBe('https://cdn.example/h/r/a.webp');
  });

  it('returns empty string for missing paths', () => {
    expect(roomPhotoUrl('')).toBe('');
    expect(roomPhotoUrl(null)).toBe('');
  });
});

describe('roomMosaicPhotos', () => {
  it('sorts by position and labels alt text with house name and counts', () => {
    const room = {
      room_photos: [
        photoRow({ position: 2, storage_path: 'h/r/b.webp' }),
        photoRow({ position: 1, storage_path: 'h/r/a.webp' }),
      ],
    };
    const tiles = roomMosaicPhotos(room, 'Sunrise BH');
    expect(tiles.map((t) => t.src)).toEqual(['https://cdn.example/h/r/a.webp', 'https://cdn.example/h/r/b.webp']);
    expect(tiles[0].alt).toBe('Room photo 1 of 2 at Sunrise BH');
    expect(tiles[1].alt).toBe('Room photo 2 of 2 at Sunrise BH');
  });

  it('returns [] for rooms without photos or missing room', () => {
    expect(roomMosaicPhotos({ room_photos: [] }, 'X')).toEqual([]);
    expect(roomMosaicPhotos(null, 'X')).toEqual([]);
    expect(roomMosaicPhotos({}, 'X')).toEqual([]);
  });
});

describe('houseMosaicPhotos', () => {
  const house = (over = {}) => ({ house_name: 'Sunrise BH', rooms: [], house_photos: [], ...over });

  it('returns [] when the house has no photos anywhere', () => {
    expect(houseMosaicPhotos(house())).toEqual([]);
    expect(houseMosaicPhotos(null)).toEqual([]);
  });

  it('prefers the house gallery, cover image first', () => {
    const tiles = houseMosaicPhotos(house({
      cover_image: 'https://cdn.example/cover.jpg',
      house_photos: [
        { image_path: 'h/b.webp', sort_order: 2 },
        { image_path: 'h/a.webp', sort_order: 1 },
      ],
    }));
    expect(tiles[0].src).toBe('https://cdn.example/cover.jpg');
    expect(tiles[1].src).toBe('https://cdn.example/h/a.webp');
    expect(tiles[2].src).toBe('https://cdn.example/h/b.webp');
  });

  it('de-duplicates the cover image against gallery URLs', () => {
    const tiles = houseMosaicPhotos(house({
      cover_image: 'https://cdn.example/h/a.webp',
      house_photos: [{ image_path: 'h/a.webp', sort_order: 1 }],
    }));
    expect(tiles).toHaveLength(1);
  });

  it('falls back to the first room with photos when there is no house gallery', () => {
    const tiles = houseMosaicPhotos(house({
      rooms: [
        { id: 'r1', room_photos: [] },
        { id: 'r2', room_photos: [photoRow({ position: 1 }), photoRow({ position: 2, storage_path: 'h/r2/b.webp' })] },
      ],
    }));
    expect(tiles).toHaveLength(2);
    expect(tiles[0].alt).toBe('Room photo 1 of 2 at Sunrise BH');
  });

  it('house gallery wins over room photos', () => {
    const tiles = houseMosaicPhotos(house({
      house_photos: [{ image_path: 'h/house.webp' }],
      rooms: [{ id: 'r1', room_photos: [photoRow()] }],
    }));
    expect(tiles).toHaveLength(1);
    expect(tiles[0].src).toBe('https://cdn.example/h/house.webp');
  });

  it('caps tiles at 6', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ image_path: `h/${i}.webp` }));
    expect(houseMosaicPhotos(house({ house_photos: many }))).toHaveLength(6);
  });
});

describe('roomPostPhotos', () => {
  const property = (over = {}) => ({ house_name: 'Sunrise BH', cover_image: null, house_photos: [], rooms: [], ...over });

  it('prefers the room\'s own photos', () => {
    const tiles = roomPostPhotos(
      { room_photos: [photoRow({ storage_path: 'h/r/own.webp' })] },
      property({ cover_image: 'https://cdn.example/cover.jpg' }),
    );
    expect(tiles.map((t) => t.src)).toEqual(['https://cdn.example/h/r/own.webp']);
  });

  it('falls back to the house gallery when the room has none', () => {
    const tiles = roomPostPhotos(
      { room_photos: [] },
      property({ house_photos: [{ image_path: 'h/house.webp' }] }),
    );
    expect(tiles.map((t) => t.src)).toEqual(['https://cdn.example/h/house.webp']);
  });

  it('never borrows another room\'s photos', () => {
    const tiles = roomPostPhotos(
      { room_photos: [] },
      property({ rooms: [{ room_photos: [photoRow()] }] }),
    );
    expect(tiles).toEqual([]);
    expect(houseGalleryPhotos(property())).toEqual([]);
  });
});
