"use client";

import LogoLoader from "@/components/LogoLoader";
import { useState, useEffect, useMemo } from "react";
import SideBar from "@/components/dashboard/SideBar";
import TopBar from "@/components/dashboard/ui/TopBar";
import PageHeader from "@/components/dashboard/ui/PageHeader";
import StatCard from "@/components/dashboard/ui/StatCard";
import { Card, CardHeader } from "@/components/dashboard/ui/Card";
import TablePager from "@/components/dashboard/ui/TablePager";
import StatusBadge from "@/components/dashboard/ui/StatusBadge";
import { supabase } from "@/lib/supabase";
import { UserAccount } from "../types";
import { Check, CheckSquare, ClipboardList, FileText, Loader2, ShieldCheck, ExternalLink } from "lucide-react";
import RecordDocumentsModal from "@/components/coa/RecordDocumentsModal";
import RecordDetailsModal from "@/components/coa/RecordDetailsModal";
import { useAuthStore } from "@/lib/useAuthStore";
import { useRouter } from "next/navigation";
import {
  useReadContract,
  useWriteContract,
  useWaitForTransactionReceipt,
  useAccount,
  useChainId,
  useSwitchChain,
} from "wagmi";
import { sepolia } from "wagmi/chains";
import { CONTRACT_ADDRESS, SK_LEDGE_ABI } from "@/lib/contractConfig";
import { ConnectButton } from "@/components/ConnectButton";
import { useToast } from "@/lib/useToast";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import { useRecordsSync } from "@/lib/useRecordsSync";

type OnChainRecord = {
  id: bigint;
  official: string;
  barangay: string;
  amount: bigint;
  timestamp: bigint;
  purpose: string;
  recordType: string;
  approved: boolean;
  approvedBy: string;
};

const RECORD_PAGE_SIZE = 8;

const FILTERS: { value: "all" | "pending" | "approved"; label: string }[] = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Confirmed" },
];

export default function ApprovalsPage() {
  const {
    currentUser,
    isLoading,
    setCurrentUser,
    setIsLoading,
    setUserProfile,
  } = useAuthStore();
  const router = useRouter();
  const toast = useToast();

  const { isConnected, address } = useAccount();
  const chainId = useChainId();
  const { switchChain } = useSwitchChain();
  const {
    data: hash,
    isPending: isWritePending,
    isError: isWriteError,
    error: writeError,
    writeContract,
  } = useWriteContract();
  const { isLoading: isTxConfirming, isSuccess: isTxSuccess } =
    useWaitForTransactionReceipt({ hash });

  // Read all records from contract
  const {
    data: allRecords,
    isLoading: recordsLoading,
    refetch,
  } = useReadContract({
    address: CONTRACT_ADDRESS as `0x${string}`,
    abi: SK_LEDGE_ABI,
    functionName: "getAllRecords",
  });

  const { data: isApprover } = useReadContract({
    address: CONTRACT_ADDRESS as `0x${string}`,
    abi: SK_LEDGE_ABI,
    functionName: "isApprover",
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address) && chainId === sepolia.id },
  });

  const [filter, setFilter] = useState<"all" | "pending" | "approved">("all");
  const [page, setPage] = useState(1);
  const [actionLoading, setActionLoading] = useState<number | null>(null); // record ID being processed
  const [userBarangay, setUserBarangay] = useState<string | null>(null);
  const [documentsRecord, setDocumentsRecord] = useState<OnChainRecord | null>(
    null,
  );
  const [detailsRecordId, setDetailsRecordId] = useState<number | null>(null);

  const { records: ledgerRecords } = useRecordsSync({
    enabled: Boolean(currentUser),
    limit: 500,
  });

  // Chain records expose their id but not the transaction hash, so match the
  // mirrored Supabase row to build an Etherscan verification link.
  const txHashByRecord = useMemo(() => {
    const map = new Map<string, string>();

    for (const record of ledgerRecords) {
      const recordId = record.blockchain_record_id;
      const txHash = record.blockchain_tx_hash;
      if (
        (typeof recordId !== "number" && typeof recordId !== "string") ||
        typeof txHash !== "string" ||
        !txHash
      ) {
        continue;
      }

      map.set(`${record.record_type}-${String(recordId)}`, txHash);
    }

    return map;
  }, [ledgerRecords]);

  useEffect(() => {
    const fetchUserProfile = async () => {
      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          console.error("No active user session found.");
          router.push("/login");
          return;
        }

        const { data: profileData, error: profileError } = await supabase
          .from("profiles")
          .select(
            "id, username, role_type, full_name, barangay, email, approval_status",
          )
          .eq("id", user.id)
          .single();

        if (profileError) {
          console.error("Error fetching profile:", profileError.message);
          return;
        }

        if (profileData) {
          if (profileData.role_type !== "COA") {
            console.warn("Unauthorized access: User is not a COA member.");
            router.push("/unauthorized");
            return;
          }

          const profile = {
            id: profileData.id,
            username: profileData.username,
            full_name: profileData.full_name || profileData.username,
            role_type: profileData.role_type,
            barangay: profileData.barangay || "No Barangay Assigned",
            email: profileData.email,
            approval_status: profileData.approval_status,
          };

          setCurrentUser(profile as UserAccount);
          setUserProfile(profile);
          const rawBarangay = profileData.barangay;
          setUserBarangay(
            rawBarangay &&
              !["N/A", "No Barangay Assigned", "None"].includes(rawBarangay)
              ? canonicalizeBarangay(rawBarangay) ?? rawBarangay
              : null,
          );
        }
      } catch (err) {
        console.error("Unexpected error loading profile:", err);
      } finally {
        setIsLoading(false);
      }
    };

    fetchUserProfile();
  }, [router, setCurrentUser, setIsLoading, setUserProfile]);

  const records = (allRecords as OnChainRecord[] | undefined) ?? [];
  const canonicalUserBarangay = userBarangay
    ? canonicalizeBarangay(userBarangay)
    : null;

  // Filter by barangay (COA user's barangay from profile)
  const barangayRecords =
    userBarangay !== null
      ? canonicalUserBarangay
        ? records.filter(
            (record) =>
              canonicalizeBarangay(record.barangay) === canonicalUserBarangay,
          )
        : []
      : records;

  // Filter by status
  const filteredRecords = barangayRecords.filter((r) => {
    if (filter === "pending") return !r.approved;
    if (filter === "approved") return r.approved;
    return true;
  });

  // Newest records first, then paginated so the table never grows unbounded.
  const orderedRecords = [...filteredRecords].reverse();
  const totalPages = Math.max(
    1,
    Math.ceil(orderedRecords.length / RECORD_PAGE_SIZE),
  );
  const currentPage = Math.min(page, totalPages);
  const pagedRecords = orderedRecords.slice(
    (currentPage - 1) * RECORD_PAGE_SIZE,
    currentPage * RECORD_PAGE_SIZE,
  );

  // Read the modal record from the live list so it reflects a confirmation as
  // soon as the chain refetches.
  const detailsRecord =
    detailsRecordId === null
      ? null
      : (records.find((record) => Number(record.id) === detailsRecordId) ??
        null);

  const pendingCount = barangayRecords.filter((r) => !r.approved).length;
  const approvedCount = barangayRecords.filter((r) => r.approved).length;

  // Only wallets on the contract's auditor allowlist can confirm records.
  const canApprove = isApprover === true;

  const isWrongNetwork = chainId !== sepolia.id;

  const handleConfirm = (recordId: number) => {
    if (!isConnected) return;
    if (chainId !== sepolia.id) {
      switchChain({ chainId: sepolia.id });
      return;
    }
    if (!canApprove) return;
    setActionLoading(recordId);
    writeContract({
      address: CONTRACT_ADDRESS as `0x${string}`,
      abi: SK_LEDGE_ABI,
      functionName: "confirmRecord",
      args: [BigInt(recordId)],
    });
  };

  // Refetch after tx confirms
  useEffect(() => {
    if (isTxSuccess) {
      refetch();
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setActionLoading(null);
      toast.success("Record confirmed on-chain.");
    }
  }, [isTxSuccess, refetch, toast]);

  // Reset loading + show error if the tx fails
  useEffect(() => {
    if (isWriteError) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setActionLoading(null);
      toast.error(
        writeError?.message ?? "Transaction failed. Please try again.",
      );
    }
  }, [isWriteError, writeError, toast]);

  if (isLoading) return <LogoLoader />;

  return (
    <div className="flex min-h-screen flex-col lg:flex-row gap-4 bg-background p-4 selection:bg-tertiary selection:text-primary">
      {currentUser && (
        <SideBar
          userName={currentUser.full_name}
          roleType={currentUser.role_type}
          barangay={currentUser.barangay}
        />
      )}

      <main className="min-w-0 flex-1 space-y-6 py-2 animate-fadein">
        <TopBar
          userName={currentUser?.full_name ?? "COA Official"}
          userEmail={currentUser?.email}
          hideSearch
        />

        <PageHeader
          eyebrow="Commission on Audit"
          title="Confirmations"
          subtitle="Management ledger & expenditure oversight — confirm submitted records awaiting COA review."
        />

        {/* STAT ROW */}
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          <StatCard
            label="Total Pending"
            value={pendingCount}
            icon={ClipboardList}
            variant="brand"
            trend="Awaiting COA review"
          />
          <StatCard
            label="Confirmed"
            value={approvedCount}
            icon={CheckSquare}
            trend="Released to the ledger"
          />
          <StatCard
            label="Total Records"
            value={barangayRecords.length}
            icon={Check}
            trend={`In ${userBarangay ?? "all barangays"} queue`}
          />
        </div>

        {/* APPROVALS TABLE */}
        <Card>
          <CardHeader
            eyebrow="On-Chain Review"
            title="Latest Submissions"
            subtitle="Live records pulled from the Sepolia ledger"
          />

          {!isConnected ? (
            <div className="flex flex-col items-center gap-4 px-6 py-16 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-secondary">
                <ShieldCheck className="h-6 w-6 text-primary" />
              </div>
              <div>
                <p className="text-sm font-bold text-primary-foreground">
                  Connect your wallet to review approvals
                </p>
                <p className="mt-1 text-xs text-secondary-foreground">
                  Approve/reject actions are signed and recorded on the Sepolia
                  testnet.
                </p>
              </div>
              <ConnectButton />
            </div>
          ) : isWrongNetwork ? (
            <div className="flex flex-col items-center gap-4 px-6 py-16 text-center">
              <p className="text-sm font-bold text-danger">
                Wrong network detected
              </p>
              <p className="text-xs text-secondary-foreground">
                Switch to Sepolia to read and authorize on-chain records.
              </p>
              <button
                onClick={() => switchChain({ chainId: sepolia.id })}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-[11px] font-bold uppercase tracking-widest text-white shadow-sm transition-colors hover:bg-primary/90"
              >
                Switch to Sepolia
              </button>
            </div>
          ) : (
            <>
              {/* FILTER TABS */}
              <div className="flex flex-wrap items-center gap-2 pt-2">
                {FILTERS.map((f) => (
                  <button
                    key={f.value}
                    onClick={() => {
                      setFilter(f.value);
                      setPage(1);
                    }}
                    className={`rounded-full px-4 py-1.5 text-[11px] font-bold uppercase tracking-widest transition-colors ${
                      filter === f.value
                        ? "bg-primary text-white shadow-sm"
                        : "bg-secondary text-secondary-foreground hover:bg-secondary/70"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="overflow-x-auto">
                {recordsLoading ? (
                  <div className="flex flex-col items-center gap-3 px-6 py-16 text-secondary-foreground">
                    <Loader2 className="h-6 w-6 animate-spin" />
                    <p className="text-sm">Loading on-chain records...</p>
                  </div>
                ) : filteredRecords.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
                    <p className="text-sm font-bold text-primary-foreground">
                      No records found
                    </p>
                    <p className="text-xs text-secondary-foreground">
                      {barangayRecords.length === 0
                        ? `No records found for ${userBarangay ?? "your barangay"} yet.`
                        : "No records match the selected filter."}
                    </p>
                  </div>
                ) : (
                  <table className="w-full min-w-[720px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                        <th className="whitespace-nowrap px-4 py-3">Reference</th>
                        <th className="px-4 py-3">Purpose</th>
                        <th className="whitespace-nowrap px-4 py-3 text-right">Amount</th>
                        <th className="whitespace-nowrap px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {pagedRecords.map((record) => (
                        <tr
                          key={Number(record.id)}
                          tabIndex={0}
                          onClick={() => setDetailsRecordId(Number(record.id))}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              setDetailsRecordId(Number(record.id));
                            }
                          }}
                          className="cursor-pointer transition-colors hover:bg-secondary/50 focus:bg-secondary/50 focus:outline-none"
                        >
                          <td className="whitespace-nowrap px-4 py-4 align-middle">
                            <p className="font-mono text-sm">#{String(record.id)}</p>
                            <span
                              className={`mt-1 inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                record.recordType === "Allocation"
                                  ? "bg-primary/10 text-primary"
                                  : record.recordType === "Expense"
                                    ? "bg-tertiary/30 text-primary-foreground"
                                    : "bg-secondary text-secondary-foreground"
                              }`}
                            >
                              {record.recordType}
                            </span>
                          </td>
                          <td className="max-w-[260px] px-4 py-4 align-middle">
                            <p className="truncate text-sm">{record.purpose}</p>
                            <p className="truncate text-[11px] text-secondary-foreground">
                              {record.barangay}
                            </p>
                          </td>
                          <td className="whitespace-nowrap px-4 py-4 align-middle text-right font-mono text-sm font-bold">
                            ₱
                            {(Number(record.amount) / 100).toLocaleString(
                              undefined,
                              { minimumFractionDigits: 2, maximumFractionDigits: 2 },
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-4 align-middle">
                            <StatusBadge status={record.approved ? "Confirmed" : "Pending"} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <TablePager
                page={currentPage}
                totalPages={totalPages}
                totalItems={orderedRecords.length}
                pageSize={RECORD_PAGE_SIZE}
                onChange={setPage}
                label="records"
              />

              <div className="mt-4 flex items-center justify-between gap-3">
                <p className="text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                  sk-ledge // Internal Audit
                </p>
                <a
                  href={`https://sepolia.etherscan.io/address/${CONTRACT_ADDRESS}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-[10px] font-medium text-primary transition-colors hover:text-primary/80"
                >
                  View on Etherscan
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </>
          )}
        </Card>
      </main>

      {detailsRecord
        ? (() => {
            const txHash = txHashByRecord.get(
              `${detailsRecord.recordType.toLowerCase()}-${String(detailsRecord.id)}`,
            );
            const isBusy =
              actionLoading === Number(detailsRecord.id) ||
              isWritePending ||
              isTxConfirming;

            return (
              <RecordDetailsModal
                eyebrow="On-chain record"
                title={`Record #${String(detailsRecord.id)}`}
                subtitle={`${detailsRecord.recordType} · ${detailsRecord.barangay}`}
                onClose={() => setDetailsRecordId(null)}
                rows={[
                  { label: "Record type", value: detailsRecord.recordType },
                  { label: "Barangay", value: detailsRecord.barangay },
                  { label: "Purpose", value: detailsRecord.purpose },
                  {
                    label: "Amount",
                    value: `₱${(Number(detailsRecord.amount) / 100).toLocaleString(
                      undefined,
                      {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      },
                    )}`,
                  },
                  {
                    label: "Official wallet",
                    value: (
                      <span className="break-all font-mono text-xs">
                        {detailsRecord.official}
                      </span>
                    ),
                  },
                  {
                    label: "Status",
                    value: (
                      <StatusBadge
                        status={
                          detailsRecord.approved ? "Confirmed" : "Pending"
                        }
                      />
                    ),
                  },
                  {
                    label: "Blockchain",
                    value: txHash ? (
                      <a
                        href={`https://sepolia.etherscan.io/tx/${txHash}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-bold text-primary underline"
                      >
                        View transaction
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    ) : (
                      <span className="text-secondary-foreground">
                        Not synced to a transaction
                      </span>
                    ),
                  },
                ]}
                actions={
                  <>
                    <button
                      type="button"
                      onClick={() => setDocumentsRecord(detailsRecord)}
                      className="inline-flex items-center gap-2 rounded-xl border border-border bg-white px-4 py-2 text-xs font-bold text-primary-foreground transition hover:bg-secondary"
                    >
                      <FileText className="h-4 w-4" />
                      View documents
                    </button>
                    {canApprove ? (
                      detailsRecord.approved ? (
                        <span className="text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                          Confirmed
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleConfirm(Number(detailsRecord.id))}
                          disabled={isBusy}
                          className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-primary/90 disabled:opacity-50"
                        >
                          {actionLoading === Number(detailsRecord.id) ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            "Confirm on-chain"
                          )}
                        </button>
                      )
                    ) : (
                      <span className="text-[10px] italic text-secondary-foreground">
                        COA auditor only
                      </span>
                    )}
                  </>
                }
              />
            );
          })()
        : null}

      {documentsRecord ? (
        <RecordDocumentsModal
          recordType={documentsRecord.recordType.toLowerCase()}
          blockchainRecordId={Number(documentsRecord.id)}
          reference={`Record #${String(documentsRecord.id)}`}
          barangay={documentsRecord.barangay}
          onClose={() => setDocumentsRecord(null)}
        />
      ) : null}
    </div>
  );
}
