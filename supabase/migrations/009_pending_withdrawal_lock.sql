begin;
drop policy if exists cancel_request on public.lt_withdrawals;
revoke delete on public.lt_withdrawals from authenticated;

create function public.lt_deny_pending_withdrawal_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare requester uuid := auth.uid();
begin
  if auth.role() = 'service_role' then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;
  if requester is not null then
    perform pg_advisory_xact_lock(hashtextextended(requester::text,0));
    if exists(select from public.lt_withdrawals where owner_id=requester) then
      raise exception 'account withdrawal is pending';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.lt_deny_pending_withdrawal_write() from public,anon,authenticated;
do $$
declare table_name text;
begin
  foreach table_name in array array['tortoise_posts','tortoise_comments','tortoise_notifications','tortoise_pinned_posts','tortoise_growth_records','tortoise_post_likes','reviews','lt_reports','lt_blocks'] loop
    execute format('create trigger lt_deny_pending_withdrawal_write before insert or update or delete on public.%I for each row execute function public.lt_deny_pending_withdrawal_write()',table_name);
  end loop;
end;
$$;

create function public.lt_deny_pending_photo_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare member_text text;
begin
  if auth.role()='service_role' then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;
  if tg_op<>'DELETE' and new.bucket_id in ('tortoise-growth-photos','tortoise-post-images') then
    member_text:=split_part(new.name,'/',1);
    if member_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       and exists(select from public.lt_withdrawals where owner_id=member_text::uuid) then
      raise exception 'account withdrawal is pending';
    end if;
  end if;
  if tg_op in ('UPDATE','DELETE') and old.bucket_id in ('tortoise-growth-photos','tortoise-post-images') then
    member_text:=split_part(old.name,'/',1);
    if member_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       and exists(select from public.lt_withdrawals where owner_id=member_text::uuid) then
      raise exception 'account withdrawal is pending';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.lt_deny_pending_photo_write() from public,anon,authenticated;
create trigger lt_deny_pending_photo_write before insert or update or delete on storage.objects
for each row execute function public.lt_deny_pending_photo_write();

create function public.lt_deny_pending_auth_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists(select from public.lt_withdrawals where owner_id=old.id) then
    raise exception 'account withdrawal is pending';
  end if;
  return new;
end;
$$;
revoke all on function public.lt_deny_pending_auth_update() from public,anon,authenticated;
create trigger lt_deny_pending_auth_update before update on auth.users
for each row execute function public.lt_deny_pending_auth_update();
commit;
