import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { parseLedgerKey } from "../../lib/withdrawal-tombstones.mjs";
import { createWithdrawalJournal, withdrawalJournalBucket } from "../../lib/withdrawal-journal.mjs";

const mode = process.argv[2];
const url = process.env.API_URL;
const serviceKey = process.env.SERVICE_ROLE_KEY;
const anonKey = process.env.ANON_KEY;
const password = process.env.WITHDRAWAL_REPLAY_PASSWORD;
const file = process.env.WITHDRAWAL_REPLAY_FIXTURE;
assert.ok(["prepare", "record"].includes(mode));
assert.ok(["http://127.0.0.1:54321", "http://localhost:54321"].includes(url), "loopback API only");
assert.ok(serviceKey && anonKey && password && file);
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const ok = (result) => { assert.ifError(result.error); return result.data; };
const journal = createWithdrawalJournal(admin.storage, process.env.WITHDRAWAL_TOMBSTONE_SCOPE,
  process.env.WITHDRAWAL_JOURNAL_GENERATION, parseLedgerKey(process.env.WITHDRAWAL_TOMBSTONE_KEY));

if (mode === "prepare") {
  const makeMember = async (label) => {
    const credentials = { email: `replay-${randomUUID()}@example.test`, password };
    ok(await admin.auth.admin.createUser({
      ...credentials,
      email_confirm: true, user_metadata: { nickname: label },
    }));
    const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    return { id: ok(await client.auth.signInWithPassword(credentials)).user.id, client, email: credentials.email };
  };
  const [A, B] = await Promise.all([makeMember("복구 탈퇴 대상"), makeMember("복구 보존 회원")]);
  ok(await admin.storage.createBucket(withdrawalJournalBucket, { public: false, allowedMimeTypes: ["application/json"], fileSizeLimit: 1024 * 1024 }));
  await journal.initialize();
  assert.ok((await A.client.storage.from(withdrawalJournalBucket).download("journal.json")).error);
  assert.ok((await A.client.storage.from(withdrawalJournalBucket).upload("unauthorized.json", Buffer.from("{}"),
    { contentType: "application/json" })).error);
  const signedOut = createClient(url, anonKey);
  assert.ok((await signedOut.storage.from(withdrawalJournalBucket).download("journal.json")).error);
  const initial = await journal.exportRecovery();
  await writeFile(file + ".old", initial.contents, { mode: 0o600, flag: "wx" });
  const postId = randomUUID(), bPostId = randomUUID(), parentId = randomUUID(), replyId = randomUUID();
  const turtleId = randomUUID();
  const photoA = `${A.id}/restore-delete.png`, photoB = `${B.id}/restore-preserve.png`, growthPhoto = `${A.id}/restore-growth.png`;
  const put = async (member, bucket, name, bytes) => ok(await member.client.storage.from(bucket).upload(name, Buffer.from(bytes), { contentType: "image/png" }));
  await put(A, "tortoise-post-images", photoA, [137,80,78,71,1,2]);
  await put(B, "tortoise-post-images", photoB, [137,80,78,71,3,4]);
  await put(A, "tortoise-growth-photos", growthPhoto, [137,80,78,71,5,6]);
  ok(await admin.from("tortoise_posts").insert([
    { id: postId, author_id: A.id, category: "free", title: "복원 탈퇴 원문", content: "합성 원문은 복구 후 제거되어야 함", image_paths: [photoA] },
    { id: bPostId, author_id: B.id, category: "tips", title: "보존 게시글", content: "B의 합성 게시글은 보존", image_paths: [photoB] },
  ]));
  ok(await admin.from("tortoise_comments").insert([
    { id: parentId, post_id: postId, author_id: A.id, nickname: "복구 A", content: "복원 탈퇴 댓글" },
    { id: replyId, post_id: postId, parent_id: parentId, author_id: B.id, nickname: "복구 B", content: "보존 답글" },
  ]));
  ok(await admin.from("tortoises").insert({ id: turtleId, user_id: A.id, name: "복원 거북이", species: "합성 종", photo_path: growthPhoto }));
  ok(await admin.from("tortoise_growth_records").insert({ tortoise_id: turtleId, user_id: A.id, measured_on: "2026-12-01", weight_g: 42, shell_length_cm: 6, memo: "복원 합성 성장기록", photo_path: growthPhoto }));
  ok(await admin.from("reviews").insert({ user_id: A.id, game_id: `restore-${randomUUID()}`, score: 8, title: "복구 리뷰", body: "회원 탈퇴 재생성 방지 검증용 합성 리뷰" }));
  await writeFile(file, JSON.stringify({ owner: A.id, email: A.email, photoA, other: B.id, replyId, photoB }), { mode: 0o600, flag: "wx" });
  console.log("PASS: prepared synthetic restore withdrawal graph");
} else {
  const fixture = JSON.parse(await readFile(file, "utf8"));
  const member = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  ok(await member.auth.signInWithPassword({ email: fixture.email, password }));
  ok(await member.rpc("request_verified_withdrawal"));
  const scoped = {
    from(table) {
      assert.equal(table, "lt_withdrawals");
      return { select: (columns) => admin.from(table).select(columns).eq("owner_id", fixture.owner) };
    },
    rpc: admin.rpc.bind(admin),
    auth: admin.auth,
    storage: { from: () => ({ remove: async () => ({ error: new Error("synthetic Storage outage") }) }) },
  };
  assert.deepEqual(await journal.drain(scoped), { completed: 0, deferred: 1 });
  assert.equal(ok(await admin.auth.admin.getUserById(fixture.owner)).user.id, fixture.owner);
  assert.ok(ok(await admin.storage.from("tortoise-post-images").download(fixture.photoA)));
  assert.ok((await member.from("tortoise_posts").insert({
    author_id: fixture.owner, category: "free", title: "잠금 확인", content: "대기 중인 회원의 합성 쓰기",
  })).error);
  scoped.storage = admin.storage;
  assert.deepEqual(await journal.drain(scoped), { completed: 1, deferred: 0 });
  const missing = await admin.auth.admin.getUserById(fixture.owner);
  assert.equal(missing.error?.code, "user_not_found");
  assert.ok((await admin.storage.from("tortoise-post-images").download(fixture.photoA)).error);
  assert.ok((await member.auth.refreshSession()).error);
  assert.equal(ok(await admin.from("tortoise_comments").select("id").eq("id", fixture.replyId).maybeSingle()), null);
  assert.deepEqual(new Uint8Array(await ok(await admin.storage.from("tortoise-post-images").download(fixture.photoB)).arrayBuffer()),
    new Uint8Array([137, 80, 78, 71, 3, 4]));
  const current = await journal.exportRecovery();
  const recovered = journal.verifyRecovery(current.contents, current.revision);
  assert.ok(recovered.contains(fixture.owner) && !recovered.contains(fixture.other));
  const older = await readFile(file + ".old", "utf8");
  assert.throws(() => journal.verifyRecovery(older, current.revision), /revision/);
  await writeFile(file + ".journal", current.contents, { mode: 0o600, flag: "wx" });
  await writeFile(file + ".revision", current.revision, { mode: 0o600, flag: "wx" });
  console.log("PASS: private withdrawal journal, durable retry after Storage outage, Auth deletion, old refresh denial, other member preservation and stale recovery rejection");
}
