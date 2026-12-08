import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { drainVerifiedWithdrawals } from "./remote-withdrawal-witness.mjs";
import {
  isWithdrawalAuthAccountMissing,
  processWitnessedWithdrawal,
} from "./withdrawal-runner.mjs";

export const withdrawalJournalBucket = "lt-withdrawal-recovery";
const journalFile = "journal.json";
const lockFile = "worker.lock";
const format = "like-turtle-withdrawal-recovery-v1";
const maxBytes = 1024 * 1024;
const fileOptions = { cacheControl: "0", contentType: "application/json" };
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const hex = /^[a-f0-9]{64}$/;

class JournalUnavailable extends Error {}

export function createWithdrawalJournal(storage, scope, generation, key) {
  if (!/^[a-z0-9]{20}$/.test(scope) || !uuid.test(generation) || key?.length !== 32) {
    throw new JournalUnavailable("Withdrawal recovery configuration is invalid");
  }
  const bucket = storage?.from(withdrawalJournalBucket);
  const mac = (purpose, value) => createHmac("sha256", key)
    .update(JSON.stringify([format, scope, generation, purpose, value]))
    .digest("hex");
  const subject = (member) => {
    if (!uuid.test(member)) throw new JournalUnavailable("Invalid withdrawal subject");
    return mac("subject", member.toLowerCase());
  };
  const cursorKey = Buffer.from(mac("cursor-key", null), "hex");
  const encodeCursor = (member) => {
    if (!member) return null;
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", cursorKey, nonce);
    const ciphertext = Buffer.concat([cipher.update(member, "ascii"), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString("hex");
  };
  const decodeCursor = (encoded) => {
    if (encoded === null) return null;
    const bytes = Buffer.from(encoded, "hex");
    const decipher = createDecipheriv("aes-256-gcm", cursorKey, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const member = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("ascii");
    if (!uuid.test(member)) throw new JournalUnavailable("Withdrawal queue cursor is invalid");
    return member;
  };
  const sign = (state) => {
    const payload = [state.subjects, state.cursor];
    return JSON.stringify({ format, scope, generation, payload, signature: mac("journal", payload) });
  };

  async function assertPrivate() {
    const result = await storage.getBucket(withdrawalJournalBucket);
    if (result.error || result.data?.id !== withdrawalJournalBucket || result.data.public !== false) {
      throw new JournalUnavailable("Private withdrawal recovery bucket is unavailable");
    }
  }

  async function download(path, limit) {
    // A worker must observe the current lock and journal immediately after a write.
    const result = await bucket.download(path, { cacheNonce: randomUUID() });
    if (result.error || !result.data || result.data.size > limit) {
      throw new JournalUnavailable("Withdrawal recovery file is unavailable");
    }
    return result.data.text();
  }

  function parse(source) {
    if (typeof source !== "string" || Buffer.byteLength(source) > maxBytes) {
      throw new JournalUnavailable("Withdrawal recovery file is too large");
    }
    let data;
    try {
      data = JSON.parse(source);
    } catch {
      throw new JournalUnavailable("Withdrawal recovery file is malformed");
    }
    const [subjects, cursor] = Array.isArray(data?.payload) ? data.payload : [];
    if (data?.format !== format || data.scope !== scope || data.generation !== generation ||
        !Array.isArray(subjects) || subjects.some((entry, i) =>
          typeof entry !== "string" || !hex.test(entry) || (i > 0 && subjects[i - 1] >= entry)) ||
        (cursor !== null && (typeof cursor !== "string" || !/^[a-f0-9]{128}$/.test(cursor))) ||
        typeof data.signature !== "string" || !hex.test(data.signature) ||
        !timingSafeEqual(Buffer.from(data.signature, "hex"), Buffer.from(mac("journal", data.payload), "hex"))) {
      throw new JournalUnavailable("Withdrawal recovery file failed verification");
    }
    return { subjects, cursor };
  }
  const read = async () => parse(await download(journalFile, maxBytes));
  function recovery(state) {
    const subjects = new Set(state.subjects);
    return { count: subjects.size, revision: mac("subjects", state.subjects), contains: (member) => subjects.has(subject(member)) };
  }

  // The lock is shared by all hosted workers. An interrupted owner requires
  // reconciliation after its execution and pending Storage requests have ended.
  async function withLock(action) {
    await assertPrivate();
    const owner = JSON.stringify(randomUUID());
    const created = await bucket.upload(lockFile, Buffer.from(owner), { ...fileOptions, upsert: false });
    if (created.error) throw new JournalUnavailable("Withdrawal execution lock could not be acquired");
    if (await download(lockFile, 128) !== owner) {
      throw new JournalUnavailable("Withdrawal execution lock ownership is uncertain");
    }
    try {
      return await action();
    } finally {
      if (await download(lockFile, 128) !== owner) {
        throw new JournalUnavailable("Withdrawal execution lock ownership changed");
      }
      const removed = await bucket.remove([lockFile]);
      if (removed.error || !removed.data?.some((row) => row.name === lockFile)) {
        throw new JournalUnavailable("Withdrawal execution lock release is uncertain");
      }
    }
  }

  async function save(state) {
    const next = sign(state);
    if (Buffer.byteLength(next) > maxBytes) throw new JournalUnavailable("Withdrawal recovery file reached its size limit");
    const result = await bucket.update(journalFile, Buffer.from(next), fileOptions);
    if (result.error || sign(await read()) !== next) {
      throw new JournalUnavailable("Withdrawal recovery update could not be confirmed");
    }
  }

  return {
    initialize() {
      return withLock(async () => {
        const initial = sign({ subjects: [], cursor: null });
        const result = await bucket.upload(journalFile, Buffer.from(initial), { ...fileOptions, upsert: false });
        if (result.error || sign(await read()) !== initial) {
          throw new JournalUnavailable("Withdrawal recovery generation could not be initialized");
        }
      });
    },
    async exportRecovery() {
      await assertPrivate();
      const state = await read();
      const exportState = { subjects: state.subjects, cursor: null };
      return { contents: sign(exportState), revision: recovery(exportState).revision };
    },
    verifyRecovery(source, expectedRevision) {
      const state = parse(source);
      const result = recovery(state);
      if (state.cursor !== null || !hex.test(expectedRevision) || expectedRevision !== result.revision) {
        throw new JournalUnavailable("Current withdrawal recovery revision was not independently confirmed");
      }
      return result;
    },
    drain(db, limit = 3) {
      return withLock(async () => {
        const state = await read();
        const subjects = new Set(state.subjects);
        const record = async (member) => {
          const digest = subject(member);
          if (subjects.has(digest)) return;
          const next = [...subjects, digest].sort();
          try {
            await save({ subjects: next, cursor: state.cursor });
          } catch {
            // A failed acknowledgement may still have committed the new state.
            // End this cycle so no subsequent write uses a stale journal.
            throw new JournalUnavailable("Withdrawal recovery update could not be confirmed");
          }
          subjects.add(digest);
        };

        const result = await drainVerifiedWithdrawals(db, {
          async process(_db, member) {
            try {
              return await processWitnessedWithdrawal(db, member, 3, () => record(member));
            } catch (error) {
              if (error instanceof JournalUnavailable) throw error;
              if (subjects.has(subject(member)) && await isWithdrawalAuthAccountMissing(db, member).catch(() => false)) return true;
              return false;
            }
          },
          async confirmCompleted(_db, member) {
            return subjects.has(subject(member)) && await isWithdrawalAuthAccountMissing(db, member);
          },
        }, limit, decodeCursor(state.cursor));
        const nextCursor = encodeCursor(result.nextCursor);
        if (nextCursor !== state.cursor) {
          await save({ subjects: [...subjects].sort(), cursor: nextCursor });
        }
        return { completed: result.completed, deferred: result.deferred };
      });
    },
  };
}
