-- Managed synthetic fixture only, after managed_synthetic_base_fixture.
-- Keep this outside supabase/migrations. Production does not need this fixture policy.
set local lock_timeout = '3s';

do $$
begin
  if not exists (
    select 1
    from pg_policy
    where polrelid = 'storage.objects'::regclass
      and polname = 'fixture_owner_select'
      and polcmd = 'r'
      and polpermissive
      and pg_get_expr(polqual, polrelid) = '(owner_id = (( SELECT auth.uid() AS uid))::text)'
  ) then
    raise exception 'Unexpected fixture policy definition';
  end if;
end
$$;

alter policy fixture_owner_select on storage.objects
using (
  bucket_id not in ('tortoise-post-images', 'tortoise-growth-photos')
  and owner_id = (select auth.uid())::text
);
