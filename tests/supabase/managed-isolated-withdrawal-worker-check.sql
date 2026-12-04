do $test$
declare
  member uuid := gen_random_uuid();
  session_id uuid := gen_random_uuid();
  token text;
  request_count bigint;
  initial_requests bigint;
begin
  if has_function_privilege('anon','public.lt_isolated_withdrawal_tick(text)','execute')
    or has_function_privilege('authenticated','public.lt_isolated_withdrawal_tick(text)','execute')
    or not has_function_privilege('service_role','public.lt_isolated_withdrawal_tick(text)','execute')
    or has_schema_privilege('authenticated','lt_isolated_worker','usage') then
    raise exception 'worker privilege boundary failed';
  end if;
  select state.token into strict token from lt_isolated_worker.state;
  if public.lt_isolated_withdrawal_tick(repeat('0',64))->>'status' <> 'unauthorized' then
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
  if request_count <> initial_requests + 1 or not exists (
    select 1 from public.lt_withdrawals where owner_id=member and reauthenticated_at is not null
  ) then
    raise exception 'verified intake failed to enqueue exactly one wake';
  end if;
  if not (public.lt_isolated_withdrawal_tick(token) @> '{"status":"witness-required","selected":1}') then
    raise exception 'worker failed closed rehearsal';
  end if;
  if not exists (select 1 from auth.users where id=member) then
    raise exception 'rehearsal changed Auth account';
  end if;
end;
$test$;
select 'PASS: worker privilege, verified intake wake, idempotence and Witness guard';
