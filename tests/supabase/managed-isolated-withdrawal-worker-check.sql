do $test$
declare
  member uuid := gen_random_uuid();
  session_id uuid := gen_random_uuid();
  inactive_token constant text := repeat('a',64);
  request_count bigint;
  initial_requests bigint;
begin
  if has_function_privilege('anon','public.lt_isolated_withdrawal_tick(text)','execute')
    or has_function_privilege('authenticated','public.lt_isolated_withdrawal_tick(text)','execute')
    or not has_function_privilege('service_role','public.lt_isolated_withdrawal_tick(text)','execute')
    or has_schema_privilege('authenticated','lt_isolated_worker','usage') then
    raise exception 'worker privilege boundary failed';
  end if;
  if not exists (select 1 from lt_isolated_worker.state where singleton and token is null) then
    raise exception 'worker still has an active token';
  end if;
  if public.lt_isolated_withdrawal_tick(inactive_token)->>'status' is distinct from 'unauthorized' then
    raise exception 'invalid token accepted';
  end if;
  select count(*) into initial_requests from net.http_request_queue;
  insert into auth.users(id) values(member);
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub',member,'session_id',session_id,'role','authenticated',
    'amr',jsonb_build_array(jsonb_build_object('method','password','timestamp',extract(epoch from now())::bigint))
  )::text,true);
  set local role authenticated;
  perform public.request_verified_withdrawal();
  perform public.request_verified_withdrawal();
  reset role;
  select count(*) into request_count from net.http_request_queue;
  if request_count <> initial_requests or not exists (
    select 1 from public.lt_withdrawals where owner_id=member and reauthenticated_at is not null
  ) then
    raise exception 'verified intake did not persist safely without a wake';
  end if;
  if lt_isolated_worker.dispatch() is not null or not exists (
    select 1 from pg_trigger where tgrelid = 'public.lt_withdrawals'::regclass
    and tgname = 'lt_isolated_wake_after_intake' and tgenabled = 'D'
  ) or (select count(*) from public.lt_withdrawals where owner_id=member) <> 1 then
    raise exception 'isolated dispatch or intake idempotence guard failed';
  end if;
  if not exists (select 1 from auth.users where id=member) then
    raise exception 'rehearsal changed Auth account';
  end if;
end;
$test$;
select 'PASS: worker token revoked, dispatch disabled, verified intake remains idempotent';
