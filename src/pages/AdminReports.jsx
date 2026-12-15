import { friendlyError } from '../lib/errorMessage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Search, ShieldAlert, X } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import Notice from '../components/Notice';
import { toast } from '../components/AdminToasts';

const PAGE_SIZE = 15;
const STATUSES = ['open', 'investigating', 'resolved', 'dismissed'];

function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
}

function pill(status) {
  const map = { open: 'warn', investigating: 'warn', resolved: 'ok', dismissed: 'muted' };
  return <span className={`sf-admin-pill ${map[status] || 'muted'}`}>{status}</span>;
}

export default function AdminReports() {
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) { setLoading(false); return; }
    setLoading(true);
    setError('');
    const { data, error: qError } = await supabase
      .from('reports')
      .select('id,target_type,target_id,reason,details,report_status,created_at,updated_at,reporter_id')
      .order('created_at', { ascending: false })
      .limit(1000);
    if (qError) setError(friendlyError(qError));
    setReports(data || []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [statusFilter, typeFilter, search]);

  const types = useMemo(() => [...new Set(reports.map(r => r.target_type))].sort(), [reports]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reports.filter(r =>
      (statusFilter === 'all' || r.report_status === statusFilter) &&
      (typeFilter === 'all' || r.target_type === typeFilter) &&
      (!q || `${r.reason} ${r.details || ''}`.toLowerCase().includes(q)),
    );
  }, [reports, statusFilter, typeFilter, search]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  async function updateStatus(report, status) {
    setBusyId(report.id);
    setError('');
    const { error: updError } = await supabase
      .from('reports')
      .update({ report_status: status })
      .eq('id', report.id);
    setBusyId('');
    if (updError) {
      setError(friendlyError(updError));
      toast('Could not update report.', 'error');
      return;
    }
    setReports(current => current.map(r => (r.id === report.id ? { ...r, report_status: status } : r)));
    toast(`Report marked ${status}.`, 'success');
  }

  if (loading) return <div className="sf-admin-empty" role="status">Loading reports…</div>;

  return (
    <>
      <div className="sf-admin-heading">
        <div><h2>Reports & Moderation</h2><p>User-submitted reports. Move each one through investigating → resolved/dismissed.</p></div>
      </div>
      {error && <Notice type="error">{error}</Notice>}

      <div className="sf-admin-filters">
        <label className="sf-admin-search"><Search size={17} /><span className="sr-only">Search reports</span>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search reason or details…" />
        </label>
        <label>Status
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="all">All statuses</option>
            {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label>Target type
          <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
            <option value="all">All types</option>
            {types.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
      </div>

      {pageRows.length === 0 ? (
        <div className="sf-admin-empty">No reports match these filters. Reports submitted by tenants and owners will appear here.</div>
      ) : (
        <div className="sf-admin-table-scroll">
          <table className="sf-admin-table">
            <thead><tr><th scope="col">Reason</th><th scope="col">Target</th><th scope="col">Status</th><th scope="col">Submitted</th><th scope="col">Actions</th></tr></thead>
            <tbody>
              {pageRows.map(report => (
                <tr key={report.id}>
                  <td>
                    <strong>{report.reason}</strong>
                    {report.details && <small className="sf-admin-cell-sub">{report.details}</small>}
                  </td>
                  <td>{report.target_type}</td>
                  <td>{pill(report.report_status)}</td>
                  <td>{formatDate(report.created_at)}</td>
                  <td>
                    <div className="sf-admin-row-actions">
                      {report.report_status === 'open' && (
                        <button type="button" className="sf-admin-btn" disabled={busyId === report.id}
                          onClick={() => updateStatus(report, 'investigating')}><ShieldAlert size={15} /> Investigate</button>
                      )}
                      {(report.report_status === 'open' || report.report_status === 'investigating') && (
                        <button type="button" className="sf-admin-btn" disabled={busyId === report.id}
                          onClick={() => updateStatus(report, 'resolved')}><Check size={15} /> Resolve</button>
                      )}
                      {(report.report_status === 'open' || report.report_status === 'investigating') && (
                        <button type="button" className="sf-admin-btn danger" disabled={busyId === report.id}
                          onClick={() => updateStatus(report, 'dismissed')}><X size={15} /> Dismiss</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pageCount > 1 && (
        <nav className="sf-admin-pager" aria-label="Reports pages">
          <button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
          <span>Page {page} of {pageCount} · {filtered.length} reports</span>
          <button type="button" disabled={page >= pageCount} onClick={() => setPage(p => p + 1)}>Next</button>
        </nav>
      )}
    </>
  );
}
