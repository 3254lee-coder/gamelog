// Operator-only. Supply credentials in the process environment, never in the client.
import { processWitnessedWithdrawal, withWithdrawalExecutionLock } from "../lib/withdrawal-runner.mjs";
import {
  appendWithdrawalTombstone,
  assertLedgerOutsideRoot,
  assertWitnessIndependent,
  initializeWithdrawalWitness,
  parseLedgerKey,
} from "../lib/withdrawal-tombstones.mjs";
import { createClient } from "@supabase/supabase-js";

async function main() {
  const [subjectOrCommand, project, confirm, ...extra] = process.argv.slice(2);
  const initializeWitness = subjectOrCommand === "--initialize-witness";
  if (process.env.WITHDRAWAL_PROCESSING_MODE === "storage-journal") {
    throw new Error("Use the scheduled Storage journal worker for this project.");
  }
  const member = initializeWitness ? undefined : subjectOrCommand;
  const {
    SUPABASE_URL: url,
    SUPABASE_SERVICE_ROLE_KEY: serviceKey,
    WITHDRAWAL_TOMBSTONE_PATH: ledgerPath,
    WITHDRAWAL_TOMBSTONE_HEAD_PATH: headPath,
    WITHDRAWAL_TOMBSTONE_WITNESS_PATH: witnessPath,
    WITHDRAWAL_TOMBSTONE_KEY: ledgerKey,
    BACKUP_ROOT: backupRoot,
  } = process.env;
  if (
    !url ||
    !ledgerPath ||
    !headPath ||
    !witnessPath ||
    !ledgerKey ||
    !backupRoot ||
    !project ||
    new URL(url).origin !== `https://${project}.supabase.co`
  ) {
    throw new Error(
      "프로젝트 ref와 ledger/head/witness 경로, 백업 경로 및 tombstone 키 환경변수를 확인하세요.",
    );
  }

  await assertLedgerOutsideRoot(ledgerPath, backupRoot);
  await assertLedgerOutsideRoot(headPath, backupRoot);
  await assertLedgerOutsideRoot(witnessPath, backupRoot);
  await assertWitnessIndependent(witnessPath, ledgerPath, headPath, backupRoot);
  const tombstoneKey = parseLedgerKey(ledgerKey);

  if (initializeWitness) {
    if (confirm !== undefined || extra.length) {
      throw new Error("Witness 초기화는 `--initialize-witness <project-ref>` 형식으로만 실행하세요.");
    }
    await initializeWithdrawalWitness(witnessPath, ledgerPath, tombstoneKey, project, headPath);
    console.log("독립 탈퇴 witness genesis가 초기화되었습니다.");
    return;
  }

  if (
    !serviceKey ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(member ?? "") ||
    confirm !== "--process-verified-request" ||
    extra.length
  ) {
    throw new Error("회원 UUID, 프로젝트 ref, --process-verified-request 및 서버 인증 환경변수를 확인하세요.");
  }
  const db = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await withWithdrawalExecutionLock(ledgerPath, () =>
    processWitnessedWithdrawal(db, member, Infinity, async () => {
      await appendWithdrawalTombstone(
        ledgerPath,
        member,
        tombstoneKey,
        project,
        headPath,
        new Date().toISOString(),
        witnessPath,
      );
    })
  );
  console.log("탈퇴 처리가 완료되었습니다.");
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
