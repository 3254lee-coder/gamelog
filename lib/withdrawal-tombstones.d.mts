export type VerifiedWithdrawalLedger = {
  entries: Array<{ format: string; sequence: number; subject: string; recordedAt: string; previous: string | null; signature: string }>;
  contains(memberId: string): boolean;
};

export function parseLedgerKey(encoded: string | undefined): Buffer;
export function verifyTombstoneLedger(text: string, key: Buffer, scope: string): VerifiedWithdrawalLedger;
export function readTombstoneLedger(filename: string, key: Buffer, scope: string, headFilename: string): Promise<VerifiedWithdrawalLedger>;
export function appendWithdrawalTombstone(filename: string, memberId: string, key: Buffer, scope: string, headFilename: string, recordedAt?: string, witnessFilename?: string): Promise<boolean>;
export function verifyWithdrawalWitness(text: string, key: Buffer, scope: string): { entries: Array<{ sequence: number; ledgerSignature: string; signature: string }> };
export function serializeWithdrawalWitness(ledger: VerifiedWithdrawalLedger, key: Buffer, scope: string): string;
export function readWithdrawalWitness(filename: string, key: Buffer, scope: string): Promise<{ entries: Array<{ sequence: number; ledgerSignature: string; signature: string }> }>;
export function assertWitnessMatchesLedger(witnessFilename: string, ledger: VerifiedWithdrawalLedger, key: Buffer, scope: string): Promise<{ entries: Array<{ sequence: number; ledgerSignature: string; signature: string }> }>;
export function assertWitnessIndependent(witnessPath: string, ledgerPath: string, headPath: string, backupRoot: string): Promise<true>;
export function initializeTombstoneLedger(filename: string, key: Buffer, scope: string, headFilename: string, recordedAt?: string): Promise<VerifiedWithdrawalLedger>;
export function assertLedgerOutsideSnapshot(ledgerPath: string, snapshotPath: string): Promise<string>;
export function assertNotBackupChild(ledgerPath: string, backupRoot: string): void;
export function assertLedgerOutsideRoot(ledgerPath: string, backupRoot: string): Promise<void>;
