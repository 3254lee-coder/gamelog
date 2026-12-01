// Keep the production migration untouched while disposable CI uses an
// unrelated synthetic principal for administrator authorization tests.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";

const [source, destination, syntheticAdminId] = process.argv.slice(2);
assert.ok(source && destination && syntheticAdminId, "source, destination, and synthetic admin UUID are required");
assert.match(syntheticAdminId, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i,
  "synthetic admin ID must be a UUID");
const sql = await readFile(source, "utf8");
const matches = [...sql.matchAll(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi)];
assert.ok(matches.length > 0, "admin migration did not contain a principal UUID");
assert.equal(new Set(matches.map(([value]) => value.toLowerCase())).size, 1,
  "admin migration contains more than one UUID; refusing to transform it");

const transformed = sql.replaceAll(matches[0][0], syntheticAdminId);
assert.equal([...transformed.matchAll(new RegExp(`\\b${syntheticAdminId}\\b`, "gi"))].length, matches.length,
  "synthetic admin transformation did not replace every occurrence");
await writeFile(destination, transformed, { encoding: "utf8", flag: "wx", mode: 0o600 });

