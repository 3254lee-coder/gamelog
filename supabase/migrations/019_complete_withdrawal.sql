begin;

-- A previously prepared request no longer carries the links needed to
-- distinguish its attachments and dependent replies.
lock table public.lt_withdrawals in share row exclusive mode;
do $$
begin
  if exists (
    select from (values ('parent_id','public.tortoise_comments'::regclass),
                        ('post_id','public.tortoise_posts'::regclass)) expected(col, target)
    where not exists (
      select from pg_constraint c
      join pg_attribute src on src.attrelid=c.conrelid and c.conkey=array[src.attnum]
      join pg_attribute dst on dst.attrelid=c.confrelid and c.confkey=array[dst.attnum]
      where c.conrelid='public.tortoise_comments'::regclass and c.confrelid=expected.target
        and src.attname=expected.col and dst.attname='id' and c.contype='f'
        and c.confdeltype='c' and c.convalidated
    )
  ) then raise exception 'unexpected comment foreign keys'; end if;
  if exists (select from public.lt_withdrawals where prepared_at is not null) then
    raise exception 'resolve withdrawals prepared under the earlier policy before cutover';
  end if;
end;
$$;

create or replace function public.lt_prepare_withdrawal(member uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(member::text,0));
  update public.lt_withdrawals set started_at=coalesce(started_at,now())
    where owner_id=member and prepared_at is null;
  if not found then
    if exists(select from public.lt_withdrawals where owner_id=member and prepared_at is not null) then return; end if;
    raise exception 'no verified withdrawal request';
  end if;
  lock table public.tortoise_posts, public.tortoise_comments in share row exclusive mode;

  -- After preparation the worker removes the member's inventory via Storage API.
  -- Stop before losing attachment links if that inventory contains an orphan.
  if exists (
    select from storage.objects o
    where o.owner_id=member::text and (
      (o.bucket_id='tortoise-post-images' and not exists (
        select from public.tortoise_posts p where p.author_id=member and o.name=any(p.image_paths)
      )) or (o.bucket_id='tortoise-growth-photos' and not exists (
        select from public.tortoise_growth_records g where g.user_id=member and g.photo_path=o.name
      ) and not exists (
        select from public.tortoises t where t.user_id=member and t.photo_path=o.name
      ))
    )
  ) then raise exception 'unlinked member photo needs review'; end if;

  if exists (select from public.tortoise_growth_records g join public.tortoises t on t.id=g.tortoise_id
    where t.user_id=member and g.user_id is distinct from member) then
    raise exception 'growth record ownership needs review';
  end if;

  -- A malformed cross-thread edge must never cascade into an independent post.
  if exists (
    with recursive doomed(id, post_id) as (
      select c.id,c.post_id from public.tortoise_comments c
      where c.author_id=member or exists (
        select from public.tortoise_posts p where p.id=c.post_id and p.author_id=member
      )
      union
      select c.id,c.post_id from public.tortoise_comments c join doomed d
        on c.parent_id=d.id and c.post_id=d.post_id
    )
    select from public.tortoise_comments c join doomed d on c.parent_id=d.id
    where c.post_id is distinct from d.post_id
  ) then raise exception 'cross-post reply needs review'; end if;

  -- Existing verified comment-parent and post FKs remove dependent replies,
  -- likes, pins and notifications. No new cascading relationship is introduced.
  delete from public.tortoise_comments where author_id=member;
  delete from public.tortoise_posts where author_id=member;
  delete from public.tortoise_post_likes where user_id=member;
  delete from public.tortoise_growth_records where user_id=member;
  delete from public.tortoises where user_id=member;
  delete from public.lt_reports where reporter=member;
  delete from public.lt_blocks where owner_id=member or member_id=member;
  update public.lt_withdrawals set prepared_at=now() where owner_id=member;
end;
$$;
revoke all on function public.lt_prepare_withdrawal(uuid) from public, anon, authenticated;
grant execute on function public.lt_prepare_withdrawal(uuid) to service_role;
commit;
