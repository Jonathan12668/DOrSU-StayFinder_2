import { friendlyError } from '../lib/errorMessage';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  MapPin,
  ShieldCheck,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import Notice from '../components/Notice';
import { RANGE_OPTIONS, bucketDailyCounts, bucketSeries } from '../lib/adminCharts';

function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
}

function BarChart({ title, data, accent }) {
  const max = Math.max(1, ...data.map(item => item.count));
  return (
    <section className="sf-admin-card" aria-label={title}>
      <h3><TrendingUp size={17} /> {title}</h3>
      <div className="sf-admin-bars" role="img" aria-label={`${title}: total ${data.reduce((a, b) => a + b.count, 0)} in range`}>
        {data.map((item, index) => (
          <div className="sf-admin-bar-wrap" key={`${item.label}-${index}`} title={`${item.label}: ${item.count}`}>
            <span className="sf-admin-bar-value">{item.count || ''}</span>
            <div className={`sf-admin-bar${accent ? ' alt' : ''}`} style={{ height: `${Math.max(3, (item.count / max) * 100)}%` }} />
            <span className="sf-admin-bar-label">{item.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function AdminOverview() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [stats, setStats] = useState({
    users: 0, owners: 0, listings: 0, pendingApps: 0, reservations: 0, openReports: 0,
  });
  const [pendingApps, setPendingApps] = useState([]);
  const [unverified, setUnverified] = useState([]);
  const [signupDates, setSignupDates] = useState([]);
  const [reservationDates, setReservationDates] = useState([]);
  // Pre-aggregated daily counts from admin_daily_stats RPC (preferred path).
  // Null until the RPC answers; the legacy created_at fetches remain the
  // fallback for projects where the migration has not been applied yet.
  const [dailyStats, setDailyStats] = useState(null);
  const [activity, setActivity] = useState([]);
  const [rangeDays, setRangeDays] = useState(30);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) { setLoading(false); return undefined; }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      const since = new Date();
      since.setDate(since.getDate() - 92);
      const sinceIso = since.toISOString();
      const dailyStatsPromise = supabase.rpc('admin_daily_stats', { p_days: 91 });
      const [
        usersCount, ownersCount, listingsCount, appsCount, reservationsCount, reportsCount,
        appsRows, unverifiedRows, recentUsers, recentListings, recentReservations,
      ] = await Promise.all([
        supabase.from('profiles').select('id', { count: 'exact', head: true }),
        supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'owner'),
        supabase.from('boarding_houses').select('id', { count: 'exact', head: true }),
        supabase.from('owner_applications').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('reservations').select('id', { count: 'exact', head: true }),
        supabase.from('reports').select('id', { count: 'exact', head: true }).eq('report_status', 'open'),
        supabase.from('owner_applications').select('id,applicant_full_name,created_at').eq('status', 'pending').order('created_at', { ascending: true }).limit(5),
        supabase.from('boarding_houses').select('id,house_name,barangay,created_at,listing_status').eq('location_verified', false).order('created_at', { ascending: true }).limit(5),
        supabase.from('profiles').select('id,full_name,created_at').order('created_at', { ascending: false }).limit(4),
        supabase.from('boarding_houses').select('id,house_name,created_at').order('created_at', { ascending: false }).limit(4),
        supabase.from('reservations').select('id,status,updated_at,renter_name_snapshot').order('updated_at', { ascending: false }).limit(4),
      ]);
      if (cancelled) return;
      const rpcResult = await dailyStatsPromise;
      if (cancelled) return;
      let signupRows = { data: [], error: null };
      let reservationRows = { data: [], error: null };
      if (!rpcResult.error && Array.isArray(rpcResult.data)) {
        setDailyStats({
          signups: rpcResult.data.map(r => ({ day: r.day, count: Number(r.signups) || 0 })),
          reservations: rpcResult.data.map(r => ({ day: r.day, count: Number(r.reservations) || 0 })),
        });
      } else {
        // Migration not applied yet (or RPC failed): legacy per-row fetch.
        setDailyStats(null);
        [signupRows, reservationRows] = await Promise.all([
          supabase.from('profiles').select('created_at').gte('created_at', sinceIso).limit(10000),
          supabase.from('reservations').select('created_at').gte('created_at', sinceIso).limit(10000),
        ]);
        if (cancelled) return;
      }
      const firstError = [usersCount, ownersCount, listingsCount, appsCount, reservationsCount, reportsCount,
        appsRows, unverifiedRows, signupRows, reservationRows].find(r => r.error);
      if (firstError) setError(friendlyError(firstError.error));
      setStats({
        users: usersCount.count || 0,
        owners: ownersCount.count || 0,
        listings: listingsCount.count || 0,
        pendingApps: appsCount.count || 0,
        reservations: reservationsCount.count || 0,
        openReports: reportsCount.count || 0,
      });
      setPendingApps(appsRows.data || []);
      setUnverified(unverifiedRows.data || []);
      setSignupDates((signupRows.data || []).map(r => r.created_at));
      setReservationDates((reservationRows.data || []).map(r => r.created_at));
      const feed = [
        ...(recentUsers.data || []).map(r => ({ kind: 'registration', at: r.created_at, text: `${r.full_name} registered`, icon: UserPlus })),
        ...(recentListings.data || []).map(r => ({ kind: 'listing', at: r.created_at, text: `New listing: ${r.house_name}`, icon: Building2 })),
        ...(recentReservations.data || []).map(r => ({ kind: 'reservation', at: r.updated_at, text: `Reservation ${r.status} — ${r.renter_name_snapshot || 'tenant'}`, icon: CalendarDays })),
      ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 8);
      setActivity(feed);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, []);

  const range = RANGE_OPTIONS.find(o => o.days === rangeDays) || RANGE_OPTIONS[1];
  const signupSeries = useMemo(
    () => (dailyStats
      ? bucketDailyCounts(dailyStats.signups, range.days, range.bucket)
      : bucketSeries(signupDates, range.days, range.bucket)),
    [dailyStats, signupDates, range],
  );
  const reservationSeries = useMemo(
    () => (dailyStats
      ? bucketDailyCounts(dailyStats.reservations, range.days, range.bucket)
      : bucketSeries(reservationDates, range.days, range.bucket)),
    [dailyStats, reservationDates, range],
  );

  const cards = [
    { label: 'Total Users', value: stats.users, icon: Users },
    { label: 'Active Owners', value: stats.owners, icon: ShieldCheck },
    { label: 'Total Listings', value: stats.listings, icon: Building2 },
    { label: 'Pending Approvals', value: stats.pendingApps, icon: ClipboardList },
    { label: 'Total Reservations', value: stats.reservations, icon: CalendarDays },
  ];

  if (loading) return <div className="sf-admin-empty" role="status">Loading overview from the database…</div>;

  return (
    <>
      <div className="sf-admin-heading">
        <div>
          <h2>Overview</h2>
          <p>Live counts and activity across StayFinder, calculated from database records.</p>
        </div>
        <label className="sf-admin-range">
          Chart range
          <select value={rangeDays} onChange={e => setRangeDays(Number(e.target.value))} aria-label="Chart date range">
            {RANGE_OPTIONS.map(o => <option key={o.days} value={o.days}>{o.label}</option>)}
          </select>
        </label>
      </div>

      {error && <Notice type="error">Some overview data failed to load: {error}</Notice>}

      <section className="sf-admin-card sf-admin-attention" aria-label="Needs your attention">
        <h3><AlertTriangle size={18} /> Needs your attention</h3>
        {stats.pendingApps === 0 && unverified.length === 0 ? (
          <p className="sf-admin-ok"><CheckCircle2 size={17} /> Nothing pending — no owner applications waiting and no unverified listings.</p>
        ) : (
          <>
            {pendingApps.map(app => (
              <Link key={app.id} className="sf-admin-attention-row" to="/admin/owner-applications">
                <ClipboardList size={17} />
                <span>Owner application — <strong>{app.applicant_full_name}</strong> · {formatDate(app.created_at)}</span>
                <span className="sf-admin-pill warn">Pending review</span>
              </Link>
            ))}
            {unverified.map(house => (
              <Link key={house.id} className="sf-admin-attention-row" to="/admin/listings">
                <MapPin size={17} />
                <span>Unverified location — <strong>{house.house_name}</strong> ({house.barangay || 'no barangay'})</span>
                <span className="sf-admin-pill warn">Verify location</span>
              </Link>
            ))}
          </>
        )}
      </section>

      <div className="sf-admin-stats">
        {cards.map(card => {
          const Icon = card.icon;
          return (
            <div className="sf-admin-stat" key={card.label}>
              <span className="sf-admin-stat-icon"><Icon size={20} /></span>
              <div><strong>{card.value}</strong><small>{card.label}</small></div>
            </div>
          );
        })}
      </div>

      <div className="sf-admin-charts">
        <BarChart title={`New signups (${range.label})`} data={signupSeries} />
        <BarChart title={`Reservations created (${range.label})`} data={reservationSeries} accent />
      </div>
      <p className="sf-admin-note">Reservations chart buckets by request date; buckets are {range.bucket === 'week' ? 'weekly' : 'daily'} over the last {range.days} days.</p>

      <div className="sf-admin-columns">
        <section className="sf-admin-card" aria-label="Recent activity">
          <h3>Recent activity</h3>
          {activity.length === 0 ? (
            <p className="sf-admin-empty-sm">No recent registrations, listings or reservation updates yet.</p>
          ) : (
            <ul className="sf-admin-feed">
              {activity.map((item, index) => {
                const Icon = item.icon;
                return (
                  <li key={`${item.kind}-${index}`}>
                    <span className="sf-admin-feed-icon"><Icon size={16} /></span>
                    <span>{item.text}</span>
                    <time>{formatDate(item.at)}</time>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <section className="sf-admin-card" aria-label="Moderation queue">
          <h3>Moderation queue</h3>
          <p className="sf-admin-big">{stats.openReports} <small>open reports</small></p>
          <div className="sf-admin-card-actions">
            <Link className="btn secondary" to="/admin/reports">Review reports</Link>
            <Link className="btn secondary" to="/admin/audit-log">Audit log</Link>
          </div>
        </section>
      </div>
    </>
  );
}
