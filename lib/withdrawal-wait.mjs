const reviewAfterMs = 48 * 60 * 60 * 1000;

export function withdrawalNeedsReview(requestedAt, now = Date.now()) {
  return now - Date.parse(requestedAt) > reviewAfterMs;
}
