import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { processVerifiedWithdrawal, processWitnessedWithdrawal } from "../../lib/withdrawal-runner.mjs";

const url = process.env.API_URL;
assert.ok(["http://127.0.0.1:54321","http://localhost:54321"].includes(url));
const options = {auth:{persistSession:false,autoRefreshToken:false}};
const admin = createClient(url,process.env.SERVICE_ROLE_KEY,options);
function ok(result) {
  if (result.error) {
    const error = new Error(`${result.error.code ?? "SUPABASE"}: ${result.error.message}`, {cause:result.error});
    throw error;
  }
  return result.data;
}
async function member(label) {
  const client = createClient(url,process.env.ANON_KEY,options);
  const email=label+"-"+randomUUID()+"@example.test",password=randomUUID()+"Aa!";
  const {user}=ok(await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{nickname:label}}));
  ok(await client.auth.signInWithPassword({email,password}));
  return {client,id:user.id,email,password};
}
const A=await member("fixture-a"), B=await member("fixture-b");
for(const bucket of ["tortoise-growth-photos","tortoise-post-images"]) {
  const current=await admin.storage.getBucket(bucket);
  if(current.error) ok(await admin.storage.createBucket(bucket,{public:false,fileSizeLimit:5242880,allowedMimeTypes:["image/jpeg","image/png","image/webp"]}));
  else if(bucket==="tortoise-growth-photos") {
    assert.equal(current.data.public,false,"growth photos must remain private");
    assert.equal(current.data.file_size_limit,5242880);
    assert.deepEqual(current.data.allowed_mime_types,["image/jpeg","image/png","image/webp"]);
  }
  else if(bucket==="tortoise-post-images") assert.equal(current.data.public,false);
}
function upload(m,bucket,name){return m.client.storage.from(bucket).upload(m.id+"/"+name,new Uint8Array([1,2,3]),{contentType:"image/png"})}
const gallery="tortoise-post-images",diary="tortoise-growth-photos";
const guest=createClient(url,process.env.ANON_KEY,options);
ok(await upload(A,gallery,"post.png"));ok(await upload(A,diary,"growth.png"));ok(await upload(B,gallery,"keep.png"));ok(await upload(A,gallery,"unlinked.png"));ok(await upload(B,gallery,"unlinked.png"));
assert.ok((await B.client.storage.from(diary).download(A.id+"/growth.png")).error,"another member cannot download a private growth photo by guessing its path");
assert.ok((await B.client.storage.from(diary).upload(A.id+"/forged.png",new Uint8Array([4,5,6]),{contentType:"image/png"})).error,"another member cannot upload into the owner's growth-photo folder");
const forgedGrowthDelete=await B.client.storage.from(diary).remove([A.id+"/growth.png"]);
assert.ok(forgedGrowthDelete.error || (await admin.storage.from(diary).download(A.id+"/growth.png")).data,
  "another member cannot delete the owner's growth photo even if Storage returns an empty success response");
const post=ok(await A.client.from("tortoise_posts").insert({author_id:A.id,title:"A original",content:"A private text",image_paths:[A.id+"/post.png"]}).select().single());
const bPost=ok(await B.client.from("tortoise_posts").insert({author_id:B.id,title:"B original",content:"B post remains",image_paths:[B.id+"/keep.png"]}).select().single());
const homeLatest=ok(await guest.rpc("browse_tortoise_posts",{
  p_category:"all",p_query:"",p_sort:"newest",p_page:1,p_page_size:5,p_recent_only:false,p_photos_only:false
}));
const homePopular=ok(await guest.rpc("browse_tortoise_posts",{
  p_category:"all",p_query:"",p_sort:"popular",p_page:1,p_page_size:5,p_recent_only:true,p_photos_only:false
}));
assert.ok(homeLatest.some(row=>row.id===bPost.id),"homepage latest feed must include a current post");
assert.ok(homePopular.length>0 && homePopular.every(row=>Date.now()-Date.parse(row.created_at)<7*24*60*60*1000),"homepage popular feed must be recent");
const signedPost=ok(await guest.storage.from(gallery).createSignedUrl(A.id+"/post.png",60));
assert.equal((await fetch(signedPost.signedUrl)).status,200,"anonymous visitors can read a linked public-post photo through a signed URL");
const publicPostUrl=guest.storage.from(gallery).getPublicUrl(A.id+"/post.png").data.publicUrl;
assert.notEqual((await fetch(publicPostUrl)).status,200,"private bucket rejects the legacy public URL");
assert.ok((await guest.storage.from(gallery).createSignedUrl(A.id+"/unlinked.png",60)).error,"unlinked uploads cannot receive an anonymous signed URL");
ok(await A.client.from("tortoise_posts").update({image_paths:[A.id+"/post.png",B.id+"/unlinked.png"]}).eq("id",post.id));
assert.ok((await guest.storage.from(gallery).createSignedUrl(B.id+"/unlinked.png",60)).error,"a post cannot expose another member's unlinked upload by forging its path");
const legacy=await member("fixture-legacy-owner-missing");
const legacyPhotoPath=legacy.id+"/legacy-owner-missing.png";
ok(await admin.storage.from(gallery).upload(legacyPhotoPath,new Uint8Array([7,8,9]),{contentType:"image/png"}));
assert.equal(ok(await admin.rpc("lt_test_set_storage_owner_id",{
  target_bucket:gallery,target_name:legacyPhotoPath,target_owner:null
})),1,"the loopback fixture must create one synthetic legacy object with missing owner metadata");
ok(await admin.from("lt_withdrawals").insert({owner_id:legacy.id}));
ok(await admin.rpc("lt_prepare_withdrawal",{member:legacy.id}));
const legacyInventory=await admin.rpc("lt_withdrawal_photos",{member:legacy.id});
assert.match(legacyInventory.error?.message??"",/photo ownership needs review/,
  "missing owner_id must stop withdrawal before the worker can delete the legacy photo");
assert.equal(ok(await admin.auth.admin.getUserById(legacy.id)).user.id,legacy.id,
  "an unresolved legacy photo must not delete its member account");
assert.ok((await admin.storage.from(gallery).download(legacyPhotoPath)).data,
  "an unresolved legacy photo must remain untouched");
ok(await admin.storage.from(gallery).remove([legacyPhotoPath]));
ok(await admin.auth.admin.deleteUser(legacy.id));
console.log("PASS: missing legacy Storage owner_id fails closed and preserves the account/photo until API cleanup");
ok(await admin.from("reviews").insert({user_id:A.id,game_id:"withdrawal-probe",score:8,title:"합성 GAMELOG 리뷰",body:"회원 탈퇴 연쇄 삭제 검증용 합성 리뷰"}));
const standaloneComment=ok(await admin.from("tortoise_comments").insert({author_id:A.id,post_id:bPost.id,nickname:"회원 A",content:"탈퇴 시 삭제되어야 하는 단독 댓글"}).select().single());
assert.equal(ok(await A.client.rpc("increment_tortoise_post_view",{target_post_id:bPost.id})),1);
const parent=ok(await A.client.from("tortoise_comments").insert({author_id:A.id,post_id:post.id,nickname:"회원 A",content:"parent"}).select().single());
const reply=ok(await B.client.from("tortoise_comments").insert({author_id:B.id,post_id:post.id,parent_id:parent.id,nickname:"회원 B",content:"B reply"}).select().single());
const automaticNotice=ok(await A.client.from("tortoise_notifications")
  .select("id,comment_id").eq("recipient_id",A.id).eq("comment_id",reply.id));
assert.ok(automaticNotice.length>0,"B's reply should notify A automatically");
const notice=automaticNotice[0];
// A separate, visible synthetic notice avoids the later block filter hiding B's reply notice.
const ownNotice=ok(await admin.from("tortoise_notifications").insert({
  recipient_id:A.id,post_id:post.id,comment_id:parent.id,kind:"comment",post_title:"fixture notice"
}).select().single());
ok(await A.client.from("tortoise_notifications").update({read_at:new Date().toISOString()})
  .eq("id",notice.id).eq("recipient_id",A.id));
assert.ok(ok(await A.client.from("tortoise_notifications").select("read_at").eq("id",notice.id).single()).read_at);
assert.ok((await B.client.from("tortoise_notifications").update({post_title:"침범"}).eq("id",notice.id)).error);
ok(await A.client.from("lt_blocks").insert({member_id:B.id}));
assert.deepEqual(ok(await A.client.from("tortoise_posts").select("id").eq("id",bPost.id)),[]);
const directlyBlockedComments=ok(await A.client.from("tortoise_comments").select("author_id").eq("post_id",post.id));
assert.ok(!directlyBlockedComments.some(row=>row.author_id===B.id));
const directBlockedNotice=await A.client.from("tortoise_notifications").select("id").eq("recipient_id",A.id).eq("comment_id",reply.id);
assert.ok(!directBlockedNotice.error,JSON.stringify(directBlockedNotice.error));
assert.deepEqual(directBlockedNotice.data,[]);
assert.ok((await A.client.storage.from(gallery).createSignedUrl(B.id+"/keep.png",60)).error,"a blocker cannot sign a blocked member's photo");
assert.deepEqual(ok(await A.client.rpc("get_tortoise_post_authors",{p_post_ids:[bPost.id]})),[]);
assert.deepEqual(ok(await guest.from("tortoise_posts").select("id").eq("id",bPost.id)),[{id:bPost.id}]);
assert.ok(ok(await guest.from("tortoise_comments").select("id").eq("post_id",post.id)).some(row=>row.id===reply.id));
assert.ok(ok(await guest.rpc("get_tortoise_post_authors",{p_post_ids:[bPost.id]})).some(row=>row.post_id===bPost.id));
const blockedNoticeFilter=await A.client.from("tortoise_notifications")
  .select("id,comment:tortoise_comments!tortoise_notifications_comment_id_fkey!inner(author_id)")
  .eq("recipient_id",A.id).not("comment.author_id","in",`(${B.id})`);
assert.ok(!blockedNoticeFilter.error,blockedNoticeFilter.error?.message);
assert.ok(!blockedNoticeFilter.data.some(row=>row.comment?.author_id===B.id));
const turtle=ok(await admin.from("tortoises").insert({user_id:A.id,name:"A turtle"}).select().single());
ok(await admin.from("tortoise_growth_records").insert({user_id:A.id,tortoise_id:turtle.id,measured_on:"2026-11-27",weight_g:250,memo:"A diary"}));
const report=(target)=>B.client.from("lt_reports").insert({kind:"post",target,reason:"fixture"});
ok(await report(post.id));assert.equal((await report(post.id)).error?.code,"23505");
const adminUid=process.env.TEST_ADMIN_ID;
assert.match(adminUid??"",/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i,"test admin UUID must be generated by the isolated harness");
const moderationAdmin=createClient(url,process.env.ANON_KEY,options);
const adminEmail="isolated-admin-"+randomUUID()+"@example.test";
const adminPassword=randomUUID()+"Aa!";
ok(await admin.from("lt_test_admins").insert({user_id:adminUid}));
ok(await admin.auth.admin.createUser({id:adminUid,email:adminEmail,password:adminPassword,email_confirm:true}));
ok(await moderationAdmin.auth.signInWithPassword({email:adminEmail,password:adminPassword}));
const ordinaryDashboard=await A.client.rpc("get_tortoise_admin_dashboard");
assert.equal(ordinaryDashboard.error?.code,"42501");
const dashboard=ok(await moderationAdmin.rpc("get_tortoise_admin_dashboard"));
for(const key of ["members","members_today","members_week","posts","comments","replies","likes","turtles","growth_records","notices","recent_members","recent_posts","recent_comments","pinned_posts","daily_activity"])
  assert.ok(Object.hasOwn(dashboard,key),`dashboard missing ${key}`);
assert.equal(dashboard.daily_activity.length,7);
assert.ok(dashboard.recent_members.every(row=>!Object.hasOwn(row,"email")&&!Object.hasOwn(row,"id")));
assert.equal((await A.client.rpc("get_tortoise_withdrawal_queue")).error?.code,"42501","ordinary members cannot read the withdrawal queue");
assert.deepEqual(ok(await A.client.from("lt_reports").select("id,status").eq("target",post.id)),[]);
const queuedReport=ok(await moderationAdmin.from("lt_reports").select("id,status").eq("target",post.id).single());
assert.equal(queuedReport.status,"pending");
assert.equal(ok(await moderationAdmin.from("lt_reports").update({status:"resolved"}).eq("id",queuedReport.id).select("status").single()).status,"resolved");

ok(await admin.from("lt_withdrawals").insert({owner_id:adminUid}));
const pendingAdminPin=await moderationAdmin.from("tortoise_pinned_posts").insert({post_id:bPost.id});
assertWithdrawalWriteBlocked(pendingAdminPin);
ok(await admin.from("lt_withdrawals").delete().eq("owner_id",adminUid));
console.log("PASS: pending administrator cannot mutate pinned notices");

const blockedAdminAccountDelete=await admin.auth.admin.deleteUser(adminUid);
assert.ok(blockedAdminAccountDelete.error);
assert.equal(ok(await admin.auth.admin.getUserById(adminUid)).user.id,adminUid);
console.log("PASS: isolated administrator can review and resolve reports; members cannot read the moderation queue");

assert.deepEqual(ok(await B.client.from("lt_reports").select("id,status")),[]);
assert.ok((await B.client.from("lt_reports").select("reporter")).error);
ok(await B.client.from("lt_blocks").insert({member_id:A.id}));
assert.deepEqual(ok(await A.client.from("lt_blocks").select("member_id")),[{member_id:B.id}]);
assert.deepEqual(ok(await B.client.from("lt_blocks").select("member_id")),[{member_id:A.id}]);
ok(await B.client.from("lt_blocks").delete().eq("member_id",A.id));
assert.deepEqual(ok(await B.client.from("lt_blocks").select("member_id")),[]);
const targets=ok(await A.client.from("tortoise_posts").insert(Array.from({length:10},()=>({author_id:A.id,title:"fixture",content:"fixture"}))).select("id"));
for(const row of targets.slice(0,9))ok(await report(row.id));
assert.equal((await report(targets[9].id)).error?.code,"PT429");
console.log("PASS: report quota, duplicate reports, reporter privacy, block isolation and unblock");

const editTarget=ok(await A.client.from("tortoise_posts").insert({
  author_id:A.id,title:"수정 전 제목",content:"수정 전 본문"
}).select("id").single());
ok(await A.client.from("tortoise_posts").update({
  title:"수정된 제목",content:"수정된 본문"
}).eq("id",editTarget.id).eq("author_id",A.id).select("id").single());
const deniedEdit=await B.client.from("tortoise_posts").update({title:"권한 없는 변경"})
  .eq("id",editTarget.id).select("id");
assert.deepEqual(ok(deniedEdit),[]);
ok(await A.client.from("tortoise_posts").delete().eq("id",editTarget.id).select("id").single());
assert.deepEqual(ok(await admin.from("tortoise_posts").select("id").eq("id",editTarget.id)),[]);
const searchResult=ok(await A.client.rpc("browse_tortoise_posts",{
  p_category:"all",p_query:"A original",p_sort:"newest",p_page:1,p_page_size:20,
  p_recent_only:false,p_photos_only:false
}));
assert.ok(searchResult.some(row=>row.id===post.id));
ok(await B.client.from("tortoise_post_likes").insert({post_id:post.id,user_id:B.id}));
assert.equal(ok(await B.client.from("tortoise_post_likes").select("post_id").eq("post_id",post.id)).length,1);
const popularity=ok(await A.client.rpc("browse_tortoise_posts",{
  p_category:"all",p_query:"A original",p_sort:"popular",p_page:1,p_page_size:20,
  p_recent_only:false,p_photos_only:false
}));
assert.equal(popularity[0]?.like_count,1);
ok(await admin.from("tortoise_posts").insert([
  {author_id:A.id,category:"free",title:"정렬 회귀 오래된 글",content:"오래된 테스트 글",created_at:"2020-01-01T00:00:00Z",view_count:3},
  {author_id:A.id,category:"question",title:"정렬 회귀 최신 글",content:"최신 테스트 글",created_at:"2026-11-27T00:00:00Z",view_count:70}
]));
const sortArgs={p_category:"all",p_query:"정렬 회귀",p_page:1,p_page_size:20,p_recent_only:false,p_photos_only:false};
assert.equal(ok(await A.client.rpc("browse_tortoise_posts",{...sortArgs,p_sort:"oldest"}))[0].title,"정렬 회귀 오래된 글");
assert.equal(ok(await A.client.rpc("browse_tortoise_posts",{...sortArgs,p_sort:"newest"}))[0].title,"정렬 회귀 최신 글");
assert.equal(ok(await A.client.rpc("browse_tortoise_posts",{...sortArgs,p_sort:"views"}))[0].title,"정렬 회귀 최신 글");
assert.deepEqual(ok(await A.client.rpc("browse_tortoise_posts",{...sortArgs,p_category:"question",p_sort:"newest"})).map(row=>row.title),["정렬 회귀 최신 글"]);
const pageOne=ok(await A.client.rpc("browse_tortoise_posts",{
  ...sortArgs,p_sort:"newest",p_page:1,p_page_size:1
}));
const pageTwo=ok(await A.client.rpc("browse_tortoise_posts",{
  ...sortArgs,p_sort:"newest",p_page:2,p_page_size:1
}));
assert.equal(pageOne.length,1);assert.equal(pageTwo.length,1);
assert.notEqual(pageOne[0].id,pageTwo[0].id);
assert.equal(pageOne[0].total_count,2);assert.equal(pageTwo[0].total_count,2);
const anonymous=guest;
const anonymousBrowse=ok(await anonymous.rpc("browse_tortoise_posts",{
  p_category:"all",p_query:"B original",p_sort:"newest",p_page:1,p_page_size:20,
  p_recent_only:false,p_photos_only:false
}));
assert.ok(anonymousBrowse.some(row=>row.id===bPost.id),"public browsing remains unchanged");
const hiddenPageTitle="blocked pagination fixture";
const visiblePagePost=ok(await A.client.from("tortoise_posts").insert({
  author_id:A.id,title:hiddenPageTitle+" visible",content:"visible row"
}).select("id").single());
ok(await B.client.from("tortoise_posts").insert({
  author_id:B.id,title:hiddenPageTitle+" hidden",content:"blocked row"
}));
const visiblePage=ok(await A.client.rpc("browse_tortoise_posts",{
  p_category:"all",p_query:hiddenPageTitle,p_sort:"newest",p_page:1,p_page_size:1,
  p_recent_only:false,p_photos_only:false
}));
const hiddenPage=ok(await A.client.rpc("browse_tortoise_posts",{
  p_category:"all",p_query:hiddenPageTitle,p_sort:"newest",p_page:2,p_page_size:1,
  p_recent_only:false,p_photos_only:false
}));
assert.equal(visiblePage.length,1);assert.equal(visiblePage[0].id,visiblePagePost.id);
assert.equal(visiblePage[0].total_count,1);assert.deepEqual(hiddenPage,[]);
assert.ok(ok(await A.client.rpc("browse_tortoise_posts",{
  p_category:"all",p_query:"A original",p_sort:"newest",p_page:1,p_page_size:20,
  p_recent_only:false,p_photos_only:true
})).some(row=>row.id===post.id));

ok(await B.client.from("tortoise_post_likes").delete().eq("post_id",post.id).eq("user_id",B.id));


const featureTurtle=ok(await A.client.from("tortoises").insert({
  user_id:A.id,name:"기능검증 거북이",species:"테스트 종"
}).select("id").single());
ok(await upload(A,diary,"feature-growth.png"));
const featureGrowth=ok(await A.client.from("tortoise_growth_records").insert({
  user_id:A.id,tortoise_id:featureTurtle.id,measured_on:"2026-11-27",weight_g:250,
  shell_length_cm:10.5,memo:"성장 기록 회귀",photo_path:A.id+"/feature-growth.png"
}).select("id").single());
ok(await A.client.from("tortoise_growth_records").update({memo:"성장 기록 수정 회귀"})
  .eq("id",featureGrowth.id).eq("user_id",A.id).select("id").single());
ok(await A.client.from("tortoise_growth_records").delete().eq("id",featureGrowth.id).eq("user_id",A.id).select("id").single());
ok(await A.client.from("tortoises").delete().eq("id",featureTurtle.id).eq("user_id",A.id).select("id").single());
ok(await A.client.storage.from(diary).remove([A.id+"/feature-growth.png"]));
console.log("PASS: post edit/delete ownership, like/unlike, browse search/popularity, notification read_at isolation and growth/photo CRUD");

const beforePendingPrivateRead={
  turtle:ok(await A.client.from("tortoises").select("id").eq("id",turtle.id)),
  growth:ok(await A.client.from("tortoise_growth_records").select("id").eq("user_id",A.id)),
  notices:ok(await A.client.from("tortoise_notifications").select("id").eq("recipient_id",A.id)),
  photo:ok(await A.client.storage.from(diary).download(A.id+"/growth.png")),
};
assert.ok(beforePendingPrivateRead.turtle.length&&beforePendingPrivateRead.growth.length&&beforePendingPrivateRead.notices.length&&beforePendingPrivateRead.photo);
const ownNoticeReadAt=new Date().toISOString();
ok(await A.client.from("tortoise_notifications").update({read_at:ownNoticeReadAt})
  .eq("id",ownNotice.id).eq("recipient_id",A.id));
assert.equal((await A.client.from("lt_withdrawals").insert({owner_id:A.id})).error?.code,"42501");
assert.equal((await A.client.rpc("request_verified_withdrawal",{member:B.id})).error?.code,"PGRST202");
const submit=()=>A.client.rpc("request_verified_withdrawal");
ok(await submit());
const firstAdmission=ok(await admin.from("lt_withdrawals").select("requested_at,reauthenticated_at,reauthentication_session_id").eq("owner_id",A.id).single());
assert.ok(firstAdmission.reauthenticated_at&&firstAdmission.reauthentication_session_id);
ok(await submit());
assert.deepEqual(ok(await admin.from("lt_withdrawals").select("requested_at,reauthenticated_at,reauthentication_session_id").eq("owner_id",A.id).single()),firstAdmission);
assert.equal((await A.client.from("lt_withdrawals").select("reauthentication_session_id")).error?.code,"42501");
const pendingQueue=ok(await moderationAdmin.rpc("get_tortoise_withdrawal_queue"));
assert.equal(pendingQueue.find(row=>row.owner_id===A.id)?.processing_state,"requested");
assert.equal(pendingQueue.find(row=>row.owner_id===A.id)?.retryable,false);
const pendingPost=await A.client.from("tortoise_posts").insert({author_id:A.id,title:"대기 중 쓰기",content:"차단되어야 합니다"});assertWithdrawalWriteBlocked(pendingPost);
const pendingPhoto=await upload(A,gallery,"pending.png");assert.ok(pendingPhoto.error);
const pendingProfile=await A.client.auth.updateUser({data:{nickname:"탈퇴 대기 중 변경"}});assert.ok(pendingProfile.error);
const reloginClient=createClient(url,process.env.ANON_KEY,options);
const blockedRelogin=await reloginClient.auth.signInWithPassword({email:A.email,password:A.password});assert.ok(blockedRelogin.error,"pending withdrawal must block a fresh login");
const attemptedCancel=await A.client.from("lt_withdrawals").delete().eq("owner_id",A.id).select("owner_id");assert.ok(attemptedCancel.error?.code==="42501" || attemptedCancel.data?.length===0,"member cancellation must be denied");
assert.equal(ok(await admin.from("lt_withdrawals").select("owner_id").eq("owner_id",A.id).single()).owner_id,A.id);
const prematurePhotos=await admin.rpc("lt_withdrawal_photos",{member:A.id});
assert.match(prematurePhotos.error?.message??"",/withdrawal privacy preparation required/);
assert.equal(ok(await admin.auth.admin.getUserById(A.id)).user.id,A.id);

const pendingRead=await A.client.from("tortoise_notifications").update({read_at:null})
  .eq("id",ownNotice.id).eq("recipient_id",A.id);
if(pendingRead.error)assertWithdrawalWriteBlocked(pendingRead);
assert.equal(Date.parse(ok(await admin.from("tortoise_notifications").select("read_at").eq("id",ownNotice.id).single()).read_at),Date.parse(ownNoticeReadAt),
  "pending member notification update must not reach the database");
assert.deepEqual(ok(await A.client.from("tortoises").select("id").eq("id",turtle.id)),[],"pending member must not directly read private tortoise data");
assert.deepEqual(ok(await A.client.from("tortoise_growth_records").select("id").eq("user_id",A.id)),[],"pending member must not directly read growth records");
assert.deepEqual(ok(await A.client.from("tortoise_notifications").select("id").eq("recipient_id",A.id)),[],"pending member must not directly read notifications");
assert.ok((await A.client.storage.from(diary).download(A.id+"/growth.png")).error,"pending member must not download private growth photos");
assert.ok(ok(await guest.from("tortoise_posts").select("id").eq("id",post.id)).length,"anonymous public community reads must remain available");
const pendingReviewInsert=await A.client.from("reviews").insert({
  user_id:A.id,game_id:"pending-review-probe",score:7,title:"대기 중 리뷰",body:"대기 중에는 새 리뷰를 작성할 수 없습니다."
});
assertWithdrawalWriteBlocked(pendingReviewInsert);
const pendingReviewUpdate=await A.client.from("reviews").update({title:"대기 중 수정"})
  .eq("user_id",A.id).eq("game_id","withdrawal-probe");
assertWithdrawalWriteBlocked(pendingReviewUpdate);
const pendingPhotoDelete=await A.client.storage.from(gallery).remove([A.id+"/post.png"]);
assert.ok(pendingPhotoDelete.error,"pending member photo deletion must be blocked");
assert.ok((await admin.storage.from(gallery).download(A.id+"/post.png")).data,"blocked delete must preserve the object");
console.log("PASS: pending withdrawal blocks notification, GAMELOG review and Storage delete writes");
console.log("PASS: photo inventory is denied before privacy preparation");

const C=await member("fixture-admin-delete");
ok(await upload(C,gallery,"untouched.png"));
const cPost=ok(await admin.from("tortoise_posts").insert({author_id:C.id,title:"C original",content:"C remains"}).select().single());
const directAdminDelete=await admin.auth.admin.deleteUser(C.id);
assert.ok(directAdminDelete.error);
assert.equal(ok(await admin.auth.admin.getUserById(C.id)).user.id,C.id);
assert.ok((await admin.storage.from(gallery).download(C.id+"/untouched.png")).data);
assert.equal(ok(await admin.from("tortoise_posts").select("content").eq("id",cPost.id).single()).content,"C remains");
console.log("PASS: direct administrator Auth deletion without a prepared request is blocked without data loss");

assert.ok(ok(await A.client.auth.getUser()).user.id===A.id);
await assert.rejects(processWitnessedWithdrawal(admin,A.id,3,async()=>{
  throw new Error("synthetic Witness unavailable");
}),/Witness unavailable/);
assert.equal(ok(await admin.from("tortoise_posts").select("author_id").eq("id",post.id).single()).author_id,A.id);
assert.equal(ok(await admin.from("lt_withdrawals").select("prepared_at").eq("owner_id",A.id).single()).prepared_at,null);
assert.ok((await admin.storage.from(gallery).download(A.id+"/post.png")).data);
assert.equal(ok(await admin.auth.admin.getUserById(A.id)).user.id,A.id);
console.log("PASS: Witness failure leaves queued request, original post, Storage and Auth intact");
ok(await admin.from("lt_test_hold").insert({owner_id:A.id}));
const [prepared,race]=await Promise.all([admin.rpc("lt_prepare_withdrawal",{member:A.id}),upload(A,gallery,"race.png")]);ok(prepared);
const late=await upload(A,gallery,"late.png");assert.ok(late.error);
console.log("Concurrent upload:",race.error?"blocked":"committed before preparation");
assert.ok(ok(await admin.from("lt_withdrawals").select("prepared_at").eq("owner_id",A.id).single()).prepared_at);
const preparedQueue=ok(await moderationAdmin.rpc("get_tortoise_withdrawal_queue"));
assert.equal(preparedQueue.find(row=>row.owner_id===A.id)?.processing_state,"privacy_prepared");
assert.equal(preparedQueue.find(row=>row.owner_id===A.id)?.retryable,true);
assert.deepEqual(ok(await admin.from("lt_blocks").select("owner_id,member_id").or(`owner_id.eq.${A.id},member_id.eq.${A.id}`)),[]);
assert.deepEqual(ok(await admin.from("lt_reports").select("id").eq("reporter",A.id)),[]);
const activeSession=ok(await A.client.auth.getUser()).user;
assert.equal(activeSession.id,A.id);
function assertWithdrawalWriteBlocked(result) {
  assert.equal(result.error?.code,"P0001",result.error?.message);
  assert.match(result.error?.message??"",/account withdrawal is (in progress|pending)/i);
}
assertWithdrawalWriteBlocked(await A.client.from("tortoise_posts").insert({
  author_id:A.id,title:"late post",content:"must be blocked"
}));
assertWithdrawalWriteBlocked(await A.client.rpc("increment_tortoise_post_view",{
  target_post_id:bPost.id
}));
assertWithdrawalWriteBlocked(await A.client.from("tortoise_comments").insert({
  author_id:A.id,post_id:bPost.id,nickname:"회원 A",content:"late comment"
}));
assertWithdrawalWriteBlocked(await A.client.from("tortoises").insert({
  user_id:A.id,name:"late turtle"
}));
assertWithdrawalWriteBlocked(await A.client.from("tortoise_growth_records").insert({
  user_id:A.id,tortoise_id:turtle.id,measured_on:"2026-11-27",weight_g:251
}));
assertWithdrawalWriteBlocked(await A.client.from("tortoise_post_likes").insert({
  post_id:bPost.id,user_id:A.id
}));
assertWithdrawalWriteBlocked(await A.client.from("lt_reports").insert({
  kind:"post",target:bPost.id,reason:"late report"
}));
assertWithdrawalWriteBlocked(await A.client.from("lt_blocks").insert({
  member_id:B.id
}));
console.log("PASS: authenticated session remains valid during retry, but all guarded content and safety writes are rejected");
const preparedPost=ok(await admin.from("tortoise_posts").select().eq("id",post.id).single());
assert.equal(preparedPost.author_id,null);assert.equal(preparedPost.title,"탈퇴한 회원의 글");assert.equal(preparedPost.content,"작성자가 탈퇴하여 내용이 삭제되었습니다.");assert.deepEqual(preparedPost.image_paths,[]);
assert.ok((await guest.storage.from(gallery).createSignedUrl(A.id+"/post.png",60)).error,"privacy preparation denies new photo URLs before Storage cleanup");
const preparedComments=ok(await admin.from("tortoise_comments").select().eq("post_id",post.id));
assert.deepEqual(ok(await admin.from("tortoise_comments").select("id").eq("id",standaloneComment.id)),[]);
const preparedStub=preparedComments.find(c=>c.id===parent.id);assert.equal(preparedStub.author_id,null);assert.equal(preparedStub.nickname,"탈퇴한 회원");assert.equal(preparedStub.content,"탈퇴한 회원의 댓글입니다.");
assert.deepEqual(preparedComments.find(c=>c.id===reply.id),reply);
for(const table of ["tortoises","tortoise_growth_records"])assert.deepEqual(ok(await admin.from(table).select("id").eq("user_id",A.id)),[]);
assert.ok((await admin.storage.from(gallery).download(A.id+"/post.png")).data);
assert.ok((await admin.storage.from(diary).download(A.id+"/growth.png")).data);
assert.ok((await admin.auth.admin.deleteUser(A.id)).error);
ok(await admin.from("lt_test_storage_hold").insert({owner_id:A.id}));
await assert.rejects(processVerifiedWithdrawal(admin,A.id));
assert.ok(ok(await admin.storage.from(diary).download(A.id+"/growth.png")));
ok(await admin.from("lt_test_storage_hold").delete().eq("owner_id",A.id));
console.log("PASS: real Storage delete failure preserves object and account");
assert.equal(ok(await admin.auth.admin.getUserById(A.id)).user.id,A.id);
assert.equal(await processVerifiedWithdrawal(admin,A.id,1),false);
await assert.rejects(processVerifiedWithdrawal(admin,A.id));
assert.equal(ok(await admin.from("tortoise_posts").select("title").eq("id",post.id).single()).title,"탈퇴한 회원의 글");
assert.equal(ok(await admin.from("tortoise_comments").select("content").eq("id",reply.id).single()).content,"B reply");
const endpoint="http://127.0.0.1:3218/api/account/withdrawal";
async function requestWithdrawal(client,memberId=A.id) {
  const headers={"Content-Type":"application/json"};
  if(client)headers.Authorization="Bearer "+ok(await client.auth.getSession()).session.access_token;
  return fetch(endpoint,{method:"POST",headers,body:JSON.stringify({member:memberId})});
}
assert.equal((await requestWithdrawal()).status,401);
const wrongMember=await requestWithdrawal(B.client);
assert.ok(!wrongMember.ok);
assert.equal(ok(await admin.auth.admin.getUserById(A.id)).user.id,A.id);
assert.equal(ok(await admin.auth.admin.getUserById(B.id)).user.id,B.id);
const heldRetry=await requestWithdrawal(A.client);
assert.equal(heldRetry.status,503);
assert.equal((await heldRetry.json()).status,"pending-review");
assert.equal(ok(await admin.auth.admin.getUserById(A.id)).user.id,A.id);
ok(await admin.from("lt_test_hold").delete().eq("owner_id",A.id));
const completed=await requestWithdrawal(A.client);
assert.equal(completed.status,200);
assert.equal((await completed.json()).status,"complete");
console.log("PASS: Next.js route preserves a pending account-delete failure, then completes safely on retry");
const deleted=await admin.auth.admin.getUserById(A.id);
assert.ok(deleted.error && (deleted.error.status===404 || deleted.error.code==="user_not_found"));
assert.deepEqual(ok(await admin.from("reviews").select("id").eq("user_id",A.id)),[],"Auth deletion must cascade legacy GAMELOG review");
assert.equal(ok(await admin.auth.admin.getUserById(B.id)).user.id,B.id);
ok(await moderationAdmin.rpc("request_verified_withdrawal"));
const adminWithdrawal=await requestWithdrawal(moderationAdmin,adminUid);
assert.equal(adminWithdrawal.status,200);
assert.equal((await adminWithdrawal.json()).status,"complete");
const deletedAdminAccount=await admin.auth.admin.getUserById(adminUid);
assert.ok(deletedAdminAccount.error && (deletedAdminAccount.error.status===404 || deletedAdminAccount.error.code==="user_not_found"));
assert.equal((await moderationAdmin.rpc("get_tortoise_admin_dashboard")).error?.code,"42501");
assert.equal((await moderationAdmin.rpc("get_tortoise_withdrawal_queue")).error?.code,"42501");
assert.deepEqual(ok(await moderationAdmin.from("lt_reports").select("id")),[]);
const formerMemberUpload=await A.client.storage.from(gallery).upload(A.id+"/after-withdrawal.png",new Uint8Array([1,2,3]),{contentType:"image/png"});
assert.ok(formerMemberUpload.error,"an access token held before withdrawal must not authorize a new Storage upload");
console.log("PASS: withdrawn member access tokens cannot upload photos or read the administrator dashboard, withdrawal queue or reports");
ok(await admin.from("lt_test_admins").delete().eq("user_id",adminUid));

const remaining=ok(await B.client.from("tortoise_posts").select().eq("id",post.id).single());
const bRemaining=ok(await B.client.from("tortoise_posts").select().eq("id",bPost.id).single());assert.equal(bRemaining.author_id,B.id);assert.equal(bRemaining.title,"B original");assert.equal(bRemaining.content,"B post remains");
assert.equal(remaining.author_id,null);assert.equal(remaining.title,"탈퇴한 회원의 글");assert.equal(remaining.content,"작성자가 탈퇴하여 내용이 삭제되었습니다.");assert.deepEqual(remaining.image_paths,[]);
const comments=ok(await B.client.from("tortoise_comments").select().eq("post_id",post.id));assert.deepEqual(comments.find(c=>c.id===reply.id),reply);
const stub=comments.find(c=>c.id===parent.id);assert.equal(stub.author_id,null);assert.equal(stub.nickname,"탈퇴한 회원");assert.equal(stub.content,"탈퇴한 회원의 댓글입니다.");
for(const table of ["tortoises","tortoise_growth_records"])assert.deepEqual(ok(await admin.from(table).select("id").eq("user_id",A.id)),[]);
for(const bucket of [gallery,diary])assert.deepEqual(ok(await admin.storage.from(bucket).list(A.id)),[]);
assert.ok((await admin.storage.from(gallery).download(B.id+"/keep.png")).data);
assert.ok((await admin.storage.from(gallery).download(A.id+"/post.png")).error);
assert.ok((await admin.storage.from(diary).download(A.id+"/growth.png")).error);
console.log("PASS: real Auth admin deletion, B reply/photo preservation, tombstones, GAMELOG review cascade, personal cleanup and retry.");

// Use separate members so later browser and restore checks retain their fixtures.
const firstWithdrawal = await member("fixture-successive-first");
const lastWithdrawal = await member("fixture-successive-last");
const successivePost = ok(await firstWithdrawal.client.from("tortoise_posts").insert({
  author_id: firstWithdrawal.id, title: "Successive withdrawals", content: "Original text",
}).select().single());
const successiveParent = ok(await firstWithdrawal.client.from("tortoise_comments").insert({
  post_id: successivePost.id, author_id: firstWithdrawal.id, nickname: "첫 회원", content: "First original",
}).select().single());
const lastReply = ok(await lastWithdrawal.client.from("tortoise_comments").insert({
  post_id: successivePost.id, parent_id: successiveParent.id, author_id: lastWithdrawal.id,
  nickname: "마지막 회원", content: "Last reply",
}).select().single());
const parentOnSurvivingPost = ok(await firstWithdrawal.client.from("tortoise_comments").insert({
  post_id: cPost.id, author_id: firstWithdrawal.id, nickname: "첫 회원", content: "Other thread original",
}).select().single());
ok(await lastWithdrawal.client.from("tortoise_comments").insert({
  post_id: cPost.id, parent_id: parentOnSurvivingPost.id, author_id: lastWithdrawal.id,
  nickname: "마지막 회원", content: "Other thread reply",
}));
const survivingComment = ok(await C.client.from("tortoise_comments").insert({
  post_id: cPost.id, author_id: C.id, nickname: "회원 C", content: "C remains",
}).select().single());

ok(await admin.from("lt_withdrawals").insert({owner_id: firstWithdrawal.id}));
ok(await admin.rpc("lt_prepare_withdrawal", {member: firstWithdrawal.id}));
assert.equal(ok(await admin.from("tortoise_posts").select("author_id").eq("id", successivePost.id).single()).author_id, null);
assert.deepEqual(ok(await admin.from("tortoise_comments").select().eq("id", lastReply.id).single()), lastReply);
assert.equal(ok(await admin.from("tortoise_comments").select("author_id").eq("id", parentOnSurvivingPost.id).single()).author_id, null);

ok(await admin.from("lt_withdrawals").insert({owner_id: lastWithdrawal.id}));
ok(await admin.rpc("lt_prepare_withdrawal", {member: lastWithdrawal.id}));
assert.deepEqual(ok(await admin.from("tortoise_posts").select("id").eq("id", successivePost.id)), []);
assert.deepEqual(ok(await admin.from("tortoise_comments").select().eq("post_id", cPost.id)), [survivingComment]);
assert.deepEqual(ok(await admin.from("tortoise_posts").select().eq("id", cPost.id).single()), cPost);
console.log("PASS: sequential withdrawals prune obsolete anonymized posts and comments while preserving unrelated content.");
