import { describe, expect, it } from 'vitest';
import { daysSinceMoveIn, hasStayedThreeDays } from './rating';

const now = new Date(2026, 11, 14, 10, 30); // Dec 14, 2026

describe('daysSinceMoveIn / hasStayedThreeDays', () => {
  it('counts whole calendar days since move-in', () => {
    expect(daysSinceMoveIn('2026-12-11', now)).toBe(3);
    expect(daysSinceMoveIn('2026-12-01', now)).toBe(13);
  });

  it('exactly 3 days qualifies, 2 days does not', () => {
    expect(hasStayedThreeDays('2026-12-11', now)).toBe(true);
    expect(hasStayedThreeDays('2026-12-12', now)).toBe(false);
  });

  it('same-day and future move-in dates do not qualify', () => {
    expect(hasStayedThreeDays('2026-12-14', now)).toBe(false);
    expect(hasStayedThreeDays('2026-12-20', now)).toBe(false);
  });

  it('missing or invalid dates do not qualify', () => {
    expect(hasStayedThreeDays(null, now)).toBe(false);
    expect(hasStayedThreeDays(undefined, now)).toBe(false);
    expect(hasStayedThreeDays('not-a-date', now)).toBe(false);
    expect(daysSinceMoveIn(null, now)).toBe(-1);
  });
});
