import { Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

export default function ProtectedRoute({ children, roles, allowMissingProfile = false }) {
  const { user, profile, profileError, loading } = useAuth();

  if (loading) return <div className="state">Loading your workspace…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (!profile && !allowMissingProfile) {
    return (
      <div className="state">
        {profileError || 'Your account profile is unavailable. Contact an administrator.'}
      </div>
    );
  }
  if (profile && roles && !roles.includes(profile.role)) return <Navigate to="/" replace />;
  return children;
}
