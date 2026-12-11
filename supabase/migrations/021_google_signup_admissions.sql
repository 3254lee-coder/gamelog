begin;

-- Google OAuth cannot carry application signup metadata into Supabase Auth.
-- Keep a short-lived, email-bound admission created only after the app server
-- validates age self-attestation and policy acknowledgements.
create table lt_signup.google_admissions (
  email_digest bytea primary key,
  nickname text not null check (char_length(trim(nickname)) between 2 and 20),
  terms_version text not null,
  privacy_version text not null,
  request_count integer not null default 1 check (request_count between 1 and 4),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index on lt_signup.google_admissions (expires_at);
alter table lt_signup.google_admissions enable row level security;
revoke all on lt_signup.google_admissions from public, anon, authenticated;
grant select on lt_signup.google_admissions to supabase_auth_admin;
grant delete on lt_signup.google_admissions to supabase_auth_admin;
create policy inspect_google_signup_admission on lt_signup.google_admissions
  for select to supabase_auth_admin using (true);
create policy consume_google_signup_admission on lt_signup.google_admissions
  for delete to supabase_auth_admin using (true);

create function lt_signup.issue_google(address text, requested_nickname text,
  accepted_terms_version text, accepted_privacy_version text)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  normalized text := lower(btrim(address));
  email_hash bytea;
  prior_count integer;
begin
  if normalized is null or length(normalized) > 254
      or normalized !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
      or requested_nickname is null
      or char_length(trim(requested_nickname)) not between 2 and 20
      or accepted_terms_version is null or accepted_terms_version = ''
      or accepted_privacy_version is null or accepted_privacy_version = '' then
    raise exception using errcode = '22023', message = 'invalid Google signup admission';
  end if;
  email_hash := sha256(convert_to(normalized, 'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended(normalized, 912731));
  delete from lt_signup.google_admissions where expires_at <= now();
  select request_count into prior_count from lt_signup.google_admissions
    where email_digest = email_hash for update;
  if prior_count >= 4 then
    raise exception using errcode = '22023', message = 'too many recent Google signup requests';
  end if;
  insert into lt_signup.google_admissions
    (email_digest, nickname, terms_version, privacy_version, request_count, created_at, expires_at)
    values (email_hash, trim(requested_nickname), accepted_terms_version,
      accepted_privacy_version, coalesce(prior_count, 0) + 1, now(), now() + interval '3 minutes')
    on conflict (email_digest) do update set
      nickname = excluded.nickname,
      terms_version = excluded.terms_version,
      privacy_version = excluded.privacy_version,
      request_count = excluded.request_count,
      expires_at = excluded.expires_at;
end;
$$;
revoke all on function lt_signup.issue_google(text,text,text,text) from public, anon, authenticated;
grant execute on function lt_signup.issue_google(text,text,text,text) to service_role;

create function public.lt_issue_google_signup(email_address text, requested_nickname text,
  accepted_terms_version text, accepted_privacy_version text)
returns void language sql security definer set search_path = '' as $$
  select lt_signup.issue_google(email_address, requested_nickname,
    accepted_terms_version, accepted_privacy_version);
$$;
revoke all on function public.lt_issue_google_signup(text,text,text,text) from public, anon, authenticated;
grant execute on function public.lt_issue_google_signup(text,text,text,text) to service_role;

create or replace function lt_signup.before_user_created(event jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  address text := lower(btrim(event #>> '{user,email}'));
  provider text := event #>> '{user,app_metadata,provider}';
  band text := event #>> '{user,user_metadata,signup_age_band}';
  code text := event #>> '{user,user_metadata,signup_admission}';
  approved boolean := false;
begin
  if address is not null and length(address) <= 254 and provider = 'email'
      and event #> '{user,user_metadata,terms_agreed}' = 'true'::jsonb
      and event #> '{user,user_metadata,privacy_read}' = 'true'::jsonb
      and band in ('14to18', 'adult')
      and code ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    delete from lt_signup.admissions
      where code_digest = sha256(convert_to(code, 'UTF8'))
        and email_digest = sha256(convert_to(address, 'UTF8'))
        and age_band = band and expires_at > now();
    approved := found;
  elsif address is not null and length(address) <= 254 and provider = 'google' then
    select exists(select 1 from lt_signup.google_admissions
      where email_digest = sha256(convert_to(address, 'UTF8')) and expires_at > now())
      into approved;
  end if;
  if approved then return '{}'::jsonb; end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403, 'message', 'Signup approval is missing, invalid or expired.'
  ));
end;
$$;
revoke all on function lt_signup.before_user_created(jsonb) from public, anon, authenticated;
grant execute on function lt_signup.before_user_created(jsonb) to supabase_auth_admin;

-- Consume the admission at Auth insertion and create the profile only for a
-- new Google identity. Existing email users retain their existing profile and
-- content when Supabase links a verified Google identity to their user ID.
create function lt_signup.provision_google_signup_metadata()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  requested_nickname text;
  accepted_terms_version text;
  accepted_privacy_version text;
begin
  if new.raw_app_meta_data ->> 'provider' is distinct from 'google' or new.email is null then
    return new;
  end if;
  delete from lt_signup.google_admissions
    where email_digest = sha256(convert_to(lower(btrim(new.email)), 'UTF8'))
      and expires_at > now()
    returning nickname, terms_version, privacy_version
      into requested_nickname, accepted_terms_version, accepted_privacy_version;
  if not found then return new; end if;
  new.raw_user_meta_data := coalesce(new.raw_user_meta_data, '{}'::jsonb) || jsonb_build_object(
    'nickname', requested_nickname,
    'display_name', requested_nickname,
    'terms_agreed', true,
    'privacy_read', true,
    'terms_version', accepted_terms_version,
    'privacy_version', accepted_privacy_version,
    'policy_acknowledged_at', now()
  );
  return new;
end;
$$;
revoke all on function lt_signup.provision_google_signup_metadata() from public, anon, authenticated;
create trigger lt_provision_google_signup_metadata
  before insert on auth.users
  for each row execute function lt_signup.provision_google_signup_metadata();

commit;
