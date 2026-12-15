import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { Compass, Heart, CalendarDays, Building2, ShieldCheck, LogOut, Menu, X, CircleUserRound, ClipboardCheck, Search, ArrowRight } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import NotificationBell from './NotificationBell';

// Landing-only search: writes the shared `q` URL param that Discover
// derives its search from, so typing here filters live without a reload.
function LandingSearch() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [value, setValue] = useState(() => searchParams.get('q') || '');
  const timerRef = useRef(null);
  const qParam = searchParams.get('q') || '';

  useEffect(() => {
    setValue(qParam);
  }, [qParam]);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  function writeQuery(next) {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (next) params.set('q', next);
      else params.delete('q');
      return params;
    }, { replace: true });
  }

  function handleChange(event) {
    const next = event.target.value;
    setValue(next);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => writeQuery(next.trim()), 400);
  }

  function handleSubmit(event) {
    event.preventDefault();
    window.clearTimeout(timerRef.current);
    writeQuery(value.trim());
  }

  function clearSearch() {
    window.clearTimeout(timerRef.current);
    setValue('');
    writeQuery('');
  }

  return (
    <form className="landing-search" role="search" onSubmit={handleSubmit}>
      <Search size={17} aria-hidden="true" />
      <input
        type="search"
        value={value}
        onChange={handleChange}
        placeholder="Search boarding houses…"
        aria-label="Search boarding houses"
      />
      {value && (
        <button type="button" className="landing-search-clear" onClick={clearSearch} aria-label="Clear search">
          <X size={16} aria-hidden="true" />
        </button>
      )}
      <button type="submit" className="landing-search-submit" aria-label="Search">
        <ArrowRight size={17} aria-hidden="true" />
      </button>
    </form>
  );
}

export default function Layout({ children }) {
  const { user, profile, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const isLanding = location.pathname === '/';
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
      <header className={isLanding ? 'topbar landing-header' : 'topbar'}>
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
        {isLanding && <LandingSearch />}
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
