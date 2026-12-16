import apiClient from "./apiClient";

export interface SyncRecordPayload {
  type: "expense" | "allocation" | "award";
  blockchain_tx_hash: string;
  contract_address: string;
  official_address: string;
  barangay: string;
  amount: number;
  purpose: string;
  /** Award project, or the ABYIP project an expense is attributed to. */
  project_id?: string;
  /** Expense category, persisted so ABYIP reporting does not rely on fallbacks. */
  category?: string;
  /** Off-chain user-entered expense date (YYYY-MM-DD); required for expenses. */
  expense_date?: string;
  /** Optional off-chain payment date (YYYY-MM-DD). */
  payment_date?: string;
  /** Optional cheque number or other payment reference. */
  payment_reference?: string;
}

export function syncRecord(payload: SyncRecordPayload) {
  return apiClient.post("/api/sync-record", payload);
}

/**
 * Pulls authoritative approval/void state from the contract into the reporting
 * tables. Best-effort: the chain remains the source of truth.
 */
export function reconcileLedger() {
  return apiClient.post("/api/reconcile-ledger", {});
}

export interface LedgerSyncGap {
  id: number;
  recordType: string;
  official: string;
  reason: "unsupported_record_type" | "official_not_bound";
  firstSeenAt: string;
  lastSeenAt: string;
}

/** On-chain records the reporting tables could not mirror, persisted server-side. */
export function getSyncGaps() {
  return apiClient.get("/api/reconcile-ledger");
}