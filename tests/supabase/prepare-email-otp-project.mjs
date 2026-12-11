import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { access, copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const project = process.argv[2];
const otpOnly = process.env.LT_OTP_ONLY === "true";
assert.ok(project, "temporary Supabase project path is required");
const configPath = join(project, "supabase", "config.toml");
let config = await readFile(configPath, "utf8");
const projectId = `otp-${randomUUID().replaceAll("-", "").slice(0, 12)}`;
if (/^project_id\s*=.*$/m.test(config)) config = config.replace(/^project_id\s*=.*$/m, `project_id = "${projectId}"`);
else config = `project_id = "${projectId}"\n${config}`;

function setToml(section, key, value) {
  const lines = config.split(/\r?\n/);
  const header = `[${section}]`;
  let start = lines.findIndex((line) => line.trim() === header);
  if (start < 0) {
    lines.push("", header, `${key} = ${value}`);
  } else {
    let end = start + 1;
    while (end < lines.length && !/^\s*\[[^\]]+\]\s*$/.test(lines[end])) end++;
    const keyIndex = lines.findIndex((line, index) => index > start && index < end && new RegExp(`^\\s*${key}\\s*=`).test(line));
    if (keyIndex >= 0) lines[keyIndex] = `${key} = ${value}`;
    else lines.splice(end, 0, `${key} = ${value}`);
  }
  config = lines.join("\n");
}

setToml("auth.email", "enable_confirmations", "true");
setToml("local_smtp", "port", "55424");
setToml("auth.email", "max_frequency", '"1s"');
setToml("auth.email", "otp_length", "8");
setToml("auth.email", "otp_expiry", otpOnly ? "60" : "2");
setToml("auth.hook.before_user_created", "enabled", "true");
setToml("auth.hook.before_user_created", "uri", '"pg-functions://postgres/lt_signup/before_user_created"');

const migrationsDir = join(project, "supabase", "migrations");
await mkdir(migrationsDir, { recursive: true });
for (const migration of ["017_signup_admissions.sql", "018_strip_signup_metadata_on_update.sql", "020_signup_minimum_age_14.sql", "021_google_signup_admissions.sql"]) {
  await copyFile(new URL(`../../supabase/migrations/${migration}`, import.meta.url), join(migrationsDir, migration));
}

const templateDir = join(project, "supabase", "templates");
await mkdir(templateDir, { recursive: true });
const link = otpOnly ? "" : '<a href="{{ .ConfirmationURL }}">이메일 확인</a>';
const template = (label) => `<!doctype html><html><body><p>${label}</p>${link}<p>One-time code: {{ .Token }}</p></body></html>`;
await writeFile(join(templateDir, "confirmation.html"), template("가입 확인"));
await writeFile(join(templateDir, "recovery.html"), template("비밀번호 재설정"));
setToml("auth.email.template.confirmation", "subject", '"LIKE TURTLE local signup test"');
setToml("auth.email.template.confirmation", "content_path", '"./supabase/templates/confirmation.html"');
setToml("auth.email.template.recovery", "subject", '"LIKE TURTLE local recovery test"');
setToml("auth.email.template.recovery", "content_path", '"./supabase/templates/recovery.html"');

assert.match(config, /enable_confirmations\s*=\s*true/);
assert.match(config, /otp_length\s*=\s*8/);
assert.match(config, otpOnly ? /otp_expiry\s*=\s*60/ : /otp_expiry\s*=\s*2/);
assert.match(config, /\[auth\.email\.template\.confirmation\][\s\S]*?content_path\s*=\s*"\.\/supabase\/templates\/confirmation\.html"/);
assert.match(config, /\[auth\.email\.template\.recovery\][\s\S]*?content_path\s*=\s*"\.\/supabase\/templates\/recovery\.html"/);
await access(join(project, "supabase", "templates", "confirmation.html"));
await access(join(project, "supabase", "templates", "recovery.html"));
const configFiles = await readdir(join(project, "supabase"));
assert.ok(!configFiles.includes("config.json") && !configFiles.includes("config.jsonc"),
  "converted TOML must be the only active Supabase config file");
await writeFile(configPath, config);
console.log(`PASS: disposable local Auth configured for 8-digit ${otpOnly ? "code-only" : "link-plus-code"} templates`);

