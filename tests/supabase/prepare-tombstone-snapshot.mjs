import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { appendWithdrawalTombstone, parseLedgerKey } from "../../lib/withdrawal-tombstones.mjs";

const mode = process.argv[2];
const url = process.env.API_URL;
const serviceKey = process.env.SERVICE_ROLE_KEY;
const file = process.env.WITHDRAWAL_REPLAY_FIXTURE;
assert.ok(["prepare", "record"].includes(mode));
assert.ok(["http://127.0.0.1:54321", "http://localhost:54321"].includes(url), "loopback API only");
assert.ok(serviceKey && file);
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const ok = (result) => { assert.ifError(result.error); return result.data; };

if (mode === "prepare") {
  const makeMember = async (label) => {
    const created = await admin.auth.admin.createUser({
      email: `replay-${randomUUID()}@example.test`, password: `${randomUUID()}-Aa!`,
      email_confirm: true, user_metadata: { nickname: label },
    });
    return ok(created).user;
  };
  const [A, B] = await Promise.all([makeMember("복구 탈퇴 대상"), makeMember("복구 보존 회원")]);
  const postId = randomUUID(), bPostId = randomUUID(), parentId = randomUUID(), replyId = randomUUID();
  const turtleId = randomUUID();
  const photoA = `${A.id}/restore-delete.png`, photoB = `${B.id}/restore-preserve.png`, growthPhoto = `${A.id}/restore-growth.png`;
  const put = async (bucket, name, bytes) => ok(await admin.storage.from(bucket).upload(name, Buffer.from(bytes), { contentType: "image/png" }));
  await put("tortoise-post-images", photoA, [137,80,78,71,1,2]);
  await put("tortoise-post-images", photoB, [137,80,78,71,3,4]);
  await put("tortoise-growth-photos", growthPhoto, [137,80,78,71,5,6]);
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
  await writeFile(file, JSON.stringify({ owner: A.id, other: B.id, postId, parentId, replyId, photoB }), { mode: 0o600, flag: "wx" });
  console.log("PASS: prepared synthetic restore withdrawal graph");
} else {
  const fixture = JSON.parse(await readFile(file, "utf8"));
  const key = parseLedgerKey(process.env.WITHDRAWAL_TOMBSTONE_KEY);
  await appendWithdrawalTombstone(process.env.WITHDRAWAL_TOMBSTONE_PATH, fixture.owner, key, process.env.WITHDRAWAL_TOMBSTONE_SCOPE, process.env.WITHDRAWAL_TOMBSTONE_HEAD_PATH, new Date().toISOString(), process.env.WITHDRAWAL_TOMBSTONE_WITNESS_PATH);
  console.log("PASS: recorded synthetic post-snapshot withdrawal in independent ledger");
}
