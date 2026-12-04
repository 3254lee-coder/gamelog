import assert from "node:assert/strict";
import { createRequire } from "node:module";

const base = process.env.LT_BASE_URL ?? "http://127.0.0.1:3218";
assert.equal(new URL(base).hostname, "127.0.0.1");
const { chromium } = createRequire(import.meta.url)(process.env.LT_BROWSER_MODULES + "/playwright-core");
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage();
  for (const policy of [
    { path: "/privacy", heading: "개인정보처리방침", section: "개인정보의 처리 목적" },
    { path: "/terms", heading: "이용약관", section: "회원가입 및 계정 관리" },
  ]) {
    const response = await page.goto(base + policy.path);
    assert.equal(response?.status(), 200);
    assert.equal(new URL(page.url()).pathname, policy.path);
    await page.getByRole("heading", { level: 1, name: policy.heading }).waitFor();
    await page.getByRole("heading", { name: new RegExp(policy.section) }).waitFor();
    const contacts = await page.locator("main a[href^='mailto:']").all();
    assert.ok(contacts.length > 0);
    for (const contact of contacts) {
      assert.equal(new URL(await contact.getAttribute("href")).pathname, "3254lee@naver.com");
    }
  }
  console.log("PASS: /privacy and /terms render their bodies and the approved mail link");
} finally {
  await browser.close();
}
