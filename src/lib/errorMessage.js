// Friendly error mapping (audit F-13).
//
// Raw PostgREST/Postgres errors ("permission denied for table ...",
// "column boarding_houses.avatar_url does not exist", schema-cache text)
// must never reach the UI. friendlyError() maps known database/auth
// failures to plain-language messages, passes through app-authored RPC
// messages (our own RAISE EXCEPTION texts and session-guard messages are
// written for users), and falls back to a generic message otherwise.

const GENERIC = 'Something went wrong while talking to the server. Please try again.';

// Message fragments that only ever come from the database engine.
const DB_LEAK_SIGNATURES = [
  'permission denied',
  'does not exist',
  'violates',
  'duplicate key',
  'invalid input syntax',
  'syntax error',
  'schema cache',
  'could not find the table',
  'column',
  'relation',
  'function ',
  'JWT expired',
  'invalid claim',
];

const CODE_MESSAGES = {
  // Postgres SQLSTATEs
  42501: "You don't have permission to do that. Please sign in with the right account and try again.",
  42703: 'The server is missing something it needs to load this. Please try again later.',
  '42P01': 'The server is missing something it needs to load this. Please try again later.',
  23503: 'That record is connected to data that no longer exists. Please refresh and try again.',
  23505: 'That already exists. Please check your entry and try again.',
  23514: 'Some of the details you entered are not valid. Please review and try again.',
  '23502': 'A required field is missing. Please complete the form and try again.',
  // PostgREST status codes
  PGRST200: 'The server is missing something it needs to load this. Please try again later.',
  PGRST202: 'The server is missing something it needs to load this. Please try again later.',
  PGRST301: 'Your session has expired. Please sign in again.',
  401: 'Your session has expired. Please sign in again.',
  403: "You don't have permission to do that. Please sign in with the right account and try again.",
};

export function friendlyError(error, fallback = GENERIC) {
  if (!error) return fallback;
  if (typeof error === 'string') {
    return looksLikeDbLeak(error) ? fallback : error;
  }
  const code = error.code ?? error.status;
  if (code !== undefined && CODE_MESSAGES[code]) return CODE_MESSAGES[code];
  const message = String(error.message || '');
  if (!message) return fallback;
  if (/failed to fetch|networkerror|load failed/i.test(message)) {
    return 'Could not reach the server. Please check your connection and try again.';
  }
  if (looksLikeDbLeak(message)) return fallback;
  // App-authored messages (RPC RAISE texts, session guards) are user-safe.
  return message;
}

/**
 * Extract a user-safe message from a supabase-js Edge Function error.
 * FunctionsHttpError carries the raw Response in `.context`; our
 * functions return `{ error: "..." }` JSON bodies that friendlyError
 * alone never sees (it would show the generic "Edge Function returned
 * a non-2xx status code"). 404 means the function is not deployed.
 */
export async function edgeFunctionErrorMessage(error, fallback = GENERIC) {
  try {
    const ctx = error?.context;
    if (ctx && typeof ctx.clone === 'function') {
      const body = await ctx.clone().json().catch(() => null);
      const text = typeof body?.error === 'string' ? body.error : '';
      if (text) {
        return looksLikeDbLeak(text)
          ? 'Payment could not be completed because the payment service is not fully configured. Please try again later.'
          : text;
      }
    }
  } catch {
    // fall through to status-based mapping
  }
  const status = error?.status ?? error?.context?.status;
  if (status === 404) return 'Payment service is currently unavailable. Please try again later.';
  // supabase-js fetch-level failure (function missing/unreachable): the
  // raw message helps no one, map it to the same unavailable text.
  if (/failed to send a request to the edge function/i.test(String(error?.message || ''))) {
    return 'Payment service is currently unavailable. Please try again later.';
  }
  return friendlyError(error, fallback);
}

function looksLikeDbLeak(message) {
  const lower = message.toLowerCase();
  return DB_LEAK_SIGNATURES.some(sig => lower.includes(sig));
}
