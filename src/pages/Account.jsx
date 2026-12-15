import { useEffect, useRef, useState } from 'react';
import { assertPageSession } from '../lib/sessionGuard';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BedDouble,
  Building2,
  CalendarDays,
  ChevronRight,
  CheckCircle2,
  CircleUserRound,
  ClipboardCheck,
  Eye,
  EyeOff,
  FileCheck2,
  Heart,
  LockKeyhole,
  LogOut,
  Mail,
  PencilLine,
  Phone,
  Settings,
  ShieldCheck,
  UserRound,
  Users,
  GraduationCap,
  Sparkles,
  ArrowUpRight,
  BadgeCheck,
  MoreHorizontal,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import Notice from '../components/Notice';
import ProfileHeader from '../components/ProfileHeader';
import ProfileTabs from '../components/ProfileTabs';
import InfoCard from '../components/InfoCard';
import EditProfileDialog from '../components/EditProfileDialog';
import { Favorites, Reservations } from './AccountPages';

const activeReservationStatuses = new Set([
  'pending',
  'approved',
  'awaiting_payment',
  'confirmed',
]);

function displayRole(role) {
  if (role === 'renter') return 'Student';
  if (role === 'owner') return 'Boarding House Owner';
  if (role === 'admin') return 'Administrator';
  return 'Account';
}

function initials(name, email) {
  const words = (name || email || 'S').trim().split(/\s+/);
  return words.length > 1
    ? `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase()
    : words[0].slice(0, 2).toUpperCase();
}

function formatDate(value) {
  if (!value) return 'Not available';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not available';
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date);
}

function splitName(value = '') {
  const [firstName = '', ...lastName] = value.trim().split(/\s+/);
  return { firstName, lastName: lastName.join(' ') };
}

function InfoRow({ icon: Icon, label, value }) {
  return (
    <div className="profile-info-row">
      <span className="profile-info-icon"><Icon size={17} /></span>
      <span className="profile-info-copy">
        <small>{label}</small>
        <strong>{value || 'Not provided'}</strong>
      </span>
    </div>
  );
}

function SummaryCard({ icon: Icon, label, value, detail }) {
  return (
    <article className="profile-summary-row">
      <span className="profile-summary-icon"><Icon size={19} /></span>
      <span className="profile-summary-copy">
        <strong>{label}</strong>
        <small>{detail}</small>
      </span>
      <b>{value}</b>
    </article>
  );
}

function ProfileActionRow({ icon: Icon, title, description, to, onClick, expanded, destructive = false }) {
  const content = (
    <>
      <span className={`profile-action-icon${destructive ? ' is-destructive' : ''}`}>
        <Icon size={19} />
      </span>
      <span className="profile-action-copy">
        <strong>{title}</strong>
        <small>{description}</small>
      </span>
      <ChevronRight className="profile-action-arrow" size={19} />
    </>
  );

  if (to) {
    return <Link className="profile-action-row" to={to}>{content}</Link>;
  }

  return (
    <button
      type="button"
      className={`profile-action-row${destructive ? ' is-destructive' : ''}`}
      onClick={onClick}
      aria-expanded={expanded}
    >
      {content}
    </button>
  );
}

export default function Account() {
  const {
    user,
    profile,
    profileError,
    refreshProfile,
    signOut,
  } = useAuth();
  const navigate = useNavigate();
  const [activeSection, setActiveSection] = useState('overview');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ firstName: '', lastName: '', phone: '' });
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileErrorMessage, setProfileErrorMessage] = useState('');
  const [profileSuccess, setProfileSuccess] = useState('');
  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState('');
  const [ownerApplication, setOwnerApplication] = useState(null);
  const [ownerApplicationLoading, setOwnerApplicationLoading] = useState(true);
  const [ownerApplicationError, setOwnerApplicationError] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [currentVisible, setCurrentVisible] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [preferences, setPreferences] = useState({
    email_notifications: true,
    reservation_status_emails: true,
    show_name_on_reviews: true,
  });
  const [preferencesBusy, setPreferencesBusy] = useState(false);
  const [preferencesError, setPreferencesError] = useState('');
  const [preferencesSuccess, setPreferencesSuccess] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const cancelLogoutRef = useRef(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState(() => {
    const initial = searchParams.get('tab');
    return ['reservations', 'favorites', 'settings'].includes(initial) ? initial : 'overview';
  });
  const [editOpen, setEditOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [favPreview, setFavPreview] = useState([]);
  const [recentReservations, setRecentReservations] = useState([]);

  useEffect(() => {
    if (editing) return;
    const { firstName, lastName } = splitName(profile?.full_name || '');
    setForm({
      firstName,
      lastName,
      phone: profile?.phone || '',
    });
  }, [profile, editing]);

  useEffect(() => {
    if (!logoutOpen) return undefined;
    cancelLogoutRef.current?.focus();
    function handleEscape(event) {
      if (event.key === 'Escape' && !logoutBusy) setLogoutOpen(false);
    }
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [logoutOpen, logoutBusy]);

  useEffect(() => {
    if (!user || !profile || !supabase) {
      setStats(null);
      setStatsLoading(false);
      setStatsError('');
      return undefined;
    }

    let active = true;
    setStatsLoading(true);
    setStatsError('');

    async function loadStudentStats() {
      const [favoritesResult, reservationsResult] = await Promise.all([
        supabase
          .from('favorites')
          .select('house_id', { count: 'exact', head: true })
          .eq('renter_id', user.id),
        supabase
          .from('reservations')
          .select('status')
          .eq('renter_id', user.id),
      ]);

      if (favoritesResult.error) throw favoritesResult.error;
      if (reservationsResult.error) throw reservationsResult.error;

      const reservations = reservationsResult.data || [];
      return {
        saved: favoritesResult.count || 0,
        reservations: reservations.length,
        activeReservations: reservations.filter(item =>
          activeReservationStatuses.has(item.status)
        ).length,
      };
    }

    async function loadOwnerStats() {
      const housesResult = await supabase
        .from('boarding_houses')
        .select('id')
        .eq('owner_id', user.id);
      if (housesResult.error) throw housesResult.error;

      const houseIds = (housesResult.data || []).map(house => house.id);
      if (houseIds.length === 0) {
        return { properties: 0, rooms: 0, reservations: 0, activeReservations: 0, firstHouseId: null };
      }

      const roomsResult = await supabase
        .from('rooms')
        .select('id')
        .in('house_id', houseIds);
      if (roomsResult.error) throw roomsResult.error;

      const roomIds = (roomsResult.data || []).map(room => room.id);
      let reservations = [];
      if (roomIds.length > 0) {
        const reservationsResult = await supabase
          .from('reservations')
          .select('status')
          .in('room_id', roomIds);
        if (reservationsResult.error) throw reservationsResult.error;
        reservations = reservationsResult.data || [];
      }

      return {
        properties: houseIds.length,
        rooms: roomIds.length,
        reservations: reservations.length,
        activeReservations: reservations.filter(item =>
          activeReservationStatuses.has(item.status)
        ).length,
        firstHouseId: houseIds[0] || null,
      };
    }

    async function loadAdminStats() {
      const [
        usersResult,
        housesResult,
        pendingAppsResult,
        openReportsResult,
      ] = await Promise.all([
        supabase
          .from('profiles')
          .select('id', { count: 'exact', head: true }),
        supabase
          .from('boarding_houses')
          .select('id', { count: 'exact', head: true })
          .eq('listing_status', 'active'),
        supabase
          .from('owner_applications')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending'),
        supabase
          .from('reports')
          .select('id', { count: 'exact', head: true })
          .eq('report_status', 'open'),
      ]);

      if (usersResult.error) throw usersResult.error;
      if (housesResult.error) throw housesResult.error;
      if (pendingAppsResult.error) throw pendingAppsResult.error;
      if (openReportsResult.error) throw openReportsResult.error;

      return {
        totalUsers: usersResult.count || 0,
        activeListings: housesResult.count || 0,
        pendingApplications: pendingAppsResult.count || 0,
        openReports: openReportsResult.count || 0,
      };
    }

    async function loadStats() {
      try {
        const result = profile.role === 'renter'
          ? await loadStudentStats()
          : profile.role === 'owner'
            ? await loadOwnerStats()
            : profile.role === 'admin'
              ? await loadAdminStats()
              : null;
        if (active) setStats(result);
      } catch (error) {
        if (active) {
          setStatsError(error.message || 'Unable to load account activity.');
          setStats(null);
        }
      } finally {
        if (active) setStatsLoading(false);
      }
    }

    loadStats();
    return () => {
      active = false;
    };
  }, [user, profile]);

  useEffect(() => {
    const t = searchParams.get('tab');
    if (['overview', 'reservations', 'favorites', 'settings'].includes(t)) setTab(t);
  }, [searchParams]);

  useEffect(() => {
    if (!user || !supabase || profile?.role !== 'renter') return undefined;
    let live = true;
    (async () => {
      const { data } = await supabase
        .from('favorites')
        .select('house:boarding_houses(id,house_name,cover_image,avatar_url)')
        .eq('renter_id', user.id)
        .limit(4);
      if (live) setFavPreview((data || []).map((r) => r.house).filter(Boolean));
    })();
    (async () => {
      const { data } = await supabase
        .from('reservations')
        .select('id,status,created_at,move_in_date,room:rooms(room_name,boarding_house:boarding_houses(house_name))')
        .eq('renter_id', user.id)
        .order('created_at', { ascending: false })
        .limit(5);
      if (live) setRecentReservations(data || []);
    })();
    return () => { live = false; };
  }, [user, profile?.role]);

  useEffect(() => {
    if (!user || !profile || !supabase || !['renter', 'owner'].includes(profile.role)) {
      setOwnerApplication(null);
      setOwnerApplicationLoading(false);
      setOwnerApplicationError('');
      return undefined;
    }

    let active = true;
    setOwnerApplicationLoading(true);
    setOwnerApplicationError('');

    async function loadOwnerApplication() {
      try {
        const { data, error } = await supabase
          .from('owner_applications')
          .select('id,status,rejection_reason,created_at,reviewed_at,submission_version')
          .eq('user_id', user.id)
          .maybeSingle();

        if (!active) return;
        if (error) {
          setOwnerApplicationError(error.message);
          setOwnerApplication(null);
        } else {
          setOwnerApplication(data);
          if (data?.status === 'approved' && profile.role !== 'owner') {
            const refreshedProfile = await refreshProfile(user);
            if (!refreshedProfile && active) {
              setOwnerApplicationError('Application approved, but your updated profile role could not be loaded. Refresh the page and contact support if it persists.');
            }
          }
        }
      } catch (error) {
        if (active) setOwnerApplicationError(error.message || 'Unable to load your owner application.');
      } finally {
        if (active) setOwnerApplicationLoading(false);
      }
    }

    loadOwnerApplication();
    return () => {
      active = false;
    };
  }, [user, profile, refreshProfile]);

  useEffect(() => {
    if (profile?.preferences && typeof profile.preferences === 'object') {
      setPreferences(current => ({ ...current, ...profile.preferences }));
    }
  }, [profile]);

  async function togglePreference(key) {
    if (!supabase || !user || preferencesBusy) return;
    const previous = preferences;
    const next = { ...preferences, [key]: !preferences[key] };
    setPreferences(next);
    setPreferencesError('');
    setPreferencesSuccess('');
    setPreferencesBusy(true);
    try {
      const { data, error } = await supabase
        .from('profiles')
        .update({ preferences: next })
        .eq('id', user.id)
        .select('id,preferences')
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('No profile row was updated. Please reload and try again.');
      setPreferencesSuccess('Preferences saved.');
    } catch (error) {
      setPreferences(previous);
      setPreferencesError(
        /preferences/i.test(error.message || '')
          ? 'Saving preferences needs the profile_preferences_migration.sql run in Supabase (SQL Editor).'
          : (error.message || 'Unable to save preferences.')
      );
    } finally {
      setPreferencesBusy(false);
    }
  }

  async function saveProfile(event) {
    event.preventDefault();
    setProfileErrorMessage('');
    setProfileSuccess('');

    const firstName = form.firstName.trim();
    const lastName = form.lastName.trim();
    const phone = form.phone.trim();
    const fullName = `${firstName} ${lastName}`.trim();

    if (!firstName || !lastName) {
      setProfileErrorMessage('First name and last name are required.');
      return;
    }
    if (fullName.length < 2 || fullName.length > 120) {
      setProfileErrorMessage('Your full name must be between 2 and 120 characters.');
      return;
    }
    if (phone.length > 30) {
      setProfileErrorMessage('Your contact number must be 30 characters or fewer.');
      return;
    }
    if (phone && !/^[+0-9][0-9\s\-()]{6,29}$/.test(phone)) {
      setProfileErrorMessage('Enter a valid contact number using digits, spaces, +, - or parentheses (7–30 characters).');
      return;
    }
    if (!supabase || !user) {
      setProfileErrorMessage('Your profile cannot be saved right now. Please sign in again.');
      return;
    }

    setProfileBusy(true);
    try {
      await assertPageSession();
      const { data, error } = await supabase
        .from('profiles')
        .update({ full_name: fullName, phone: phone || null })
        .eq('id', user.id)
        .select('id')
        .maybeSingle();

      if (error) throw error;
      if (!data) {
        throw new Error('No profile was updated. Reload the page and try again.');
      }

      const refreshedProfile = await refreshProfile(user);
      if (!refreshedProfile) {
        throw new Error('Your changes were saved, but the updated profile could not be reloaded.');
      }

      setEditing(false);
      setProfileSuccess('Your personal information has been updated.');
    } catch (error) {
      setProfileErrorMessage(error.message || 'Unable to update your profile.');
    } finally {
      setProfileBusy(false);
    }
  }

  async function updatePassword(event) {
    event.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');

    if (!supabase || !user?.email) {
      setPasswordError('Password updates are unavailable because Supabase is not configured.');
      return;
    }
    if (password.length < 8) {
      setPasswordError('Your new password must contain at least 8 characters (same rule as sign-up).');
      return;
    }
    if (password !== confirmPassword) {
      setPasswordError('Your new passwords do not match.');
      return;
    }
    if (password === currentPassword) {
      setPasswordError('Your new password must be different from your current password.');
      return;
    }

    setPasswordBusy(true);
    try {
      await assertPageSession();
      // Verify the current password server-side by re-signing in with it.
      // This refreshes the session token; it does not log the user out.
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      });
      if (verifyError) {
        setPasswordError('Your current password is incorrect.');
        return;
      }
      // Supabase Auth hashes and stores the new password itself.
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      // Record the security event in the user's notification history.
      // Non-fatal if the notifications migration has not been run yet.
      await supabase.rpc('notify_self', {
        p_title: 'Password changed',
        p_body: 'Your account password was changed successfully. If this was not you, contact an administrator immediately.',
        p_type: 'password_changed',
        p_category: 'account',
      }).then(({ error: notifyError }) => {
        if (notifyError) console.warn('Password-change notification not recorded:', notifyError.message);
      });
      setCurrentPassword('');
      setPassword('');
      setConfirmPassword('');
      setPasswordSuccess('Your password has been updated successfully. You are still signed in.');
    } catch (error) {
      setPasswordError(error.message || 'Unable to update your password.');
    } finally {
      setPasswordBusy(false);
    }
  }

  async function confirmLogout() {
    setLogoutBusy(true);
    setLogoutError('');
    try {
      const result = await signOut();
      if (result?.error) throw result.error;
      navigate('/', { replace: true });
    } catch (error) {
      setLogoutError(error.message || 'Unable to sign out. Please try again.');
      setLogoutBusy(false);
    }
  }

  const role = displayRole(profile?.role);
  const fullName = profile?.full_name || user?.user_metadata?.full_name || 'Profile unavailable';
  const accountStatus = profile?.account_status
    ? profile.account_status.charAt(0).toUpperCase() + profile.account_status.slice(1)
    : 'Not available';
  const accountTabs = profile?.role === 'renter'
    ? [
        { id: 'overview', label: 'Overview' },
        { id: 'reservations', label: 'Reservations' },
        { id: 'favorites', label: 'Favorites' },
        { id: 'settings', label: 'Settings' },
      ]
    : profile?.role === 'owner'
      ? [
          { id: 'overview', label: 'Overview' },
          { id: 'reservations', label: 'Reservations' },
          { id: 'settings', label: 'Settings' },
        ]
      : [
          { id: 'overview', label: 'Overview' },
          { id: 'settings', label: 'Settings' },
        ];
  const activeTab = accountTabs.some((t) => t.id === tab) ? tab : 'overview';
  function changeTab(id) {
    setTab(id);
    if (id === 'settings' && activeSection === 'overview') setActiveSection('personal');
    setSearchParams(id === 'overview' ? {} : { tab: id }, { replace: true });
  }
  const courseLine = [profile?.course, profile?.year_level].filter(Boolean).join(' — ');
  const headerStats = profile?.role === 'renter' ? (
    <>
      <span><b>{stats?.saved ?? '—'}</b> saved places</span>
      <span><b>{stats?.activeReservations ?? '—'}</b> active requests</span>
      <span>Member since {formatDate(profile?.created_at)}</span>
    </>
  ) : profile?.role === 'owner' ? (
    <>
      <span><b>{stats?.properties ?? '—'}</b> listings</span>
      <span><b>{stats?.rooms ?? '—'}</b> room types</span>
      <span><b>{stats?.activeReservations ?? '—'}</b> active requests</span>
    </>
  ) : (
    <span>Member since {formatDate(profile?.created_at)}</span>
  );
  return (
    <section className="section profile-page">
      {profileError && <Notice type="warning">{profileError}</Notice>}

      <ProfileHeader
        coverSrc={profile?.cover_url || undefined}
        avatarSrc={profile?.avatar_url || undefined}
        avatarAlt={`Profile photo of ${fullName}`}
        initials={initials(fullName, user?.email)}
        name={fullName}
        badge={profile?.role === 'owner' ? (<><BadgeCheck size={13} aria-hidden="true" /> Verified owner</>) : undefined}
        roleLine={[role, courseLine].filter(Boolean).join(' · ')}
        bio={profile?.bio || undefined}
        stats={headerStats}
        onEditCover={profile ? () => setEditOpen(true) : undefined}
        onEditAvatar={profile ? () => setEditOpen(true) : undefined}
        actions={(
          <>
            {profile?.role === 'owner' && stats?.firstHouseId && (
              <Link className="btn ghost" to={`/property/${stats.firstHouseId}`}>
                View public page <ArrowUpRight size={15} aria-hidden="true" />
              </Link>
            )}
            <button type="button" className="btn primary" onClick={() => setEditOpen(true)} disabled={!profile}>
              Edit profile
            </button>
            <span className="sf-profile-menuwrap" onMouseLeave={() => setMenuOpen(false)}>
              <button
                type="button"
                className="btn ghost iconbtn"
                aria-label="More account options"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
              >
                <MoreHorizontal size={18} aria-hidden="true" />
              </button>
              {menuOpen && (
                <div className="sf-profile-menu" role="menu" aria-label="Account options">
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); changeTab('settings'); }}>Account settings</button>
                  <Link role="menuitem" to="/notifications" onClick={() => setMenuOpen(false)}>Notifications</Link>
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setLogoutError(''); setLogoutOpen(true); }}>Sign out</button>
                </div>
              )}
            </span>
          </>
        )}
      />

      <ProfileTabs tabs={accountTabs} value={activeTab} onChange={changeTab} ariaLabel="Account sections" />

      <p className="muted" style={{ marginTop: 10 }}>
        <span className={`profile-status ${profile?.account_status === 'suspended' ? 'is-suspended' : ''}`}><span /> {accountStatus} account</span>
      </p>

      {activeTab === 'overview' && (
        <div className="sf-account-overview">
          <div className="sf-profile-left">
            <InfoCard
              title="Details"
              action={profile && <button type="button" className="btn ghost" onClick={() => setEditOpen(true)}><PencilLine size={15} aria-hidden="true" /> Edit</button>}
            >
              <InfoRow icon={UserRound} label="Full name" value={fullName} />
              {profile?.course && <InfoRow icon={GraduationCap} label="Course" value={profile.course} />}
              {profile?.year_level && <InfoRow icon={CalendarDays} label="Year level" value={profile.year_level} />}
              <InfoRow icon={Phone} label="Contact number" value={profile?.phone} />
              <InfoRow icon={Mail} label="Email address" value={user?.email} />
              <p className="muted" style={{ margin: '8px 0 0' }}>
                Optional details (course, year level) stay private to your account — owners only ever see your name and the message on a reservation you send them.
              </p>
            </InfoCard>

            {profile?.role === 'renter' && (
              <InfoCard
                title="Highlights"
                action={<button type="button" className="btn ghost" onClick={() => setEditOpen(true)}><PencilLine size={15} aria-hidden="true" /> Edit</button>}
              >
                {Array.isArray(profile?.highlights) && profile.highlights.length ? (
                  <div className="sf-profile-chips">
                    {profile.highlights.map((h) => <span key={h}><Sparkles size={12} aria-hidden="true" /> {h}</span>)}
                  </div>
                ) : (
                  <>
                    <p className="muted">Add a few short highlights — e.g. what you look for in a place.</p>
                    <button type="button" className="sf-profile-seeall" onClick={() => setEditOpen(true)}>＋ Add highlights</button>
                  </>
                )}
              </InfoCard>
            )}

            {profile?.role === 'renter' && (
              <InfoCard title="Saved places">
                {favPreview.length ? (
                  <>
                    <div className="sf-profile-savedrow">
                      {favPreview.slice(0, 4).map((house) => (
                        <Link key={house.id} className="sf-profile-savedmini" to={`/property/${house.id}`}>
                          <span className="sf-profile-savedimg" style={{ display: 'block' }}>
                            {house.avatar_url || house.cover_image
                              ? <img src={house.avatar_url || house.cover_image} alt="" loading="lazy" />
                              : null}
                          </span>
                          <span className="sf-profile-savedcap" style={{ display: 'block' }}>{house.house_name}</span>
                        </Link>
                      ))}
                    </div>
                    <button type="button" className="sf-profile-seeall" onClick={() => changeTab('favorites')}>See all saved places →</button>
                  </>
                ) : (
                  <>
                    <p className="muted">No saved places yet — tap Save on any listing to keep it here.</p>
                    <Link className="sf-profile-seeall" to="/">Explore properties →</Link>
                  </>
                )}
              </InfoCard>
            )}

            {profile?.role === 'owner' && (
              <>
                <InfoCard title="Owner details">
                  <InfoRow icon={BadgeCheck} label="Verification status" value={ownerApplication?.status === 'approved' ? `Approved ${formatDate(ownerApplication.reviewed_at)}` : 'Verified owner'} />
                  <InfoRow icon={Building2} label="Listings" value={stats ? `${stats.properties} ${stats.properties === 1 ? 'listing' : 'listings'}` : ''} />
                  <InfoRow icon={BedDouble} label="Room types" value={stats ? String(stats.rooms) : ''} />
                  <InfoRow icon={CalendarDays} label="Member since" value={formatDate(profile?.created_at)} />
                </InfoCard>
                <InfoCard title="Owner Workspace">
                  <p className="muted">Your dashboard stays where it is — this profile links into it.</p>
                  <ProfileActionRow icon={Building2} title="Manage properties" description="Listings, photos and page details" to="/owner/manage" />
                  <ProfileActionRow icon={BedDouble} title="Room management" description="Rooms, pricing and room photos" to="/owner/rooms" />
                  <ProfileActionRow icon={CalendarDays} title="Reservation requests" description="Review student requests" to="/owner/reservations" />
                  <ProfileActionRow icon={ClipboardCheck} title="Analytics" description="Views, requests and occupancy" to="/owner/analytics" />
                </InfoCard>
              </>
            )}
          </div>

          <div style={{ display: 'grid', gap: 16, alignContent: 'start', minWidth: 0 }}>
            <InfoCard title="Account activity">
              {statsLoading ? (
                <div className="sf-profile-skel" style={{ height: 120 }} role="status" aria-label="Loading your account activity" />
              ) : statsError ? (
                <Notice type="error">{statsError}</Notice>
              ) : profile?.role === 'renter' && stats ? (
                <div className="profile-activity-list">
                  <SummaryCard icon={Heart} label="Saved properties" value={stats.saved} detail="Places in your shortlist" />
                  <SummaryCard icon={CalendarDays} label="Reservations" value={stats.reservations} detail={`${stats.activeReservations} active requests`} />
                </div>
              ) : profile?.role === 'owner' && stats ? (
                <div className="profile-activity-list">
                  <SummaryCard icon={Building2} label="Owned properties" value={stats.properties} detail="Your published listings" />
                  <SummaryCard icon={BedDouble} label="Room options" value={stats.rooms} detail="Across your properties" />
                  <SummaryCard icon={CalendarDays} label="Reservations" value={stats.reservations} detail={`${stats.activeReservations} active requests`} />
                </div>
              ) : profile?.role === 'admin' && stats ? (
                <div className="profile-activity-list">
                  <SummaryCard icon={ClipboardCheck} label="Pending applications" value={stats.pendingApplications} detail="Owner verifications awaiting review" />
                  <SummaryCard icon={Building2} label="Active listings" value={stats.activeListings} detail="Published boarding houses" />
                  <SummaryCard icon={AlertTriangle} label="Open reports" value={stats.openReports} detail="Reports requiring moderation" />
                  <SummaryCard icon={Users} label="Registered users" value={stats.totalUsers} detail="Students, owners & admins" />
                </div>
              ) : (
                <div className="profile-summary-note">
                  <ShieldCheck size={21} aria-hidden="true" />
                  <p>Account activity summaries are not available for this account role.</p>
                </div>
              )}
            </InfoCard>

            {profile?.role === 'renter' && (
              <InfoCard title="Recent reservation updates">
                {recentReservations.length ? (
                  <>
                    <ul className="sf-profile-timeline">
                      {recentReservations.map((r) => (
                        <li key={r.id}>
                          <span className="sf-profile-dot" aria-hidden="true" />
                          <span>
                            <b>{r.room?.boarding_house?.house_name || 'Boarding house'} — {r.room?.room_name || 'Room'}</b>{' '}
                            <span className={`status-pill status-${String(r.status || 'pending').toLowerCase()}`}>{String(r.status || 'pending').replaceAll('_', ' ')}</span>
                            <br />
                            <span className="muted">
                              Requested {r.created_at ? new Date(r.created_at).toLocaleDateString('en-PH') : ''}
                              {r.move_in_date ? ` · Move-in ${r.move_in_date}` : ''}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                    <button type="button" className="sf-profile-seeall" onClick={() => changeTab('reservations')}>View all reservations →</button>
                  </>
                ) : (
                  <>
                    <p className="muted">No reservations yet. When you request a place, its status will appear here.</p>
                    <Link className="btn primary" to="/">Find a property</Link>
                  </>
                )}
              </InfoCard>
            )}

            {profile?.role === 'owner' && (
              <InfoCard title="Reservation requests">
                <p className="muted">
                  {stats ? `${stats.activeReservations} active request${stats.activeReservations === 1 ? '' : 's'} across your listings.` : 'Loading your listings…'}
                </p>
                <Link className="btn primary" to="/owner/reservations">Review requests</Link>
              </InfoCard>
            )}

            {profile?.role === 'admin' && (
              <InfoCard title="Admin workspace">
                <ProfileActionRow icon={ShieldCheck} title="Admin Overview" description="Open the administrator workspace" to="/admin" />
                <ProfileActionRow icon={ClipboardCheck} title="Owner Applications" description="Review owner verification applications" to="/admin/owner-applications" />
              </InfoCard>
            )}
          </div>
        </div>
      )}

      {activeTab === 'reservations' && profile?.role === 'renter' && <Reservations />}
      {activeTab === 'reservations' && profile?.role === 'owner' && (
        <div style={{ marginTop: 22 }}>
          <InfoCard title="Reservation requests">
            <p className="muted">
              {stats ? `${stats.activeReservations} active request${stats.activeReservations === 1 ? '' : 's'} across your listings.` : 'Loading…'}
            </p>
            <Link className="btn primary" to="/owner/reservations">Open Reservation requests in the Owner Workspace</Link>
          </InfoCard>
        </div>
      )}
      {activeTab === 'favorites' && profile?.role === 'renter' && <Favorites />}

      {activeTab === 'settings' && (<>
      <div className="profile-settings-list" aria-label="Account settings">
        <ProfileActionRow
          icon={CircleUserRound}
          title="Personal Information"
          description="Manage your name and contact details"
          onClick={() => setActiveSection(activeSection === 'personal' ? 'overview' : 'personal')}
          expanded={activeSection === 'personal'}
        />
        <ProfileActionRow
          icon={LockKeyhole}
          title="Account Security"
          description="Update your password and protect your account"
          onClick={() => setActiveSection(activeSection === 'security' ? 'overview' : 'security')}
          expanded={activeSection === 'security'}
        />
        {profile?.role === 'renter' && (
          <>
            <ProfileActionRow
              icon={Heart}
              title="Saved Properties"
              description="View the boarding houses you have saved"
              onClick={() => changeTab('favorites')}
            />
            <ProfileActionRow
              icon={CalendarDays}
              title="My Reservations"
              description="Check your reservation requests and status"
              onClick={() => changeTab('reservations')}
            />
          </>
        )}
        <ProfileActionRow
          icon={Settings}
          title="Account Preferences"
          description="Review your account privacy and sign-in email"
          onClick={() => setActiveSection(activeSection === 'preferences' ? 'overview' : 'preferences')}
          expanded={activeSection === 'preferences'}
        />
        {['renter', 'owner'].includes(profile?.role) && (
          <ProfileActionRow
            icon={FileCheck2}
            title={profile?.role === 'owner' ? 'Owner Verification' : 'Become a Boarding House Owner'}
            description="Review owner application status and verification"
            onClick={() => setActiveSection(activeSection === 'owner-application' ? 'overview' : 'owner-application')}
            expanded={activeSection === 'owner-application'}
          />
        )}
        {profile?.role === 'owner' && (
          <>
            <ProfileActionRow
              icon={Building2}
              title="Manage Properties"
              description="Open your owner workspace and listings"
              to="/owner"
            />
            <ProfileActionRow
              icon={CalendarDays}
              title="Reservation Requests"
              description="Review requests for your properties"
              to="/owner/reservations"
            />
          </>
        )}
        {profile?.role === 'admin' && (
          <>
            <ProfileActionRow
              icon={ShieldCheck}
              title="Admin Overview"
              description="Open the administrator workspace"
              to="/admin"
            />
            <ProfileActionRow
              icon={ClipboardCheck}
              title="Owner Applications"
              description="Review owner verification applications"
              to="/admin/owner-applications"
            />
          </>
        )}
      </div>

      <div className="profile-settings-list profile-signout-list" aria-label="Sign out">
        <ProfileActionRow
          icon={LogOut}
          title="Sign Out"
          description="Sign out of your StayFinder account on this device"
          destructive
          onClick={() => {
            setLogoutError('');
            setLogoutOpen(true);
          }}
        />
      </div>

      <div className="profile-panel" aria-live="polite">
        {activeSection === 'overview-disabled' && (
          <div className="profile-overview">
            <div className="profile-panel-heading">
              <div>
                <span className="eyebrow">ACCOUNT ACTIVITY</span>
                <h2>Your account at a glance</h2>
              </div>
            </div>

            <div className="profile-activity-list">
                {statsLoading ? (
                  <div className="profile-stats-loading" role="status">Loading your account activity…</div>
                ) : statsError ? (
                  <Notice type="error">{statsError}</Notice>
                ) : profile?.role === 'renter' && stats ? (
                  <>
                    <SummaryCard icon={Heart} label="Saved properties" value={stats.saved} detail="Places in your shortlist" />
                    <SummaryCard icon={CalendarDays} label="Reservations" value={stats.reservations} detail={`${stats.activeReservations} active requests`} />
                  </>
                ) : profile?.role === 'owner' && stats ? (
                  <>
                    <SummaryCard icon={Building2} label="Owned properties" value={stats.properties} detail="Your published listings" />
                    <SummaryCard icon={BedDouble} label="Room options" value={stats.rooms} detail="Across your properties" />
                    <SummaryCard icon={CalendarDays} label="Reservations" value={stats.reservations} detail={`${stats.activeReservations} active requests`} />
                  </>
                ) : profile?.role === 'admin' && stats ? (
                  <>
                    <SummaryCard icon={ClipboardCheck} label="Pending applications" value={stats.pendingApplications} detail="Owner verifications awaiting review" />
                    <SummaryCard icon={Building2} label="Active listings" value={stats.activeListings} detail="Published boarding houses" />
                    <SummaryCard icon={AlertTriangle} label="Open reports" value={stats.openReports} detail="Reports requiring moderation" />
                    <SummaryCard icon={Users} label="Registered users" value={stats.totalUsers} detail="Students, owners & admins" />
                  </>
                ) : (
                  <div className="profile-summary-note">
                    <ShieldCheck size={21} />
                    <p>Account activity summaries are not available for this account role.</p>
                  </div>
                )}
            </div>
          </div>
        )}

        {activeSection === 'personal' && (
          <section className="profile-card profile-form-card">
            <div className="profile-panel-heading">
              <div>
                <span className="eyebrow">YOUR DETAILS</span>
                <h2>Personal information</h2>
                <p className="muted">Keep your contact details up to date.</p>
              </div>
              {!editing && profile && (
                <button className="btn ghost" onClick={() => setEditing(true)}>
                  <PencilLine size={16} /> Edit details
                </button>
              )}
            </div>

            {profileErrorMessage && <Notice type="error">{profileErrorMessage}</Notice>}
            {profileSuccess && <Notice type="success">{profileSuccess}</Notice>}

            {!profile ? (
              <Notice type="warning">A profile record is not available, so personal information cannot be edited.</Notice>
            ) : editing ? (
              <form className="form profile-form" onSubmit={saveProfile}>
                <div className="profile-form-columns">
                  <label>
                    First name
                    <input
                      name="firstName"
                      value={form.firstName}
                      onChange={event => setForm(current => ({ ...current, firstName: event.target.value }))}
                      maxLength={120}
                      autoComplete="given-name"
                      required
                    />
                  </label>
                  <label>
                    Last name
                    <input
                      name="lastName"
                      value={form.lastName}
                      onChange={event => setForm(current => ({ ...current, lastName: event.target.value }))}
                      maxLength={120}
                      autoComplete="family-name"
                      required
                    />
                  </label>
                </div>
                <label>
                  Contact number <small>Optional</small>
                  <input
                    type="tel"
                    name="phone"
                    value={form.phone}
                    onChange={event => setForm(current => ({ ...current, phone: event.target.value }))}
                    maxLength={30}
                    autoComplete="tel"
                  />
                </label>
                <label>
                  Email address <small>Managed by your sign-in account</small>
                  <input type="email" value={user?.email || ''} readOnly disabled />
                </label>
                <div className="profile-photo-note">
                  <CircleUserRound size={20} />
                  <div>
                    <strong>Profile photo</strong>
                    <p>Photo uploads are not configured. This project has no profile-photo field or Supabase Storage bucket.</p>
                  </div>
                </div>
                <div className="profile-form-actions">
                  <button className="btn primary" disabled={profileBusy}>
                    {profileBusy ? 'Saving…' : 'Save changes'}
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={profileBusy}
                    onClick={() => {
                      setEditing(false);
                      setProfileErrorMessage('');
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <div className="profile-readonly-details">
                <InfoRow icon={UserRound} label="First name" value={form.firstName} />
                <InfoRow icon={UserRound} label="Last name" value={form.lastName} />
                <InfoRow icon={Phone} label="Contact number" value={profile.phone} />
                <InfoRow icon={Mail} label="Email address" value={user?.email} />
                <div className="profile-photo-note">
                  <CircleUserRound size={20} />
                  <div>
                    <strong>Profile photo</strong>
                    <p>Photo uploads are not configured for this project.</p>
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {activeSection === 'security' && (
          <section className="profile-card profile-form-card">
            <div className="profile-panel-heading">
              <div>
                <span className="eyebrow">KEEP YOUR ACCOUNT SAFE</span>
                <h2>Account security</h2>
                <p className="muted">Update your password through Supabase Auth.</p>
              </div>
              <span className="profile-security-mark"><ShieldCheck size={20} /> Secure</span>
            </div>
            <InfoRow icon={Mail} label="Current account email" value={user?.email} />
            {passwordError && <Notice type="error">{passwordError}</Notice>}
            {passwordSuccess && <Notice type="success">{passwordSuccess}</Notice>}
            <form className="form profile-form" onSubmit={updatePassword}>
              <label>
                Current password
                <div className="profile-password-field">
                  <input
                    type={currentVisible ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={event => setCurrentPassword(event.target.value)}
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    className="profile-password-toggle"
                    onClick={() => setCurrentVisible(value => !value)}
                    aria-label={currentVisible ? 'Hide current password' : 'Show current password'}
                    aria-pressed={currentVisible}
                  >
                    {currentVisible ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </label>
              <label>
                New password
                <div className="profile-password-field">
                  <input
                    type={passwordVisible ? 'text' : 'password'}
                    value={password}
                    onChange={event => setPassword(event.target.value)}
                    autoComplete="new-password"
                    minLength={8}
                    required
                    aria-describedby="password-guidance"
                  />
                  <button
                    type="button"
                    className="profile-password-toggle"
                    onClick={() => setPasswordVisible(value => !value)}
                    aria-label={passwordVisible ? 'Hide new password' : 'Show new password'}
                    aria-pressed={passwordVisible}
                  >
                    {passwordVisible ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </label>
              <label>
                Confirm new password
                <div className="profile-password-field">
                  <input
                    type={confirmVisible ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={event => setConfirmPassword(event.target.value)}
                    autoComplete="new-password"
                    minLength={8}
                    required
                  />
                  <button
                    type="button"
                    className="profile-password-toggle"
                    onClick={() => setConfirmVisible(value => !value)}
                    aria-label={confirmVisible ? 'Hide confirm new password' : 'Show confirm new password'}
                    aria-pressed={confirmVisible}
                  >
                    {confirmVisible ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </label>
              <p id="password-guidance" className="profile-password-guidance">
                Use at least 8 characters. {confirmPassword && (
                  password === confirmPassword
                    ? <span className="password-match"><CheckCircle2 size={14} /> Passwords match</span>
                    : <span className="password-mismatch">Passwords do not match yet</span>
                )}
              </p>
              <button className="btn primary profile-submit-button" disabled={passwordBusy}>
                {passwordBusy ? 'Updating password…' : 'Update password'}
              </button>
            </form>
            <p className="profile-security-footnote">
              Passwords are handled by Supabase Auth and are never saved to your profile.
            </p>
          </section>
        )}

        {activeSection === 'preferences' && (
          <section className="profile-card profile-preferences-card">
            <div className="profile-panel-heading">
              <div>
                <span className="eyebrow">ACCOUNT CONTROLS</span>
                <h2>Account preferences</h2>
                <p className="muted">Review how your account information is used.</p>
              </div>
              <Settings size={22} />
            </div>
            <div className="profile-preference-row">
              <span className="profile-preference-icon"><ShieldCheck size={18} /></span>
              <div>
                <strong>Profile privacy</strong>
                <p>Your profile is available to you and authorized administrators under the current access policies.</p>
              </div>
              <span className="profile-preference-state">Protected</span>
            </div>
            <div className="profile-preference-row">
              <span className="profile-preference-icon"><Mail size={18} /></span>
              <div>
                <strong>Sign-in email</strong>
                <p>{user?.email || 'No email available'}</p>
              </div>
              <span className="profile-preference-state">Account email</span>
            </div>
            {preferencesError && <Notice type="error">{preferencesError}</Notice>}
            {preferencesSuccess && <Notice type="success">{preferencesSuccess}</Notice>}
            {[
              ['email_notifications', 'Email notifications', 'General account announcements by email.'],
              ['reservation_status_emails', 'Reservation status emails', 'Updates when your reservation is approved, rejected or confirmed.'],
              ['show_name_on_reviews', 'Show my name on reviews', 'Display your name next to ratings you submit for boarding houses.'],
            ].map(([key, title, description]) => (
              <div className="profile-preference-row" key={key}>
                <span className="profile-preference-icon"><Mail size={18} /></span>
                <div>
                  <strong>{title}</strong>
                  <p>{description}</p>
                </div>
                <label className="sf-switch">
                  <span className="sr-only">{title}</span>
                  <input
                    type="checkbox"
                    role="switch"
                    aria-checked={!!preferences[key]}
                    checked={!!preferences[key]}
                    disabled={preferencesBusy}
                    onChange={() => togglePreference(key)}
                  />
                  <span className="sf-switch-track" aria-hidden="true" />
                </label>
              </div>
            ))}
            <p className="profile-preferences-note">
              Changes save immediately to your profile in the database and apply only to your account.
            </p>
          </section>
        )}

        {activeSection === 'owner-application' && ['renter', 'owner'].includes(profile?.role) && (
          <section className="profile-card owner-application-summary">
            <div className="profile-panel-heading">
              <div>
                <span className="eyebrow">OWNER VERIFICATION</span>
                <h2>Become a Boarding House Owner</h2>
                <p className="muted">
                  Apply with property details and verification documents. Administrators review every application before owner access is granted.
                </p>
              </div>
              <FileCheck2 size={24} />
            </div>

            {profile.role === 'owner' ? (
              <>
                {ownerApplicationError && (
                  <Notice type="error">
                    {ownerApplicationError}. The owner application database migration may not have been applied yet.
                  </Notice>
                )}
                <div className="owner-application-status approved">
                  <span className="owner-application-status-dot" />
                  <div>
                    <strong>{ownerApplication?.status === 'approved' ? 'Approved' : 'Owner access is active'}</strong>
                    <p>
                      {ownerApplication?.status === 'approved'
                        ? `Approved ${formatDate(ownerApplication.reviewed_at)}.`
                        : 'Your account already has an active owner role.'}
                    </p>
                  </div>
                  <Link className="btn primary" to="/owner">Open Owner Dashboard</Link>
                </div>
              </>
            ) : ownerApplicationLoading ? (
              <div className="state">Loading your application status…</div>
            ) : ownerApplicationError ? (
              <Notice type="error">
                {ownerApplicationError}. The owner application database migration may not have been applied yet.
              </Notice>
            ) : ownerApplication?.status === 'pending' ? (
              <div className="owner-application-status pending">
                <span className="owner-application-status-dot" />
                <div>
                  <strong>Under Review</strong>
                  <p>Submitted {formatDate(ownerApplication.created_at)}. Duplicate applications are disabled while review is pending.</p>
                </div>
              </div>
            ) : ownerApplication?.status === 'approved' ? (
              <div className="owner-application-status approved">
                <span className="owner-application-status-dot" />
                <div>
                  <strong>Approved</strong>
                  <p>Approved {formatDate(ownerApplication.reviewed_at)}. Refresh your account role or continue to the Owner Dashboard.</p>
                </div>
                <Link className="btn primary" to="/owner">Open Owner Dashboard</Link>
              </div>
            ) : ownerApplication?.status === 'rejected' ? (
              <div className="owner-application-status rejected">
                <span className="owner-application-status-dot" />
                <div>
                  <strong>Application needs changes</strong>
                  <p>Reviewed {formatDate(ownerApplication.reviewed_at)}.</p>
                  <p className="owner-rejection-reason">{ownerApplication.rejection_reason}</p>
                </div>
                <Link className="btn primary" to="/owner-application">Correct and resubmit</Link>
              </div>
            ) : (
              <div className="owner-application-start">
                <p>Share your relationship to the property, boarding-house details, and private verification documents.</p>
                <Link className="btn primary" to="/owner-application">Apply Now</Link>
              </div>
            )}
          </section>
        )}
      </div>
      </>)}

      <EditProfileDialog
        open={editOpen}
        user={user}
        profile={profile}
        onClose={() => setEditOpen(false)}
        onSaved={async () => { await refreshProfile(user); }}
      />

      {logoutOpen && (
        <div
          className="profile-dialog-backdrop"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !logoutBusy) setLogoutOpen(false);
          }}
        >
          <section
            className="profile-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="logout-dialog-title"
            onKeyDown={event => {
              if (event.key === 'Escape' && !logoutBusy) setLogoutOpen(false);
            }}
          >
            <span className="profile-dialog-icon"><LogOut size={21} /></span>
            <h2 id="logout-dialog-title">Log out of StayFinder?</h2>
            <p>You’ll need to sign in again to access your account and dashboard.</p>
            {logoutError && <Notice type="error">{logoutError}</Notice>}
            <div className="profile-dialog-actions">
              <button
                ref={cancelLogoutRef}
                className="btn ghost"
                disabled={logoutBusy}
                onClick={() => setLogoutOpen(false)}
              >
                Stay signed in
              </button>
              <button className="btn primary" disabled={logoutBusy} onClick={confirmLogout}>
                {logoutBusy ? 'Logging out…' : 'Log out'}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
