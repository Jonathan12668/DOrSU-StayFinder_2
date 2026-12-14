import { describe, expect, it } from 'vitest';
import {
  monthlyTrend, ownerTotals, reservationsByProperty, roomAvailability, summarizeReservations,
} from './analytics';

const room = (over = {}) => ({ id: 'r1', total_units: 10, external_occupied_units: 2, ...over });
const res = (over = {}) => ({ id: 'x', room_id: 'r1', status: 'pending', requested_quantity: 1, created_at: '2026-11-02T00:00:00Z', ...over });

describe('roomAvailability', () => {
  it('counts external + holding reservations, excludes pending from held units', () => {
    const a = roomAvailability(room(), [
      res({ status: 'confirmed', requested_quantity: 3 }),
      res({ status: 'awaiting_payment', requested_quantity: 1 }),
      res({ status: 'pending', requested_quantity: 4 }),
      res({ status: 'rejected', requested_quantity: 2 }),
      res({ room_id: 'other', status: 'confirmed', requested_quantity: 5 }),
    ]);
    expect(a.occupiedUnits).toBe(6);
    expect(a.availableUnits).toBe(4);
    expect(a.pendingRequests).toBe(1);
    expect(a.occupancyRate).toBeCloseTo(0.6);
  });

  it('never reports negative availability', () => {
    const a = roomAvailability(room({ total_units: 1, external_occupied_units: 1 }), [res({ status: 'confirmed', requested_quantity: 9 })]);
    expect(a.availableUnits).toBe(0);
    expect(a.occupiedUnits).toBe(1);
  });

  it('handles a room with no units and no reservations', () => {
    const a = roomAvailability(room({ total_units: 0, external_occupied_units: 0 }), []);
    expect(a).toMatchObject({ occupiedUnits: 0, availableUnits: 0, occupancyRate: 0 });
  });
});

describe('summarizeReservations', () => {
  it('buckets statuses with zero defaults for absent ones', () => {
    const s = summarizeReservations([res(), res(), res({ status: 'confirmed' }), res({ status: 'bogus' })]);
    expect(s.total).toBe(4);
    expect(s.pending).toBe(2);
    expect(s.confirmed).toBe(1);
    expect(s.byStatus.rejected).toBe(0);
  });
});

describe('reservationsByProperty', () => {
  it('groups by snapshot name and counts pending/confirmed', () => {
    const rows = reservationsByProperty([
      res({ house_name_snapshot: 'A' }),
      res({ house_name_snapshot: 'A', status: 'confirmed' }),
      res({ house_name_snapshot: 'B', status: 'rejected' }),
    ]);
    expect(rows[0]).toEqual({ name: 'A', total: 2, pending: 1, confirmed: 1 });
    expect(rows).toHaveLength(2);
  });
});

describe('monthlyTrend', () => {
  it('places records in the correct month bucket and zero-fills gaps', () => {
    const now = new Date(2026, 11, 15); // Dec 2026
    const trend = monthlyTrend([
      res({ created_at: '2026-12-01T00:00:00Z' }),
      res({ created_at: '2026-10-05T00:00:00Z' }),
      res({ created_at: '2020-01-05T00:00:00Z' }), // outside window: ignored
      res({ created_at: 'not-a-date' }),
    ], 3, now);
    expect(trend.map((t) => t.key)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(trend.map((t) => t.count)).toEqual([1, 0, 1]);
  });
});

describe('ownerTotals', () => {
  it('aggregates only the provided houses/rooms/reservations', () => {
    const houses = [
      { listing_status: 'active', rooms: [room()] },
      { listing_status: 'hidden', rooms: [room({ id: 'r2', total_units: 2, external_occupied_units: 0 })] },
    ];
    const t = ownerTotals(houses, [res({ status: 'confirmed', requested_quantity: 3 })]);
    expect(t.properties).toBe(2);
    expect(t.activeListings).toBe(1);
    expect(t.rooms).toBe(2);
    expect(t.totalUnits).toBe(12);
    expect(t.occupiedUnits).toBe(5);
    expect(t.availableUnits).toBe(7);
  });

  it('returns zeroes for empty data instead of fake numbers', () => {
    expect(ownerTotals([], [])).toMatchObject({ properties: 0, rooms: 0, occupancyRate: 0 });
  });
});
