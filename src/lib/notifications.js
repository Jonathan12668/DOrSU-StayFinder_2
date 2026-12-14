// Pure helpers for the Notifications Center: categorization fallback,
// relative time, day grouping, filtering and related-link resolution.
// Rows come from public.notifications (recipient_id = current user only,
// enforced by RLS). Anything unknown degrades to the 'system' category.

export const CATEGORIES = ['reservation', 'listing', 'account', 'system'];

export function categoryOf(row) {
  if (row?.category && CATEGORIES.includes(row.category)) return row.category;
  const type = row?.notification_type || '';
  if (/^(reservation_|payment_)/.test(type)) return 'reservation';
  if (/^(listing_|house_|saved_|favorite_)/.test(type)) return 'listing';
  if (/^(owner_application_|account_|password_|profile_|security_)/.test(type)) return 'account';
  return 'system';
}

export function isUnread(row) {
  return !row?.read_at && !row?.deleted_at;
}

export function relativeTime(value, now = new Date()) {
  const then = new Date(value);
  if (Number.isNaN(then.getTime())) return '';
  const seconds = Math.floor((now - then) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} ago`;
  const years = Math.floor(months / 12);
  return `${years} year${years === 1 ? '' : 's'} ago`;
}

export function exactTime(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString([], {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

function dayKey(date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

/** Groups newest-first rows into [{label, rows}] with Today/Yesterday/date labels. */
export function groupByDay(rows, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const groups = new Map();
  for (const row of rows) {
    const d = new Date(row.created_at);
    if (Number.isNaN(d.getTime())) continue;
    const key = dayKey(d);
    if (!groups.has(key)) {
      const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      const label = dayStart.getTime() === today.getTime()
        ? 'Today'
        : dayStart.getTime() === yesterday.getTime()
          ? 'Yesterday'
          : d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
      groups.set(key, { label, dayStart, rows: [] });
    }
    groups.get(key).rows.push(row);
  }
  return [...groups.values()].sort((a, b) => b.dayStart - a.dayStart);
}

/**
 * tab: 'all' | 'unread' | 'reservation' | 'listing' | 'account'
 * dateFrom/dateTo: 'YYYY-MM-DD' or '' (inclusive, local)
 */
export function filterNotifications(rows, { tab = 'all', search = '', dateFrom = '', dateTo = '' } = {}) {
  const q = search.trim().toLowerCase();
  return rows.filter(row => {
    if (row.deleted_at) return false;
    const category = categoryOf(row);
    if (tab === 'unread' && !isUnread(row)) return false;
    if (['reservation', 'listing', 'account'].includes(tab) && category !== tab) return false;
    if (dateFrom || dateTo) {
      const created = (row.created_at || '').slice(0, 10);
      if (dateFrom && created < dateFrom) return false;
      if (dateTo && created > dateTo) return false;
    }
    if (q && !`${row.title || ''} ${row.body || ''} ${row.notification_type || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

/**
 * Best in-app destination for a notification, resolved by category/type
 * and the viewer's role. reservation → reservations dashboard for the
 * viewer's role; listing → public property page; account → account page
 * (admins land on the relevant admin queue).
 */
export function relatedLink(row, role) {
  const category = categoryOf(row);
  const type = row?.notification_type || '';
  const relatedId = row?.related_id || null;
  if (type.startsWith('owner_application_')) {
    if (role === 'admin') return '/admin/owner-applications';
    if (role === 'owner') return '/owner';
    return '/account';
  }
  if (category === 'reservation') {
    if (role === 'owner') return '/owner/reservations';
    if (role === 'admin') return '/admin/reservations';
    return '/my-reservations';
  }
  if (category === 'listing') {
    if (relatedId && !type.startsWith('listing_awaiting') && !type.startsWith('listing_reported')) {
      return `/property/${relatedId}`;
    }
    if (role === 'admin') return '/admin/listings';
    if (role === 'owner' && type.startsWith('listing_')) return '/owner';
    return relatedId ? `/property/${relatedId}` : '/';
  }
  if (category === 'account') return role === 'admin' ? '/admin/owner-applications' : '/account';
  return '/';
}

export function iconFor(row) {
  const type = row?.notification_type || '';
  const category = categoryOf(row);
  if (type.includes('cancel')) return 'cancel';
  if (type.includes('reject') || type.includes('unpublish') || type.includes('flag') || type.includes('removed') || type.includes('unavailable')) return 'alert';
  if (type.includes('approv') || type.includes('confirm') || type.includes('verified') || type.includes('published')) return 'check';
  if (category === 'reservation') return 'calendar';
  if (category === 'listing') return 'building';
  if (category === 'account') return 'shield';
  return 'info';
}
