import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
const mode=process.argv[2],base=process.env.BACKUP_DIR,url=process.env.API_URL,key=process.env.SERVICE_ROLE_KEY,anon=process.env.ANON_KEY;
assert.ok(base&&url&&key&&anon);
assert.ok(["http://127.0.0.1:54321","http://localhost:54321"].includes(url),"loopback only");
const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const manifestPath=path.join(base,"synthetic-app-graph.json"),gallery="tortoise-post-images",diary="tortoise-growth-photos";
async function ensureBucket(name,isPublic){
  const listed=await admin.storage.listBuckets();assert.ifError(listed.error);
  if(!listed.data.some(row=>row.name===name)){const created=await admin.storage.createBucket(name,{public:isPublic});assert.ifError(created.error);}
}
async function createMember(label){
  const email="restore-"+randomUUID()+"@example.test",created=await admin.auth.admin.createUser({email,password:randomUUID()+"Aa!",email_confirm:true,user_metadata:{nickname:label}});
  assert.ifError(created.error);return {id:created.data.user.id,email,metadata:created.data.user.user_metadata};
}
async function upload(bucket,name,bytes){const result=await admin.storage.from(bucket).upload(name,bytes,{contentType:"image/png"});assert.ifError(result.error);}
if(mode==="export"){
  const [A,B]=await Promise.all([createMember("복구리허설 A"),createMember("복구리허설 B")]);
  await ensureBucket(gallery,true);await ensureBucket(diary,false);
  const files={post:Buffer.from([137,80,78,71,13,10,26,10,1]),growth:Buffer.from([137,80,78,71,2,3,5]),other:Buffer.from([137,80,78,71,8,9])};
  const ids={post:randomUUID(),bPost:randomUUID(),parent:randomUUID(),reply:randomUUID(),turtle:randomUUID(),growth:randomUUID(),review:randomUUID()};
  const APath=A.id+"/backup-post.png",BPath=B.id+"/backup-post.png",growthPath=A.id+"/backup-growth.png";
  await upload(gallery,APath,files.post);await upload(gallery,BPath,files.other);await upload(diary,growthPath,files.growth);
  const posts=await admin.from("tortoise_posts").insert([
    {id:ids.post,author_id:A.id,category:"free",title:"합성 A 게시글",content:"복구 연결 검증용 A"},
    {id:ids.bPost,author_id:B.id,category:"tips",title:"합성 B 게시글",content:"복구 연결 검증용 B"}
  ]);assert.ifError(posts.error);
  const comments=await admin.from("tortoise_comments").insert([
    {id:ids.parent,post_id:ids.post,author_id:A.id,nickname:"복구 A",content:"부모 댓글 합성 데이터"},
    {id:ids.reply,post_id:ids.post,parent_id:ids.parent,author_id:B.id,nickname:"복구 B",content:"다른 회원 답글 합성 데이터"}
  ]);assert.ifError(comments.error);
  const turtle=await admin.from("tortoises").insert({id:ids.turtle,user_id:A.id,name:"복구 거북이",species:"합성 종"});assert.ifError(turtle.error);
  const growth=await admin.from("tortoise_growth_records").insert({id:ids.growth,tortoise_id:ids.turtle,user_id:A.id,measured_on:"2026-11-30",weight_g:123.45,shell_length_cm:8.25,memo:"합성 성장 기록",photo_path:growthPath});assert.ifError(growth.error);
  const review=await admin.from("reviews").insert({id:ids.review,user_id:A.id,game_id:"restore-probe",score:8,title:"합성 리뷰",body:"복구 연쇄 관계 검증용 합성 리뷰"});assert.ifError(review.error);
  const manifest={
    members:[{id:A.id,email:A.email,metadata:A.metadata},{id:B.id,email:B.email,metadata:B.metadata}],
    rows:{ids,posts:[{id:ids.post,author_id:A.id,category:"free",title:"합성 A 게시글",content:"복구 연결 검증용 A",image_path:APath},{id:ids.bPost,author_id:B.id,category:"tips",title:"합성 B 게시글",content:"복구 연결 검증용 B",image_path:BPath}],
      comments:[{id:ids.parent,post_id:ids.post,author_id:A.id,parent_id:null,nickname:"복구 A",content:"부모 댓글 합성 데이터"},{id:ids.reply,post_id:ids.post,author_id:B.id,parent_id:ids.parent,nickname:"복구 B",content:"다른 회원 답글 합성 데이터"}],
      turtle:{id:ids.turtle,user_id:A.id,name:"복구 거북이",species:"합성 종"},
      growth:{id:ids.growth,tortoise_id:ids.turtle,user_id:A.id,measured_on:"2026-11-30",weight_g:123.45,shell_length_cm:8.25,memo:"합성 성장 기록",photo_path:growthPath},
      review:{id:ids.review,user_id:A.id,game_id:"restore-probe",score:8,title:"합성 리뷰",body:"복구 연쇄 관계 검증용 합성 리뷰"}},
    files:[{bucket:gallery,path:APath,bytes:files.post.toString("base64")},{bucket:gallery,path:BPath,bytes:files.other.toString("base64")},{bucket:diary,path:growthPath,bytes:files.growth.toString("base64")}]
  };
  await writeFile(manifestPath,JSON.stringify(manifest),{mode:0o600});
  console.log("PASS: synthetic Auth IDs, post/comment graph, reviews, turtle/growth relations and Storage bytes exported");
}else if(mode==="restore"){
  const saved=JSON.parse(await readFile(manifestPath,"utf8")),idMap={};
  for(const member of saved.members){const result=await admin.auth.admin.createUser({id:member.id,email:member.email,password:"Restore-only-"+randomUUID()+"-Aa!",email_confirm:true,user_metadata:member.metadata});assert.ifError(result.error);idMap[member.id]=result.data.user.id;assert.equal(idMap[member.id],member.id,"Auth Admin API should preserve the synthetic UUID when requested");}
  await ensureBucket(gallery,true);await ensureBucket(diary,false);
  const posts=await admin.from("tortoise_posts").insert(saved.rows.posts.map(row=>({id:row.id,author_id:idMap[row.author_id],category:row.category,title:row.title,content:row.content,image_paths:[row.image_path.replace(row.author_id,idMap[row.author_id])]})));assert.ifError(posts.error);
  const comments=await admin.from("tortoise_comments").insert(saved.rows.comments.map(row=>({...row,author_id:idMap[row.author_id]})));assert.ifError(comments.error);
  const turtle=await admin.from("tortoises").insert({...saved.rows.turtle,user_id:idMap[saved.rows.turtle.user_id]});assert.ifError(turtle.error);
  const growth=await admin.from("tortoise_growth_records").insert({...saved.rows.growth,user_id:idMap[saved.rows.growth.user_id],photo_path:saved.rows.growth.photo_path.replace(saved.rows.growth.user_id,idMap[saved.rows.growth.user_id])});assert.ifError(growth.error);
  const review=await admin.from("reviews").insert({...saved.rows.review,user_id:idMap[saved.rows.review.user_id]});assert.ifError(review.error);
  for(const file of saved.files){const oldId=saved.members.find(m=>file.path.startsWith(m.id+"/")).id;const pathName=file.path.replace(oldId,idMap[oldId]);const bytes=Buffer.from(file.bytes,"base64");await upload(file.bucket,pathName,bytes);const downloaded=await admin.storage.from(file.bucket).download(pathName);assert.ifError(downloaded.error);assert.deepEqual(Buffer.from(await downloaded.data.arrayBuffer()),bytes);}
  const post=await admin.from("tortoise_posts").select("author_id,image_paths").eq("id",saved.rows.ids.post).single();assert.ifError(post.error);assert.equal(post.data.author_id,idMap[saved.rows.posts[0].author_id]);assert.ok(post.data.image_paths[0].startsWith(idMap[saved.rows.posts[0].author_id]+"/"));
  const reply=await admin.from("tortoise_comments").select("author_id,parent_id,post_id").eq("id",saved.rows.ids.reply).single();assert.ifError(reply.error);assert.equal(reply.data.author_id,idMap[saved.rows.comments[1].author_id]);assert.equal(reply.data.parent_id,saved.rows.ids.parent);assert.equal(reply.data.post_id,saved.rows.ids.post);
  const record=await admin.from("tortoise_growth_records").select("user_id,tortoise_id,photo_path").eq("id",saved.rows.ids.growth).single();assert.ifError(record.error);assert.equal(record.data.user_id,idMap[saved.rows.members[0].id]);assert.equal(record.data.tortoise_id,saved.rows.ids.turtle);assert.ok(record.data.photo_path.startsWith(idMap[saved.rows.members[0].id]+"/"));
  const restoredReview=await admin.from("reviews").select("user_id").eq("id",saved.rows.ids.review).single();assert.ifError(restoredReview.error);assert.equal(restoredReview.data.user_id,idMap[saved.rows.members[0].id]);
  const anonClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}}),publicPost=await anonClient.from("tortoise_posts").select("id").eq("id",saved.rows.ids.post).single();assert.ifError(publicPost.error);
  console.log("PASS: synthetic graph restored with original synthetic Auth UUIDs, preserved relational IDs and verified Storage bytes");
}else throw new Error("mode must be export or restore");
