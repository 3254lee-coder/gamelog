begin;

-- Public posts remain visible to anonymous visitors, but their images are
-- served only after Storage RLS confirms that the exact object path is still
-- attached to a post readable by the current visitor.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'tortoise-post-images',
  'tortoise-post-images',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists tortoise_images_member_select on storage.objects;
drop policy if exists tortoise_images_linked_post_select on storage.objects;
create policy tortoise_images_linked_post_select
on storage.objects for select to anon, authenticated
using (
  bucket_id = 'tortoise-post-images'
  and exists (
    select 1
    from public.tortoise_posts p
    where p.image_paths @> array[storage.objects.name]::text[]
      and p.author_id::text = storage.objects.owner_id
  )
);

-- Trigger functions are invoked by their triggers, not by PostgREST RPC.
revoke all on function public.create_tortoise_notification() from public, anon, authenticated;
revoke all on function public.validate_tortoise_reply() from public, anon, authenticated;

commit;
