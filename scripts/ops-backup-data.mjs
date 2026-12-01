// Minimize Auth metadata in portable snapshots to the profile fields used by
// LIKE TURTLE. Authorization metadata is deliberately not restored.
export function toBackupAuthUser(user) {
  const metadata = user.user_metadata ?? {};
  const userMetadata = Object.fromEntries(
    ["nickname", "display_name", "name"]
      .filter((key) => typeof metadata[key] === "string" && metadata[key].trim())
      .map((key) => [key, metadata[key].trim().slice(0, 100)]),
  );
  return {
    id: user.id,
    email: user.email?.trim() || null,
    phone: user.phone?.trim() || null,
    email_confirmed_at: user.email_confirmed_at ?? null,
    phone_confirmed_at: user.phone_confirmed_at ?? null,
    created_at: user.created_at,
    updated_at: user.updated_at,
    is_anonymous: Boolean(user.is_anonymous),
    user_metadata: userMetadata,
  };
}

export function assertDatabaseLsnStable(startLsn, endLsn) {
  if (!startLsn || !endLsn || startLsn !== endLsn) {
    throw new Error("database WAL changed during dump; leave snapshot incomplete and retry");
  }
}

export function canReuseStorageBytes(previous, current) {
  const previousTag = previous?.etag;
  const currentTag = current?.metadata?.eTag ?? current?.metadata?.etag;
  return Boolean(
    previous?.id && previous.id === current?.id
    && previous?.updatedAt && previous.updatedAt === (current?.updated_at ?? null)
    && Number.isSafeInteger(previous?.reportedSize)
    && previous.reportedSize === current?.metadata?.size
    && typeof previousTag === "string" && previousTag.length > 0
    && previousTag === currentTag
    && previous.contentType === (current?.metadata?.mimetype || "application/octet-stream")
    && previous.cacheControl === (current?.metadata?.cacheControl ?? null)
  );
}

