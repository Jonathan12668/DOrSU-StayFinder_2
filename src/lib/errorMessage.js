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

function looksLikeDbLeak(message) {
  const lower = message.toLowerCase();
  return DB_LEAK_SIGNATURES.some(sig => lower.includes(sig));
}
