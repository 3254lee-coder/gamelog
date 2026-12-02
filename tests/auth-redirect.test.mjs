import assert from "node:assert/strict";
import { test } from "node:test";
import { authRedirectUrl } from "../lib/auth-redirect.mjs";

test("auth redirects use a configured stable Preview origin", () => {
  const previous = process.env.NEXT_PUBLIC_AUTH_REDIRECT_URL;
  process.env.NEXT_PUBLIC_AUTH_REDIRECT_URL = "https://like-turtle-git-dev-web-readiness-gamelog3.vercel.app";
  try {
    assert.equal(authRedirectUrl("/login?verified=1", "https://like-turtle-unique.vercel.app"),
      "https://like-turtle-git-dev-web-readiness-gamelog3.vercel.app/login?verified=1");
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_AUTH_REDIRECT_URL;
    else process.env.NEXT_PUBLIC_AUTH_REDIRECT_URL = previous;
  }
});

test("auth redirects fall back to local or current origin when no Preview override exists", () => {
  const previous = process.env.NEXT_PUBLIC_AUTH_REDIRECT_URL;
  delete process.env.NEXT_PUBLIC_AUTH_REDIRECT_URL;
  try {
    assert.equal(authRedirectUrl("/reset-password", "http://localhost:3218"), "http://localhost:3218/reset-password");
    assert.equal(authRedirectUrl("/reset-password", "https://like-turtle.vercel.app"), "https://like-turtle.vercel.app/reset-password");
  } finally {
    if (previous !== undefined) process.env.NEXT_PUBLIC_AUTH_REDIRECT_URL = previous;
  }
});

test("auth redirect paths cannot escape the configured origin", () => {
  assert.throws(() => authRedirectUrl("//evil.example/path", "https://like-turtle.example"), /same-origin/);
  assert.throws(() => authRedirectUrl("https://evil.example", "https://like-turtle.example"), /same-origin/);
  assert.throws(() => authRedirectUrl("/reset", "http://like-turtle.example"), /HTTPS/);
});
