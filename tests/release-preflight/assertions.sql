do $check$
begin
  if (select array_agg(version order by version) from supabase_migrations.schema_migrations)
     is distinct from array['001','002','003','004','005','006','007','008','009','010','011','012','013','014','015','016','017','018','019'] then
    raise exception 'unexpected tracked migration versions';
  end if;

  if has_function_privilege('anon','public.lt_issue_adult_signup(text)','EXECUTE')
     or has_function_privilege('authenticated','public.lt_issue_adult_signup(text)','EXECUTE')
     or not has_function_privilege('service_role','public.lt_issue_adult_signup(text)','EXECUTE')
     or has_schema_privilege('authenticated','lt_signup','USAGE')
     or has_function_privilege('authenticated','lt_signup.before_user_created(jsonb)','EXECUTE')
     or not has_function_privilege('supabase_auth_admin','lt_signup.before_user_created(jsonb)','EXECUTE') then
    raise exception 'unexpected signup admission grants';
  end if;

  if has_any_column_privilege('authenticated','public.lt_withdrawals','INSERT')
     or has_function_privilege('anon','public.request_verified_withdrawal()','EXECUTE')
     or not has_function_privilege('authenticated','public.request_verified_withdrawal()','EXECUTE')
     or has_column_privilege('authenticated','public.lt_withdrawals','reauthentication_session_id','SELECT') then
    raise exception 'unexpected withdrawal intake or authentication evidence grants';
  end if;

  if (select attnotnull from pg_attribute where attrelid='public.tortoise_posts'::regclass
      and attname='author_id')
     or not (select attnotnull from pg_attribute where attrelid='public.tortoise_posts'::regclass
      and attname='category')
     or not exists(select from pg_constraint where conrelid='public.reviews'::regclass
      and confrelid='auth.users'::regclass and confdeltype='c' and convalidated)
     or not exists(select from pg_constraint where conrelid='public.tortoise_comments'::regclass
      and confrelid='public.tortoise_comments'::regclass and confdeltype='c' and convalidated) then
    raise exception 'unexpected changes to application constraints or review/comment foreign keys';
  end if;

  if has_table_privilege('anon','public.tortoise_posts','INSERT,UPDATE,DELETE')
     or has_table_privilege('anon','public.tortoise_comments','INSERT,UPDATE,DELETE')
     or has_table_privilege('anon','public.tortoise_notifications','SELECT,INSERT,UPDATE,DELETE')
     or has_table_privilege('anon','public.tortoise_pinned_posts','INSERT,UPDATE,DELETE')
     or has_table_privilege('authenticated','public.tortoise_notifications','INSERT,UPDATE,DELETE')
     or has_table_privilege('authenticated','public.tortoise_pinned_posts','UPDATE')
     or not has_column_privilege('authenticated','public.tortoise_notifications','read_at','UPDATE')
     or has_column_privilege('authenticated','public.tortoise_notifications','post_title','UPDATE') then
    raise exception 'a baseline application grant was broadened or read_at update was lost';
  end if;

  if not exists(select from pg_policies where schemaname='public' and tablename='tortoise_posts'
      and policyname='posts_authenticated_unblocked_read')
     or not exists(select from pg_policies where schemaname='storage' and tablename='objects'
      and policyname='tortoise_images_linked_post_select' and qual like '%owner_id%')
     or exists(select from pg_policies where schemaname='storage' and tablename='objects'
      and policyname='tortoise_images_member_select')
     or not exists(select from pg_trigger where tgrelid='auth.users'::regclass
      and tgname='lt_finish_withdrawal' and tgenabled='O')
     or not exists(select from pg_trigger where tgrelid='storage.objects'::regclass
      and tgfoid='storage.protect_delete()'::regprocedure and tgenabled='O')
     or not exists(select from pg_trigger where tgrelid='storage.objects'::regclass
      and tgname='lt_deny_pending_photo_write' and tgenabled='O') then
    raise exception 'a required RLS policy or trigger is missing';
  end if;

  if has_function_privilege('anon','public.lt_prepare_withdrawal(uuid)','EXECUTE')
     or has_function_privilege('authenticated','public.lt_prepare_withdrawal(uuid)','EXECUTE')
     or not has_function_privilege('service_role','public.lt_prepare_withdrawal(uuid)','EXECUTE')
     or has_function_privilege('anon','public.get_tortoise_withdrawal_queue()','EXECUTE')
     or not has_function_privilege('authenticated','public.get_tortoise_withdrawal_queue()','EXECUTE')
     or exists(select from storage.buckets where id in ('tortoise-post-images','tortoise-growth-photos') and public)
     or (select count(*) from storage.buckets where id in ('tortoise-post-images','tortoise-growth-photos')) <> 2 then
    raise exception 'a function grant or final bucket setting is incorrect';
  end if;
end
$check$;
