import { supabase } from './supabase';

// Data access for the current user's own notifications. RLS guarantees
// recipient_id = auth.uid(); every query also filters by it explicitly.
// select('*') keeps the center working before the
// notifications_center_migration.sql adds category/deleted_at — category
// falls back to type mapping and deletes then fail with a clear hint.

const COLUMNS = 'id,title,body,notification_type,category,related_id,read_at,deleted_at,created_at';

function migrationHint(error) {
  return /category|deleted_at/i.test(error?.message || '')
    ? ' (Run supabase/notifications_center_migration.sql in the Supabase SQL Editor.)'
    : '';
}

export async function fetchMyNotifications(userId, limit = 20, offset = 0) {
  if (!supabase || !userId) return { rows: [], hasMore: false, error: null };
  const visible = row => !row.deleted_at;
  let { data, error } = await supabase
    .from('notifications')
    .select(COLUMNS)
    .eq('recipient_id', userId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);
  if (error && /category|deleted_at/i.test(error.message)) {
    ({ data, error } = await supabase
      .from('notifications')
      .select('id,title,body,notification_type,related_id,read_at,created_at')
      .eq('recipient_id', userId)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1));
  }
  if (error) return { rows: [], hasMore: false, error };
  const rows = (data || []).filter(visible);
  return { rows, hasMore: rows.length === limit, error: null };
}

export async function fetchUnreadCount(userId) {
  if (!supabase || !userId) return 0;
  let { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('recipient_id', userId)
    .is('read_at', null)
    .is('deleted_at', null);
  if (error && /deleted_at/i.test(error.message)) {
    ({ count } = await supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('recipient_id', userId)
      .is('read_at', null));
  }
  return count || 0;
}

export async function setRead(userId, ids, read) {
  if (!supabase || !ids.length) return { error: null };
  const { error } = await supabase
    .from('notifications')
    .update({ read_at: read ? new Date().toISOString() : null })
    .eq('recipient_id', userId)
    .in('id', ids);
  return { error: error ? new Error(`${error.message}${migrationHint(error)}`) : null };
}

export async function softDelete(userId, ids) {
  if (!supabase || !ids.length) return { error: null };
  const { error } = await supabase
    .from('notifications')
    .update({ deleted_at: new Date().toISOString() })
    .eq('recipient_id', userId)
    .in('id', ids);
  return { error: error ? new Error(`${error.message}${migrationHint(error)}`) : null };
}
