import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Building2,
  CalendarDays,
  ClipboardList,
  Flag,
  LayoutDashboard,
  LogOut,
  ScrollText,
  Settings,
  Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import AdminToasts from '../components/AdminToasts';
import NotificationBell from '../components/NotificationBell';

function initials(name) {
  return (name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0].toUpperCase())
    .join('') || '?';
}

const NAV = [
  { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/admin/owner-applications', label: 'Owner Applications', icon: ClipboardList, badge: 'pendingApps' },
  { to: '/admin/listings', label: 'Listings', icon: Building2, badge: 'unverified' },
  { to: '/admin/users', label: 'Users', icon: Users },
  { to: '/admin/reservations', label: 'Reservations', icon: CalendarDays },
  { to: '/admin/reports', label: 'Reports', icon: Flag },
  { to: '/admin/settings', label: 'Settings', icon: Settings },
  { to: '/admin/audit-log', label: 'Audit Log', icon: ScrollText },
  { to: '/admin/activity-log', label: 'Activity Log', icon: ScrollText },
];

export default function AdminLayout() {
  const { profile, user, signOut } = useAuth();
  const navigate = useNavigate();
  const [badges, setBadges] = useState({ pendingApps: 0, unverified: 0 });

  useEffect(() => {
    if (!supabase) return undefined;
    let cancelled = false;
    async function loadBadges() {
      const [apps, listings] = await Promise.all([
        supabase.from('owner_applications').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('boarding_houses').select('id', { count: 'exact', head: true }).eq('location_verified', false),
      ]);
      if (cancelled) return;
      setBadges({
        pendingApps: apps.count || 0,
        unverified: listings.count || 0,
      });
    }
    loadBadges();
    window.addEventListener('sf-admin-refresh', loadBadges);
    return () => { cancelled = true; window.removeEventListener('sf-admin-refresh', loadBadges); };
  }, []);

  async function handleSignOut() {
    await signOut();
    navigate('/');
  }

  return (
    <div className="sf-admin-shell">
      <aside className="sf-admin-sidebar" aria-label="Admin navigation">
        <Link to="/admin" className="sf-admin-brand">
          <span className="sf-admin-brand-mark"><Building2 size={20} /></span>
          <span><strong>StayFinder</strong><small>Admin Console</small></span>
        </Link>
        <nav className="sf-admin-nav">
          {NAV.map(item => {
            const Icon = item.icon;
            const badge = item.badge ? badges[item.badge] : 0;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `sf-admin-nav-link${isActive ? ' active' : ''}`}
              >
                <Icon size={19} />
                <span>{item.label}</span>
                {badge > 0 && <span className="sf-admin-badge" aria-label={`${badge} pending`}>{badge}</span>}
              </NavLink>
            );
          })}
        </nav>
        <button type="button" className="sf-admin-nav-link sf-admin-signout" onClick={handleSignOut}>
          <LogOut size={19} /><span>Sign Out</span>
        </button>
      </aside>

      <div className="sf-admin-main">
        <header className="sf-admin-topbar">
          <div>
            <strong>{profile?.full_name || user?.email || 'Administrator'}</strong>
            <small>Administrator</small>
          </div>
          <NotificationBell className="sf-admin-bell" />
          <span className="sf-admin-avatar" aria-hidden="true">{initials(profile?.full_name)}</span>
        </header>
        <main id="main-content" className="sf-admin-content" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
      <AdminToasts />
    </div>
  );
}
