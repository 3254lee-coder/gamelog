begin;

create index if not exists lt_withdrawals_requested_at_idx
on public.lt_withdrawals (requested_at desc);

create or replace function public.get_tortoise_withdrawal_queue()
returns table (
  owner_id uuid,
  requested_at timestamptz,
  processing_state text,
  retryable boolean
)
language plpgsql
security definer
set search_path = ''
as $queue$
begin
  -- Reuse the production dashboard's authoritative administrator check.
  perform public.get_tortoise_admin_dashboard();

  return query
  select
    w.owner_id,
    w.requested_at,
    case
      when w.prepared_at is not null then 'privacy_prepared'::text
      when w.started_at is not null then 'processing_started'::text
      else 'requested'::text
    end,
    w.started_at is not null
  from public.lt_withdrawals w
  order by w.requested_at asc
  limit 100;
end;
$queue$;

revoke all on function public.get_tortoise_withdrawal_queue() from public, anon, authenticated;
grant execute on function public.get_tortoise_withdrawal_queue() to authenticated;

commit;
