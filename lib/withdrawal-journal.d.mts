import type { SupabaseClient } from "@supabase/supabase-js";

export const withdrawalJournalBucket: "lt-withdrawal-recovery";
export function createWithdrawalJournal(
  storage: SupabaseClient["storage"] | null, scope: string, generation: string, key: Buffer,
): {
  initialize(): Promise<void>;
  exportRecovery(): Promise<{ contents: string; revision: string }>;
  verifyRecovery(source: string, expectedRevision: string): { count: number; revision: string; contains(member: string): boolean };
  drain(db: SupabaseClient, limit?: number): Promise<{ completed: number; deferred: number }>;
};
