import { describe, expect, it } from 'vitest';
import { buildSessionMessage, parseSessionMessage } from './sessionSync';

describe('cross-tab session messages', () => {
  it('builds and parses a login message', () => {
    const msg = buildSessionMessage('login', 'tab-1', { userId: 'u1', label: 'Ana' }, 123);
    expect(parseSessionMessage(JSON.stringify(msg))).toEqual({
      v: 1, type: 'login', tabId: 'tab-1', ts: 123, userId: 'u1', label: 'Ana',
    });
  });

  it('parses an already-decoded BroadcastChannel payload', () => {
    const msg = buildSessionMessage('logout', 'tab-2');
    expect(parseSessionMessage(msg)?.type).toBe('logout');
    expect(parseSessionMessage(msg)?.userId).toBeNull();
  });

  it('rejects malformed or foreign messages', () => {
    expect(parseSessionMessage('not json')).toBeNull();
    expect(parseSessionMessage(JSON.stringify({ v: 2, type: 'login', tabId: 'x' }))).toBeNull();
    expect(parseSessionMessage(JSON.stringify({ v: 1, type: 'explode', tabId: 'x' }))).toBeNull();
    expect(parseSessionMessage(JSON.stringify({ v: 1, type: 'login' }))).toBeNull();
    expect(parseSessionMessage(null)).toBeNull();
  });
});
