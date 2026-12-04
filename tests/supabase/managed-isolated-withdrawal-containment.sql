-- Managed isolated rehearsal only. Reproduces 20261204003626 and revokes
-- all previously issued tokens by leaving the worker unprovisioned.
begin;
alter table public.lt_withdrawals disable trigger lt_isolated_wake_after_intake;
create or replace function lt_isolated_worker.dispatch() returns bigint
language sql set search_path = '' as $$
  select null::bigint;
$$;
alter table lt_isolated_worker.state alter column token drop not null;
update lt_isolated_worker.state
set token = null, last_intake_dispatch = null
where singleton;
commit;
