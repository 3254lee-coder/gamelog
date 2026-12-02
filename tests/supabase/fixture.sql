
-- Disposable local test project only. Auth and Storage are supplied by Supabase.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values
  ('tortoise-post-images','tortoise-post-images',false,5242880,array['image/jpeg','image/png','image/webp']),
  ('tortoise-growth-photos','tortoise-growth-photos',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=excluded.public,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
create table public.tortoise_posts(id uuid primary key default gen_random_uuid(),author_id uuid not null references auth.users,title text not null,content text not null,image_paths text[] not null default '{}');
create table public.tortoise_comments(id uuid primary key default gen_random_uuid(),post_id uuid not null references public.tortoise_posts on delete cascade,parent_id uuid references public.tortoise_comments on delete cascade,author_id uuid references auth.users,nickname text not null,content text not null);
create table public.reviews(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,game_id text not null,score numeric(3,1) not null,title text not null,body text not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),constraint reviews_user_id_game_id_key unique(user_id,game_id),constraint reviews_body_check check(char_length(trim(body)) between 10 and 5000));
create table public.tortoise_notifications(id uuid primary key default gen_random_uuid(),recipient_id uuid references auth.users on delete cascade,post_id uuid references public.tortoise_posts on delete cascade,post_title text,read_at timestamptz);
create table public.tortoise_pinned_posts(post_id uuid primary key references public.tortoise_posts on delete cascade);
create table public.tortoises(id uuid primary key default gen_random_uuid(),user_id uuid references auth.users on delete cascade,name text);
create table public.tortoise_growth_records(id uuid primary key default gen_random_uuid(),tortoise_id uuid references public.tortoises on delete cascade,user_id uuid references auth.users on delete cascade,memo text);
create table public.lt_test_hold(owner_id uuid references auth.users);
alter table public.lt_test_hold enable row level security;
revoke all on public.lt_test_hold from public, anon, authenticated;
grant all on public.lt_test_hold to service_role;
alter table public.tortoise_posts enable row level security;
alter table public.tortoise_comments enable row level security;
create policy posts_public_read on public.tortoise_posts for select to authenticated using(true);
create policy own_posts on public.tortoise_posts for insert to authenticated with check(author_id=auth.uid());
create policy comments_public_read on public.tortoise_comments for select to authenticated using(true);
create policy own_comments on public.tortoise_comments for insert to authenticated with check(author_id=auth.uid());
grant select,insert on public.tortoise_posts,public.tortoise_comments to authenticated;
grant all on all tables in schema public to service_role;
alter table public.reviews enable row level security;
create policy reviews_public_read on public.reviews for select to anon,authenticated using(true);
create policy reviews_own_insert on public.reviews for insert to authenticated with check(user_id=auth.uid());
create policy reviews_own_update on public.reviews for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy reviews_own_delete on public.reviews for delete to authenticated using(user_id=auth.uid());
grant select on public.reviews to anon,authenticated;
grant insert,update,delete on public.reviews to authenticated;

alter table public.tortoise_pinned_posts enable row level security;
create table public.lt_test_admins(user_id uuid primary key);
alter table public.lt_test_admins enable row level security;
revoke all on public.lt_test_admins from public,anon,authenticated;
grant all on public.lt_test_admins to service_role;
create function public.lt_test_is_admin() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.lt_test_admins a where a.user_id=(select auth.uid()))
$$;
revoke all on function public.lt_test_is_admin() from public,anon;
grant execute on function public.lt_test_is_admin() to authenticated;
create policy pinned_public_read on public.tortoise_pinned_posts for select to anon,authenticated using(true);
create policy pinned_admin_insert on public.tortoise_pinned_posts for insert to authenticated
  with check((select public.lt_test_is_admin()));
create policy pinned_admin_delete on public.tortoise_pinned_posts for delete to authenticated
  using((select public.lt_test_is_admin()));
grant select on public.tortoise_pinned_posts to anon,authenticated;
grant insert,delete on public.tortoise_pinned_posts to authenticated;
create policy fixture_upload on storage.objects for insert to authenticated with check (bucket_id in ('tortoise-growth-photos','tortoise-post-images') and (storage.foldername(name))[1]=auth.uid()::text);

-- Failure injection, local fixture only. Exercise Storage's real DELETE endpoint.
create table public.lt_test_storage_hold(owner_id uuid primary key);
alter table public.lt_test_storage_hold enable row level security;
revoke all on public.lt_test_storage_hold from public, anon, authenticated;
grant all on public.lt_test_storage_hold to service_role;
create function public.lt_test_fail_photo_delete() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select from public.lt_test_storage_hold where owner_id::text=old.owner_id) then
    raise exception 'fixture: storage unavailable';
  end if;
  return old;
end;
$$;
create trigger lt_test_fail_photo_delete before delete on storage.objects
for each row execute function public.lt_test_fail_photo_delete();

-- My-page and notification projections used by browser smoke tests.
alter table public.tortoise_posts add column category text default 'free', add column created_at timestamptz default now();
alter table public.tortoise_comments add column created_at timestamptz default now();
alter table public.tortoise_notifications
  add column comment_id uuid not null,
  add column kind text not null,
  add column created_at timestamptz not null default now();
alter table public.tortoise_notifications
  add constraint tortoise_notifications_comment_id_fkey
    foreign key(comment_id) references public.tortoise_comments on delete cascade,
  add constraint tortoise_notifications_recipient_id_comment_id_key
    unique(recipient_id,comment_id);
create table public.tortoise_post_likes(post_id uuid references public.tortoise_posts on delete cascade,user_id uuid references auth.users on delete cascade,created_at timestamptz default now(),primary key(post_id,user_id));
grant select on public.tortoise_post_likes to authenticated;


-- Production-shaped feature schema for web regression coverage. The catalog
-- metadata came from the read-only production preflight; no production data is copied.
alter table public.tortoise_posts
  add column updated_at timestamptz not null default now(),
  add column view_count bigint not null default 0,
  add constraint tortoise_posts_category_check check (category in ('free','tips','question')),
  add constraint tortoise_posts_title_check check (char_length(trim(title)) between 2 and 100),
  add constraint tortoise_posts_content_check check (char_length(trim(content)) between 1 and 20000);
alter table public.tortoise_comments
  add column updated_at timestamptz not null default now(),
  add constraint tortoise_comments_content_check check (char_length(trim(content)) between 1 and 2000),
  add constraint tortoise_comments_nickname_check check (char_length(trim(nickname)) between 2 and 20);
alter table public.tortoise_pinned_posts add column pinned_at timestamptz not null default now();
alter table public.tortoises
  add column species text,
  add column birth_date date,
  add column adoption_date date,
  add column photo_path text,
  add column created_at timestamptz not null default now();
alter table public.tortoise_growth_records
  add column measured_on date not null default current_date,
  add column weight_g numeric(10,2),
  add column shell_length_cm numeric(8,2),
  add column photo_path text,
  add column created_at timestamptz not null default now(),
  add constraint growth_measurement_present check (weight_g is not null or shell_length_cm is not null),
  add constraint growth_weight_positive check (weight_g is null or weight_g > 0),
  add constraint growth_shell_positive check (shell_length_cm is null or shell_length_cm > 0);
alter table public.tortoise_notifications
  add constraint tortoise_notifications_kind_check check (kind in ('comment','reply'));

drop policy posts_public_read on public.tortoise_posts;
create policy posts_public_read on public.tortoise_posts for select to anon,authenticated using(true);
drop policy comments_public_read on public.tortoise_comments;
create policy comments_public_read on public.tortoise_comments for select to anon,authenticated using(true);
create policy own_posts_update on public.tortoise_posts for update to authenticated using(author_id=auth.uid()) with check(author_id=auth.uid());
create policy own_posts_delete on public.tortoise_posts for delete to authenticated using(author_id=auth.uid());
create policy own_comments_update on public.tortoise_comments for update to authenticated using(author_id=auth.uid()) with check(author_id=auth.uid());
create policy own_comments_delete on public.tortoise_comments for delete to authenticated using(author_id=auth.uid());
grant select on public.tortoise_posts,public.tortoise_comments to anon;
grant update,delete on public.tortoise_posts,public.tortoise_comments to authenticated;

alter table public.tortoise_post_likes enable row level security;
create policy read_likes on public.tortoise_post_likes for select to anon,authenticated using(true);
create policy own_likes_insert on public.tortoise_post_likes for insert to authenticated with check(user_id=auth.uid());
create policy own_likes_delete on public.tortoise_post_likes for delete to authenticated using(user_id=auth.uid());
grant select,insert,delete on public.tortoise_post_likes to anon,authenticated;

alter table public.tortoise_notifications enable row level security;
create policy notifications_own_select on public.tortoise_notifications for select to authenticated using(recipient_id=auth.uid());
create policy own_notifications_update on public.tortoise_notifications for update to authenticated using(recipient_id=auth.uid()) with check(recipient_id=auth.uid());
grant select,update on public.tortoise_notifications to authenticated;

alter table public.tortoises enable row level security;
create policy tortoises_select_own on public.tortoises for select to authenticated using(user_id=auth.uid());
create policy own_tortoises_insert on public.tortoises for insert to authenticated with check(user_id=auth.uid());
create policy own_tortoises_update on public.tortoises for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy own_tortoises_delete on public.tortoises for delete to authenticated using(user_id=auth.uid());
grant select,insert,update,delete on public.tortoises to authenticated;

alter table public.tortoise_growth_records enable row level security;
create policy growth_select_own on public.tortoise_growth_records for select to authenticated using(user_id=auth.uid());
create policy own_growth_insert on public.tortoise_growth_records for insert to authenticated with check(user_id=aut×yÚÚ$z{-®éÜj×œÙ]
ØCB–ÖÈ‰TWÕT“ˆOH‹ËÌLËŒŒŒNMÌŒH‰TWÕT“ˆOH‹ËÛØØ[ÜİMÌŒHWCB–ÖÈ‰—ÕT“ˆOH
LËŒŒŒNMÌŒ‹ÜÜİÜ™\È‰—ÕT“ˆOH
ØØ[ÜİMÌŒ‹ÜÜİÜ™\ÈWCB™^ÜTÕĞQRS—ÒQH‰
›ÙHYH	Ü›ØÙ\ÜËœİİ]Üš]J™\]Z\™J››ÙN˜Ü\ÈŠKœ˜[™ÛUURQ

JIÊHƒB™^ÜÒUUĞSÕÓP”ÕÓ‘WÒÑVOH‰
›ÙHYH	Ü›ØÙ\ÜËœİİ]Üš]J™\]Z\™J››ÙN˜Ü\ÈŠKœ˜[™ÛP]\ÊÌŠKÔİš[™Ê˜˜\ÙMŠJIÊHƒB™^ÜÒUUĞSÕÓP”ÕÓ‘WÔUH‰ÛÜšÙ\‹İÚ]˜]Ø[]ÛXœİÛ™\ËšœÛÛ›ƒB™^ÜÒUUĞSÕÓP”ÕÓ‘WÒPQÔUH‰ÛÜšÙ\‹İÚ]˜]Ø[]ÛXœİÛ™\ËšXYšœÛÛˆƒB™^ÜÒUUĞSÕÓP”ÕÓ‘WÔĞÓÔOH˜X˜ÙY™ÚZšÛ[›Ü\œİƒB™^ÜÒUUĞSÔ‘TVWÑ’VT‘OH‰ÛÜšÙ\‹İÚ]˜]Ø[\™\^KYš^\™KšœÛÛˆƒBƒBœÜ[KY›˜[YOH‰—ÕT“ˆV]ˆÓ—ÑT”“Ô—ÔÕÔLHYˆ‰›Ûİİ\İËÜİ\X˜\ÙKÙš^\™KœÜ[ƒB˜\Wİ\İÛZYÜ˜][ÛœÊ
HÃBˆ›Üˆš[H[ˆ‰›Ûİ‹Üİ\X˜\ÙKÛZYÜ˜][ÛœËÊ‹œÜ[ÈÃBˆYˆÖÈ‰
˜\Ù[˜[YH‰š[HŠHˆOHŒWÛ[Ù\˜][Û‹œÜ[ˆWNÈ[ƒBˆØØ[Ş[]X×Ùš[OH‰ÛÜšÙ\‹ÌWÛ[Ù\˜][Û‹œŞ[]XË‰
›ÙHYH	Ü›ØÙ\ÜËœİİ]Üš]J™\]Z\™J››ÙN˜Ü\ÈŠKœ˜[™ÛUURQ

JIÊKœÜ[ƒBˆ›ÙH‰›Ûİİ\İËÜİ\X˜\ÙKÜØ[š]^™KXYZ[‹[ZYÜ˜][Û‹›ZœÈˆ‰š[Hˆ‰Ş[]X×Ùš[Hˆ‰TÕĞQRS—ÒQƒBˆÜ[KY›˜[YOH‰—ÕT“ˆV]ˆÓ—ÑT”“Ô—ÔÕÔLHYˆ‰Ş[]X×Ùš[HƒBˆ[ÙCBˆÜ[KY›˜[YOH‰—ÕT“ˆV]ˆÓ—ÑT”“Ô—ÔÕÔLHYˆ‰š[HƒBˆšCBˆÛ™CBŸCB˜\Wİ\İÛZYÜ˜][ÛœÃBœÜ[KY›˜[YOH‰—ÕT“ˆV]ˆÓ—ÑT”“Ô—ÔÕÔLHXÈ˜Ü™X]HØÚ[XH™XÛİ™\WÜ›Ø™NÈÜ™X]HX›H™XÛİ™\WÜ›Ø™KœŞ[]X×Ü™XÛÜ™ÊY]ZYš[X\HÙ^K^[ØYœÛÛ˜ˆ›İ[
HƒBˆÈİ\X˜\ÙHÓH›Ü›X[H™XÛÜ™È\YYZYÜ˜][Ûˆ™\œÚ[ÛœÈ[ˆ\ÈØ][ÙËƒBˆÈH\›™\ÜÈ\Y\ÈÔSš[\È\™XİKÛÈZ\œ›Üˆ]ÈY]Y]HÚ]Ş[]XÈ™\œÚ[ÛœËƒBœÜ[KY›˜[YOH‰—ÕT“ˆV]ˆÓ—ÑT”“Ô—ÔÕÔLHXÈ˜Ü™X]HØÚ[XHİ\X˜\ÙWÛZYÜ˜][ÛœÎÈÜ™X]HX›Hİ\X˜\ÙWÛZYÜ˜][ÛœËœØÚ[XWÛZYÜ˜][ÛœÊ™\œÚ[Ûˆ^š[X\HÙ^Kİ][Y[È^×K˜[YH^
HƒBœÜ[KY›˜[YOH‰—ÕT“ˆV]ˆÓ—ÑT”“Ô—ÔÕÔLHXÈš[œÙ\[Èİ\X˜\ÙWÛZYÜ˜][ÛœËœØÚ[XWÛZYÜ˜][ÛœÊ™\œÚ[ÛŠH˜[Y\È
	ÌIÊK
	Ì‰ÊK
	ÌÉÊK
	Ì	ÊK
	ÌIÊK
	Ì‰ÊK
	ÌÉÊK
	Ì	ÊK
	ÌIÊK
	ÌL	ÊK
	ÌLIÊK
	ÌL‰ÊK
	ÌLÉÊHƒBˆÈ^Xİ]HHÜ\˜]Ü‹Y˜XÚ[™È™Y›YÚÛ›HYØZ[œİ\È\ÜÜØX›HÛÜ˜XÚÈ]X˜\ÙKƒBœÜ[KY›˜[YOH‰—ÕT“ˆV\P]]ˆÓ—ÑT”“Ô—ÔÕÔLHBˆYˆ‰›ÛİÜİ\X˜\ÙKÛZYÜ˜][Û—Ü™Y›YÚœÜ[ˆˆ‰ÛÜšÙ\‹ÛZYÜ˜][Û—Ü™Y›YÚšœÛÛˆƒB››ÙHYH	ØÛÛœİœÏ\™\]Z\™J››ÙN™œÈŠNØÛÛœİ\ÜÙ\\™\]Z\™J››ÙN˜\ÜÙ\ÜİšXİŠNØÛÛœİR”ÓÓ‹œ\œÙJœËœ™XYš[TŞ[˜Ê›ØÙ\ÜË˜\™İ–ÌWK]ŠJNØ\ÜÙ\™\]X[
™›Ü›X]›ZÙK]\K[ZYÜ˜][Û‹\™Y›YÚ]ŒHŠNØ\ÜÙ\™\]X[
œİÜ˜YÙWÜ›İXİÙ[]WÙYš[š][Û—Ü™WÜ™XY˜[ÙJNØ\ÜÙ\›ÚÊX›\ËœÛÛYJOœØÚ[XOOOHœX›XÈ‰‰›˜[YOOOHœ™]šY]ÜÈ‰‰œ™\Ù[
JNØ\ÜÙ\›ÚÊX›\ËœÛÛYJOœØÚ[XOOOHœİÜ˜YÙH‰‰›˜[YOOOH›Øš™XİÈ‰‰œ™\Ù[
JNØ\ÜÙ\›ÚÊ›ZYÜ˜][Û—Üœ×ÛY]Y]KœÛÛYJO™‹›˜[YOOOH›Ù[WÜ[™[™×Ø]]İ\]HŠJNØ\ÜÙ\™Y\\]X[
˜\YYÛZYÜ˜][Û—İ™\œÚ[ÛœËÈŒH‹Œˆ‹ŒÈ‹Œ‹ŒH‹Œˆ‹ŒÈ‹Œ‹ŒH‹ŒL‹ŒLH‹ŒLˆ‹ŒLÈ—JNØ\ÜÙ\›ÚÊR”ÓÓ‹œİš[™ÚYJ
Kš[˜ÛY\ÊœŞ[]XËYØ[YHŠJNÉÈBˆ‰ÛÜšÙ\‹ÛZYÜ˜][Û—Ü™Y›YÚšœÛÛˆƒBœÜ[KY›˜[YOH‰—ÕT“ˆVXÈ››İYHÜœİ	Ü™[ØYØÚ[XIÈƒBœÛY\ƒBˆÈÛÛ\[HHØ[YHœ›İÜÙ\ˆÛÛ™šYİ\˜][Ûˆ\ÙYHH\XØ][Û‹Ú]\ÈİXÚÉÜÈX›XÈÙ^KƒBŠÙ‰›Ûİˆ	‰ˆ‘VÔP“P×ÔÕTPTÑWÕT“H‰TWÕT“ˆ‘VÔP“P×ÔÕTPTÑWĞS“Ó—ÒÑVOH‰S“Ó—ÒÑVHˆ‘VÔP“P×ÓQSP‘T—ÔĞQ‘UO]YH‘VÔP“P×ÕT•WĞQRS—ÕRQH‰TÕĞQRS—ÒQˆœHZ[	‰ˆœH^XÈØÈK[›Ñ[Z]
CB›ZÙ\ˆ\‰ÛÜšÙ\‹ÛÜËX˜XÚİ\ƒBŠÙ‰›Ûİˆ	‰ˆ^Ü‘VÔP“P×ÔÕTPTÑWÕT“H‰TWÕT“ˆ‘VÔP“P×ÕT•WĞQRS—ÕRQH‰TÕĞQRS—ÒQˆÕTPTÑWÔÑT•’PÑWÔ“ÓWÒÑVOH‰ÑT•’PÑWÔ“ÓWÒÑVHˆÒUUĞSÕÓP”ÕÓ‘WÔUH‰ÒUUĞSÕÓP”ÕÓ‘WÔUˆÒUUĞSÕÓP”ÕÓ‘WÒPQÔUH‰ÒUUĞSÕÓP”ÕÓ‘WÒPQÔUˆÒUUĞSÕÓP”ÕÓ‘WÒÑVOH‰ÒUUĞSÕÓP”ÕÓ‘WÒÑVHˆÒUUĞSÕÓP”ÕÓ‘WÔĞÓÔOH‰ÒUUĞSÕÓP”ÕÓ‘WÔĞÓÔHˆPÒÕTÔ“ÓÕH‰ÛÜšÙ\‹ÛÜËX˜XÚİ\ˆÒUUĞSÔ“ĞÑTÔÒS‘×ÑSP“Q]YH	‰ˆ^XÈ›ÙH›ÙWÛ[Ù[\ËÛ™^Ù\İØš[‹Û™^İ\RLËŒŒŒH\ÌŒN
Hˆ‰ÛÜšÙ\‹İÙX‹›ÙÈˆ‰ŒH	ƒBÙX—ÜYICB™›Üˆ][\[ˆÌK‹NÈÃBˆYˆİ\›YœÔÈ‹ËÌLËŒŒŒNŒÌŒNÛÙÚ[ˆ[ÈÙ]‹Û[È[ˆœ™XZÎÈšCBˆÛY\CB™Û™CBTWÕT“H‰TWÕT“ˆÑT•’PÑWÔ“ÓWÒÑVOH‰ÑT•’PÑWÔ“ÓWÒÑVHˆ›ÙH‰›Ûİİ\İËÜİ\X˜\ÙKÜİÜ˜YÙK\›İXİ[Û‹›ZœÈˆ™\\™CBœÜ[KY›˜[YOH‰—ÕT“ˆV]ˆÓ—ÑT”“Ô—ÔÕÔLHXÈ‘È	›Ø™W	‘QÒSˆ‘QÒSˆSUH”“ÓHİÜ˜YÙK›Øš™XİÈÒT‘HXÚÙ]ÚYIÜİÜ˜YÙK\›İXİ\›Ø™IÈS‘˜[YOIÜİÜ˜YÙK\›İXİ\›Ø™KÙ\™XİY[]K	ÎÈRTÑHVÑTSÓˆ	Ù\™XİÔS[][Ûˆ[™^XİYHİXØÙYYY	ÎÈVÑTSÓˆÒSˆÔSÕUH	ÍLIÈSˆRTÑH“ÕPÑH	ÔTÔÎˆİÜ˜YÙKœ›İXİÙ[]H[šYY\™XİÔS[][Û‰ÎÈS‘ÈS‘	›Ø™W	ÈƒBTWÕT“H‰TWÕT“ˆÑT•’PÑWÔ“ÓWÒÑVOH‰ÑT•’PÑWÔ“ÓWÒÑVHˆ›ÙH‰›Ûİİ\İËÜİ\X˜\ÙKÜİÜ˜YÙK\›İXİ[Û‹›ZœÈˆÛX[\BšYˆH›ÙH‰›Ûİİ\İËÜİ\X˜\ÙKÛ]™K›ZœÈÈ[ƒBˆØ]‰ÛÜšÙ\‹İÙX‹›ÙÈƒBˆ^]CB™šCB››ÙH‰›Ûİİ\İËÜİ\X˜\ÙKØXØÛİ[Xœ›İÜÙ\‹›ZœÈƒB››ÙHK]\İ‰›Ûİİ\İËİÚ]˜]Ø[\[›™\‹\İ›ZœÈƒB››ÙHK]\İ‰›Ûİİ\İËİÚ]˜]Ø[]ÛXœİÛ™\Ë\İ›ZœÈƒB››ÙHK]\İ‰›Ûİİ\İËÛÜËX˜XÚİ\\™][[Û‹\İ›ZœÈƒBƒBˆÈœ™YK]Y\ˆ™XÛİ™\H™ZX\œØ[ˆÛ›HŞ[]XÈ]H[ˆ\[Y\˜[ØØ[›Ú™XİËƒB›ZÙ\ˆ\‰ÛÜšÙ\‹Ü™XÛİ™\KX˜XÚİ\ƒBœÜ[KY›˜[YOH‰—ÕT“ˆV]ˆÓ—ÑT”“Ô—ÔÕÔLHXÈBˆš[œÙ\[È™XÛİ™\WÜ›Ø™KœŞ[]X×Ü™XÛÜ™È˜[Y\È
	ÌLLLLLLLKLLLLKMLLKNLLKLLLLLLLLLLLLIË	Ş×›X™[—œŞ[]XÈ™\İÜ™H™ZX\œØ[ŸIÎšœÛÛ˜ŠHƒBœİ\X˜\ÙHˆ[\K\ØÚ[XH™XÛİ™\WÜ›Ø™HKYš[H‰ÛÜšÙ\‹Ü™XÛİ™\KX˜XÚİ\ÜØÚ[XKœÜ[ƒBœİ\X˜\ÙHˆ[\KY]K[Û›HK\ØÚ[XH™XÛİ™\WÜ›Ø™HKYš[H‰ÛÜšÙ\‹Ü™XÛİ™\KX˜XÚİ\Ù]KœÜ[ƒBTWÕT“H‰TWÕT“ˆS“Ó—ÒÑVOH‰S“Ó—ÒÑVHˆÑT•’PÑWÔ“ÓWÒÑVOH‰ÑT•’PÑWÔ“ÓWÒÑVHˆBˆPÒÕTÑTH‰ÛÜšÙ\‹Ü™XÛİ™\KX˜XÚİ\ˆ›ÙH‰›Ûİİ\İËÜİ\X˜\ÙKØ˜XÚİ\\™\İÜ™K›ZœÈˆ^ÜB›ZÙ\ˆ\‰ÛÜšÙ\‹ÛÜËX˜XÚİ\ƒBTWÕT“H‰TWÕT“ˆÑT•’PÑWÔ“ÓWÒÑVOH‰ÑT•’PÑWÔ“ÓWÒÑVHˆÒUUĞSÕÓP”ÕÓ‘WÔĞÓÔOH‰ÒUUĞSÕÓP”ÕÓ‘WÔĞÓÔHˆ›ÙH‰›Ûİİ\İËÜİ\X˜\ÙKÜ™\\™K]ÛXœİÛ™K\Û˜\Úİ›ZœÈˆ™\\™CBTWÕT“H‰TWÕT“ˆÕTPTÑWÕT“H‰TWÕT“ˆÑT•’PÑWÔ“ÓWÒÑVOH‰ÑT•’PÑWÔ“ÓWÒÑVHˆBˆÕTPTÑWÔÑT•’PÑWÔ“ÓWÒÑVOH‰ÑT•’PÑWÔ“ÓWÒÑVHˆÕTPTÑWÑ—ÕT“H‰—ÕT“ˆBˆPÒÕTÔ“ÓÕH‰ÛÜšÙ\‹ÛÜËX˜XÚİ\ˆĞPÒÕTÑĞÒÑT—ĞÓQS•]YHBˆ›ÙH‰›ÛİÜØÜš\ËÛÜËX˜XÚİ\›ZœÈˆKY^Xİ]HKX[İË[ÛÜ˜XÚË]\İK\›Ú™Xİ\™YˆX˜ÙY™ÚZšÛ[›Ü\œİB˜˜XÚİ\Ù\H‰
š[™‰ÛÜšÙ\‹ÛÜËX˜XÚİ\ˆ[Z[™\H[X^\H]\H[˜[YH	ÛX˜XÚİ\J‰È\š[\]Z]
HƒB–ÖÈ[ˆ‰˜XÚİ\Ù\ˆˆ	‰ˆYˆ‰˜XÚİ\Ù\‹ÛX[šY™\İšœÛÛˆˆ	‰ˆYˆ‰˜XÚİ\Ù\‹ÜX›XË™[\ˆ	‰ˆYˆ‰˜XÚİ\Ù\‹ÜX›XË›\İˆ	‰ˆYˆ‰˜XÚİ\Ù\‹ÛX[˜YÙYZÛÚÜË™[\ˆ	‰ˆYˆ‰˜XÚİ\Ù\‹ÛX[˜YÙYZÛÚÜË›\İˆ	‰ˆYˆ‰˜XÚİ\Ù\‹Ø]]]\Ù\œËšœÛÛˆˆ	‰ˆYˆ‰˜XÚİ\Ù\‹ÜİÜ˜YÙK[X[šY™\İšœÛÛˆˆWCBTWÕT“H‰TWÕT“ˆÑT•’PÑWÔ“ÓWÒÑVOH‰ÑT•’PÑWÔ“ÓWÒÑVHˆÒUUĞSÕÓP”ÕÓ‘WÔĞÓÔOH‰ÒUUĞSÕÓP”ÕÓ‘WÔĞÓÔHˆ›ÙH‰›Ûİİ\İËÜİ\X˜\ÙKÜ™\\™K]ÛXœİÛ™K\Û˜\Úİ›ZœÈˆ™XÛÜ™B™ØÚÙ\ˆ[ˆK\›HK]›Û[YH‰˜XÚİ\Ù\‹Ø˜XÚİ\ˆÜİÜ™\ÎŒMÈ×Ü™\İÜ™HK[\İØ˜XÚİ\ÜX›XË™[\‹Ù]‹Û[B™ØÚÙ\ˆ[ˆK\›HK]›Û[YH‰˜XÚİ\Ù\‹Ø˜XÚİ\ˆÜİÜ™\ÎŒMÈ×Ü™\İÜ™HK[\İØ˜XÚİ\ÛX[˜YÙYZÛÚÜË™[\‹Ù]‹Û[B››ÙHYH	ØÛÛœİœÏ\™\]Z\™J››ÙN™œÈŠKÜ\Ï\™\]Z\™J››ÙN˜Ü\ÈŠK\ÜÙ\\™\]Z\™J››ÙN˜\ÜÙ\ÜİšXİŠK\›ØÙ\ÜË˜\™İ–ÌWKOR”ÓÓ‹œ\œÙJœËœ™XYš[TŞ[˜Ê
È‹ÛX[šY™\İšœÛÛˆ‹]ŠJKÏR”ÓÓ‹œ\œÙJœËœ™XYš[TŞ[˜Ê
È‹ÜİÜ˜YÙK[X[šY™\İšœÛÛˆ‹]ŠJNØ\ÜÙ\™\]X[
K™›Ü›X]›ZÙK]\KX˜XÚİ\]ŒHŠNØ\ÜÙ\›ÚÊ]Kœ\œÙJKœİ\Y]
OQ]Kœ\œÙJK™š[š\ÚY]
JNØ\ÜÙ\›ÚÊKš[™[ÜK˜]]\Ù\œÏL
NØ\ÜÙ\›ÚÊK™š[\ËœÛÛYJO™‹œ]OOHœX›XË™[\‰‰™‹˜]\ÏŒ
JNØ\ÜÙ\›ÚÊK™š[\ËœÛÛYJO™‹œ]OOHœX›XË›\İ‰‰™‹˜]\ÏŒ
JNØ\ÜÙ\›ÚÊK™š[\ËœÛÛYJO™‹œ]OOH›X[˜YÙYZÛÚÜË™[\ŠJNØ\ÜÙ\›ÚÊK™š[\ËœÛÛYJO™‹œ]OOH›X[˜YÙYZÛÚÜË›\İŠJNØ\ÜÙ\›ÚÊK™š[\ËœÛÛYJO™‹œ]OOH˜]]]\Ù\œËšœÛÛˆŠJNØ\ÜÙ\›ÚÊK™š[\ËœÛÛYJO™‹œ]OOHœİÜ˜YÙK[X[šY™\İšœÛÛˆŠJNÙ›ÜŠÛÛœİÈÙˆË›Øš™XİÊ^ØÛÛœİYœËœ™XYš[TŞ[˜Ê
È‹ÜİÜ˜YÙKÈŠÛË˜XÚÙ]
È‹ÈŠÛËœ]
NØ\ÜÙ\™\]X[
‹›[™İË˜]\ÊNØ\ÜÙ\™\]X[
Ü\Ë˜Ü™X]R\Ú
œÚLMˆŠK\]JŠK™YÙ\İ
š^ŠKËœÚLMŠ_IÈ‰˜XÚİ\Ù\ˆƒB™XÚÈ”TÔÎˆÛÜ˜XÚÈ˜XÚİ\Ø\\™Y˜[œØXİ[Û˜[X›XÈØÚ[XKÙ]KÙÜ˜[Ë]]\Ù\œËX[˜YÙY]]ÔİÜ˜YÙHÛÚÜËÛXÚY\È[™İÜ˜YÙH]\ÈÚ]ÒKLMˆÚXÚÜÈƒBƒBšYˆÖÈ[ˆ‰ÙX—ÜYˆWNÈ[ˆÚ[‰ÙX—ÜYˆ‹Ù]‹Û[YNÈÙX—ÜYHˆÈšCBŠÙ‰ÛÜšÙ\ˆˆ	‰ˆİ\X˜\ÙHİÜK[›ËX˜XÚİ\‹Ù]‹Û[
CBœ™\İÜ™WİÛÜšÙ\H‰
Zİ[\Y
HƒBŠBˆÙ‰™\İÜ™WİÛÜšÙ\ˆƒBˆİ\X˜\ÙH[š]‹Ù]‹Û[Bˆİ\X˜\ÙHİ\^İY[Ë[YÜ›ŞKÙÙ›\™K™XİÜ‹YÙK\[[YK™X[[YKXZ[]‹Ù]‹Û[BˆÙ]XCBˆÛİ\˜ÙH
İ\X˜\ÙHİ]\È[È[ŠCBˆÙ]
ØCBˆÖÈ‰TWÕT“ˆOH‹ËÌLËŒŒŒNMÌŒH‰TWÕT“ˆOH‹ËÛØØ[ÜİMÌŒHWCBˆÖÈ‰—ÕT“ˆOH
LËŒŒŒNMÌŒ‹ÜÜİÜ™\È‰—ÕT“ˆOH
ØØ[ÜİMÌŒ‹ÜÜİÜ™\ÈWCBˆÜ[KY›˜[YOH‰—ÕT“ˆV]ˆÓ—ÑT”“Ô—ÔÕÔLHYˆ‰›Ûİİ\İËÜİ\X˜\ÙKÙš^\™KœÜ[ƒBˆ\Wİ\İÛZYÜ˜][ÛœÃBˆÜ[KY›˜[YOH‰—ÕT“ˆVXÈ››İYHÜœİ	Ü™[ØYØÚ[XIÈƒBˆÛY\ƒBˆÜ[KY›˜[YOH‰—ÕT“ˆV]ˆÓ—ÑT”“Ô—ÔÕÔLHYˆ‰ÛÜšÙ\‹Ü™XÛİ™\KX˜XÚİ\ÜØÚ[XKœÜ[ƒBˆÜ[KY›˜[YOH‰—ÕT“ˆV]ˆÓ—ÑT”“Ô—ÔÕÔLHYˆ‰ÛÜšÙ\‹Ü™XÛİ™\KX˜XÚİ\Ù]KœÜ[ƒBˆTWÕT“H‰TWÕT“ˆS“Ó—ÒÑVOH‰S“Ó—ÒÑVHˆÑT•’PÑWÔ“ÓWÒÑVOH‰ÑT•’PÑWÔ“ÓWÒÑVHˆBˆPÒÕTÑTH‰ÛÜšÙ\‹Ü™XÛİ™\KX˜XÚİ\ˆ›ÙH‰›Ûİİ\İËÜİ\X˜\ÙKØ˜XÚİ\\™\İÜ™K›ZœÈˆ™\İÜ™CBˆ™\İÜ™YÛX™[H‰
Ü[KY›˜[YOH‰—ÕT“ˆV]]ˆÓ—ÑT”“Ô—ÔÕÔLHXÈBˆœÙ[Xİ^[ØYO‰ÛX™[	Èœ›ÛH™XÛİ™\WÜ›Ø™KœŞ[]X×Ü™XÛÜ™ÈÚ\™HYIÌLLLLLLLKLLLLKMLLKNLLKLLLLLLLLLLLLIÈŠHƒBˆÖÈ‰™\İÜ™YÛX™[ˆOHœŞ[]XÈ™\İÜ™H™ZX\œØ[ˆWCBˆXÚÈ”TÔÎˆ\ÛÛ]YÓHØÚ[XKÙ]H˜XÚİ\™\İÜ™Y[ÈHœ™\ÚØØ[İ\X˜\ÙH›Ú™XİƒBˆİ\X˜\ÙHİÜK[›ËX˜XÚİ\‹Ù]‹Û[BŠCBƒBˆÈ™\İÜ™HH^XİÜËX˜XÚİ\Û˜\Úİ[ÈH\™›[šË\ÜÜØX›Hİ\X˜\ÙH›Ú™XİƒB™[Ü™\İÜ™WİÛÜšÙ\H‰
Zİ[\Y
HƒBŠBˆÙ‰[Ü™\İÜ™WİÛÜšÙ\ˆƒBˆİ\X˜\ÙH[š]‹Ù]‹Û[Bˆİ\X˜\ÙHİ\^İY[Ë[YÜ›ŞKÙÙ›\™K™XİÜ‹YÙK\[[YK™X[[YKXZ[]‹Ù]‹Û[BˆÙ]XCBˆÛİ\˜ÙH
İ\X˜\ÙHİ]\È[È[ŠCBˆÙ]
ØCBˆÖÈ‰TWÕT“ˆOH‹ËÌLËŒŒŒNMÌŒH‰TWÕT“ˆOH‹ËÛØØ[ÜİMÌŒHWCBˆÖÈ‰—ÕT“ˆOH
LËŒŒŒNMÌŒ‹ÜÜİÜ™\È‰—ÕT“ˆOH
ØØ[ÜİMÌŒ‹ÜÜİÜ™\ÈWCBˆÜXH‰˜XÚİ\Ù\ˆˆ‰ÛÜšÙ\‹ØÛÜœ\\Û˜\ÚİƒBˆš[ˆ	ØÛÜœ\	Èˆ‰ÛÜšÙ\‹ØÛÜœ\\Û˜\ÚİØ]]]\Ù\œËšœÛÛˆƒBˆYˆÕTPTÑWÕT“H‰TWÕT“ˆÕTPTÑWĞS“Ó—ÒÑVOH‰S“Ó—ÒÑVHˆÕTPTÑWÔÑT•’PÑWÔ“ÓWÒÑVOH‰ÑT•’PÑWÔ“ÓWÒÑVHˆÕTPTÑWÑ—ÕT“H‰—ÕT“ˆBˆÒUUĞSÕÓP”ÕÓ‘WÒÑVOH‰ÒUUĞSÕÓP”ÕÓ‘WÒÑVHˆÔ‘TÕÔ‘WÑĞÒÑT—ĞÓQS•]YH›ÙH‰›ÛİÜØÜš\ËÛÜË\™\İÜ™K›ZœÈˆKY^Xİ]HKX[İË[ÛÜ˜XÚË]\İK\Û˜\Úİ‰ÛÜšÙ\‹ØÛÜœ\\Û˜\ÚİˆK]Ú]˜]Ø[[YÙ\ˆ‰ÒUUĞSÕÓP”ÕÓ‘WÔUˆK]Ú]˜]Ø[ZXY‰ÒUUĞSÕÓP”ÕÓ‘WÒPQÔUˆKX˜XÚİ\\›Ûİ‰ÛÜšÙ\‹ÛÜËX˜XÚİ\ˆˆ‰ÛÜšÙ\‹ØÛÜœ\\™\İÜ™K›ÙÈˆ‰ŒNÈ[ƒBˆXÚÈ˜ÛÜœ\˜XÚİ\Ø\ÈXØÙ\Yˆ‰ŒƒBˆ^]CBˆšCBˆÖÈ\È‰ÛÜšÙ\‹ØÛÜœ\\™\İÜ™K›ÙÈˆWCBˆ[İXÚYİ\Ù\œÏH‰
“ÑWÔUH‰›ÛİÛ›ÙWÛ[Ù[\ÈˆTWÕT“H‰TWÕT“ˆÑT•’PÑWÔ“ÓWÒÑVOH‰ÑT•’PÑWÔ“ÓWÒÑVHˆ›ÙHYH	ØÛÛœİØÜ™X]PÛY[O\™\]Z\™Jİ\X˜\ÙKÜİ\X˜\ÙKZœÈŠNÊ\Ş[˜Ê
OOØÛÛœİÏXÜ™X]PÛY[
›ØÙ\ÜË™[‹TWÕT“›ØÙ\ÜË™[‹”ÑT•’PÑWÔ“ÓWÒÑVJNØÛÛœİX]ØZ]Ë˜]]˜YZ[‹›\İ\Ù\œÊÜYÙNŒK\”YÙNŒ_JNÚYŠ‹™\œ›ÜŠ\›ØÙ\ÜË™^]
ŠNÜ›ØÙ\ÜËœİİ]Üš]Jİš[™Ê‹™]K\Ù\œË›[™İ
J_JJ
IÊHƒBˆÖÈ‰[İXÚYİ\Ù\œÈˆOHŒˆWCBˆXÚÈ”TÔÎˆ[XYÙY[Û˜\ÚİØ\È™Z™XİY™Y›Ü™HH\ÛÛ]Y\™Ù]Ú[™ÙYƒBˆÕTPTÑWÕT“H‰TWÕT“ˆÕTPTÑWĞS“Ó—ÒÑVOH‰S“Ó—ÒÑVHˆÕTPTÑWÔÑT•’PÑWÔ“ÓWÒÑVOH‰ÑT•’PÑWÔ“ÓWÒÑVHˆÕTPTÑWÑ—ÕT“H‰—ÕT“ˆBˆÒUUĞSÕÓP”ÕÓ‘WÒÑVOH‰ÒUUĞSÕÓP”ÕÓ‘WÒÑVHˆÔ‘TÕÔ‘WÑĞÒÑT—ĞÓQS•]YH›ÙH‰›ÛİÜØÜš\ËÛÜË\™\İÜ™K›ZœÈˆKY^Xİ]HKX[İË[ÛÜ˜XÚË]\İK\Û˜\Úİ‰˜XÚİ\Ù\ˆˆK]Ú]˜]Ø[[YÙ\ˆ‰ÒUUĞSÕÓP”ÕÓ‘WÔUˆK]Ú]˜]Ø[ZXY‰ÒUUĞSÕÓP”ÕÓ‘WÒPQÔUˆKX˜XÚİ\\›Ûİ‰ÛÜšÙ\‹ÛÜËX˜XÚİ\ƒBˆİ\X˜\ÙHİÜK[›ËX˜XÚİ\‹Ù]‹Û[BŠCB