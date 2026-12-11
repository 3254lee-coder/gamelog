import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";

const base = process.env.LT_BASE_URL ?? "http://127.0.0.1:3218";
const apiUrl = process.env.API_URL;
assert.ok(apiUrl, "API_URL must point at the isolated test Auth API");
assert.ok(["http://127.0.0.1:54321", "http://localhost:54321"].includes(apiUrl));
const { chromium } = createRequire(import.meta.url)(process.env.LT_BROWSER_MODULES + "/playwright-core");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const email = `auth-ui-${randomUUID()}@example.test`;
const user = {
  id: "77777777-7777-4777-8777-777777777777",
  aud: "authenticated",
  role: "authenticated",
  email,
  email_confirmed_at: new Date().toISOString(),
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: { nickname: "인증화면검증" },
};
const session = {
  access_token: "synthetic-ui-access",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  refresh_token: "synthetic-ui-refresh",
  user,
};
let recoveryRequests = 0;
let signupRequests = 0;
let resendRequests = 0;
const verifiedTypes = [];
const recoveryLinkToken = "synthetic-ui-recovery-link";
let verifiedRecoveryLink = false;

try {
  await page.route("**/api/account/signup-admission", async (route) => {
    assert.deepEqual(route.request().postDataJSON(), {
      email, ageBand: "adult", termsAgreed: true, privacyRead: true,
    });
    await route.fulfill({ json: { admission: "77777777-7777-4777-8777-777777777777" } });
  });
  await page.route("**/auth/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const body = () => request.postDataJSON();
    const reply = (value, status = 200) => route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(value),
    });

    if (path.endsWith("/recover") && method === "POST") {
      recoveryRequests++;
      assert.equal(body().email, email);
      return reply({});
    }
    if (path.endsWith("/signup") && method === "POST") {
      signupRequests++;
      assert.equal(body().email, email);
      assert.ok(body().data.signup_admission);
      return reply({ user, session: null });
    }
    if (path.endsWith("/resend") && method === "POST") {
      resendRequests++;
      return reply({});
    }
    if (path.endsWith("/verify") && method === "POST") {
      const verification = body();
      if (verification.token_hash) {
        assert.equal(verification.type, "recovery");
        assert.equal(verification.token_hash, recoveryLinkToken);
        verifiedRecoveryLink = true;
        return reply(session);
      }
      verifiedTypes.push(verification.type);
      assert.equal(verification.email, email);
      assert.equal(verification.token, "12345678");
      return reply(session);
    }
    if (path.endsWith("/user") && method === "PUT") {
      assert.equal(body().password, "NewPassword-Ui-123!");
      return reply(user);
    }
    if (path.endsWith("/user")) return reply(user);
    if (path.endsWith("/logout")) return reply({});
    if (path.endsWith("/token")) {
      assert.equal(body().email, email);
      assert.equal(body().password, "NewPassword-Ui-123!");
      return reply(session);
    }
    return reply({});
  });

  await page.goto(`${base}/login`);
  await page.locator('input[type="email"]').fill(email);
  await page.getByRole("button", { name: "비밀번호를 잊으셨나요?" }).click();
  await page.waitForURL(`${base}/reset-password`);
  assert.equal(await page.locator('input[type="email"]').inputValue(), email,
    "reset UI should retain the address from the request screen");
  const recoveryOtp = page.locator('input[autocomplete="one-time-code"]');
  await recoveryOtp.waitFor();
  assert.equal(await recoveryOtp.getAttribute("pattern"), "[0-9]{8}");
  assert.equal(await recoveryOtp.evaluate((element) => element === document.activeElement), true,
    "recovery OTP transition should focus the code field");
  await page.getByRole("button", { name: "재설정 메일 다시 보내기" }).click();
  await page.getByText("재설정 메일을 다시 요청했습니다.", { exact: false }).waitFor();
  assert.equal(recoveryRequests, 2, "resend should issue another recovery request");
  await recoveryOtp.fill("12345678");
  await page.getByRole("button", { name: "코드 확인" }).click();
  await page.getByText("이메일 인증이 완료되었습니다. 새 비밀번호를 입력해 주세요.", { exact: true }).waitFor();
  const newPassword = "NewPassword-Ui-123!";
  const passwordInputs = page.locator('input[type="password"]');
  await passwordInputs.nth(0).fill(newPassword);
  await passwordInputs.nth(1).fill(newPassword);
  await page.getByRole("button", { name: "새 비밀번호 저장" }).click();
  await page.getByText("비밀번호가 변경되었습니다.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "로그인 화면으로" }).click();
  await page.waitForURL(`${base}/login`);
  assert.equal(await page.locator('input[type="email"]').inputValue(), email,
    "login UI should retain the address after password update");
  await page.locator('input[type="password"]').fill(newPassword);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(`${base}/my`);
  assert.deepEqual(verifiedTypes, ["recovery"]);
  assert.equal(signupRequests, 0);

  await page.evaluate(() => localStorage.clear());
  await page.goto(`${base}/login`);
  await page.getByRole("button", { name: "회원가입하기" }).click();
  const ageBand = page.getByLabel("가입 연령대");
  await ageBand.selectOption("under14");
  await page.getByText("가입하려면 부모님이나 보호자와 함께 진행해 주세요.", { exact: false }).waitFor();
  assert.match(await page.locator("form").getByRole("link", { name: "3254lee@naver.com" }).getAttribute("href"), /^mailto:3254lee@naver\.com\?/);
  assert.equal(await page.getByLabel("가입 승인 코드").getAttribute("required"), "");
  await ageBand.selectOption("14to18");
  await page.getByText("법정대리인의 가입 계약 동의가 필요합니다.", { exact: false }).waitFor();
  assert.equal(signupRequests, 0);
  await ageBand.selectOption("adult");
  assert.equal(await page.getByLabel("가입 승인 코드").count(), 0);
  await page.getByPlaceholder("2~20자 닉네임").fill("인증화면검증");
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill("SignupPassword-Ui-123!");
  await page.getByText("전체 확인 및 동의").click();
  await page.locator('button[type="submit"]').click();
  const signupOtp = page.locator('input[autocomplete="one-time-code"]');
  await signupOtp.waitFor();
  assert.equal(await signupOtp.getAttribute("pattern"), "[0-9]{8}");
  await page.getByText(`${email} 주소로 받은 최신 인증 메일의 8자리 코드를 입력해 주세요.`, { exact: false }).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "signup OTP screen should fit a mobile viewport");
  await page.locator('input[autocomplete="one-time-code"]:focus').waitFor();
  await page.getByRole("button", { name: "인증 메일 다시 보내기" }).click();
  await page.getByText("새 인증 메일을 요청했습니다.", { exact: false }).waitFor();
  await signupOtp.fill("12345678");
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(`${base}/my`);
  assert.equal(signupRequests, 1);
  assert.equal(resendRequests, 1);
  assert.deepEqual(verifiedTypes, ["recovery", "signup"]);

  await page.evaluate(() => localStorage.clear());
  await page.goto(`${base}/reset-password?type=recovery&token_hash=${recoveryLinkToken}`);
  await passwordInputs.nth(0).fill(newPassword);
  await passwordInputs.nth(1).fill(newPassword);
  await page.getByRole("button", { name: "새 비밀번호 저장" }).click();
  await page.getByText("비밀번호가 변경되었습니다.", { exact: true }).waitFor();
  assert.ok(verifiedRecoveryLink, "recovery links should verify their token hash");
  console.log("PASS: browser UI recovery email handoff, 8-digit OTP, resend, password update and login; signup OTP field, focus and resend; token-hash recovery link and password update");
} finally {
  await browser.close();
}
