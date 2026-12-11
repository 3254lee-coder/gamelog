begin;

set local role service_role;
select public.lt_issue_google_signup(
  'google-admission-test-' || txid_current() || '@example.test',
  'Google 검증', '2026-12-11', '2026-12-11'
);
reset role;

set local role supabase_auth_admin;
do $$
declare
  email_address text := 'google-admission-test-' || txid_current() || '@example.test';
  event jsonb := jsonb_build_object('user', jsonb_build_object(
    'email', 'google-admission-direct-' || txid_current() || '@example.test',
    'app_metadata', jsonb_build_object('provider', 'google'),
    'user_metadata', '{}'::jsonb
  ));
  response jsonb;
begin
  response := lt_signup.before_user_created(event);
  if response #>> '{error,http_code}' <> '403' then
    raise exception 'Google signup without server admission was not rejected';
  end if;
  event := jsonb_set(event, '{user,email}', to_jsonb(email_address));
  response := lt_signup.before_user_created(event);
  if response <> '{}'::jsonb then
    raise exception 'Google signup with matching server admission was not accepted';
  end if;
  raise notice 'PASS: Google OAuth hook requires an email-bound server admission';
end
$$;
reset role;

-- Auth insertion must consume the admission and apply only the reviewed
-- nickname/policy record to a new Google user.
insert into auth.users (id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values (
  gen_random_uuid(), 'authenticated', 'authenticated',
  'google-admission-test-' || txid_current() || '@example.test', '',
  '{"provider":"google","providers":["google"]}'::jsonb,
  '{"name":"Provider profile"}'::jsonb
);
do $$
declare
  email_address text := 'google-admission-test-' || txid_current() || '@example.test';
  profile jsonb;
begin
  select raw_user_meta_data into profile from auth.users where email = email_address;
  if profile ->> 'nickname' is distinct from 'Google 검증'
      or profile ->> 'terms_version' is distinct from '2026-12-11'
      or profile ->> 'privacy_version' is distinct from '2026-12-11' then
    raise exception 'Google signup metadata was not applied from its admission';
  end if;
  if exists (select 1 from lt_signup.google_admissions
      where email_digest = sha256(convert_to(email_address, 'UTF8'))) then
    raise exception 'Google signup admission was not consumed';
  end if;
  raise notice 'PASS: Google admission supplies the initial nickname and consumes itself';
end
$$;

do $$
begin
  if has_function_privilege('anon', 'public.lt_issue_google_signup(text,text,text,text)', 'EXECUTE')
      or has_function_privilege('authenticated', 'public.lt_issue_google_signup(text,text,text,text)', 'EXECUTE')
      or not has_function_privilege('service_role', 'public.lt_issue_google_signup(text,text,text,text)', 'EXECUTE')
      or has_schema_privilege('authenticated', 'lt_signup', 'USAGE') then
    raise exception 'Google signup admission grants are too broad';
  end if;
  raise notice 'PASS: Google admission issue function stays server-only';
end
$$;

rollback;
