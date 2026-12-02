import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";

const { API_URL: url, ANON_KEY: anonKey, SERVICE_ROLE_KEY: adminKey, LT_RELEASE_STATE: stateFile } = process.env;
assert.ok(["http://127.0.0.1:54321", "http://localhost:54321"].includes(url));
assert.ok(anonKey && adminKey && stateFile);
const client = (key = anonKey) => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = client(adminKey);
const guest = client();
const posts = "tortoise-post-images";
const growth = "tortoise-growth-photos";
const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=", "base64");
const photoOptions = { contentType: "image/png", upsert: false };

function ok(result, operation) {
  assert.ok(!result.error, operation + " failed (" + (result.error?.statusCode ?? result.error?.code ?? "unknown") + ")");
  return result.data;
}

async function newMember() {
  const credentials = { email: "release-" + randomUUID() + "@example.test", password: randomUUID() + "Aa!" };
  const data = ok(await admin.auth.admin.createUser({ ...credentials, email_confirm: true }), "create synthetic member");
  return { ...credentials, id: data.user.id };
}

async function signIn({ email, password, id }) {
  const member = client();
  const data = ok(await member.auth.signInWithPassword({ email, password }), "member sign-in");
  assert.equal(data.user.id, id);
  return member;
}

async function bytes(response) {
  assert.ok(response.ok, "permitted image download should succeed");
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), image);
}

function objectUrl(bucket, path) {
  return guest.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

async function sign(member, bucket, path) {
  const result = await member.storage.from(bucket).createSignedUrl(path, 60);
  return result.error ? null : result.data.signedUrl;
}

if (process.argv[2] === "before") {
  const a = await newMember();
  const b = await newMember();
  const owner = await signIn(a);
  const suffix = randomUUID();
  const paths = { linked: a.id + "/" + suffix + "-linked.png", orphan: a.id + "/" + suffix + "-unlinked.png", growth: a.id + "/" + suffix + "-growth.png" };
  ok(await owner.storage.from(posts).upload(paths.linked, image, photoOptions), "linked upload");
  ok(await owner.storage.from(posts).upload(paths.orphan, image, photoOptions), "unlinked upload");
  ok(await owner.storage.from(growth).upload(paths.growth, image, photoOptions), "growth upload");
  const post = ok(await owner.from("tortoise_posts").insert({
    author_id: a.id, title: "Synthetic migration photo", content: "Boundary test", image_paths: [paths.linked],
  }).select("id").single(), "create image link");
  await bytes(await fetch(objectUrl(posts, paths.linked)));
  await bytes(await fetch(objectUrl(posts, paths.orphan)));
  await writeFile(stateFile, JSON.stringify({ a, b, paths, postId: post.id }), { mode: 0o600, flag: "wx" });
  console.log("PASS: public baseline with linked and unlinked bytes uploaded by an ordinary member");
} else if (process.argv[2] === "after") {
  const { a, b, paths, postId } = JSON.parse(await readFile(stateFile, "utf8"));
  const [owner, other] = await Promise.all([signIn(a), signIn(b)]);
  const post = ok(await guest.from("tortoise_posts").select("author_id,image_paths").eq("id", postId).single(), "read original post");
  assert.equal(post.author_id, a.id);
  assert.deepEqual(post.image_paths, [paths.linked]);
  for (const path of [paths.linked, paths.orphan]) {
    const result = await fetch(objectUrl(posts, path));
    assert.ok([400, 401, 403, 404].includes(result.status), "public retrieval must be denied");
  }
  for (const member of [owner, other, guest]) {
    const signed = await sign(member, posts, paths.linked);
    assert.ok(signed, "a readable linked post should still sign");
    await bytes(await fetch(signed));
  }
  assert.equal(await sign(other, posts, paths.orphan), null);
  assert.equal(await sign(guest, posts, paths.orphan), null);
  assert.equal(await sign(other, growth, paths.growth), null);
  assert.equal(await sign(guest, growth, paths.growth), null);
  const privateUrl = await sign(owner, growth, paths.growth);
  assert.ok(privateUrl);
  await bytes(await fetch(privateUrl));

  const unlinked = ok(await admin.storage.from(posts).download(paths.orphan), "inspect preserved unlinked fixture");
  assert.deepEqual(Buffer.from(await unlinked.arrayBuffer()), image);
  console.log("PASS: private transition blocks public URLs, preserves signed linked reads, owner-only growth photos, and unlinked bytes");
} else {
  throw new Error("Expected before or after for the local release rehearsal");
}
