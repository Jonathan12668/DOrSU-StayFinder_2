-- DOrSU StayFinder — QA-02 remediation: align public.notifications with the
-- frontend (src/lib/notificationsApi.js selects category + deleted_at).
-- Run in the Supabase SQL Editor. Idempotent: safe to re-run.
--
-- The live database is missing `category` (42703 on every load). The full
-- notifications_center_migration.sql already contains these same statements
-- in its sections 1-3; this file is the minimal, standalone subset needed to
-- fix the 400s without re-running the event-producer replacements
-- (sections 4-6 of the full migration). Existing rows and relationships are
-- preserved (add column if not exists, backfill only).
--
-- RLS is unchanged: the recipient-update policy below is the same one from
-- notifications_center_migration.sql / policies.sql (own rows only), and the
-- grants are the column-scoped ones from the original migration — no broader
-- access is granted to anyone.
--
-- After running, verify in the SQL Editor:
--   select column_name from information_schema.columns
--   where table_schema = 'public' and table_name = 'notifications'
--     and column_name in ('category', 'deleted_at');
-- (expect both rows), then reload the app — the 400s should be gone.

alter table public.notifications
    add column if not exists category text not null default 'system'
        check (category in ('reservation', 'listing', 'account', 'system')),
    add column if not exists deleted_at timestamptz;

update public.notifications
set category = case
    when notification_type like 'reservation_%' or notification_type like 'payment_%' then 'reservation'
    when notification_type like 'listing_%' or notification_type like 'house_%'
         or notification_type like 'saved_%' or notification_type like 'favorite_%' then 'listing'
    when notification_type like 'owner_application_%' or notification_type like 'account_%'
         or notification_type like 'password_%' or notification_type like 'profile_%'
         or notification_type like 'security_%' then 'account'
    else 'system'
end
where category = 'system';

create index if not exists notifications_recipient_created_idx
    on public.notifications (recipient_id, created_at desc)
    where deleted_at is null;

create index if not exists notifications_recipient_read_idx
    on public.notifications (recipient_id, read_at, created_at desc)
    where deleted_at is null;

create index if not exists notifications_recipient_category_idx
    on public.notifications (recipient_id, category, created_at desc)
    where deleted_at is null;

grant select on public.notifications to authenticated;
grant update (read_at, deleted_at) on public.notifications to authenticated;

drop policy if exists "notifications recipient update own" on public.notifications;
create policy "notifications recipient update own"
on public.notifications
for update
to authenticated
using (recipient_id = auth.uid())
with check (recipient_id = auth.uid());

-- Auto-map category for existing RPC inserts that omit it (same function
-- as notifications_center_migration.sql section 3).
create or replace function public.notifications_set_category()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    mapped text;
begin
    mapped := case
        when NEW.notification_type like 'reservation_%' or NEW.notification_type like 'payment_%' then 'reservation'
        when NEW.notification_type like 'listing_%' or NEW.notification_type like 'house_%'
             or NEW.notification_type like 'saved_%' or NEW.notification_type like 'favorite_%' then 'listing'
        when NEW.notification_type like 'owner_application_%' or NEW.notification_type like 'account_%'
             or NEW.notification_type like 'password_%' or NEW.notification_type like 'profile_%'
             or NEW.notification_type like 'security_%' then 'account'
        else null
    end;
    if mapped is not null and (NEW.category is null or NEW.category = 'system') then
        NEW.category := mapped;
    end if;
    return NEW;
end;
$$;

drop trigger if exists notifications_set_category_trg on public.notifications;
create trigger notifications_set_category_trg
before insert or update of notification_type on public.notifications
for each row execute function public.notifications_set_category();

notify pgrst, 'reload schema';
