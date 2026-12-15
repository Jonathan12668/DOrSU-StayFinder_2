import { describe, expect, it } from 'vitest';
import { friendlyError } from './errorMessage';

describe('friendlyError', () => {
  it('maps permission errors without leaking table names', () => {
    const msg = friendlyError({ code: '42501', message: 'permission denied for table house_amenities' });
    expect(msg).not.toContain('house_amenities');
    expect(msg).toMatch(/permission/i);
  });

  it('maps missing-column errors to a generic server message', () => {
    const msg = friendlyError({ code: '42703', message: 'column boarding_houses.avatar_url does not exist' });
    expect(msg).not.toContain('avatar_url');
  });

  it('maps unique violations and expired sessions', () => {
    expect(friendlyError({ code: '23505', message: 'duplicate key value violates unique constraint' })).toMatch(/already exists/i);
    expect(friendlyError({ code: 'PGRST301', message: 'JWT expired' })).toMatch(/session/i);
  });

  it('passes through app-authored RPC messages', () => {
    expect(friendlyError({ message: 'This account is not active.' })).toBe('This account is not active.');
    expect(friendlyError({ message: 'An application is already pending or has already been approved' }))
      .toBe('An application is already pending or has already been approved');
  });

  it('hides unrecognized database-looking messages behind the fallback', () => {
    expect(friendlyError({ message: 'relation "public.foo" does not exist' }, 'Load failed.')).toBe('Load failed.');
    expect(friendlyError(null, 'Load failed.')).toBe('Load failed.');
    expect(friendlyError({ message: 'Failed to fetch' })).toMatch(/connection/i);
  });
});
