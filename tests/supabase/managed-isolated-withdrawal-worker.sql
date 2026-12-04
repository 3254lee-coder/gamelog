-- Managed isolated worker rehearsal only. This script is not a release migration.
begin;
create extension if not exists pg_net with schema extensions;
create schema lt_isolated_worker;
revoke all on schema lt_isolated_worker from public, anon, authenticated;
create table lt_isolated_worker.state (
  singleton boolean primary key check (singleton),
  token text not null,
  cursor_id uuid,
  ticks bigint not null default 0
);
insert into lt_isolated_worker.state(singleton, token)
values (true, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));

create function public.lt_isolated_withdrawal_tick(worker_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  saved_cursor uuid;
  page_end uuid;
  page_count integer;
  tick_number bigint;
begin
  if worker_token is null or not exists (
    select 1 from lt_isolated_worker.state where singleton and token = worker_token
  ) then
    return jsonb_build_object('status', 'unauthorized');
  end if;
  if not pg_try_advisory_xact_lock(92413, 1501) then
    return jsonb_build_object('status', 'busy');
  end if;
  select cursor_id into strict saved_cursor from lt_isolated_worker.state where singleton;
  select count(*), (array_agg(owner_id order by owner_id desc))[1]
  into page_count, page_end from (
    select owner_id from public.lt_withdrawals
    where reauthenticated_at is not null and (saved_cursor is null or owner_id > saved_cursor)
    order by owner_id limit 10
  ) page;
  update lt_isolated_worker.state
  set cursor_id = case when page_count = 10 then page_end end, ticks = ticks + 1
  where singleton returning ticks into strict tick_number;
  -- The rehearsal has no destructive path. A future writer must retain
  -- independently fenced ownership throughout external side effects.
  return jsonb_build_object('status', 'witness-required', 'selected', page_count,
    'resumed', saved_cursor is not null, 'hasNext', page_count = 10, 'tick', tick_number);
end;
$$;
revoke all on function public.lt_isolated_withdrawal_tick(text) from public, anon, authenticated;
grant execute on function public.lt_isolated_withdrawal_tick(text) to service_role;

create function lt_isolated_worker.dispatch() returns bigint
language sql set search_path = '' as $$
  select net.http_post(
    url := 'https://ibytkmyneravfwfzmdbs.supabase.co/functions/v1/withdrawal-worker-isolated',
    headers := jsonb_build_object('content-type','application/json','x-withdrawal-worker-token',token),
    body := '{}'::jsonb, timeout_milliseconds := 6000
  ) from lt_isolated_worker.state where singleton;
$$;
revoke all on function lt_isolated_worker.dispatch() from public, anon, authenticated;
commit;
