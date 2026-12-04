-- Compatibility setup for the isolated rehearsal. Always installs an inert wake.
begin;
alter table lt_isolated_worker.state add column if not exists last_intake_dispatch timestamptz;

create or replace function lt_isolated_worker.wake_after_intake() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  return new;
end;
$$;
revoke all on function lt_isolated_worker.wake_after_intake() from public, anon, authenticated;

drop trigger if exists lt_isolated_wake_after_intake on public.lt_withdrawals;
create trigger lt_isolated_wake_after_intake
after insert on public.lt_withdrawals
for each row execute function lt_isolated_worker.wake_after_intake();
alter table public.lt_withdrawals disable trigger lt_isolated_wake_after_intake;
commit;
