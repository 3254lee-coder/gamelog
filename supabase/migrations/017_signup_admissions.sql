begin;

create schema lt_signup;
revoke all on schema lt_signup from public, anon, authenticated;
grant usage on schema lt_signup to supabase_auth_admin;

-- Store only digests of addresses and one-time codes. The operator retains
-- consent correspondence in the existing restricted mailbox, outside Auth.
create table lt_signup.admissions (
  code_digest bytea primary key,
  email_digest bytea not null,
  age_band text not null check (age_band in ('under14', '14to18', 'adult')),
  expires_at timestamptz not null
);
create index on lt_signup.admissions (expires_at);
create index on lt_signup.admissions (email_digest, age_band);
alter table lt_signup.admissions enable row level security;
revoke all on lt_signup.admissions from public, anon, authenticated;
grant select, delete on lt_signup.admissions to supabase_auth_admin;
create policy consume_signup_admission on lt_signup.admissions
  for all to supabase_auth_admin using (true) with check (true);

create function lt_signup.issue(address text, band text, lifetime interval)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  normalized text := lower(btrim(address));
  email_hash bytea := sha256(convert_to(normalized, 'UTF8'));
  code text := gen_random_uuid()::text;
begin
  if normalized is null or length(normalized) > 254
      or normalized !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception using errcode = '22023', message = 'invalid signup address';
  end if;
  delete from lt_signup.admissions where expires_at <= now();
  perform pg_advisory_xact_lock(hashtextextended(normalized, 7127));
  if band = 'adult' then
    if (select count(*) from lt_signup.admissions
        where email_digest = email_hash and age_band = 'adult') >= 4 then
      raise exception using errcode = '22023', message = 'too many recent signup requests';
    end if;
  else
    -- Reissuing a minor approval invalidates the previous approval for the
    -- address, including an approval in a different minor age band.
    delete from lt_signup.admissions where email_digest = email_hash and age_band <> 'adult';
  end if;
  insert into lt_signup.admissions (code_digest, email_digest, age_band, expires_at)
    values (sha256(convert_to(code, 'UTF8')), email_hash, band, now() + lifetime);
  return code;
end;
$$;
revoke all on function lt_signup.issue(text,text,interval) from public, anon, authenticated;

create function public.lt_issue_adult_signup(email_address text)
returns text language sql security definer set search_path = '' as $$
  select lt_signup.issue(email_address, 'adult', interval '2 minutes');
$$;
revoke all on function public.lt_issue_adult_signup(text) from public, anon, authenticated;
grant execute on function public.lt_issue_adult_signup(text) to service_role;

create function public.lt_review_minor_signup(
  email_address text, band text, decision text,
  authority_verified boolean, contract_consented boolean, privacy_consented boolean
) returns text language plpgsql security definer set search_path = '' as $$
begin
  -- Reuse the existing administrator check, including live-session validation.
  perform public.get_tortoise_admin_dashboard();
  if decision = 'revoke' then
    perform pg_advisory_xact_lock(hashtextextended(lower(btrim(email_address)), 7127));
    delete from lt_signup.admissions
      where email_digest = sha256(convert_to(lower(btrim(email_address)), 'UTF8')) and age_band <> 'adult';
    return null;
  elsif decision = 'purge' then
    delete from lt_signup.admissions where expires_at <= now();
    return null;
  elsif decision is distinct from 'approve'
      or band is null or band not in ('under14', '14to18')
      or authority_verified is distinct from true
      or contract_consented is distinct from true
      or (band = 'under14' and privacy_consented is distinct from true) then
    raise exception using errcode = '22023', message = 'required signup approvals missing';
  end if;
  return lt_signup.issue(email_address, band, interval '7 days');
end;
$$;
revoke all on function public.lt_review_minor_signup(text,text,text,boolean,boolean,boolean) from public, anon, authenticated;
grant execute on function public.lt_review_minor_signup(text,text,text,boolean,boolean,boolean) to authenticated;

-- Enable this Postgres Before User Created hook in the target Auth project
-- before offering the reviewed signup form. This covers direct Auth calls.
create function lt_signup.before_user_created(event jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  address text := lower(btrim(event #>> '{user,email}'));
  band text := event #>> '{user,user_metadata,signup_age_band}';
  code text := event #>> '{user,user_metadata,signup_admission}';
begin
  if event #> '{user,user_metadata,terms_agreed}' = 'true'::jsonb
      and event #> '{user,user_metadata,privacy_read}' = 'true'::jsonb
      and event #>> '{user,app_metadata,provider}' = 'email'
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

-- Never retain or return the single-use admission plaintext in Auth metadata.
create function lt_signup.strip_admission()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.raw_user_meta_data := new.raw_user_meta_data - 'signup_admission' - 'signup_age_band';
  return new;
end;
$$;
revoke all on function lt_signup.strip_admission() from public, anon, authenticated;
create trigger lt_strip_signup_admission before insert on auth.users
  for each row execute function lt_signup.strip_admission();

commit;
