import { supabase } from './supabase';
import { getPageUserId, SESSION_MISMATCH_EVENT } from './sessionSync';

// Server-side session check before write actions.
//
// supabase.auth.getUser() validates the access token against the Supabase
// Auth server (unlike getSession(), which trusts local storage), so the id
// returned here is the account the server will act as. If it differs from
// the user id recorded when this page loaded, another tab switched the
// session: dispatch the mismatch event (AuthContext shows the switch modal)
// and throw so the caller does not perform the action at all.
//
// Note on CSRF: this API uses bearer JWTs (Authorization header), not
// cookies, so classic cookie CSRF does not apply — every request already
// requires the token and RLS scopes rows to auth.uid(). Validating the
// server user before writes closes the cross-tab confusion gap.
export async function assertPageSession() {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user) {
    throw new Error('Your session has expired. Please log in again.');
  }

  const pageUserId = getPageUserId();
  if (pageUserId && data.user.id !== pageUserId) {
    window.dispatchEvent(new CustomEvent(SESSION_MISMATCH_EVENT, {
      detail: { userId: data.user.id, label: data.user.email || '' },
    }));
    throw new Error('Your signed-in account changed in another tab. This action was not performed.');
  }

  return data.user;
}
