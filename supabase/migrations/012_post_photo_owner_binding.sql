begin;

-- A post must not make another member's unlinked upload public by inserting
-- its path into image_paths. Bind each shared path to the object's Auth owner.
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

commit;
