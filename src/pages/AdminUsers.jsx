import { friendlyError } from '../lib/errorMessage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, Search, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useConfirm } from '../components/ConfirmDialog';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import Notice from '../components/Notice';
import { toast } from '../components/AdminToasts';

const PAGE_SIZE = 15;
const ROLES = ['renter', 'owner', 'admin'];

function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
}

function rolePill(role) {
  const cls = role === 'admin' ? 'danger' : role === 'owner' ? 'ok' : 'muted';
  return <span className={`sf-admin-pill ${cls}`}>{role}</span>;
}

export default function AdminUsers() {
  const { user } = useAuth();
  const { confirm } = useConfirm();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) { setLoading(false); return; }
    setLoading(true);
    setError('');
    // Profile fields only — never password hashes or auth internals.
    const { data, error: qError } = await supabase
      .from('profiles')
      .select('id,full_name,email,phone,role,account_status,created_at,updated_at')
      .order('created_at', { ascending: false })
      .limit(1000);
    if (qError) setError(friendlyError(qError));
    setUsers(data || []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [search, roleFilter, statusFilter, sort]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let rows = users.filter(u =>
      (roleFilter === 'all' || u.role === roleFilter) &&
      (statusFilter === 'all' || u.account_status === statusFilter) &&
      (!q || `${u.full_name} ${u.email}`.toLowerCase().includes(q)),
    );
    rows = [...rows].sort((a, b) => {
      if (sort === 'name') return a.full_name.localeCompare(b.full_name);
      if (sort === 'oldest') return new Date(a.created_at) - new Date(b.created_at);
      return new Date(b.created_at) - new Date(a.created_at);
    });
    return rows;
  }, [users, search, roleFilter, statusFilter, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  async function rpcOrToast(promise, successMessage) {
    const { error: rpcError } = await promise;
    if (rpcError) {
      const hint = /Could not find the function|admin_set_user/i.test(rpcError.message)
        ? ' Run supabase/admin_dashboard_migration.sql in the Supabase SQL Editor first.'
        : '';
      setError(`${rpcError.message}${hint}`);
      toast('Action failed — see the error above.', 'error');
      return false;
    }
    toast(successMessage, 'success');
    return true;
  }

  async function toggleStatus(target) {
    const next = target.account_status === 'suspended' ? 'active' : 'suspended';
    const suspending = next === 'suspended';
    await confirm({
      title: suspending ? 'Suspend this user?' : 'Reactivate this user?',
      tone: suspending ? 'danger' : 'success',
      confirmLabel: suspending ? 'Suspend user' : 'Reactivate user',
      requireReason: suspending,
      reasonLabel: 'Reason for suspension',
      message: suspending
        ? <><strong>{target.full_name}</strong> ({target.email}) will lose access to their account until reactivated.</>
        : <><strong>{target.full_name}</strong> ({target.email}) will be able to sign in again.</>,
      // The reason is collected and validated by the dialog. The
      // admin_set_user_status RPC has no reason parameter and is unchanged,
      // so the reason is not persisted server-side.
      action: async () => {
        setBusyId(target.id);
        setError('');
        const ok = await rpcOrToast(
          supabase.rpc('admin_set_user_status', { p_user_id: target.id, p_status: next }),
          `${target.full_name} is now ${next}.`,
        );
        setBusyId('');
        if (ok) load();
      },
    });
  }

  async function changeRole(target, role) {
    if (role === target.role) return;
    // Confirmation happens in the select handler (so a cancelled change can revert the control).
    setBusyId(target.id);
    setError('');
    const ok = await rpcOrToast(
      supabase.rpc('admin_set_user_role', { p_user_id: target.id, p_role: role }),
      `${target.full_name} is now a ${role}.`,
    );
    setBusyId('');
    if (ok) {
      setSelected(current => (current?.id === target.id ? { ...current, role } : current));
      load();
    }
  }

  if (loading) return <div className="sf-admin-empty" role="status">Loading users…</div>;

  return (
    <>
      <div className="sf-admin-heading">
        <div><h2>Users</h2><p>All accounts. Role and status changes run through admin-only server RPCs — you cannot suspend or demote yourself.</p></div>
      </div>
      {error && <Notice type="error">{error}</Notice>}

      <div className="sf-admin-filters">
        <label className="sf-admin-search"><Search size={17} /><span className="sr-only">Search users</span>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name or email…" />
        </label>
        <label>Role
          <select value={roleFilter} onChange={e => setRoleFilter(e.target.value)}>
            <option value="all">All roles</option>
            {ROLES.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <label>Status
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="all">All</option>
            <option value="active">active</option>
            <option value="suspended">suspended</option>
          </select>
        </label>
        <label>Sort
          <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort users">
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Name A–Z</option>
          </select>
        </label>
      </div>

      {pageRows.length === 0 ? (
        <div className="sf-admin-empty">No users match these filters.</div>
      ) : (
        <div className="sf-admin-table-scroll">
          <table className="sf-admin-table">
            <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Joined</th><th scope="col">Actions</th></tr></thead>
            <tbody>
              {pageRows.map(u => {
                const isSelf = u.id === user?.id;
                return (
                  <tr key={u.id}>
                    <td><strong>{u.full_name}</strong>{isSelf && <span className="sf-admin-pill muted">You</span>}</td>
                    <td>{u.email}</td>
                    <td>{rolePill(u.role)}</td>
                    <td>{u.account_status === 'suspended'
                      ? <span className="sf-admin-pill danger">suspended</span>
                      : <span className="sf-admin-pill ok">active</span>}</td>
                    <td>{formatDate(u.created_at)}</td>
                    <td>
                      <div className="sf-admin-row-actions">
                        <button type="button" className="sf-admin-btn" onClick={() => setSelected(u)}><Eye size={15} /> View</button>
                        <button type="button" className="sf-admin-btn warn" disabled={isSelf || busyId === u.id}
                          title={isSelf ? 'You cannot suspend yourself' : undefined}
                          onClick={() => toggleStatus(u)}>
                          {u.account_status === 'suspended' ? 'Reactivate' : 'Suspend'}
                        </button>
                        <label className="sr-only" htmlFor={`role-${u.id}`}>Change role for {u.full_name}</label>
                        <select id={`role-${u.id}`} className="sf-admin-role-select" value={u.role} disabled={isSelf || busyId === u.id}
                          title={isSelf ? 'You cannot change your own role' : undefined}
                          onChange={async e => { const next = e.target.value; const ok = await confirm({ title: 'Change this user\'s role?', tone: 'default', confirmLabel: `Change role to ${next}`, message: (<>Change <strong>{u.full_name}</strong>'s role from <strong>{u.role}</strong> to <strong>{next}</strong>? This takes effect immediately.</>), action: async () => { await changeRole(u, next); } }); if (!ok) { e.target.value = u.role; } }}>
                          {ROLES.map(r => <option key={r} value={r}>{r}</option>)}
                        </select>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pageCount > 1 && (
        <nav className="sf-admin-pager" aria-label="Users pages">
          <button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
          <span>Page {page} of {pageCount} · {filtered.length} users</span>
          <button type="button" disabled={page >= pageCount} onClick={() => setPage(p => p + 1)}>Next</button>
        </nav>
      )}

      {selected && (
        <div className="sf-admin-modal-backdrop" onClick={() => setSelected(null)}>
          <div className="sf-admin-modal" role="dialog" aria-modal="true" aria-label={`Profile of ${selected.full_name}`}
            onClick={e => e.stopPropagation()}>
            <div className="sf-admin-modal-head">
              <h3>{selected.full_name}</h3>
              <button type="button" onClick={() => setSelected(null)} aria-label="Close profile"><X size={19} /></button>
            </div>
            <dl className="sf-admin-detail-grid">
              <dt>Email</dt><dd>{selected.email}</dd>
              <dt>Phone</dt><dd>{selected.phone || '—'}</dd>
              <dt>Role</dt><dd>{rolePill(selected.role)}</dd>
              <dt>Status</dt><dd>{selected.account_status}</dd>
              <dt>Joined</dt><dd>{formatDate(selected.created_at)}</dd>
              <dt>Last updated</dt><dd>{formatDate(selected.updated_at)}</dd>
            </dl>
            {selected.id === user?.id && <p className="sf-admin-note">This is your own account — suspend and role changes are disabled for yourself.</p>}
            <div className="sf-admin-modal-actions">
              <button type="button" className="sf-admin-btn" onClick={() => setSelected(null)}>Close</button>
              <button type="button" className="sf-admin-btn warn" disabled={selected.id === user?.id || busyId === selected.id}
                onClick={async () => { await toggleStatus(selected); setSelected(null); }}>
                {selected.account_status === 'suspended' ? 'Reactivate account' : 'Suspend account'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
