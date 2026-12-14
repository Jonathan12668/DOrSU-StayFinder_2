import { Link, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import Auth, { ResetPassword } from './pages/Auth';
import Discover from './pages/Discover';
import Property from './pages/Property';
import OwnerAnalytics from './pages/OwnerAnalytics';
import Notifications from './pages/Notifications';
import Workspace, { OwnerReservations } from './pages/Workspace';
import { Favorites, Reservations } from './pages/AccountPages';
import Account from './pages/Account';
import OwnerApplication from './pages/OwnerApplication';
import OwnerApplications from './pages/OwnerApplications';
// Admin Dashboard (server-enforced: ProtectedRoute + RLS is_admin() + definer RPCs)
import AdminLayout from './pages/AdminLayout';
import AdminOverview from './pages/AdminOverview';
import AdminListings from './pages/AdminListings';
import AdminUsers from './pages/AdminUsers';
import AdminReservations from './pages/AdminReservations';
import AdminReports from './pages/AdminReports';
import AdminSettings from './pages/AdminSettings';
import AdminAuditLog from './pages/AdminAuditLog';
import AdminActivityLog from './pages/AdminActivityLog';

export default function App() {
  return (
    <Routes>
      {/* Admin console: standalone shell (own sidebar/topbar), admin role only */}
      <Route path="/admin" element={<ProtectedRoute roles={['admin']}><AdminLayout /></ProtectedRoute>}>
        <Route index element={<AdminOverview />} />
        <Route path="owner-applications" element={<OwnerApplications />} />
        <Route path="listings" element={<AdminListings />} />
        <Route path="users" element={<AdminUsers />} />
        <Route path="reservations" element={<AdminReservations />} />
        <Route path="reports" element={<AdminReports />} />
        <Route path="settings" element={<AdminSettings />} />
        <Route path="audit-log" element={<AdminAuditLog />} />
        <Route path="activity-log" element={<AdminActivityLog />} />
      </Route>
      <Route element={<Layout />}>
        <Route path="/" element={<Discover />} />
        <Route path="/login" element={<Auth />} />
        <Route path="/register" element={<Auth register />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/property/:id" element={<Property />} />
        <Route path="/account" element={<ProtectedRoute allowMissingProfile><Account /></ProtectedRoute>} />
        <Route path="/notifications" element={<ProtectedRoute><Notifications /></ProtectedRoute>} />
        <Route path="/owner-application" element={<ProtectedRoute roles={['renter']}><OwnerApplication /></ProtectedRoute>} />
        <Route path="/favorites" element={<ProtectedRoute roles={['renter']}><Favorites /></ProtectedRoute>} />
        <Route path="/my-reservations" element={<ProtectedRoute roles={['renter']}><Reservations /></ProtectedRoute>} />
        <Route path="/owner/reservations" element={<ProtectedRoute roles={['owner']}><OwnerReservations /></ProtectedRoute>} />
        <Route path="/owner/analytics" element={<ProtectedRoute roles={['owner']}><OwnerAnalytics /></ProtectedRoute>} />
        <Route path="/owner/*" element={<ProtectedRoute roles={['owner']}><Workspace role="owner" /></ProtectedRoute>} />
        <Route path="*" element={<section className="section"><h1>Page not found</h1><Link className="btn primary" to="/">Return home</Link></section>} />
      </Route>
    </Routes>
  );
}
