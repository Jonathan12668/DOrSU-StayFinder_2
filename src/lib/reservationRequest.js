// Helpers for the reservation-request flow (Property page).
//
// A renter may hold at most one ACTIVE request per room. "Active" means the
// request still occupies the renter/room pair: pending, approved, awaiting
// payment, or confirmed. Cancelled/rejected/expired/completed requests free
// the pair up again, so the renter can request the same room later.
//
// The database enforces this with the partial unique index
// `reservations_renter_room_active_idx` (see
// supabase/reservation_duplicate_guard_migration.sql); these helpers mirror
// the same rule in the UI so the form can switch to a pending state and
// server rejections (SQLSTATE 23505) read as a plain-language message.
import { friendlyError } from './errorMessage';

export const ACTIVE_RESERVATION_STATUSES = ['pending', 'approved', 'awaiting_payment', 'confirmed'];

export const DUPLICATE_RESERVATION_MESSAGE =
  'You already have an active request for this room. Track it in My reservations.';

const STATUS_LABELS = {
  pending: 'pending',
  approved: 'approved',
  awaiting_payment: 'awaiting payment',
  confirmed: 'confirmed',
};

export function reservationStatusLabel(status) {
  return STATUS_LABELS[status] || String(status || '').replace(/_/g, ' ');
}

// The renter's active request for a room, or null. Rows that are missing a
// status or belong to a terminal state never match.
export function findActiveRequest(reservations, roomId) {
  if (!roomId || !Array.isArray(reservations)) return null;
  return (
    reservations.find(
      (row) => row && row.room_id === roomId && ACTIVE_RESERVATION_STATUSES.includes(row.status),
    ) || null
  );
}

// True when the server rejected the insert because an active request already
// exists for this renter + room (partial unique index violation).
export function isDuplicateReservationError(error) {
  if (!error) return false;
  if (String(error.code ?? error.status ?? '') === '23505') return true;
  const message = String(error.message || '').toLowerCase();
  return (
    message.includes('duplicate key') ||
    message.includes('reservations_renter_room_active_idx') ||
    (/unique/.test(message) && message.includes('reservation'))
  );
}

// Duplicate rejections get the specific message; everything else goes
// through the shared friendlyError() mapping (never raw DB text).
export function friendlyReservationError(error, fallback) {
  if (isDuplicateReservationError(error)) return DUPLICATE_RESERVATION_MESSAGE;
  return friendlyError(error, fallback);
}
