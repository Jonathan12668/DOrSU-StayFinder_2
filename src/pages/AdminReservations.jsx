import { friendlyError } from '../lib/errorMessage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, Search, X } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import Notice from '../components/Notice';

const PAGE_SIZE = 15;
const STATUSES = ['pending', 'approved', 'awaiting_payment', 'confirmed', 'rejected', 'expired', 'cancelled', 'completed', 'refunded'];

function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
}

function pill(status) {
  const ok = ['approved', 'confirmed', 'completed'];
  const danger = ['rejected', 'cancelled', 'expired', 'refunded'];
  return <span className={`sf-admin-pill ${ok.includes(status) ? 'ok' : danger.includes(status) ? 'danger' : 'warn'}`}>{status}</span>;
}

export default function AdminReservations() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) { setLoading(false); return; }
    setLoading(true);
    setError('');
    const { data, error: qError } = await supabase
      .from('reservations')
      .select('id,status,move_in_date,requested_quantity,payment_status,created_at,updated_at,renter_id,renter_name_snapshot,renter_email_snapshot,house_name_snapshot,owner_name_snapshot,room_id,rooms(room_name,house_id,boarding_houses(house_name,owner_id))')
      .order('created_at', { ascending: false })
      .limit(1000);
    if (qError) { setError(friendlyError(qError)); setLoading(false); return; }
    const list = data || [];
    const ownerIds = [...new Set(list.map(r => r.rooms?.boarding_houses?.owner_id).filter(Boolean))];
    const ownerNames = {};
    if (ownerIds.length) {
      const { data: profiles } = await supabase.from('profiles').select('id,full_name').in('id', ownerIds);
      (profiles || []).forEach(p => { ownerNames[p.id] = p.full_name; });
    }
    setRows(list.map(r => ({
      ...r,
      propertyName: r.house_name_snapshot || r.rooms?.boarding_houses?.house_name || '—',
      ownerName: ownerNames[r.rooms?.boarding_houses?.owner_id] || r.owner_name_snapshot || '—',
    })));
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [search, statusFilter, from, to, sort]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = rows.filter(r =>
      (statusFilter === 'all' || r.status === statusFilter) &&
      (!from || (r.move_in_date && r.move_in_date >= from)) &&
      (!to || (r.move_in_date && r.move_in_date <= to)) &&
      (!q || `${r.renter_name_snapshot || ''} ${r.renter_email_snapshot || ''} ${r.propertyName} ${r.ownerName}`.toLowerCase().includes(q)),
    );
    list = [...list].sort((a, b) => sort === 'oldest'
      ? new Date(a.created_at) - new Date(b.created_at)
      : new Date(b.created_at) - new Date(a.created_at));
    return list;
  }, [rows, search, statusFilter, from, to, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  if (loading) return <div className="sf-admin-empty" role="status">Loading reservations…</div>;

  return (
    <>
      <div className="sf-admin-heading">
        <div><h2>Reservations</h2><p>All reservation requests across the platform. Details are view-only to help resolve disputes.</p></div>
      </div>
      {error && <Notice type="error">{error}</Notice>}

      <div className="sf-admin-filters">
        <label className="sf-admin-search"><Search size={17} /><span className="sr-only">Search reservations</span>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search tenant, property or owner…" />
        </label>
        <label>Status
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="all">All statuses</option>
            {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label>Move-in from <input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label>Move-in to <input type="date" value={to} onChange={e => setTo(e.target.value)} /></label>
        <label>Sort
          <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort reservations">
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </label>
      </div>

      {pageRows.length === 0 ? (
        <div className="sf-admin-empty">No reservations match these filters.</div>
      ) : (
        <div className="sf-admin-table-scroll">
          <table className="sf-admin-table">
            <thead><tr><th scope="col">Tenant</th><th scope="col">Property</th><th scope="col">Owner</th><th scope="col">Move-in</th><th scope="col">Qty</th><th scope="col">Status</th><th scope="col">Payment</th><th scope="col">Requested</th><th scope="col">Actions</th></tr></thead>
            <tbody>
              {pageRows.map(r => (
                <tr key={r.id}>
                  <td><strong>{r.renter_name_snapshot || '—'}</strong><small className="sf-admin-cell-sub">{r.renter_email_snapshot || ''}</small></td>
                  <td>{r.propertyName}</td>
                  <td>{r.ownerName}</td>
                  <td>{formatDate(r.move_in_date)}</td>
                  <td>{r.requested_quantity ?? '—'}</td>
                  <td>{pill(r.status)}</td>
                  <td>{r.payment_status || '—'}</td>
                  <td>{formatDate(r.created_at)}</td>
                  <td><button type="button" className="sf-admin-btn" onClick={() => setSelected(r)}><Eye size={15} /> View</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pageCount > 1 && (
        <nav className="sf-admin-pager" aria-label="Reservations pages">
          <button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
          <span>Page {page} of {pageCount} · {filtered.length} reservations</span>
          <button type="button" disabled={page >= pageCount} onClick={() => setPage(p => p + 1)}>Next</button>
        </nav>
      )}

      {selected && (
        <div className="sf-admin-modal-backdrop" onClick={() => setSelected(null)}>
          <div className="sf-admin-modal" role="dialog" aria-modal="true" aria-label="Reservation details" onClick={e => e.stopPropagation()}>
            <div className="sf-admin-modal-head">
              <h3>Reservation details</h3>
              <button type="button" onClick={() => setSelected(null)} aria-label="Close details"><X size={19} /></button>
            </div>
            <dl className="sf-admin-detail-grid">
              <dt>Tenant</dt><dd>{selected.renter_name_snapshot || '—'} ({selected.renter_email_snapshot || 'no email'})</dd>
              <dt>Property</dt><dd>{selected.propertyName}</dd>
              <dt>Owner</dt><dd>{selected.ownerName}</dd>
              <dt>Room</dt><dd>{selected.rooms?.room_name || '—'}</dd>
              <dt>Move-in date</dt><dd>{formatDate(selected.move_in_date)}</dd>
              <dt>Quantity</dt><dd>{selected.requested_quantity ?? '—'}</dd>
              <dt>Status</dt><dd>{pill(selected.status)}</dd>
              <dt>Payment status</dt><dd>{selected.payment_status || '—'}</dd>
              <dt>Requested</dt><dd>{formatDate(selected.created_at)}</dd>
              <dt>Last updated</dt><dd>{formatDate(selected.updated_at)}</dd>
            </dl>
            <p className="sf-admin-note">Read-only. To change a reservation, ask the owner or tenant to act from their dashboard.</p>
            <div className="sf-admin-modal-actions">
              <button type="button" className="sf-admin-btn" onClick={() => setSelected(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
