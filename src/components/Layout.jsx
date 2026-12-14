import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { Compass, Heart, CalendarDays, Building2, ShieldCheck, LogOut, Menu, X, CircleUserRound, ClipboardCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import NotificationBell from './NotificationBell';

export default function Layout({ children }) {
  const { user, profile, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const role = profile?.role;
  const links = [
    { to: '/', label: 'Discover', icon: Compass },
    ...(role === 'renter' ? [
      { to: '/favorites', label: 'Saved places', icon: Heart },
      { to: '/my-reservations', label: 'My reservations', icon: CalendarDays },
    ] : []),
    ...(role === 'owner' ? [
      { to: '/owner', label: 'Owner workspace', icon: Building2 },
      { to: '/owner/manage', label: 'Manage properties', icon: Building2 },
      { to: '/owner/rooms', label: 'Rooms', icon: Building2 },
      { to: '/owner/reservations', label: 'Reservation requests', icon: CalendarDays },
      { to: '/owner/analytics', label: 'Analytics', icon: ClipboardCheck },
    ] : []),
    ...(role === 'admin' ? [
      { to: '/admin', label: 'Admin overview', icon: ShieldCheck },
      { to: '/admin/owner-applications', label: 'Owner applications', icon: ClipboardCheck },
    ] : []),
  ];

  async function logout() {
    await signOut();
    navigate('/');
    setOpen(false);
  }

  return (
    <div className="shell">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <header className="topbar">
        <Link to="/" className="brand" onClick={() => setOpen(false)}>
          <span className="brandmark">S</span>
          <span>StayFinder<small>DOrSU student housing</small></span>
        </Link>
        <button className="mobile-toggle" onClick={() => setOpen(!open)} aria-label="Toggle menu" aria-expanded={open}>
          {open ? <X /> : <Menu />}
        </button>
        <nav className={open ? 'nav open' : 'nav'} aria-label="Main navigation">
          {links.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === '/'} onClick={() => setOpen(false)}>
              <Icon size={17} />{label}
            </NavLink>
          ))}
          {user ? (
            <NavLink className="mobile-menu-item" to="/account" onClick={() => setOpen(false)}>
              <CircleUserRound size={17} />Profile / Account
            </NavLink>
          ) : (
            <>
              <NavLink className="mobile-menu-item" to="/login" onClick={() => setOpen(false)}>
                Log in
              </NavLink>
              <NavLink className="mobile-menu-item" to="/register" onClick={() => setOpen(false)}>
                Get started
              </NavLink>
            </>
          )}
        </nav>
        <div className="account">
          {user ? (
            <>
              <Link to="/account" className="user-label" onClick={() => setOpen(false)}>
                {profile?.full_name || user.email}
                <small>
                  {role === 'renter'
                    ? 'Student account'
                    : role === 'owner'
                      ? 'Verified property owner'
                      : role === 'admin'
                        ? 'Platform administrator'
                        : 'Loading account'}
                </small>
              </Link>
              <NotificationBell />
              <button className="iconbtn" onClick={logout} title="Sign out" aria-label="Sign out">
                <LogOut size={18} />
              </button>
            </>
          ) : (
            <>
              <Link className="btn ghost" to="/login">Log in</Link>
              <Link className="btn primary" to="/register">Get started</Link>
            </>
          )}
        </div>
      </header>
      <main id="main-content">{children ?? <Outlet />}</main>
      <footer>
        <span>© {new Date().getFullYear()} DOrSU StayFinder</span>
        <nav className="footer-links" aria-label="Footer">
          <Link to="/">Discover</Link>
          {user ? (
            <>
              <Link to="/account">My account</Link>
              {role === 'renter' && <Link to="/my-reservations">My reservations</Link>}
              {role === 'renter' && <Link to="/favorites">Saved places</Link>}
              {role === 'owner' && <Link to="/owner">Owner workspace</Link>}
              {role === 'admin' && <Link to="/admin">Admin overview</Link>}
            </>
          ) : (
            <>
              <Link to="/login">Log in</Link>
              <Link to="/register">Create account</Link>
            </>
          )}
        </nav>
        <span>Find a place that feels like home.</span>
      </footer>
    </div>
  );
}
