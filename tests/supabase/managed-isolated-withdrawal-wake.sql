-- Install only after managed-isolated-withdrawal-worker.sql.
begin;
alter table lt_isolated_worker.state add column last_intake_dispatch timestamptz;

create function lt_isolated_worker.wake_after_intake() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.reauthenticated_at is null or not pg_try_advisory_xact_lock(92413, 1501) then
    return new;
  end if;
  update lt_isolated_worker.state set last_intake_dispatch = clock_timestamp()
  where singleton and (last_intake_dispatch is null
    or last_intake_dispatch < clock_timestamp() - interval '1 minute');
  if found then
    perform lt_isolated_worker.dispatch();
  end if;
  return new;
exception when others then
  -- The verified request remains durable. Cron can discover it after a wake failure.
  raise warning 'isolated withdrawal worker wake failed';
  return new;
end;
$$;
revoke all on function lt_isolated_worker.wake_after_intake() from public, anon, authenticated;

create trigger lt_isolated_wake_after_intake
after insert on public.lt_withdrawals
for each row execute function lt_isolated_worker.wake_after_intake();
commit;
