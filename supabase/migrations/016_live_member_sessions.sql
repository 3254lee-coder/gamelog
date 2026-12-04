begin;

-- Gateway JWT validation can outlive session and user deletion. Check the
-- caller's current Auth session without making Auth tables available to clients.
create function public.lt_has_live_session() returns boolean
language sql stable security definer set search_path = '' as $session$
  select exists (
    select from auth.sessions s
    join auth.users u on u.id = s.user_id
    where s.user_id = (select auth.uid())
      and s.id = case when (select auth.jwt()->>'session_id') ~
          '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
        then (select auth.jwt()->>'session_id')::uuid end
  );
$session$;
revoke all on function public.lt_has_live_session() from public, anon, authenticated;
grant execute on function public.lt_has_live_session() to authenticated, service_role;

do $policies$
declare
  target text;
begin
  foreach target in array array[
    'tortoise_posts','tortoise_comments','tortoise_notifications',
    'tortoise_pinned_posts','tortoise_post_likes','tortoises',
    'tortoise_growth_records','reviews','lt_reports','lt_blocks','lt_withdrawals'
  ] loop
    if not exists (
      select from pg_class where oid = to_regclass(format('public.%I', target)) and relrowsecurity
    ) then
      raise exception 'missing RLS on %', target;
    end if;
    execute format(
      'create policy lt_live_member_session on public.%I as restrictive for all to authenticated
         using ((select public.lt_has_live_session())) with check ((select public.lt_has_live_session()))',
      target
    );
  end loop;
end;
$policies$;

create policy lt_protect_recovery_bucket on storage.objects
as restrictive for all to anon, authenticated
using (bucket_id <> 'lt-withdrawal-recovery')
with check (bucket_id <> 'lt-withdrawal-recovery');

create policy lt_live_photo_session on storage.objects
as restrictive for all to authenticated
using (bucket_id not in ('tortoise-growth-photos','tortoise-post-images')
  or (select public.lt_has_live_session()))
with check (bucket_id not in ('tortoise-growth-photos','tortoise-post-images')
  or (select public.lt_has_live_session()));

-- Keep the authoritative admin checks and response in the deployed function.
-- Its replacement and the existing withdrawal-queue RPC must also reject a
-- validly signed JWT whose administrative session has been removed.
do $contract$
begin
  if pg_get_function_result(to_regprocedure('public.get_tortoise_admin_dashboard()')) is distinct from 'jsonb' then
    raise exception 'unexpected administrator dashboard return contract';
  end if;
end;
$contract$;
alter function public.get_tortoise_admin_dashboard() rename to lt_admin_dashboard_implementation;
revoke all on function public.lt_admin_dashboard_implementation() from public, anon, authenticated;
create function public.get_tortoise_admin_dashboard() returns jsonb
language plpgsql security definer set search_path = '' as $dashboard$
begin
  if not public.lt_has_live_session() then
    raise exception using errcode = '42501', message = 'active administrator session required';
  end if;
  return public.lt_admin_dashboard_implementation();
end;
$dashboard$;
revoke all on function public.get_tortoise_admin_dashboard() from public, anon, authenticated;
grant execute on function public.get_tortoise_admin_dashboard() to authenticated;

commit;
