"use client";

import { useCallback, useEffect, useState } from "react";
import { useReadContract } from "wagmi";
import {
  CONTRACT_ADDRESS,
  LEGACY_CONTRACT_ADDRESS,
  LEGACY_SK_LEDGE_ABI,
  SK_LEDGE_ABI,
} from "@/lib/contractConfig";
import Select from "@/components/ui/Select";
import { parseExpensePurpose } from "@/lib/formatExpensePurpose";
import {
  ShieldCheck,
  RefreshCw,
  ExternalLink,
  Loader2,
  Database,
  Wallet,
  FileStack,
} from "lucide-react";

type OnChainRecord = {
  id: bigint;
  official: string;
  barangay: string;
  amount: bigint;
  timestamp: bigint;
  purpose: string;
  recordType: string;
  approved?: boolean;
  voided?: boolean;
  deployment: "Current" | "Legacy";
};

// The legacy contract returns a narrower struct; only these fields are read.
type LegacyRecord = Pick<
  OnChainRecord,
  | "id"
  | "official"
  | "barangay"
  | "amount"
  | "timestamp"
  | "purpose"
  | "recordType"
>;

const PAGE_SIZE = 10;

type VerificationRow = {
  record_type: string;
  blockchain_record_id: number | string;
  blockchain_tx_hash: string;
  contract_address: string;
};

const RECORD_TYPE_BADGE: Record<string, string> = {
  Allocation: "bg-primary/10 text-primary",
  Expense: "bg-pending/10 text-pending",
  Award: "bg-success/10 text-success",
};

/** Keeps Allocation, Expense and Award visually distinguishable. */
const recordTypeBadgeClass = (recordType: string) =>
  RECORD_TYPE_BADGE[recordType] ?? "bg-secondary text-secondary-foreground";

function RecordFilter({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-border bg-white px-3 py-2">
      <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
        {label}
      </span>
      <Select
        plain
        compact
        aria-label={label}
        value={value}
        onChange={onChange}
        wrapperClassName="w-auto"
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </Select>
    </div>
  );
}

export default function OnChainVerifier() {
  const [isExpanded, setIsExpanded] = useState(false);
  const [page, setPage] = useState(1);
  const [typeFilter, setTypeFilter] = useState("All");
  const [deploymentFilter, setDeploymentFilter] = useState("All");
  const [txHashes, setTxHashes] = useState<Record<string, string>>({});

  const {
    data: currentRecords,
    isLoading: currentLoading,
    refetch: refetchCurrent,
    isRefetching: isRefetchingCurrent,
  } = useReadContract({
    address: CONTRACT_ADDRESS as `0x${string}`,
    abi: SK_LEDGE_ABI,
    functionName: "getAllRecords",
  });

  // The legacy deployment is optional: without a configured address these
  // reads stay disabled and the explorer shows the current contract alone.
  // It needs its own ABI — an older record struct without the approval,
  // void and predecessor fields, which the current ABI cannot decode.
  const hasLegacy = Boolean(LEGACY_CONTRACT_ADDRESS);

  // Chain records expose their id but not their transaction hash, so look up
  // the mirrored ledger rows to give every record an Etherscan link.
  const loadTxHashes = useCallback(async () => {
    const addresses = [
      CONTRACT_ADDRESS,
      ...(LEGACY_CONTRACT_ADDRESS ? [LEGACY_CONTRACT_ADDRESS] : []),
    ];

    const responses = await Promise.all(
      addresses.map(async (address) => {
        try {
          const response = await fetch(
            `/api/records/verification?contract_address=${encodeURIComponent(address)}`,
            { cache: "no-store" },
          );

          if (!response.ok) return [] as VerificationRow[];

          const body = (await response.json().catch(() => null)) as {
            data?: VerificationRow[];
          } | null;

          return body?.data ?? [];
        } catch {
          return [] as VerificationRow[];
        }
      }),
    );

    const next: Record<string, string> = {};
    for (const row of responses.flat()) {
      next[
        `${row.contract_address.toLowerCase()}|${row.record_type.toLowerCase()}|${String(row.blockchain_record_id)}`
      ] = row.blockchain_tx_hash;
    }

    setTxHashes(next);
  }, []);

  useEffect(() => {
    // Defer the first load so the effect never triggers a synchronous render.
    void Promise.resolve().then(() => loadTxHashes());
  }, [loadTxHashes]);

  const txHashFor = (record: OnChainRecord) => {
    const address =
      record.deployment === "Current"
        ? CONTRACT_ADDRESS
        : LEGACY_CONTRACT_ADDRESS;

    if (!address) return undefined;

    return txHashes[
      `${address.toLowerCase()}|${record.recordType.toLowerCase()}|${String(record.id)}`
    ];
  };

  const {
    data: legacyRecords,
    isLoading: legacyLoading,
    refetch: refetchLegacy,
    isRefetching: isRefetchingLegacy,
  } = useReadContract({
    address: LEGACY_CONTRACT_ADDRESS,
    abi: LEGACY_SK_LEDGE_ABI,
    functionName: "getAllRecords",
    query: { enabled: hasLegacy },
  });

  const isLoading = currentLoading || (hasLegacy && legacyLoading);
  const isRefetching = isRefetchingCurrent || (hasLegacy && isRefetchingLegacy);
  const refetch = () => {
    refetchCurrent();
    if (hasLegacy) refetchLegacy();
  };

  const records: OnChainRecord[] = [
    ...((currentRecords as OnChainRecord[] | undefined) ?? [])
      // Voided records stay on-chain as history, but they are not live ledger
      // entries and must not inflate the explorer's totals.
      .filter((r) => !r.voided)
      .map((r) => ({
        ...r,
        deployment: "Current" as const,
      })),
    ...((legacyRecords as readonly LegacyRecord[] | undefined) ?? []).map((r) => ({
      id: r.id,
      official: r.official,
      barangay: r.barangay,
      amount: r.amount,
      timestamp: r.timestamp,
      purpose: r.purpose,
      recordType: r.recordType,
      deployment: "Legacy" as const,
    })),
  ];
  const sortedRecords = [...records].reverse();

  const typeOptions = [
    "All",
    ...Array.from(new Set(records.map((record) => record.recordType))).sort(
      (a, b) => a.localeCompare(b),
    ),
  ];
  const deploymentOptions = [
    "All",
    "Current",
    ...(hasLegacy ? ["Legacy"] : []),
  ];

  const filteredRecords = sortedRecords.filter((record) => {
    const matchesType =
      typeFilter === "All" || record.recordType === typeFilter;
    const matchesDeployment =
      deploymentFilter === "All" || record.deployment === deploymentFilter;
    return matchesType && matchesDeployment;
  });

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginatedRecords = filteredRecords.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  const totalAllocations = records.filter(
    (r: OnChainRecord) => r.recordType === "Allocation",
  ).length;
  const totalExpenses = records.filter(
    (r: OnChainRecord) => r.recordType === "Expense",
  ).length;
  const totalAmount = records.reduce(
    (sum: bigint, r: OnChainRecord) => sum + r.amount,
    BigInt(0),
  );

  const deploymentBadge = (deployment: "Current" | "Legacy") => (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
        deployment === "Current"
          ? "bg-primary/10 text-primary"
          : "bg-secondary text-secondary-foreground"
      }`}
    >
      {deployment}
    </span>
  );

  return (
    <section className="px-4 sm:px-6 mb-12">
      <div className="max-w-7xl mx-auto">
        <div className="animate-rise overflow-hidden rounded-3xl border border-border bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-16px_rgba(15,23,42,0.10)] motion-reduce:animate-none">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border px-6 py-5 sm:px-7">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-success/20 bg-success/10">
                <ShieldCheck className="h-5 w-5 text-success" />
              </div>
              <div>
                <p className="mb-0.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.15em] text-success">
                  <span className="h-1.5 w-1.5 rounded-full bg-success" />
                  Blockchain Verification
                </p>
                <h2 className="text-base font-bold text-primary-foreground">
                  On-Chain Record Explorer
                </h2>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  refetch();
                  void loadTxHashes();
                }}
                disabled={isLoading || isRefetching}
                className="flex items-center gap-1.5 rounded-xl border border-border bg-white px-3 py-2 text-xs font-bold text-primary-foreground transition-colors hover:bg-secondary disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isRefetching ? "animate-spin" : ""}`}
                />
                Refresh
              </button>
              <button
                onClick={() => {
                  setIsExpanded(!isExpanded);
                  setPage(1);
                }}
                className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white shadow-lg shadow-primary/20 transition-colors hover:bg-primary/90 active:scale-95"
              >
                {isExpanded ? "Collapse" : "View Records"}
              </button>
            </div>
          </div>

          {/* Stats Row */}
          <div className="grid grid-cols-1 gap-3 px-6 py-4 sm:grid-cols-3 sm:px-7">
            <div className="flex items-start justify-between rounded-2xl border border-border bg-secondary/30 p-4">
              <div>
                <p className="mb-1 text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                  Total Records On-Chain
                </p>
                <p className="text-2xl font-black text-primary-foreground tabular-nums">
                  {isLoading ? (
                    <Loader2 className="h-6 w-6 animate-spin text-secondary-foreground" />
                  ) : (
                    records.length
                  )}
                </p>
              </div>
              <Database className="h-5 w-5 text-primary/40" />
            </div>
            <div className="flex items-start justify-between rounded-2xl border border-border bg-secondary/30 p-4">
              <div>
                <p className="mb-1 text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                  Allocations / Expenses
                </p>
                <p className="text-2xl font-black text-primary-foreground tabular-nums">
                  {isLoading ? (
                    <Loader2 className="h-6 w-6 animate-spin text-secondary-foreground" />
                  ) : (
                    `${totalAllocations} / ${totalExpenses}`
                  )}
                </p>
              </div>
              <FileStack className="h-5 w-5 text-primary/40" />
            </div>
            <div className="flex items-start justify-between rounded-2xl border border-border bg-secondary/30 p-4">
              <div>
                <p className="mb-1 text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                  Total Tracked Amount
                </p>
                <p className="text-2xl font-black text-success tabular-nums">
                  {isLoading ? (
                    <Loader2 className="h-6 w-6 animate-spin text-secondary-foreground" />
                  ) : (
                    `₱${(Number(totalAmount) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                  )}
                </p>
              </div>
              <Wallet className="h-5 w-5 text-success/40" />
            </div>
          </div>

          {/* Expanded Records Table */}
          {isExpanded && (
            <div className="px-6 pb-5 sm:px-7">
              {!isLoading && records.length > 0 && (
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <RecordFilter
                    label="Type"
                    value={typeFilter}
                    options={typeOptions}
                    onChange={(value) => {
                      setTypeFilter(value);
                      setPage(1);
                    }}
                  />
                  <RecordFilter
                    label="Deployment"
                    value={deploymentFilter}
                    options={deploymentOptions}
                    onChange={(value) => {
                      setDeploymentFilter(value);
                      setPage(1);
                    }}
                  />
                </div>
              )}

              {isLoading ? (
                <div className="text-center py-8 text-secondary-foreground">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
                  <p className="text-sm">Loading on-chain records...</p>
                </div>
              ) : records.length === 0 ? (
                <div className="text-center py-8 text-secondary-foreground bg-secondary/40 rounded-2xl border border-border">
                  <p className="text-sm">No records found on-chain yet.</p>
                </div>
              ) : filteredRecords.length === 0 ? (
                <div className="text-center py-8 text-secondary-foreground bg-secondary/40 rounded-2xl border border-border">
                  <p className="text-sm">No records match the selected filters.</p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-border">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-secondary/40">
                        <th className="px-4 py-3 text-[10px] font-bold text-secondary-foreground uppercase tracking-wider">
                          ID
                        </th>
                        <th className="px-4 py-3 text-[10px] font-bold text-secondary-foreground uppercase tracking-wider">
                          Type
                        </th>
                        <th className="px-4 py-3 text-[10px] font-bold text-secondary-foreground uppercase tracking-wider">
                          Barangay
                        </th>
                        <th className="px-4 py-3 text-[10px] font-bold text-secondary-foreground uppercase tracking-wider">
                          Purpose
                        </th>
                        <th className="px-4 py-3 text-[10px] font-bold text-secondary-foreground uppercase tracking-wider text-right">
                          Amount
                        </th>
                        <th className="px-4 py-3 text-[10px] font-bold text-secondary-foreground uppercase tracking-wider">
                          Official
                        </th>
                        <th className="px-4 py-3 text-[10px] font-bold text-secondary-foreground uppercase tracking-wider">
                          Deployment
                        </th>
                        <th className="px-4 py-3 text-[10px] font-bold text-secondary-foreground uppercase tracking-wider">
                          Verified
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {paginatedRecords.map((record: OnChainRecord) => {
                        const parsed = parseExpensePurpose(record.purpose);
                        return (
                          <tr
                            key={`${record.deployment}-${String(record.id)}`}
                            className="hover:bg-secondary/40 transition-colors"
                          >
                            <td className="px-4 py-3 text-sm font-mono text-primary-foreground">
                              #{String(record.id)}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${recordTypeBadgeClass(record.recordType)}`}
                              >
                                {record.recordType}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-sm text-primary-foreground">
                              {record.barangay}
                            </td>
                            <td className="px-4 py-3 text-sm text-secondary-foreground max-w-50 truncate">
                              <span className="font-medium text-primary-foreground">
                                {parsed.description}
                              </span>
                              {parsed.vendor && (
                                <span className="block text-xs text-secondary-foreground">
                                  Vendor: {parsed.vendor}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-sm font-bold text-primary-foreground text-right font-mono">
                              ₱
                              {(Number(record.amount) / 100).toLocaleString(
                                undefined,
                                {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                },
                              )}
                            </td>
                            <td className="px-4 py-3 text-xs font-mono text-secondary-foreground">
                              {record.official.slice(0, 6)}...
                              {record.official.slice(-4)}
                            </td>
                            <td className="px-4 py-3">
                              {deploymentBadge(record.deployment)}
                            </td>
                            <td className="px-4 py-3">
                              {(() => {
                                const txHash = txHashFor(record);

                                return txHash ? (
                                  <a
                                    href={`https://sepolia.etherscan.io/tx/${txHash}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 rounded-full border border-primary/15 bg-primary/5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-primary transition-colors hover:border-primary/30 hover:bg-primary/10"
                                  >
                                    Verify
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-success">
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    On-Chain
                                  </span>
                                );
                              })()}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  {totalPages > 1 && (
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-secondary/20 px-4 py-3">
                      <p className="text-xs font-semibold text-secondary-foreground">
                        Showing {(currentPage - 1) * PAGE_SIZE + 1}-
                        {Math.min(currentPage * PAGE_SIZE, filteredRecords.length)}{" "}
                        of {filteredRecords.length} records
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setPage((prev) => Math.max(1, prev - 1))
                          }
                          disabled={currentPage === 1}
                          className="rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-bold text-primary-foreground transition hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Previous
                        </button>
                        <span className="text-xs font-bold tabular-nums text-secondary-foreground">
                          Page {currentPage} of {totalPages}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setPage((prev) => Math.min(totalPages, prev + 1))
                          }
                          disabled={currentPage === totalPages}
                          className="rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-bold text-primary-foreground transition hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Contract Info Footer */}
          <div className="flex flex-col justify-between gap-2 border-t border-border bg-secondary/20 px-6 py-3 sm:flex-row sm:items-center sm:px-7">
            <div className="space-y-1">
              <p className="text-[10px] text-secondary-foreground font-mono">
                Current: {CONTRACT_ADDRESS}
              </p>
              {hasLegacy && (
                <p className="text-[10px] text-secondary-foreground font-mono">
                  Legacy: {LEGACY_CONTRACT_ADDRESS}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="text-[10px] text-secondary-foreground font-semibold uppercase tracking-widest">
                {hasLegacy
                  ? "Aggregated across both deployments"
                  : "Current deployment only"}
              </span>
              <a
                href={`https://sepolia.etherscan.io/address/${CONTRACT_ADDRESS}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-[10px] text-primary hover:text-primary/80 font-medium transition-colors"
              >
                View on Etherscan
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
