import { describe, expect, it } from 'vitest';
import { sortReviews, summarizeReviews } from './propertyReviews';

const rows = [
  { id: 1, rating: 5, created_at: '2026-01-01T00:00:00' },
  { id: 2, rating: 3, created_at: '2026-03-01T00:00:00' },
  { id: 3, rating: 5, created_at: '2026-02-01T00:00:00' },
  { id: 4, rating: 99, created_at: '2026-04-01T00:00:00' },
];

describe('summarizeReviews', () => {
  it('averages and distributes valid ratings only', () => {
    const s = summarizeReviews(rows);
    expect(s.count).toBe(3);
    expect(s.average).toBe(4.3);
    expect(s.distribution).toEqual({ 5: 2, 4: 0, 3: 1, 2: 0, 1: 0 });
    expect(summarizeReviews([])).toEqual({ count: 0, average: 0, distribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } });
  });
});

describe('sortReviews', () => {
  it('sorts newest, highest, lowest without mutating input', () => {
    expect(sortReviews(rows, 'newest').map(r => r.id)).toEqual([4, 2, 3, 1]);
    expect(sortReviews(rows, 'highest').slice(1, 3).map(r => r.id)).toEqual([3, 1]); // id4 rating=99 is excluded only from the summary, sorts first here
    expect(sortReviews(rows, 'lowest')[0].id).toBe(2);
    expect(rows.map(r => r.id)).toEqual([1, 2, 3, 4]);
  });
});
