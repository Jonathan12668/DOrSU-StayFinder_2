// Pure calculations for owner analytics. All inputs are real database rows;
// nothing here invents values — empty inputs produce zeroes and empty series.

export const RESERVATION_STATUSES = [
  'pending', 'approved', 'awaiting_payment', 'confirmed',
  'rejected', 'expired', 'cancelled', 'completed', 'refunded',
];

// Statuses that hold units against a room's inventory.
const HOLDING_STATUSES = ['approved', 'awaiting_payment', 'confirmed', 'completed'];
const PENDING_STATUSES = ['pending'];

const qty = (r) => Number(r?.requested_quantity || 1);

/**
 * Availability for one room row given its reservations.
 * occupied = manually recorded external units + units held by
 * approved/awaiting_payment/confirmed/completed reservation records.
 * pending requests are reported separately and do not hold units.
 */
export function roomAvailability(room, reservations = []) {
  const totalUnits = Number(room?.total_units || 0);
  const external = Number(room?.external_occupied_units || 0);
  const forRoom = reservations.filter((r) => r.room_id === room?.id);
  const heldByReservations = forRoom
    .filter((r) => HOLDING_STATUSES.includes(r.status))
    .reduce((sum, r) => sum + qty(r), 0);
  const pendingRequests = forRoom.filter((r) => PENDING_STATUSES.includes(r.status)).length;
  const occupiedUnits = Math.min(totalUnits, external + heldByReservations);
  return {
    totalUnits,
    externalOccupiedUnits: external,
    reservedUnits: heldByReservations,
    occupiedUnits,
    availableUnits: Math.max(0, totalUnits - occupiedUnits),
    pendingRequests,
    occupancyRate: totalUnits > 0 ? occupiedUnits / totalUnits : 0,
  };
}

export function summarizeReservations(reservations = []) {
  const byStatus = Object.fromEntries(RESERVATION_STATUSES.map((s) => [s, 0]));
  for (const r of reservations) {
    if (r.status in byStatus) byStatus[r.status] += 1;
  }
  return {
    total: reservations.length,
    byStatus,
    pending: byStatus.pending || 0,
    confirmed: (byStatus.confirmed || 0) + (byStatus.completed || 0),
  };
}

/** Per-property reservation counts. Uses house_name_snapshot when present. */
export function reservationsByProperty(reservations = []) {
  const map = new Map();
  for (const r of reservations) {
    const name = r.house_name_snapshot || r.room?.boarding_house?.house_name || 'Unknown property';
    const entry = map.get(name) || { name, total: 0, pending: 0, confirmed: 0 };
    entry.total += 1;
    if (r.status === 'pending') entry.pending += 1;
    if (['confirmed', 'completed'].includes(r.status)) entry.confirmed += 1;
    map.set(name, entry);
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

/** Monthly reservation counts for the last `months` months ending now. */
export function monthlyTrend(reservations = [], months = 6, now = new Date()) {
  const buckets = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    buckets.push({
      key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
      label: d.toLocaleDateString('en-PH', { month: 'short', year: 'numeric' }),
      count: 0,
    });
  }
  const index = new Map(buckets.map((b, i) => [b.key, i]));
  for (const r of reservations) {
    if (!r.created_at) continue;
    const d = new Date(r.created_at);
    if (Number.isNaN(d.getTime())) continue;
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (index.has(key)) buckets[index.get(key)].count += 1;
  }
  return buckets;
}

export function ownerTotals(houses = [], reservations = []) {
  const rooms = houses.flatMap((h) => (h.rooms || []).map((room) => ({ ...room, house: h })));
  let totalUnits = 0; let occupiedUnits = 0; let availableUnits = 0; let pendingRequests = 0;
  for (const room of rooms) {
    const a = roomAvailability(room, reservations);
    totalUnits += a.totalUnits;
    occupiedUnits += a.occupiedUnits;
    availableUnits += a.availableUnits;
    pendingRequests += a.pendingRequests;
  }
  return {
    properties: houses.length,
    activeListings: houses.filter((h) => h.listing_status === 'active').length,
    rooms: rooms.length,
    totalUnits, occupiedUnits, availableUnits, pendingRequests,
    occupancyRate: totalUnits > 0 ? occupiedUnits / totalUnits : 0,
  };
}
