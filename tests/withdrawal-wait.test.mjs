import assert from "node:assert/strict";
import test from "node:test";
import { withdrawalNeedsReview } from "../lib/withdrawal-wait.mjs";

test("operator review starts strictly after 48 hours", () => {
  const requestedAt = "2026-12-02T00:00:00.000Z";
  const exactBoundary = Date.parse("2026-12-04T00:00:00.000Z");
  assert.equal(withdrawalNeedsReview(requestedAt, exactBoundary - 1), false);
  assert.equal(withdrawalNeedsReview(requestedAt, exactBoundary), false);
  assert.equal(withdrawalNeedsReview(requestedAt, exactBoundary + 1), true);
});
