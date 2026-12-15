// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

afterEach(() => cleanup());
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const authState = vi.hoisted(() => ({ current: {} }));

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => authState.current,
}));

import ProtectedRoute from './ProtectedRoute';

function renderGuarded() {
  return render(
    <MemoryRouter initialEntries={['/account']}>
      <Routes>
        <Route
          path="/account"
          element={(
            <ProtectedRoute roles={['renter']}>
              <div>secret-content</div>
            </ProtectedRoute>
          )}
        />
        <Route path="/login" element={<div>login-page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ProtectedRoute', () => {
  beforeEach(() => {
    authState.current = {};
  });

  it('shows a loading state while auth resolves', () => {
    authState.current = { user: null, profile: null, loading: true };
    renderGuarded();
    expect(screen.getByText(/loading your workspace/i)).toBeTruthy();
    expect(screen.queryByText('secret-content')).toBeNull();
  });

  it('redirects signed-out visitors to login', () => {
    authState.current = { user: null, profile: null, loading: false };
    renderGuarded();
    expect(screen.getByText('login-page')).toBeTruthy();
    expect(screen.queryByText('secret-content')).toBeNull();
  });

  it('blocks a signed-in user with the wrong role', () => {
    authState.current = {
      user: { id: 'u1' },
      profile: { id: 'u1', role: 'owner' },
      loading: false,
    };
    renderGuarded();
    expect(screen.getByText(/different account type/i)).toBeTruthy();
    expect(screen.queryByText('secret-content')).toBeNull();
  });

  it('renders children for an allowed role', () => {
    authState.current = {
      user: { id: 'u1' },
      profile: { id: 'u1', role: 'renter' },
      loading: false,
    };
    renderGuarded();
    expect(screen.getByText('secret-content')).toBeTruthy();
  });
});
