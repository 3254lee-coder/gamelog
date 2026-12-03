begin;

alter table public.lt_withdrawals
  add column reauthenticated_at timestamptz,
  add column reauthentication_session_id uuid,
  add constraint lt_withdrawal_reauth_pair check (
    (reauthenticated_at is null) = (reauthentication_session_id is null)
  );

drop policy verified_request on public.lt_withdrawals;
revoke insert on public.lt_withdrawals from public, anon, authenticated;
revoke insert(owner_id) on public.lt_withdrawals from authenticated;
grant select(owner_id, requested_at, reauthenticated_at) on public.lt_withdrawals to service_role;

create function public.request_verified_withdrawal() returns void
language plpgsql security definer set search_path = '' as $$
declare
  requester uuid := auth.uid();
  claims jsonb := auth.jwt();
  session_claim text := claims->>'session_id';
  confirmed_at timestamptz;
begin
  if requester is null or claims->>'role' is distinct from 'authenticated'
      or session_claim is null or session_claim !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      or jsonb_typeof(claims->'amr') is distinct from 'array' then
    raise exception using errcode = '42501', message = 'password reauthentication required';
  end if;

  select max(to_timestamp(
    case when event->>'timestamp' ~ '^[0-9]{1,10}$' then (event->>'timestamp')::double precision end
  ))
  into confirmed_at
  from jsonb_array_elements(claims->'amr') event
  where event->>'method' = 'password';

  if confirmed_at is null or confirmed_at < statement_timestamp() - interval '5 minutes'
      or confirmed_at > statement_timestamp() + interval '30 seconds' then
    raise exception using errcode = '42501', message = 'password reauthentication required';
  end if;

  insert into public.lt_withdrawals(owner_id, reauthenticated_at, reauthentication_session_id)
  values (requester, confirmed_at, session_claim::uuid)
  on conflict (owner_id) do nothing;

  if not exists (
    select 1 from public.lt_withdrawals
    where owner_id = requester and reauthentication_session_id = session_claim::uuid
      and reauthenticated_at = confirmed_at
  ) then
    raise exception using errcode = '42501', message = 'withdrawal request already pending';
  end if;
end;
$$;

revoke all on function public.request_verified_withdrawal() from public, anon, authenticated;
grant execute on function public.request_verified_withdrawal() to authenticated;

commit;
