import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
const url=process.env.API_URL;
assert.ok(["http://127.0.0.1:54321","http://localhost:54321"].includes(url),"loopback only");
const admin=createClient(url,process.env.SERVICE_ROLE_KEY,{auth:{persistSession:false}});
const bucket="storage-protect-probe",object="storage-protect-probe/direct-delete.txt";
if(process.argv[2]==="prepare"){
  const listed=await admin.storage.listBuckets();assert.ifError(listed.error);
  if(!listed.data.some(row=>row.name===bucket)){const created=await admin.storage.createBucket(bucket,{public:false});assert.ifError(created.error);}
  const uploaded=await admin.storage.from(bucket).upload(object,Buffer.from("synthetic only"),{contentType:"text/plain",upsert:true});assert.ifError(uploaded.error);
  console.log("PASS: synthetic object created via Storage API");
}else if(process.argv[2]==="cleanup"){
  const removed=await admin.storage.from(bucket).remove([object]);assert.ifError(removed.error);
  const downloaded=await admin.storage.from(bucket).download(object);assert.ok(downloaded.error,"object must be gone");
  console.log("PASS: Storage API deleted object after direct SQL was denied");
}else throw new Error("mode must be prepare or cleanup");
