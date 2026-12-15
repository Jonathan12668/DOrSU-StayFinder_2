import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { Compass, Heart, CalendarDays, Building2, ShieldCheck, LogOut, Menu, X, CircleUserRound, ClipboardCheck, Search, ArrowRight, SlidersHorizontal } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import NotificationBell from './NotificationBell';
import AdminToasts from './AdminToasts';
import ThemeToggle from './ThemeToggle';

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

// Landing-only Filters button + panel (popover on desktop, bottom sheet
// on mobile). Writes barangay/avail/sort URL params that Discover derives
// its filters from. Barangay options load lazily on first open.
function LandingFilters() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const [areas, setAreas] = useState(null);
  const buttonRef = useRef(null);
  const panelRef = useRef(null);
  const firstFieldRef = useRef(null);

  const barangay = searchParams.get('barangay') || '';
  const availability = searchParams.get('avail') || 'all';
  const sort = searchParams.get('sort') || 'newest';
  const activeCount = [barangay, availability !== 'all', sort !== 'newest'].filter(Boolean).length;

  useEffect(() => {
    if (!open || areas !== null || !supabase) return undefined;
    let live = true;
    supabase
      .from('boarding_houses')
      .select('barangay')
      .eq('listing_status', 'active')
      .then(({ data }) => {
        if (!live) return;
        const unique = [...new Set((data || []).map((row) => row.barangay).filter(Boolean))].sort();
        setAreas(unique);
      });
    return () => { live = false; };
  }, [open, areas]);

  useEffect(() => {
    if (!open) return undefined;
    const focusTimer = window.setTimeout(() => firstFieldRef.current?.focus(), 30);
    const onKey = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function update(key, value) {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (value) params.set(key, value);
      else params.delete(key);
      return params;
    }, { replace: true });
  }

  function clearAll() {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      params.delete('barangay');
      params.delete('avail');
      params.delete('sort');
      return params;
    }, { replace: true });
  }

  function handlePanelKeyDown(event) {
    if (event.key !== 'Tab' || !panelRef.current) return;
    const focusables = panelRef.current.querySelectorAll(
      'select, button:not([disabled]), [href], input:not([disabled])',
    );
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const barangayOptions = areas || (barangay ? [barangay] : []);

  return (
    <div className="landing-filters">
      <button
        ref={buttonRef}
        type="button"
        className="landing-filters-btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={activeCount ? `Filters, ${activeCount} active` : 'Filters'}
        onClick={() => setOpen((value) => !value)}
      >
        <SlidersHorizontal size={17} aria-hidden="true" />
        <span>Filters</span>
        {activeCount > 0 && (
          <span className="landing-filters-count" aria-hidden="true">{activeCount}</span>
        )}
      </button>
      {open && (
        <>
          <button
            type="button"
            className="landing-filters-backdrop"
            aria-label="Close filters"
            onClick={() => setOpen(false)}
          />
          <div
            ref={panelRef}
            className="landing-filters-panel"
            role="dialog"
            aria-label="Filters"
            onKeyDown={handlePanelKeyDown}
          >
            <label className="landing-filters-field">
              <span>Barangay</span>
              <select
                ref={firstFieldRef}
                value={barangay}
                aria-label="Filter by barangay"
                onChange={(event) => update('barangay', event.target.value || null)}
              >
                <option value="">All locations</option>
                {barangayOptions.map((area) => (
                  <option key={area} value={area}>{area}</option>
                ))}
              </select>
            </label>
            <label className="landing-filters-field">
              <span>Availability</span>
              <select
                value={availability}
                aria-label="Filter by availability"
                onChange={(event) => update('avail', event.target.value === 'all' ? null : event.target.value)}
              >
                <option value="all">All properties</option>
                <option value="available">Available properties</option>
                <option value="limited">Limited availability</option>
                <option value="full">Fully occupied</option>
                <option value="unavailable">Unavailable</option>
              </select>
            </label>
            <label className="landing-filters-field">
              <span>Sort by</span>
              <select
                value={sort}
                aria-label="Sort properties"
                onChange={(event) => update('sort', event.target.value === 'newest' ? null : event.target.value)}
              >
                <option value="newest">Newest listings</option>
                <option value="nearest">Nearest to DOrSU</option>
                <option value="price-asc">Lowest price</option>
                <option value="rating-desc">Highest rated</option>
              </select>
            </label>
            <div className="landing-filters-actions">
              <button type="button" className="reset-btn" onClick={clearAll} disabled={activeCount === 0}>
                Clear all
              </button>
              <button type="button" className="btn primary landing-filters-done" onClick={() => setOpen(false)}>
                Done
              </button>
            </div>
          </div>
        </>
      )}
    </div>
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
        {isLanding && <LandingFilters />}
        <div className="account">
          <ThemeToggle />
          {user ? (
            <>
              <Link to="/account" className="user-label" onClick={() => setOpen(false)}>
                {profile?.avatar_url ? (
                  <img className="sf-user-avatar" src={profile.avatar_url} alt="" />
                ) : (
                  <span className="sf-user-avatar sf-user-avatar-initials" aria-hidden="true">
                    {(() => { const n = (profile?.full_name || user.email || 'S').trim().split(/\s+/); return (n.length > 1 ? `${n[0][0]}${n[n.length - 1][0]}` : n[0].slice(0, 2)).toUpperCase(); })()}
                  </span>
                )}
                <span>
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
                </span>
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
      {/* Toast renderer for the public/renter/owner shell (admin pages use
          their own shell and mount it there, so toasts never duplicate). */}
      <AdminToasts />
    </div>
  );
}
