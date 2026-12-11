begin;

-- The signup UI now accepts only a self-attestation of age 14 or older.
-- Legacy approvals for under-14 applicants must not authorize Auth creation.
create or replace function lt_signup.before_user_created(event jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  address text := lower(btrim(event #>> '{user,email}'));
  band text := event #>> '{user,user_metadata,signup_age_band}';
  code text := event #>> '{user,user_metadata,signup_admission}';
begin
  if event #> '{user,user_metadata,terms_agreed}' = 'true'::jsonb
      and event #> '{user,user_metadata,privacy_read}' = 'true'::jsonb
      and event #>> '{user,app_metadata,provider}' = 'email'
      and band in ('14to18', 'adult')
      and address is not null and length(address) <= 254
      and code ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    delete from lt_signup.admissions
      where code_digest = sha256(convert_to(code, 'UTF8'))
        and email_digest = sha256(convert_to(address, 'UTF8'))
        and age_band = band and expires_at > now();
    if found then
      return '{}'::jsonb;
    end if;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403, 'message', 'Signup approval is missing, invalid or expired.'
  ));
end;
$$;
revoke all on function lt_signup.before_user_created(jsonb) from public, anon, authenticated;
grant execute on function lt_signup.before_user_created(jsonb) to supabase_auth_admin;

commit;
