import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import Notice from '../components/Notice';
import {
  monthlyTrend, ownerTotals, reservationsByProperty, summarizeReservations,
} from '../lib/analytics';

const pct = (v) => `${Math.round((v || 0) * 100)}%`;

function BarRow({ label, value, max, suffix = '' }) {
  const width = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className="sf-bar-row">
      <span className="sf-bar-label">{label}</span>
      <span className="sf-bar-track" aria-hidden="true"><span className="sf-bar-fill" style={{ width: `${width}%` }} /></span>
      <strong>{value}{suffix}</strong>
    </div>
  );
}

export default function OwnerAnalytics() {
  const { user } = useAuth();
  const [houses, setHouses] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    async function load() {
      if (!supabase || !user) { setLoading(false); return; }
      const [housesRes, reservationsRes] = await Promise.all([
        supabase.from('boarding_houses').select('*,rooms(*)')
          .eq('owner_id', user.id).order('created_at', { ascending: false }),
        supabase.from('reservations').select(`
          id,status,requested_quantity,created_at,house_name_snapshot,room_id,
          room:rooms!inner(room_name,boarding_house:boarding_houses!inner(id,house_name,owner_id))
        `).eq('room.boarding_house.owner_id', user.id).order('created_at', { ascending: false }),
      ]);
      if (!live) return;
      if (housesRes.error) setError(housesRes.error.message);
      else setHouses(housesRes.data || []);
      if (reservationsRes.error) setError((c) => c || reservationsRes.error.message);
      else setReservations(reservationsRes.data || []);
      setLoading(false);
    }
    load();
    return () => { live = false; };
  }, [user]);

  const totals = useMemo(() => ownerTotals(houses, reservations), [houses, reservations]);
  const summary = useMemo(() => summarizeReservations(reservations), [reservations]);
  const trend = useMemo(() => monthlyTrend(reservations, 6), [reservations]);
  const byProperty = useMemo(() => reservationsByProperty(reservations), [reservations]);
  const statusEntries = Object.entries(summary.byStatus).filter(([, v]) => v > 0);
  const trendMax = Math.max(1, ...trend.map((t) => t.count));
  const statusMax = Math.max(1, ...statusEntries.map(([, v]) => v));

  return (
    <section className="section">
      <span className="eyebrow">OWNER WORKSPACE · ANALYTICS</span>
      <h1>Owner analytics</h1>
      <p className="muted">
        Computed live from your properties, rooms and reservation records in the database.
        Nothing here is sample data — empty charts mean there are no records yet.
      </p>
      <p><Link className="backlink" to="/owner">← Back to owner overview</Link></p>
      {error && <Notice type="error">{error}</Notice>}

      {loading ? <div className="state">Loading analytics…</div> : (
        <>
          <div className="statgrid">
            <div className="stat"><small>Properties</small><b>{totals.properties}</b></div>
            <div className="stat"><small>Active listings</small><b>{totals.activeListings}</b></div>
            <div className="stat"><small>Room options</small><b>{totals.rooms}</b></div>
            <div className="stat"><small>Total units</small><b>{totals.totalUnits}</b></div>
            <div className="stat"><small>Occupied units</small><b>{totals.occupiedUnits}</b></div>
            <div className="stat"><small>Available units</small><b>{totals.availableUnits}</b></div>
            <div className="stat"><small>Occupancy rate</small><b>{pct(totals.occupancyRate)}</b></div>
            <div className="stat"><small>Pending requests</small><b>{totals.pendingRequests}</b></div>
          </div>
          <p className="muted sf-analytics-note">
            Occupancy counts externally occupied units recorded on each room plus units held by
            approved, awaiting-payment, confirmed or completed reservations. Pending requests are
            shown separately because they do not hold units yet.
          </p>

          <div className="sf-analytics-grid">
            <article className="sf-analytics-panel">
              <h2><BarChart3 size={18} /> Reservation status distribution</h2>
              <p className="muted">All {summary.total} reservation record(s) for your properties.</p>
              {statusEntries.length ? statusEntries.map(([status, count]) => (
                <BarRow key={status} label={status.replaceAll('_', ' ')} value={count} max={statusMax} />
              )) : <p className="muted">No reservation records yet. Status distribution will appear here once renters submit requests.</p>}
            </article>

            <article className="sf-analytics-panel">
              <h2>Reservation activity — last 6 months</h2>
              <p className="muted">New reservation requests created per month.</p>
              {summary.total ? trend.map((t) => (
                <BarRow key={t.key} label={t.label} value={t.count} max={trendMax} />
              )) : <p className="muted">Not enough data yet — the trend chart needs at least one reservation record.</p>}
            </article>
          </div>

          <article className="sf-analytics-panel">
            <h2>Property performance</h2>
            {byProperty.length ? (
              <table className="sf-analytics-table">
                <thead><tr><th>Property</th><th>Reservations</th><th>Pending</th><th>Confirmed / completed</th></tr></thead>
                <tbody>
                  {byProperty.map((row) => (
                    <tr key={row.name}><td>{row.name}</td><td>{row.total}</td><td>{row.pending}</td><td>{row.confirmed}</td></tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="muted">No property performance data yet.</p>}
          </article>

          <article className="sf-analytics-panel">
            <h2>Room availability by property</h2>
            {houses.length ? houses.map((house) => {
              const rooms = house.rooms || [];
              const units = rooms.reduce((s, r) => s + Number(r.total_units || 0), 0);
              const avail = ownerTotals([house], reservations);
              return (
                <div className="sf-bar-row" key={house.id}>
                  <span className="sf-bar-label">{house.house_name}</span>
                  <strong>
                    {avail.availableUnits} of {units} units available ({pct(avail.occupancyRate)} occupied)
                  </strong>
                </div>
              );
            }) : <p className="muted">You have no properties yet, so there is no room availability to report.</p>}
          </article>
        </>
      )}
    </section>
  );
}
