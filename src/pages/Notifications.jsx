import { friendlyError } from '../lib/errorMessage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Building2,
  CalendarDays,
  CheckCircle2,
  Info,
  Mail,
  MailOpen,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useConfirm } from '../components/ConfirmDialog';
import { fetchMyNotifications, setRead, softDelete } from '../lib/notificationsApi';
import {
  categoryOf, exactTime, filterNotifications, groupByDay, iconFor, isUnread, relatedLink, relativeTime,
} from '../lib/notifications';
import Notice from '../components/Notice';

const PAGE_SIZE = 20;
const TABS = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'reservation', label: 'Reservations' },
  { id: 'listing', label: 'Listings' },
  { id: 'account', label: 'Account' },
];

const ICONS = {
  calendar: CalendarDays,
  building: Building2,
  shield: ShieldCheck,
  check: CheckCircle2,
  alert: AlertTriangle,
  cancel: X,
  info: Info,
};

export default function Notifications() {
  const { user, profile } = useAuth();
  const { confirm } = useConfirm();
  const [rows, setRows] = useState([]);
  const [loadedPages, setLoadedPages] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [busyId, setBusyId] = useState('');

  const loadFirst = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError('');
    const { rows: first, hasMore: more, error: qError } = await fetchMyNotifications(user.id, PAGE_SIZE, 0);
    if (qError) setError(friendlyError(qError));
    setRows(first);
    setLoadedPages(1);
    setHasMore(more);
    setLoading(false);
  }, [user]);

  useEffect(() => { loadFirst(); }, [loadFirst]);

  async function loadMore() {
    if (!user || loadingMore || !hasMore) return;
    setLoadingMore(true);
    const { rows: next, hasMore: more, error: qError } = await fetchMyNotifications(user.id, PAGE_SIZE, loadedPages * PAGE_SIZE);
    setLoadingMore(false);
    if (qError) { setError(friendlyError(qError)); return; }
    setRows(current => [...current, ...next]);
    setLoadedPages(p => p + 1);
    setHasMore(more);
  }

  const filtered = useMemo(
    () => filterNotifications(rows, { tab, search, dateFrom, dateTo }),
    [rows, tab, search, dateFrom, dateTo],
  );
  const groups = useMemo(() => groupByDay(filtered), [filtered]);
  const unreadCount = useMemo(() => rows.filter(isUnread).length, [rows]);
  const readCount = useMemo(() => rows.filter(r => r.read_at && !r.deleted_at).length, [rows]);

  async function toggleRead(row) {
    const next = isUnread(row);
    setBusyId(row.id);
    setError('');
    const { error: updError } = await setRead(user.id, [row.id], next);
    setBusyId('');
    if (updError) { setError(friendlyError(updError)); return; }
    setRows(current => current.map(r => (r.id === row.id ? { ...r, read_at: next ? new Date().toISOString() : null } : r)));
    setNotice(next ? 'Marked as read.' : 'Marked as unread.');
  }

  async function removeOne(row) {
    await confirm({
      title: 'Delete this notification?',
      tone: 'danger',
      confirmLabel: 'Delete notification',
      message: (<><strong>{row.title}</strong> will be removed from your notification history.</>),
      action: async () => {
        setBusyId(row.id);
        setError('');
        const { error: delError } = await softDelete(user.id, [row.id]);
        setBusyId('');
        if (delError) { setError(friendlyError(delError)); return; }
        setRows(current => current.filter(r => r.id !== row.id));
        setNotice('Notification deleted.');
      },
    });
  }

  async function markAllRead() {
    const ids = rows.filter(isUnread).map(r => r.id);
    if (!ids.length) { setNotice('Everything is already marked as read.'); return; }
    setBusyId('all');
    setError('');
    const { error: updError } = await setRead(user.id, ids, true);
    setBusyId('');
    if (updError) { setError(friendlyError(updError)); return; }
    const now = new Date().toISOString();
    setRows(current => current.map(r => (isUnread(r) ? { ...r, read_at: now } : r)));
    setNotice(`${ids.length} notification${ids.length === 1 ? '' : 's'} marked as read.`);
  }

  async function clearRead() {
    const ids = rows.filter(r => r.read_at && !r.deleted_at).map(r => r.id);
    if (!ids.length) { setNotice('No read notifications to clear.'); return; }
    await confirm({
      title: 'Clear read notifications?',
      tone: 'danger',
      confirmLabel: 'Clear notifications',
      message: (<>Clear <strong>{ids.length} read notification{ids.length === 1 ? '' : 's'}</strong>? They will be removed from your history.</>),
      action: async () => {
        setBusyId('clear');
        setError('');
        const { error: delError } = await softDelete(user.id, ids);
        setBusyId('');
        if (delError) { setError(friendlyError(delError)); return; }
        setRows(current => current.filter(r => !ids.includes(r.id)));
        setNotice('Read notifications cleared.');
      },
    });
  }

  if (!user) return null;
  if (loading) return <section className="section" role="status"><h2>Notifications</h2><p>Loading your history…</p></section>;

  return (
    <section className="section sf-notif-page">
      <div className="sf-notif-head">
        <div>
          <h2><Bell size={22} /> Notifications</h2>
          <p>Your complete event history — reservations, listings and account activity. {unreadCount > 0 && <strong>{unreadCount} unread</strong>}</p>
        </div>
        <div className="sf-notif-head-actions">
          <button type="button" className="btn secondary" disabled={busyId === 'all' || unreadCount === 0} onClick={markAllRead}>
            <MailOpen size={16} /> Mark all as read
          </button>
          <button type="button" className="btn secondary" disabled={busyId === 'clear' || readCount === 0} onClick={clearRead}>
            <Trash2 size={16} /> Clear read notifications
          </button>
        </div>
      </div>

      {error && <Notice type="error">{error}</Notice>}
      {notice && <Notice type="success">{notice}</Notice>}

      <div className="sf-notif-tabs" role="tablist" aria-label="Filter notifications by type">
        {TABS.map(t => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? 'active' : ''}
            onClick={() => setTab(t.id)}
          >
            {t.label}{t.id === 'unread' && unreadCount > 0 ? ` (${unreadCount})` : ''}
          </button>
        ))}
      </div>

      <div className="sf-notif-filters">
        <label className="sf-notif-search">
          <Search size={17} />
          <span className="sr-only">Search notifications</span>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search keyword in title or message…" />
        </label>
        <label>From <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} aria-label="From date" /></label>
        <label>To <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} aria-label="To date" /></label>
        {(search || dateFrom || dateTo) && (
          <button type="button" className="btn ghost" onClick={() => { setSearch(''); setDateFrom(''); setDateTo(''); }}>Reset filters</button>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="sf-notif-empty">
          <Bell size={34} aria-hidden="true" />
          <h3>You&rsquo;re all caught up</h3>
          <p>{rows.length === 0 ? 'Reservation, listing and account events will appear here as they happen.' : 'No notifications match these filters.'}</p>
        </div>
      ) : groups.map(group => (
        <section key={group.label} className="sf-notif-group" aria-label={group.label}>
          <h3 className="sf-notif-group-title">{group.label}</h3>
          <ul className="sf-notif-list">
            {group.rows.map(row => {
              const Icon = ICONS[iconFor(row)] || Info;
              const unread = isUnread(row);
              const link = relatedLink(row, profile?.role);
              return (
                <li key={row.id} className={`sf-notif-item${unread ? ' unread' : ''}`}>
                  <span className={`sf-notif-icon sf-notif-icon-${categoryOf(row)}`} aria-hidden="true"><Icon size={19} /></span>
                  <div className="sf-notif-body">
                    <Link
                      to={link}
                      className="sf-notif-title"
                      onClick={() => { if (unread) toggleRead(row); }}
                    >
                      {row.title}
                    </Link>
                    <p>{row.body}</p>
                    <span className="sf-notif-meta">
                      {unread && <span className="sf-notif-dot" aria-label="Unread" />} 
                      <time dateTime={row.created_at} title={exactTime(row.created_at)}>{relativeTime(row.created_at)}</time>
                      <span className="sf-notif-cat">{categoryOf(row)}</span>
                    </span>
                  </div>
                  <div className="sf-notif-actions">
                    <button
                      type="button"
                      className="btn ghost"
                      disabled={busyId === row.id}
                      onClick={() => toggleRead(row)}
                      aria-label={unread ? `Mark “${row.title}” as read` : `Mark “${row.title}” as unread`}
                    >
                      {unread ? <MailOpen size={16} /> : <Mail size={16} />}
                      <span>{unread ? 'Mark read' : 'Mark unread'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn ghost danger-text"
                      disabled={busyId === row.id}
                      onClick={() => removeOne(row)}
                      aria-label={`Delete “${row.title}”`}
                    >
                      <Trash2 size={16} /><span>Delete</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {hasMore && (
        <div className="sf-notif-more">
          <button type="button" className="btn secondary" disabled={loadingMore} onClick={loadMore}>
            {loadingMore ? 'Loading…' : 'Load older notifications'}
          </button>
        </div>
      )}
    </section>
  );
}
