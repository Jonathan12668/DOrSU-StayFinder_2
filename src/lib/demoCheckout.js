// Helpers for the simulated (demo) checkout page. Pure formatting and
// amount logic only — the demo never writes to the database.

export function reservationReference(id) {
  if (!id) return '—';
  return `SF-${String(id).replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

export function demoAmountPesos(reservation) {
  if (!reservation) return 0;
  const amount = reservation.deposit_amount != null
    ? Number(reservation.deposit_amount)
    : Number(reservation.price_per_unit || 0) * Number(reservation.requested_quantity || 1);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

export function formatDemoAmount(amountPesos) {
  return amountPesos > 0 ? `₱${amountPesos.toLocaleString('en-PH')}` : 'Amount pending';
}
