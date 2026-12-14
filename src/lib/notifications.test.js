import { describe, expect, it } from 'vitest';
import {
  categoryOf, filterNotifications, groupByDay, iconFor, isUnread, relatedLink, relativeTime,
} from './notifications';

const NOW = new Date(2026, 5, 15, 12, 0, 0); // Jun 15 2026 noon local

describe('categoryOf', () => {
  it('uses stored category, else maps from type, else system', () => {
    expect(categoryOf({ category: 'listing', notification_type: 'reservation_x' })).toBe('listing');
    expect(categoryOf({ notification_type: 'reservation_approved' })).toBe('reservation');
    expect(categoryOf({ notification_type: 'owner_application_approved' })).toBe('account');
    expect(categoryOf({ notification_type: 'something_else' })).toBe('system');
    expect(categoryOf({})).toBe('system');
  });
});

describe('relativeTime', () => {
  it('formats minutes hours days', () => {
    expect(relativeTime(new Date(NOW - 5 * 60000), NOW)).toBe('5 minutes ago');
    expect(relativeTime(new Date(NOW - 2 * 3600000), NOW)).toBe('2 hours ago');
    expect(relativeTime(new Date(NOW - 3 * 86400000), NOW)).toBe('3 days ago');
    expect(relativeTime('garbage', NOW)).toBe('');
  });
});

describe('groupByDay + isUnread', () => {
  it('labels Today/Yesterday/dates newest first', () => {
    const rows = [
      { id: 1, created_at: '2026-06-13T09:00:00', read_at: '2026-06-13T10:00:00' },
      { id: 2, created_at: '2026-06-15T08:00:00', read_at: null },
      { id: 3, created_at: '2026-06-14T20:00:00', read_at: null },
    ];
    const groups = groupByDay(rows, NOW);
    expect(groups.map(g => g.label)).toEqual(['Today', 'Yesterday', expect.stringContaining('Jun 13')]);
    expect(isUnread(rows[1])).toBe(true);
    expect(isUnread(rows[0])).toBe(false);
    expect(isUnread({ ...rows[1], deleted_at: '2026-06-15T10:00:00' })).toBe(false);
  });
});

describe('filterNotifications', () => {
  const rows = [
    { id: 1, title: 'Approved', body: 'x', notification_type: 'reservation_approved', created_at: '2026-06-15T08:00:00', read_at: null },
    { id: 2, title: 'Listed', body: 'y', notification_type: 'listing_verified', created_at: '2026-06-10T08:00:00', read_at: '2026-06-10T09:00:00' },
    { id: 3, title: 'Gone', body: 'z', notification_type: 'reservation_x', created_at: '2026-06-15T08:00:00', read_at: null, deleted_at: '2026-06-15T09:00:00' },
  ];
  it('filters tabs, search, dates and hides deleted', () => {
    expect(filterNotifications(rows, { tab: 'unread' }).map(r => r.id)).toEqual([1]);
    expect(filterNotifications(rows, { tab: 'listing' }).map(r => r.id)).toEqual([2]);
    expect(filterNotifications(rows, { search: 'approved' }).map(r => r.id)).toEqual([1]);
    expect(filterNotifications(rows, { dateFrom: '2026-06-11' }).map(r => r.id)).toEqual([1]);
    expect(filterNotifications(rows, {}).map(r => r.id)).toEqual([1, 2]);
  });
});

describe('relatedLink + iconFor', () => {
  it('resolves role-aware destinations', () => {
    expect(relatedLink({ notification_type: 'reservation_approved', related_id: 'r1' }, 'renter')).toBe('/my-reservations');
    expect(relatedLink({ notification_type: 'reservation_submitted', related_id: 'r1' }, 'owner')).toBe('/owner/reservations');
    expect(relatedLink({ notification_type: 'listing_verified', related_id: 'h1' }, 'owner')).toBe('/property/h1');
    expect(relatedLink({ notification_type: 'owner_application_submitted', related_id: 'a1' }, 'admin')).toBe('/admin/owner-applications');
    expect(relatedLink({ notification_type: 'password_changed' }, 'renter')).toBe('/account');
  });
  it('picks sensible icons', () => {
    expect(iconFor({ notification_type: 'reservation_cancelled' })).toBe('cancel');
    expect(iconFor({ notification_type: 'listing_unpublished' })).toBe('alert');
    expect(iconFor({ notification_type: 'reservation_confirmed' })).toBe('check');
  });
});
