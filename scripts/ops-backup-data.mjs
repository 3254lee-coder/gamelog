import assert from "node:assert/strict";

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

export function inspectDatabaseLsnRange(startLsn, endLsn) {
  const parseLsn = (value) => {
    const match = /^([0-9A-F]{1,8})\/([0-9A-F]{1,8})$/i.exec(value ?? "");
    assert.ok(match, "database WAL position could not be verified");
    return (BigInt(`0x${match[1]}`) << 32n) + BigInt(`0x${match[2]}`);
  };
  const start = parseLsn(startLsn);
  const end = parseLsn(endLsn);
  assert.ok(end >= start, "database WAL position moved backwards during dump");
  return { beforeDump: startLsn, afterDump: endLsn, advancedDuringDump: end > start };
}

// pg_dump writes table definitions from the catalog visible in its dump snapshot.
export function publicTablesFromArchiveList(list) {
  const tables = list.split(/\r?\n/).flatMap((line) => {
    const entry = /^\d+;\s+\d+\s+\d+\s+TABLE\s+public\s+(.+)\s+\S+\s*$/.exec(line);
    return entry ? [entry[1].trim()] : [];
  });
  assert.ok(tables.length && tables.length === new Set(tables).size, "invalid public table inventory");
  return tables.sort();
}

export function verifyPublicArchiveTables(archiveList, restoreList, manifestTables) {
  const tables = publicTablesFromArchiveList(archiveList);
  assert.deepEqual(publicTablesFromArchiveList(restoreList), tables, "restore list differs from dump catalog");
  if (manifestTables !== undefined) {
    assert.deepEqual(manifestTables, tables, "snapshot manifest differs from dump catalog");
  }
  return tables;
}

export const publicCatalogTablesSql = `select coalesce(json_agg(c.relname), '[]'::json)
from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p')
  and not exists (select from pg_catalog.pg_depend d
    where d.classid = 'pg_catalog.pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')`;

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

