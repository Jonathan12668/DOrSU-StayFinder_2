import { friendlyError } from '../lib/errorMessage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import Notice from '../components/Notice';

const PAGE_SIZE = 20;

function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export default function AdminAuditLog() {
  const [logs, setLogs] = useState([]);
  const [adminNames, setAdminNames] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) { setLoading(false); return; }
    setLoading(true);
    setError('');
    const { data, error: qError } = await supabase
      .from('admin_logs')
      .select('id,admin_id,action,target_type,target_id,details,created_at')
      .order('created_at', { ascending: false })
      .limit(1000);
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
  useEffect(() => { setPage(1); }, [search]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(l =>
      `${l.action} ${l.target_type} ${adminNames[l.admin_id] || ''} ${JSON.stringify(l.details || {})}`.toLowerCase().includes(q),
    );
  }, [logs, search, adminNames]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  if (loading) return <div className="sf-admin-empty" role="status">Loading audit log…</div>;

  return (
    <>
      <div className="sf-admin-heading">
        <div><h2>Audit Log</h2><p>Every administrator action recorded by the server: who did what, to which target, and when.</p></div>
      </div>
      {error && <Notice type="error">{error}</Notice>}

      <div className="sf-admin-filters">
        <label className="sf-admin-search"><Search size={17} /><span className="sr-only">Search audit log</span>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search action, admin or details…" />
        </label>
      </div>

      {pageRows.length === 0 ? (
        <div className="sf-admin-empty">No admin actions recorded yet. Suspensions, role changes, listing actions and owner decisions will appear here.</div>
      ) : (
        <div className="sf-admin-table-scroll">
          <table className="sf-admin-table">
            <thead><tr><th scope="col">When</th><th scope="col">Admin</th><th scope="col">Action</th><th scope="col">Target</th><th scope="col">Details</th></tr></thead>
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
        <nav className="sf-admin-pager" aria-label="Audit log pages">
          <button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
          <span>Page {page} of {pageCount} · {filtered.length} entries</span>
          <button type="button" disabled={page >= pageCount} onClick={() => setPage(p => p + 1)}>Next</button>
        </nav>
      )}
    </>
  );
}
