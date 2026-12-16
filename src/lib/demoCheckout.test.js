import { describe, expect, it } from 'vitest';
import { demoAmountPesos, formatDemoAmount, reservationReference } from './demoCheckout';

describe('reservationReference', () => {
  it('derives a short SF- reference from a UUID', () => {
    expect(reservationReference('23f2a7a3-cd87-46b6-af4e-3e09d236331d')).toBe('SF-23F2A7A3');
  });
  it('handles missing ids', () => {
    expect(reservationReference(null)).toBe('—');
    expect(reservationReference(undefined)).toBe('—');
  });
});

describe('demoAmountPesos', () => {
  it('prefers the deposit amount when present', () => {
    expect(demoAmountPesos({ deposit_amount: 500, price_per_unit: 1500, requested_quantity: 2 })).toBe(500);
  });
  it('falls back to price × quantity', () => {
    expect(demoAmountPesos({ deposit_amount: null, price_per_unit: 1500, requested_quantity: 2 })).toBe(3000);
    expect(demoAmountPesos({ price_per_unit: 1500 })).toBe(1500);
  });
  it('returns 0 for missing/invalid amounts', () => {
    expect(demoAmountPesos(null)).toBe(0);
    expect(demoAmountPesos({})).toBe(0);
  });
  it('formats pesos', () => {
    expect(formatDemoAmount(1500)).toBe('₱1,500');
    expect(formatDemoAmount(0)).toBe('Amount pending');
  });
});
