import { friendlyError } from '../lib/errorMessage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import Notice from '../components/Notice';
import { toast } from '../components/AdminToasts';
import { downloadCsv } from '../lib/adminCharts';

const PAGE_SIZE = 20;

function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export default function AdminActivityLog() {
  const [logs, setLogs] = useState([]);
  const [adminNames, setAdminNames] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [userFilter, setUserFilter] = useState('all');
  const [actionFilter, setActionFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) { setLoading(false); return; }
    setLoading(true);
    setError('');
    const { data, error: qError } = await supabase
      .from('admin_logs')
      .select('id,admin_id,action,target_type,target_id,details,created_at')
      .order('created_at', { ascending: false })
      .limit(2000);
    if (qError) { setError(friendlyError(qError)); setLoading(false); return; }
    const rows = data || [];
    const ids = [...new Set(rows.map(r => r.admin_id).filter(Boolean))];
    const names = {};
    if (ids.length) {
      const { data: profiles } = await supabase.from('profiles').select('id,full_name,email').in('id', ids);
      (profiles || []).forEach(p => { names[p.id] = `${p.full_name} (${p.email})`; });
    }
    setAdminNames(names);
    setLogs(rows);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [search, userFilter, actionFilter, dateFrom, dateTo]);

  const admins = useMemo(
    () => Object.entries(adminNames).sort((a, b) => a[1].localeCompare(b[1])),
    [adminNames],
  );
  const actions = useMemo(
    () => [...new Set(logs.map(l => l.action))].sort(),
    [logs],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter(l => {
      if (userFilter !== 'all' && l.admin_id !== userFilter) return false;
      if (actionFilter !== 'all' && l.action !== actionFilter) return false;
      const day = (l.created_at || '').slice(0, 10);
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;
      if (q && !`${l.action} ${l.target_type} ${adminNames[l.admin_id] || ''} ${JSON.stringify(l.details || {})}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [logs, search, userFilter, actionFilter, dateFrom, dateTo, adminNames]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  function exportCsv() {
    downloadCsv('stayfinder-activity-log.csv', [
      ['when', 'admin', 'action', 'target_type', 'target_id', 'details'],
      ...filtered.map(l => [
        l.created_at || '', adminNames[l.admin_id] || l.admin_id || 'system', l.action,
        l.target_type, l.target_id || '', JSON.stringify(l.details || {}),
      ]),
    ]);
    toast(`Activity log exported (${filtered.length} rows).`);
  }

  if (loading) return <div className="sf-admin-empty" role="status">Loading activity log…</div>;

  return (
    <>
      <div className="sf-admin-heading">
        <div><h2>Activity Log</h2><p>Important platform events recorded by the server — who did what, to which target, and when. Filter by administrator, action type and date, or export to CSV.</p></div>
        <button type="button" className="btn secondary" disabled={filtered.length === 0} onClick={exportCsv}>
          <Download size={16} /> Export CSV ({filtered.length})
        </button>
      </div>
      {error && <Notice type="error">{error}</Notice>}

      <div className="sf-admin-filters">
        <label className="sf-admin-search"><Search size={17} /><span className="sr-only">Search activity log</span>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search action, target or details…" />
        </label>
        <label>Administrator
          <select value={userFilter} onChange={e => setUserFilter(e.target.value)}>
            <option value="all">All admins</option>
            {admins.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label>Action type
          <select value={actionFilter} onChange={e => setActionFilter(e.target.value)}>
            <option value="all">All actions</option>
            {actions.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
        <label>From <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} aria-label="From date" /></label>
        <label>To <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} aria-label="To date" /></label>
      </div>

      {pageRows.length === 0 ? (
        <div className="sf-admin-empty">No platform events match these filters yet.</div>
      ) : (
        <div className="sf-admin-table-scroll">
          <table className="sf-admin-table">
            <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">Target</th><th scope="col">Details</th></tr></thead>
            <tbody>
              {pageRows.map(log => (
                <tr key={log.id}>
                  <td>{formatDateTime(log.created_at)}</td>
                  <td>{adminNames[log.admin_id] || log.admin_id || 'system'}</td>
                  <td><code className="sf-admin-code">{log.action}</code></td>
                  <td>{log.target_type}{log.target_id ? <small className="sf-admin-cell-sub">{log.target_id}</small> : null}</td>
                  <td><small className="sf-admin-cell-sub">{Object.entries(log.details || {}).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ') || '—'}</small></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pageCount > 1 && (
        <nav className="sf-admin-pager" aria-label="Activity log pages">
          <button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
          <span>Page {page} of {pageCount} · {filtered.length} events</span>
          <button type="button" disabled={page >= pageCount} onClick={() => setPage(p => p + 1)}>Next</button>
        </nav>
      )}
    </>
  );
}
