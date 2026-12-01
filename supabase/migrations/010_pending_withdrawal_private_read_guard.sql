begin;

-- A JWT remains valid until expiry. Hide private care data while withdrawal is pending.
create or replace function public.lt_self_has_pending_withdrawal()
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.lt_withdrawals w
    where w.owner_id = (select auth.uid())
  );
$$;
revoke all on function public.lt_self_has_pending_withdrawal() from public, anon, authenticated;
grant execute on function public.lt_self_has_pending_withdrawal() to authenticated;

drop policy if exists growth_select_own on public.tortoise_growth_records;
create policy growth_select_own on public.tortoise_growth_records
for select to authenticated
using (user_id = (select auth.uid()) and not public.lt_self_has_pending_withdrawal());

drop policy if exists tortoises_select_own on public.tortoises;
create policy tortoises_select_own on public.tortoises
for select to authenticated
using (user_id = (select auth.uid()) and not public.lt_self_has_pending_withdrawal());

drop policy if exists notifications_own_select on public.tortoise_notifications;
create policy notifications_own_select on public.tortoise_notifications
for select to authenticated
using (
  recipient_id = (select auth.uid())
  and not public.lt_self_has_pending_withdrawal()
  and exists (
    select from public.tortoise_comments c
    where c.id = tortoise_notifications.comment_id
      and (c.author_id is null or not public.lt_is_blocked_author(c.author_id))
  )
);

drop policy if exists growth_photos_select_own on storage.objects;
create policy growth_photos_select_own on storage.objects
for select to authenticated
using (
  bucket_id = 'tortoise-growth-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and not public.lt_self_has_pending_withdrawal()
);

commit;
