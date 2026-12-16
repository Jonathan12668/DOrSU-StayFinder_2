import { describe, expect, it } from 'vitest';
import { edgeFunctionErrorMessage, friendlyError } from './errorMessage';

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

  it('edgeFunctionErrorMessage reads the JSON error body from the response context', async () => {
    const err = {
      message: 'Edge Function returned a non-2xx status code',
      status: 400,
      context: { status: 400, clone: () => ({ json: async () => ({ error: 'The payment deadline has passed' }) }) },
    };
    await expect(edgeFunctionErrorMessage(err)).resolves.toBe('The payment deadline has passed');
  });

  it('edgeFunctionErrorMessage maps undeployed functions (404) to an unavailable message', async () => {
    const err = { message: 'Edge Function returned a non-2xx status code', status: 404, context: { status: 404, clone: () => ({ json: async () => ({ code: 'NOT_FOUND' }) }) } };
    await expect(edgeFunctionErrorMessage(err)).resolves.toMatch(/unavailable/i);
  });

  it('edgeFunctionErrorMessage maps fetch-level failures to the unavailable message', async () => {
    await expect(edgeFunctionErrorMessage({ message: 'Failed to send a request to the Edge Function' }))
      .resolves.toMatch(/unavailable/i);
  });

  it('edgeFunctionErrorMessage never leaks database text from function bodies', async () => {
    const err = { status: 400, context: { status: 400, clone: () => ({ json: async () => ({ error: 'column gateway_checkout_url does not exist on payments' }) }) } };
    const msg = await edgeFunctionErrorMessage(err);
    expect(msg).not.toContain('gateway_checkout_url');
    expect(msg).toMatch(/not fully configured/i);
  });

  it('hides unrecognized database-looking messages behind the fallback', () => {
    expect(friendlyError({ message: 'relation "public.foo" does not exist' }, 'Load failed.')).toBe('Load failed.');
    expect(friendlyError(null, 'Load failed.')).toBe('Load failed.');
    expect(friendlyError({ message: 'Failed to fetch' })).toMatch(/connection/i);
  });
});
