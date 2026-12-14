import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, Flag, MapPin, Search, Trash2 } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import Notice from '../components/Notice';
import { toast } from '../components/AdminToasts';
import { refreshAdminBadges } from '../lib/adminBadges';
import { useConfirm } from '../components/ConfirmDialog';

const PAGE_SIZE = 15;
const LISTING_STATUSES = ['active', 'hidden', 'inactive', 'suspended', 'archived'];

function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
}

function pill(status) {
  const map = {
    active: 'ok', hidden: 'muted', inactive: 'muted', suspended: 'danger', archived: 'muted',
  };
  return <span className={`sf-admin-pill ${map[status] || 'muted'}`}>{status}</span>;
}

export default function AdminListings() {
  const { confirm } = useConfirm();
  const [tab, setTab] = useState('all');
  const [houses, setHouses] = useState([]);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [verifiedFilter, setVerifiedFilter] = useState('all');
  const [barangayFilter, setBarangayFilter] = useState('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) { setLoading(false); return; }
    setLoading(true);
    setError('');
    const [housesRes, reportsRes] = await Promise.all([
      supabase.from('boarding_houses')
        .select('id,house_name,barangay,listing_status,location_verified,created_at,updated_at,owner_id,latitude,longitude')
        .order('created_at', { ascending: false })
        .limit(1000),
      supabase.from('reports')
        .select('id,target_id,reason,report_status,created_at,reporter_id')
        .eq('target_type', 'listing')
        .order('created_at', { ascending: false })
        .limit(1000),
    ]);
    if (housesRes.error) setError(housesRes.error.message);
    // owner names: best-effort lookup so the owner filter shows people, not ids
    const rows = housesRes.data || [];
    const ownerIds = [...new Set(rows.map(r => r.owner_id).filter(Boolean))];
    let ownerNames = {};
    if (ownerIds.length) {
      const { data } = await supabase.from('profiles').select('id,full_name').in('id', ownerIds);
      ownerNames = Object.fromEntries((data || []).map(p => [p.id, p.full_name]));
    }
    setHouses(rows.map(r => ({ ...r, name: r.house_name, ownerName: ownerNames[r.owner_id] || r.owner_id })));
    setReports(reportsRes.data || []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [search, statusFilter, verifiedFilter, barangayFilter, ownerFilter, sort, tab]);

  const barangays = useMemo(
    () => [...new Set(houses.map(h => h.barangay).filter(Boolean))].sort(),
    [houses],
  );
  const owners = useMemo(
    () => [...new Map(houses.map(h => [h.owner_id, h.ownerName])).entries()].sort((a, b) => a[1].localeCompare(b[1])),
    [houses],
  );
  const reportedIds = useMemo(() => new Set(reports.map(r => r.target_id)), [reports]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let rows = houses.filter(h =>
      (tab !== 'reported' || reportedIds.has(h.id)) &&
      (statusFilter === 'all' || h.listing_status === statusFilter) &&
      (verifiedFilter === 'all' || String(h.location_verified) === verifiedFilter) &&
      (barangayFilter === 'all' || h.barangay === barangayFilter) &&
      (ownerFilter === 'all' || h.owner_id === ownerFilter) &&
      (!q || `${h.name} ${h.barangay || ''} ${h.ownerName || ''}`.toLowerCase().includes(q)),
    );
    rows = [...rows].sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'oldest') return new Date(a.created_at) - new Date(b.created_at);
      return new Date(b.created_at) - new Date(a.created_at);
    });
    return rows;
  }, [houses, tab, reportedIds, statusFilter, verifiedFilter, barangayFilter, ownerFilter, search, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  async function runAction(house, action) {
    const name = house.name || 'this listing';
    const configs = {
      verify: {
        title: "Verify this property's location?",
        tone: 'success',
        confirmLabel: 'Verify location',
        message: <>You are confirming that the location of <strong>{name}</strong> has been checked. This will show a Verified badge to students.</>,
        details: <>Owner: <strong>{house.ownerName || '—'}</strong></>,
      },
      unpublish: {
        title: 'Unpublish this listing?',
        tone: 'danger',
        confirmLabel: 'Unpublish listing',
        message: <><strong>{name}</strong> will no longer appear to students in search results or on the map. You can republish it later.</>,
      },
      republish: {
        title: 'Republish this listing?',
        tone: 'success',
        confirmLabel: 'Republish listing',
        message: <><strong>{name}</strong> will become visible to students in search results and on the map again.</>,
      },
      flag: {
        title: 'Flag this listing?',
        tone: 'danger',
        confirmLabel: 'Flag listing',
        requireReason: true,
        reasonLabel: 'Reason for flagging',
        message: <><strong>{name}</strong> will be suspended and hidden from students until it is reviewed.</>,
      },
      delete: {
        title: 'Delete this listing?',
        tone: 'danger',
        confirmLabel: 'Delete listing',
        message: <><strong>{name}</strong> will be permanently deleted, along with its rooms and photos. <strong>This cannot be undone.</strong></>,
      },
    };
    const config = configs[action] || configs.unpublish;
    await confirm({
      ...config,
      // The reason (flag) is collected and validated by the dialog. The
      // admin_manage_listing RPC has no reason parameter and is unchanged,
      // so the reason is not persisted server-side.
      action: async () => {
        setBusyId(`${house.id}-${action}`);
        setError('');
        const { error: rpcError } = await supabase.rpc('admin_manage_listing', {
          p_house_id: house.id,
          p_action: action,
        });
        setBusyId('');
        if (rpcError) {
          const hint = /function .*admin_manage_listing|Could not find the function/i.test(rpcError.message)
            ? ' Check that VITE_SUPABASE_URL in .env points at the same Supabase project where admin_dashboard_migration.sql was run, restart the dev server (or rebuild/redeploy) after any .env change so the new env is picked up, and ensure the PostgREST schema cache was reloaded there (NOTIFY pgrst, \'reload schema\').'
            : '';
          setError(`${rpcError.message}${hint}`);
          toast(`Could not ${action} listing.`, 'error');
          return;
        }
        const verb = { verify: 'verified', unpublish: 'unpublished', republish: 'republished', flag: 'flagged', delete: 'deleted' }[action] || action;
        toast(`Listing “${name}” ${verb}.`, 'success');
        refreshAdminBadges();
        load();
      },
    });
  }

  if (loading) return <div className="sf-admin-empty" role="status">Loading listings…</div>;

  return (
    <>
      <div className="sf-admin-heading">
        <div><h2>Listings</h2><p>Every boarding house in the system. Actions are enforced by server-side RPCs and written to the audit log.</p></div>
      </div>
      {error && <Notice type="error">{error}</Notice>}

      <div className="sf-admin-tabs" role="tablist" aria-label="Listing views">
        <button type="button" role="tab" aria-selected={tab === 'all'} className={tab === 'all' ? 'active' : ''} onClick={() => setTab('all')}>All listings ({houses.length})</button>
        <button type="button" role="tab" aria-selected={tab === 'reported'} className={tab === 'reported' ? 'active' : ''} onClick={() => setTab('reported')}>
          <Flag size={15} /> Reported ({reportedIds.size})
        </button>
      </div>

      <div className="sf-admin-filters">
        <label className="sf-admin-search"><Search size={17} /><span className="sr-only">Search listings</span>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, barangay, city or owner…" />
        </label>
        <label>Status
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="all">All statuses</option>
            {LISTING_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label>Location verified
          <select value={verifiedFilter} onChange={e => setVerifiedFilter(e.target.value)}>
            <option value="all">Any</option>
            <option value="true">Verified</option>
            <option value="false">Not verified</option>
          </select>
        </label>
        <label>Barangay
          <select value={barangayFilter} onChange={e => setBarangayFilter(e.target.value)}>
            <option value="all">All barangays</option>
            {barangays.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
        <label>Owner
          <select value={ownerFilter} onChange={e => setOwnerFilter(e.target.value)}>
            <option value="all">All owners</option>
            {owners.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label>Sort
          <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort listings">
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Name A–Z</option>
          </select>
        </label>
      </div>

      {pageRows.length === 0 ? (
        <div className="sf-admin-empty">No listings match these filters.{tab === 'reported' && ' No tenant reports target listings yet.'}</div>
      ) : (
        <div className="sf-admin-table-scroll">
          <table className="sf-admin-table">
            <thead><tr>
              <th scope="col">Listing</th><th scope="col">Owner</th><th scope="col">Location</th>
              <th scope="col">Status</th><th scope="col">Verified</th><th scope="col">Listed</th><th scope="col">Actions</th>
            </tr></thead>
            <tbody>
              {pageRows.map(house => (
                <tr key={house.id}>
                  <td><strong>{house.name}</strong>{reportedIds.has(house.id) && <span className="sf-admin-pill danger">Reported</span>}</td>
                  <td>{house.ownerName}</td>
                  <td>{house.barangay || '—'}</td>
                  <td>{pill(house.listing_status)}</td>
                  <td>{house.location_verified
                    ? <span className="sf-admin-pill ok"><MapPin size={13} /> Verified</span>
                    : <span className="sf-admin-pill warn">Unverified</span>}</td>
                  <td>{formatDate(house.created_at)}</td>
                  <td>
                    <div className="sf-admin-row-actions">
                      <Link className="sf-admin-btn" to={`/property/${house.id}`} aria-label={`View ${house.name}`}><Eye size={15} /> View</Link>
                      {!house.location_verified && (
                        <button type="button" className="sf-admin-btn" disabled={busyId === `${house.id}-verify`}
                          onClick={() => runAction(house, 'verify')}>Verify</button>
                      )}
                      {house.listing_status === 'active' && (
                        <button type="button" className="sf-admin-btn" disabled={busyId === `${house.id}-unpublish`}
                          onClick={() => runAction(house, 'unpublish')}>Unpublish</button>
                      )}
                      {house.listing_status !== 'active' && (
                        <button type="button" className="sf-admin-btn" disabled={busyId === `${house.id}-republish`}
                          onClick={() => runAction(house, 'republish')}>Republish</button>
                      )}
                      <button type="button" className="sf-admin-btn warn" disabled={busyId === `${house.id}-flag`}
                        onClick={() => runAction(house, 'flag')}><Flag size={15} /> Flag</button>
                      <button type="button" className="sf-admin-btn danger" disabled={busyId === `${house.id}-delete`}
                        onClick={() => runAction(house, 'delete')}><Trash2 size={15} /> Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pageCount > 1 && (
        <nav className="sf-admin-pager" aria-label="Listings pages">
          <button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
          <span>Page {page} of {pageCount} · {filtered.length} listings</span>
          <button type="button" disabled={page >= pageCount} onClick={() => setPage(p => p + 1)}>Next</button>
        </nav>
      )}
    </>
  );
}
