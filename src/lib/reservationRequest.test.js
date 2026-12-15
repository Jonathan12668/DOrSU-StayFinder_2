import { describe, expect, it } from 'vitest';
import {
  ACTIVE_RESERVATION_STATUSES,
  DUPLICATE_RESERVATION_MESSAGE,
  findActiveRequest,
  friendlyReservationError,
  isDuplicateReservationError,
  reservationStatusLabel,
} from './reservationRequest';

const req = (over = {}) => ({ id: 'x1', room_id: 'room-a', status: 'pending', ...over });

describe('findActiveRequest', () => {
  it('finds a pending request for the room', () => {
    expect(findActiveRequest([req()], 'room-a')?.id).toBe('x1');
  });

  it('matches every active status', () => {
    for (const status of ACTIVE_RESERVATION_STATUSES) {
      expect(findActiveRequest([req({ status })], 'room-a')).not.toBeNull();
    }
  });

  it('ignores requests for other rooms', () => {
    expect(findActiveRequest([req({ room_id: 'room-b' })], 'room-a')).toBeNull();
  });

  it('ignores terminal statuses so the room can be requested again', () => {
    for (const status of ['cancelled', 'rejected', 'expired', 'completed', 'refunded']) {
      expect(findActiveRequest([req({ status })], 'room-a')).toBeNull();
    }
  });

  it('returns null for missing input', () => {
    expect(findActiveRequest(null, 'room-a')).toBeNull();
    expect(findActiveRequest([req()], '')).toBeNull();
    expect(findActiveRequest([], 'room-a')).toBeNull();
  });
});

describe('isDuplicateReservationError', () => {
  it('detects the unique-index violation by SQLSTATE', () => {
    expect(isDuplicateReservationError({ code: '23505', message: 'duplicate key value violates unique constraint "reservations_renter_room_active_idx"' })).toBe(true);
  });

  it('detects it from the constraint message when no code is present', () => {
    expect(isDuplicateReservationError(new Error('duplicate key value violates unique constraint "reservations_renter_room_active_idx"'))).toBe(true);
  });

  it('does not flag unrelated errors', () => {
    expect(isDuplicateReservationError({ code: '42501', message: 'permission denied' })).toBe(false);
    expect(isDuplicateReservationError(new Error('Please log in before requesting a reservation.'))).toBe(false);
    expect(isDuplicateReservationError(null)).toBe(false);
  });
});

describe('friendlyReservationError', () => {
  it('gives the specific already-requested message for duplicates', () => {
    const message = friendlyReservationError(
      { code: '23505', message: 'duplicate key value violates unique constraint "reservations_renter_room_active_idx"' },
      'Unable to submit reservation. Please try again.',
    );
    expect(message).toBe(DUPLICATE_RESERVATION_MESSAGE);
    expect(message).not.toContain('duplicate key');
  });

  it('falls back to the shared friendly mapping for other errors', () => {
    expect(friendlyReservationError(new Error('Please select a room option.'), 'Fallback.')).toBe('Please select a room option.');
    expect(friendlyReservationError({ code: '42501', message: 'permission denied for table reservations' }, 'Fallback.')).not.toBe('permission denied for table reservations');
    expect(friendlyReservationError(null, 'Fallback.')).toBe('Fallback.');
  });
});

describe('reservationStatusLabel', () => {
  it('labels active statuses for the pending banner', () => {
    expect(reservationStatusLabel('pending')).toBe('pending');
    expect(reservationStatusLabel('awaiting_payment')).toBe('awaiting payment');
    expect(reservationStatusLabel('confirmed')).toBe('confirmed');
  });
});
