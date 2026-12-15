// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

afterEach(() => cleanup());
import { MemoryRouter } from 'react-router-dom';

const queryResult = vi.hoisted(() => ({ current: { data: [], error: null } }));

function makeBuilder(result) {
  const builder = {
    select: () => builder,
    eq: () => builder,
    order: () => builder,
    or: () => builder,
    limit: () => builder,
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  };
  return builder;
}

vi.mock('../lib/supabase', () => ({
  supabase: { from: () => makeBuilder(queryResult.current) },
  isSupabaseConfigured: true,
}));

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ user: null, profile: null, loading: false }),
}));

vi.mock('../components/InteractivePropertyMap', () => ({
  default: () => <div data-testid="map-stub" />,
}));

import Discover from './Discover';

function renderDiscover() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Discover />
    </MemoryRouter>,
  );
}

describe('Discover data states', () => {
  it('shows a friendly message (not raw database text) when loading fails', async () => {
    queryResult.current = {
      data: null,
      error: { code: '42501', message: 'permission denied for table house_amenities' },
    };
    renderDiscover();
    expect(await screen.findByText(/unable to load listings/i)).toBeTruthy();
    expect(document.body.textContent).not.toContain('house_amenities');
    expect(document.body.textContent).toMatch(/permission/i);
  });

  it('shows the empty state when no houses match', async () => {
    queryResult.current = { data: [], error: null };
    renderDiscover();
    expect(await screen.findByText(/no listings found/i)).toBeTruthy();
  });
});
