-- Overlay the deltas recorded in the approved production catalog on the
-- shared synthetic fixture. This models relevant constraints and grants.
begin;

-- The shared withdrawal fixture installs this failure probe. It is absent
-- from the pre-migration catalog that this rehearsal models.
drop trigger lt_test_fail_photo_delete on storage.objects;
alter table public.tortoise_posts
  alter column author_id set not null,
  alter column category set not null,
  alter column created_at set not null;
alter table public.tortoise_comments alter column created_at set not null;
alter table public.tortoise_growth_records
  alter column tortoise_id set not null,
  alter column user_id set not null;
alter table public.tortoise_notifications
  alter column post_id set not null,
  alter column post_title set not null,
  alter column recipient_id set not null;
alter table public.tortoise_post_likes alter column created_at set not null;
alter table public.tortoises
  alter column name set not null,
  alter column user_id set not null;

revoke insert, update, delete on public.tortoise_posts, public.tortoise_comments,
  public.tortoise_pinned_posts from anon;
revoke select, insert, update, delete on public.tortoise_notifications from anon;
revoke insert, update, delete on public.tortoise_notifications from authenticated;
grant update (read_at) on public.tortoise_notifications to authenticated;
revoke update on public.tortoise_pinned_posts from authenticated;

-- The observed starting point is public, with no LIKE TURTLE migration ledger.
update storage.buckets set public = true where id = 'tortoise-post-images';
commit;
