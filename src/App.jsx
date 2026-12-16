import { lazy, Suspense } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import ErrorBoundary from './components/ErrorBoundary';
import Auth, { ResetPassword } from './pages/Auth';
import Discover from './pages/Discover';
import Property from './pages/Property';
import Notifications from './pages/Notifications';
import Account from './pages/Account';
import OwnerApplication from './pages/OwnerApplication';
import DemoCheckout from './pages/DemoCheckout';

// Lazy-loaded heavy/secondary surfaces (audit F-09): the signed-out landing
// path only downloads Discover + Property; admin and owner workspaces load
// on demand. Server enforcement is unchanged (ProtectedRoute + RLS/RPCs).
const Workspace = lazy(() => import('./pages/Workspace'));
const OwnerReservations = lazy(() => import('./pages/Workspace').then(m => ({ default: m.OwnerReservations })));
const OwnerAnalytics = lazy(() => import('./pages/OwnerAnalytics'));
const OwnerApplications = lazy(() => import('./pages/OwnerApplications'));
const AdminLayout = lazy(() => import('./pages/AdminLayout'));
const AdminOverview = lazy(() => import('./pages/AdminOverview'));
const AdminListings = lazy(() => import('./pages/AdminListings'));
const AdminUsers = lazy(() => import('./pages/AdminUsers'));
const AdminReservations = lazy(() => import('./pages/AdminReservations'));
const AdminReports = lazy(() => import('./pages/AdminReports'));
const AdminSettings = lazy(() => import('./pages/AdminSettings'));
const AdminAuditLog = lazy(() => import('./pages/AdminAuditLog'));
const AdminActivityLog = lazy(() => import('./pages/AdminActivityLog'));

function RouteBoundary({ children }) {
  const location = useLocation();
  return (
    <ErrorBoundary resetKey={location.pathname}>
      <Suspense fallback={<div className="state" role="status">Loading…</div>}>
        {children}
      </Suspense>
    </ErrorBoundary>
  );
}

export default function App() {
  return (
    <RouteBoundary>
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
        {/* Simulated checkout (demo only — no payment processing, no DB writes) */}
        <Route path="/demo-checkout" element={<ProtectedRoute><DemoCheckout /></ProtectedRoute>} />
        <Route path="/owner-application" element={<ProtectedRoute roles={['renter']}><OwnerApplication /></ProtectedRoute>} />
        <Route path="/favorites" element={<ProtectedRoute roles={['renter']}><Navigate to="/account?tab=favorites" replace /></ProtectedRoute>} />
        <Route path="/my-reservations" element={<ProtectedRoute roles={['renter']}><Navigate to="/account?tab=reservations" replace /></ProtectedRoute>} />
        <Route path="/owner/reservations" element={<ProtectedRoute roles={['owner']}><OwnerReservations /></ProtectedRoute>} />
        <Route path="/owner/analytics" element={<ProtectedRoute roles={['owner']}><OwnerAnalytics /></ProtectedRoute>} />
        <Route path="/owner/*" element={<ProtectedRoute roles={['owner']}><Workspace role="owner" /></ProtectedRoute>} />
        <Route path="*" element={<section className="section"><h1>Page not found</h1><Link className="btn primary" to="/">Return home</Link></section>} />
      </Route>
    </Routes>
    </RouteBoundary>
  );
}
