begin;

-- Prune earlier anonymized rows only in threads affected by this withdrawal.
create or replace function public.lt_prepare_withdrawal(member uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  affected_posts uuid[];
begin
  perform pg_advisory_xact_lock(hashtextextended(member::text,0));
  update public.lt_withdrawals set started_at=coalesce(started_at,now())
    where owner_id=member and prepared_at is null;
  if not found then
    if exists(select from public.lt_withdrawals where owner_id=member and prepared_at is not null) then return; end if;
    raise exception 'no verified withdrawal request';
  end if;
  lock table public.tortoise_posts, public.tortoise_comments in share row exclusive mode;
  select coalesce(array_agg(id), '{}'::uuid[]) into affected_posts
  from (
    select p.id from public.tortoise_posts p where p.author_id = member
    union
    select c.post_id from public.tortoise_comments c where c.author_id = member
  ) affected;

  with recursive candidates as materialized (
    select c.id, c.parent_id,
      (c.author_id is not distinct from member or (
        c.author_id is null and c.nickname = '탈퇴한 회원'
        and c.content = '탈퇴한 회원의 댓글입니다.'
      )) as removable
    from public.tortoise_comments c where c.post_id = any(affected_posts)
  ), keep(id) as (
    select parent_id from candidates where parent_id is not null and not removable
    union
    select c.parent_id from public.tortoise_comments c join keep k on k.id = c.id
    where c.parent_id is not null
  )
  delete from public.tortoise_comments c using candidates a
    where a.id = c.id and a.removable
      and not exists (select from keep where id = c.id);
  update public.tortoise_comments set author_id=null,nickname='탈퇴한 회원',
    content='탈퇴한 회원의 댓글입니다.' where author_id=member;
  delete from public.tortoise_posts p
    where p.id = any(affected_posts)
    and (p.author_id = member or (
      p.author_id is null and p.title = '탈퇴한 회원의 글'
      and p.content = '작성자가 탈퇴하여 내용이 삭제되었습니다.'
      and p.image_paths = '{}'::text[]
    ))
    and not exists(select from public.tortoise_comments c where c.post_id=p.id);
  update public.tortoise_notifications n set post_title='탈퇴한 회원의 글'
    where exists(select from public.tortoise_posts p where p.id=n.post_id and p.author_id=member);
  delete from public.tortoise_pinned_posts pin using public.tortoise_posts p
    where pin.post_id=p.id and p.author_id=member;
  update public.tortoise_posts set author_id=null,title='탈퇴한 회원의 글',
    content='작성자가 탈퇴하여 내용이 삭제되었습니다.',image_paths='{}'
    where author_id=member;
  delete from public.tortoise_post_likes where user_id=member;
  delete from public.tortoise_growth_records where user_id=member;
  delete from public.tortoises where user_id=member;
  -- Remove only the withdrawing member's own reports and private block edges.
  -- Reports authored by other members remain governed by the existing Auth trigger.
  delete from public.lt_reports where reporter=member;
  delete from public.lt_blocks
    where owner_id=member or member_id=member;
  update public.lt_withdrawals set prepared_at=now() where owner_id=member;
end;
$$;

commit;
