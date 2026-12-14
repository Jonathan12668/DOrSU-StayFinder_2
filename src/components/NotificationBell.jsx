import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { fetchMyNotifications, fetchUnreadCount, setRead } from '../lib/notificationsApi';
import { exactTime, isUnread, relatedLink, relativeTime } from '../lib/notifications';

export default function NotificationBell({ className = '' }) {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const wrapRef = useRef(null);

  const refresh = useCallback(async () => {
    if (!user) { setItems([]); setUnread(0); return; }
    const [list, count] = await Promise.all([
      fetchMyNotifications(user.id, 5, 0),
      fetchUnreadCount(user.id),
    ]);
    setItems(list.rows);
    setUnread(count);
  }, [user]);

  useEffect(() => { refresh(); }, [refresh, location.pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = event => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false);
    };
    const onKey = event => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onPointer); document.removeEventListener('keydown', onKey); };
  }, [open]);

  if (!user) return null;

  async function openItem(item) {
    setOpen(false);
    if (isUnread(item)) {
      await setRead(user.id, [item.id], true);
      setItems(current => current.map(i => (i.id === item.id ? { ...i, read_at: new Date().toISOString() } : i)));
      setUnread(current => Math.max(0, current - 1));
    }
    navigate(relatedLink(item, profile?.role));
  }

  return (
    <div className="sf-bell-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`sf-bell-btn ${className}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        onClick={() => setOpen(value => !value)}
      >
        <Bell size={21} />
        {unread > 0 && <span className="sf-bell-badge" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="sf-bell-menu" role="menu" aria-label="Latest notifications">
          <div className="sf-bell-head"><strong>Notifications</strong></div>
          {items.length === 0 ? (
            <p className="sf-bell-empty">You&rsquo;re all caught up.</p>
          ) : items.map(item => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className={`sf-bell-item${isUnread(item) ? ' unread' : ''}`}
              onClick={() => openItem(item)}
            >
              <span className="sf-bell-item-title">{item.title}</span>
              <span className="sf-bell-item-body">{item.body}</span>
              <time className="sf-bell-item-time" title={exactTime(item.created_at)}>{relativeTime(item.created_at)}</time>
            </button>
          ))}
          <Link className="sf-bell-all" to="/notifications" onClick={() => setOpen(false)}>View all notifications</Link>
        </div>
      )}
    </div>
  );
}
