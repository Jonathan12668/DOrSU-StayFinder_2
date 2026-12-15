-- Server-side daily aggregation for the Admin Overview charts (F-12).
-- Run in the Supabase SQL Editor AFTER account_status_enforcement (any
-- order works; the function only needs profiles + reservations).
--
-- Replaces the client's "fetch up to 10,000 created_at rows and bucket in
-- the browser" pattern with one indexed aggregation. SECURITY DEFINER so
-- the counts can span all users, but it re-checks is_admin() and raises
-- for anyone else — the client grant alone grants nothing.

create or replace function public.admin_daily_stats(p_days integer default 30)
returns table (
  day date,
  signups bigint,
  reservations bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_days integer := greatest(1, least(coalesce(p_days, 30), 366));
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  return query
  with days as (
    select (current_date - gs.n)::date as day
    from generate_series(0, v_days - 1) gs(n)
  ),
  signup_counts as (
    select p.created_at::date as day, count(*)::bigint as c
    from public.profiles p
    where p.created_at >= (current_date - (v_days - 1))
    group by p.created_at::date
  ),
  reservation_counts as (
    select r.created_at::date as day, count(*)::bigint as c
    from public.reservations r
    where r.created_at >= (current_date - (v_days - 1))
    group by r.created_at::date
  )
  select
    d.day,
    coalesce(s.c, 0) as signups,
    coalesce(r.c, 0) as reservations
  from days d
  left join signup_counts s on s.day = d.day
  left join reservation_counts r on r.day = d.day
  order by d.day;
end;
$$;

revoke all on function public.admin_daily_stats(integer) from public, anon;
grant execute on function public.admin_daily_stats(integer) to authenticated;

notify pgrst, 'reload schema';
