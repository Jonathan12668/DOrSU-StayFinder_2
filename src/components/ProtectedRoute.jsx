import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

export default function ProtectedRoute({ children, roles, allowMissingProfile = false }) {
  const { user, profile, profileError, loading } = useAuth();
  const location = useLocation();

  if (loading) return <div className="state">Loading your workspace…</div>;

  // Remember where the visitor was headed so login can return them there.
  if (!user) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }

  if (!profile && !allowMissingProfile) {
    return (
      <div className="state">
        {profileError || 'Your account profile is unavailable. Contact an administrator.'}
      </div>
    );
  }

  if (profile && roles && !roles.includes(profile.role)) {
    const home = profile.role === 'owner' ? '/owner' : profile.role === 'admin' ? '/admin' : '/account';
    return (
      <section className="section">
        <div className="empty">
          <h3>This page is for a different account type</h3>
          <p>
            You are signed in as a {profile.role === 'admin' ? 'administrator' : profile.role}.
            {' '}This section is only available to {roles.join(' or ')} accounts, so nothing was changed.
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <Link className="btn primary" to={home}>Go to my dashboard</Link>
            <Link className="btn ghost" to="/">Back to discovery</Link>
          </div>
        </div>
      </section>
    );
  }

  return children;
}
