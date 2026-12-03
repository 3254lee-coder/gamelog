import type { SupabaseClient } from "@supabase/supabase-js";
export function withWithdrawalExecutionLock<T>(ledgerPath: string, action: () => Promise<T>): Promise<T>;
export function isWithdrawalAuthAccountMissing(db: SupabaseClient, member: string): Promise<boolean>;
export function processVerifiedWithdrawal(db: SupabaseClient, member: string, maxBatches?: number, onPrepared?: () => Promise<void>): Promise<boolean>;
export function processWitnessedWithdrawal(db: SupabaseClient, member: string, maxBatches: number, recordWitness: () => Promise<void>): Promise<boolean>;
