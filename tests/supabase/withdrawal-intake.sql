-- Exercise database authorization with simulated trusted gateway claims.
begin;
set local role authenticated;
do $$
declare
  claim jsonb := jsonb_build_object(
    'sub', '00000000-0000-4000-8000-000000000001',
    'session_id', '00000000-0000-4000-8000-000000000002',
    'role', 'authenticated'
  );
  evidence jsonb;
begin
  foreach evidence in array array[
    '[]'::jsonb,
    '[{"method":"password","timestamp":"untrusted"}]'::jsonb,
    jsonb_build_array(jsonb_build_object('method','password','timestamp',extract(epoch from now())::bigint-301)),
    jsonb_build_array(jsonb_build_object('method','password','timestamp',extract(epoch from now())::bigint+31)),
    jsonb_build_array(jsonb_build_object('method','otp','timestamp',extract(epoch from now())::bigint))
  ] loop
    perform set_config('request.jwt.claims',(claim || jsonb_build_object('amr',evidence))::text,true);
    begin
      perform public.request_verified_withdrawal();
      raise exception 'unverified request accepted';
    exception when insufficient_privilege then
      null;
    end;
  end loop;
end
$$;
rollback;
