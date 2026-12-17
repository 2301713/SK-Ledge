"use client";

import LogoLoader from "@/components/LogoLoader";
import { useEffect, useMemo, useRef, useState } from "react";
import SideBar from "@/components/dashboard/SideBar";
import TopBar from "@/components/dashboard/ui/TopBar";
import PageHeader from "@/components/dashboard/ui/PageHeader";
import StatCard from "@/components/dashboard/ui/StatCard";
import { Card, CardHeader } from "@/components/dashboard/ui/Card";
import TablePager from "@/components/dashboard/ui/TablePager";
import StatusBadge from "@/components/dashboard/ui/StatusBadge";
import { supabase } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/lib/useAuthStore";
import { useRecordsSync } from "@/lib/useRecordsSync";
import { useToast } from "@/lib/useToast";
import AuditReviewModal from "@/components/coa/AuditReviewModal";
import RecordDetailsModal from "@/components/coa/RecordDetailsModal";
import { downloadTablePdf } from "@/lib/reportPdf";
import {
  AUDIT_COMPLIANCE_LABELS,
  AUDIT_STATUS_LABELS,
  type ExpenseAudit,
} from "@/lib/audits";
import {
  Download,
  ExternalLink,
  FileText,
  ShieldCheck,
  BadgeCheck,
  AlertTriangle,
  FileClock,
  Loader2,
  CircleAlert,
} from "lucide-react";

const PAGE_SIZE = 8;

export interface DisbursementItem {
  id: string;
  recordId: string | null;
  payee: string;
  category: string;
  amount: number;
  dateSubmitted: string;
  expenseDate: string | null;
  paymentDate: string | null;
  paymentReference: string | null;
  compliance: "Clean" | "Flagged" | "Pending Docs";
  brgy: string;
  purpose: string;
  txHash: string | null;
  audit: ExpenseAudit | null;
}

type StatusFilter = "all" | "Clean" | "Flagged" | "Pending Docs";

interface AuditReviewDocument {
  id: string;
  file_name: string;
  sha256: string;
}

const mapCompliance = (
  rawStatus?: string,
): DisbursementItem["compliance"] => {
  const status = (rawStatus || "Pending Docs").toLowerCase();
  if (status.includes("clean") || status.includes("approved")) return "Clean";
  if (status.includes("flag") || status.includes("rejected")) return "Flagged";
  return "Pending Docs";
};

export default function DisbursementsPage() {
  const { currentUser, isLoading, setCurrentUser, setIsLoading } =
    useAuthStore();
  const toast = useToast();
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [page, setPage] = useState(1);
  const [audits, setAudits] = useState<Record<string, ExpenseAudit>>({});
  const [selectedExpense, setSelectedExpense] =
    useState<DisbursementItem | null>(null);
  const [detailsExpense, setDetailsExpense] =
    useState<DisbursementItem | null>(null);
  const [detailAuditDocuments, setDetailAuditDocuments] = useState<
    AuditReviewDocument[]
  >([]);
  const [detailAuditDocumentsError, setDetailAuditDocumentsError] = useState<
    string | null
  >(null);
  const [isLoadingDetailAuditDocuments, setIsLoadingDetailAuditDocuments] =
    useState(false);
  const router = useRouter();

  const detailsAuditId = detailsExpense?.audit?.id ?? null;

  useEffect(() => {
    if (!detailsAuditId) {
      setDetailAuditDocuments([]);
      setDetailAuditDocumentsError(null);
      setIsLoadingDetailAuditDocuments(false);
      return;
    }

    let active = true;
    setIsLoadingDetailAuditDocuments(true);
    setDetailAuditDocumentsError(null);

    const loadDetailAuditDocuments = async () => {
      try {
        const response = await fetch(
          `/api/audits?review_id=${encodeURIComponent(detailsAuditId)}`,
        );
        const body = (await response.json().catch(() => null)) as {
          data?: { documents?: AuditReviewDocument[] };
          error?: string;
        } | null;

        if (!active) return;
        if (!response.ok) {
          throw new Error(
            body?.error || "Failed to load audit review documents.",
          );
        }
        setDetailAuditDocuments(body?.data?.documents ?? []);
      } catch (err) {
        if (active) {
          setDetailAuditDocuments([]);
          setDetailAuditDocumentsError(
            err instanceof Error
              ? err.message
              : "Failed to load audit review documents.",
          );
        }
      } finally {
        if (active) setIsLoadingDetailAuditDocuments(false);
      }
    };

    void loadDetailAuditDocuments();
    return () => {
      active = false;
    };
  }, [detailsAuditId]);
  const authAttemptedRef = useRef(false);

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
          setIsLoading(false);
          setTimeout(() => router.push("/login"), 100);
          return;
        }

        if (profileData) {
          if (profileData.role_type !== "COA") {
            console.warn("Unauthorized access: User is not a COA member.");
            setIsLoading(false);
            setTimeout(() => router.push("/unauthorized"), 100);
            return;
          }

          setCurrentUser({
            id: profileData.id,
            username: profileData.username,
            full_name: profileData.full_name || profileData.username,
            role_type: profileData.role_type as "COA",
            barangay: profileData.barangay || "No Barangay Assigned",
            email: profileData.email,
            approval_status: profileData.approval_status,
          });

          setIsLoading(false);
        } else {
          console.warn("No profile data found for user");
          setIsLoading(false);
          setTimeout(() => router.push("/login"), 100);
        }
      } catch (err) {
        console.error("Unexpected error loading profile:", err);
        setIsLoading(false);
        setTimeout(() => router.push("/login"), 100);
      }
    };

    if (!authAttemptedRef.current) {
      authAttemptedRef.current = true;
      fetchUserProfile();
    }
  }, [setCurrentUser, setIsLoading, router]);

  const {
    records,
    isLoading: isDataLoading,
    error,
    lastSyncedAt,
  } = useRecordsSync({
    type: "expense",
    enabled: Boolean(currentUser),
    limit: 500,
  });

  useEffect(() => {
    if (!currentUser) return;

    let cancelled = false;

    const loadAudits = async () => {
      try {
        const { data, error: auditsError } = await supabase
          .from("expense_audits")
          .select("id, expense_id, reviewed_by, status, findings, created_at")
          .order("created_at", { ascending: false })
          .limit(500);

        if (auditsError) {
          throw new Error(auditsError.message);
        }

        const latestByExpense: Record<string, ExpenseAudit> = {};
        for (const audit of (data ?? []) as ExpenseAudit[]) {
          if (!latestByExpense[audit.expense_id]) {
            latestByExpense[audit.expense_id] = audit;
          }
        }

        if (!cancelled) {
          setAudits(latestByExpense);
        }
      } catch (err) {
        console.error("Failed to load expense audits:", err);
      }
    };

    void loadAudits();

    return () => {
      cancelled = true;
    };
  }, [currentUser]);

  const disbursements = useMemo<DisbursementItem[]>(() => {
    return records.map((item): DisbursementItem => {
      const rawAmount =
        typeof item.amount === "number"
          ? item.amount
          : parseFloat(String(item.amount ?? "0"));
      const pesoAmount =
        (Number.isFinite(rawAmount) ? rawAmount : 0) / 100;

      const rawDate =
        item.date_submitted ||
        item.created_at ||
        new Date().toISOString();
      const dateSubmitted = new Date(rawDate).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });

      const dvRef =
        item.dv_number ||
        item.reference_number ||
        (item.id ? `DV-${item.id.slice(0, 8).toUpperCase()}` : "DV-N/A");

      const recordId = typeof item.id === "string" ? item.id : null;
      const latestAudit = recordId ? audits[recordId] ?? null : null;

      return {
        id: dvRef,
        recordId,
        payee: item.payee || item.purpose || "N/A",
        category: item.category || "General MOOE",
        amount: pesoAmount,
        dateSubmitted,
        expenseDate:
          typeof item.expense_date === "string" ? item.expense_date : null,
        paymentDate:
          typeof item.payment_date === "string" ? item.payment_date : null,
        paymentReference:
          typeof item.payment_reference === "string"
            ? item.payment_reference
            : null,
        compliance: latestAudit
          ? AUDIT_COMPLIANCE_LABELS[latestAudit.status]
          : mapCompliance(
              typeof item.compliance_status === "string"
                ? item.compliance_status
                : undefined,
            ),
        brgy: item.barangay || "Unassigned Brgy",
        purpose: item.purpose || "No purpose recorded",
        txHash:
          typeof item.blockchain_tx_hash === "string"
            ? item.blockchain_tx_hash
            : null,
        audit: latestAudit,
      };
    });
  }, [records, audits]);

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat("en-PH", {
      style: "currency",
      currency: "PHP",
    }).format(amount);
  };

  const exportReport = () => {
    downloadTablePdf({
      fileName: `coa-pending-disbursements_${new Date().toISOString().slice(0, 10)}.pdf`,
      title: "COA Pending Disbursements",
      subtitle: [
        `Generated: ${new Date().toLocaleString("en-PH", { timeZone: "Asia/Manila" })}`,
        `${filtered.length} vouchers`,
      ],
      head: [
        "DV Reference",
        "Payee",
        "Barangay",
        "Category",
        "Amount (PHP)",
        "Submitted",
        "Expense Date",
        "Payment Date",
        "Payment Reference",
        "Documents",
        "Audit status",
        "Findings",
        "Transaction",
      ],
      rows: filtered.map((item) => [
        item.id,
        item.payee,
        item.brgy,
        item.category,
        item.amount.toFixed(2),
        item.dateSubmitted,
        item.expenseDate ?? "",
        item.paymentDate ?? "",
        item.paymentReference ?? "",
        item.compliance,
        item.audit ? AUDIT_STATUS_LABELS[item.audit.status] : "Not reviewed",
        item.audit?.findings ?? "",
        item.txHash ?? "",
      ]),
      rightAligned: [4],
    });
  };

  const cleanCount = disbursements.filter(
    (item) => item.compliance === "Clean",
  ).length;
  const flaggedCount = disbursements.filter(
    (item) => item.compliance === "Flagged",
  ).length;
  const incompleteCount = disbursements.filter(
    (item) => item.compliance === "Pending Docs",
  ).length;

  const filtered = disbursements.filter((item) => {
    const query = searchQuery.toLowerCase();
    const matchesSearch =
      item.id.toLowerCase().includes(query) ||
      item.payee.toLowerCase().includes(query) ||
      item.category.toLowerCase().includes(query) ||
      item.brgy.toLowerCase().includes(query);
    const matchesStatus =
      statusFilter === "all" || item.compliance === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paged = filtered.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  if (isLoading) return <LogoLoader />;

  if (!currentUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="max-w-md w-full bg-white rounded-4xl shadow-xl border border-border p-10 text-center">
          <div className="h-16 w-16 bg-danger/10 text-danger rounded-2xl flex items-center justify-center mx-auto mb-6">
            <span className="text-2xl">
              <CircleAlert />
            </span>
          </div>
          <h2 className="text-2xl font-black text-primary mb-3 tracking-tight">
            Access Restricted
          </h2>
          <p className="text-sm text-secondary-foreground mb-8 leading-relaxed">
            You do not have the required credentials to view COA
            Disbursements.
          </p>
          <button
            onClick={() => (window.location.href = "/login")}
            className="w-full rounded-xl bg-primary py-4 text-sm font-bold text-white transition-all hover:bg-primary/90 hover:shadow-lg hover:shadow-primary/20"
          >
            Return to Login
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col lg:flex-row gap-4 bg-background p-4 selection:bg-tertiary selection:text-primary">
      <SideBar
        userName={currentUser.full_name}
        roleType={currentUser.role_type}
        barangay={currentUser.barangay}
      />

      <main className="min-w-0 flex-1 space-y-6 py-2 animate-fadein">
        <TopBar
          userName={currentUser.full_name}
          userEmail={currentUser.email}
          searchValue={searchQuery}
          onSearchChange={(value) => {
            setSearchQuery(value);
            setPage(1);
          }}
        />

        <PageHeader
          eyebrow="Audit Ledger"
          title="Pending Disbursements"
          subtitle="Review live blockchain-verified vouchers, verify supporting documents, and conduct audit actions."
          actions={
            <button
              type="button"
              onClick={exportReport}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-white px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              Export Report
            </button>
          }
        />

        {/* STAT ROW */}
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          <StatCard
            label="Clean"
            value={cleanCount}
            icon={BadgeCheck}
            variant="brand"
            trend="Compliant vouchers"
          />
          <StatCard
            label="Flagged"
            value={flaggedCount}
            icon={AlertTriangle}
            trend="Require follow-up"
          />
          <StatCard
            label="Incomplete Docs"
            value={incompleteCount}
            icon={FileClock}
            trend="Pending documents"
          />
        </div>

        {/* QUICK FILTERS */}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ["all", "All Pending"],
              ["Clean", "Clean"],
              ["Flagged", "Flagged"],
              ["Pending Docs", "Incomplete"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => {
                setStatusFilter(key);
                setPage(1);
              }}
              className={`rounded-xl px-4 py-2 text-xs font-bold uppercase tracking-widest transition ${
                statusFilter === key
                  ? "bg-primary text-white shadow-sm"
                  : "border border-border bg-white text-secondary-foreground hover:bg-secondary"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* AUDIT TABLE */}
        <Card>
          <CardHeader
            eyebrow="Voucher Review"
            title="Disbursement Ledger"
            subtitle={
              lastSyncedAt
                ? `Live · updated ${lastSyncedAt.toLocaleTimeString()}`
                : "Latest pending disbursements awaiting audit"
            }
          />

          <div className="overflow-x-auto">
            {isDataLoading ? (
              <div className="flex flex-col items-center justify-center p-12 text-center">
                <Loader2 className="mb-3 h-8 w-8 animate-spin text-tertiary" />
                <p className="text-sm font-bold text-secondary-foreground">
                  Fetching live disbursement records...
                </p>
              </div>
            ) : error ? (
              <div className="flex flex-col items-center justify-center p-12 text-center">
                <CircleAlert className="mb-3 h-10 w-10 text-danger" />
                <p className="text-sm font-bold text-danger">{error}</p>
              </div>
            ) : (
              <>
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                      <th className="whitespace-nowrap px-4 py-3">DV Reference</th>
                      <th className="px-4 py-3">Payee / Entity</th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">Amount</th>
                      <th className="whitespace-nowrap px-4 py-3">Docs Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {paged.map((item) => (
                      <tr
                        key={item.recordId ?? item.id}
                        tabIndex={0}
                        onClick={() => setDetailsExpense(item)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            setDetailsExpense(item);
                          }
                        }}
                        className="cursor-pointer transition-colors hover:bg-secondary/50 focus:bg-secondary/50 focus:outline-none"
                      >
                        <td className="whitespace-nowrap px-4 py-4 align-middle">
                          <div className="flex items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary text-secondary-foreground">
                              <FileText className="h-4 w-4" />
                            </div>
                            <div>
                              <p className="text-sm font-bold tracking-tight text-primary-foreground">
                                {item.id}
                              </p>
                              <p className="text-[11px] font-semibold text-secondary-foreground">
                                {item.dateSubmitted}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="max-w-[240px] px-4 py-4 align-middle">
                          <p className="truncate text-sm font-bold text-primary-foreground">
                            {item.payee}
                          </p>
                          <p className="truncate text-[11px] text-secondary-foreground">
                            {item.brgy}
                          </p>
                        </td>

                        <td className="whitespace-nowrap px-4 py-4 align-middle text-right">
                          <span className="text-sm font-bold tracking-tight text-primary-foreground tabular-nums">
                            {formatCurrency(item.amount)}
                          </span>
                        </td>

                        <td className="whitespace-nowrap px-4 py-4 align-middle">
                          <StatusBadge status={item.compliance} />
                          {item.audit ? (
                            <p className="mt-1 text-[10px] font-medium text-secondary-foreground">
                              Reviewed{" "}
                              {new Date(item.audit.created_at).toLocaleDateString(
                                "en-PH",
                                { month: "short", day: "numeric" },
                              )}
                            </p>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {filtered.length === 0 && (
                  <div className="flex flex-col items-center justify-center border-t border-border p-12 text-center">
                    <ShieldCheck className="mb-3 h-10 w-10 text-secondary-foreground/30" />
                    <p className="text-sm font-bold text-secondary-foreground">
                      No disbursements match your filters.
                    </p>
                  </div>
                )}

                <TablePager
                  page={currentPage}
                  totalPages={totalPages}
                  totalItems={filtered.length}
                  pageSize={PAGE_SIZE}
                  onChange={setPage}
                  label="vouchers"
                />
              </>
            )}
          </div>
        </Card>
      </main>

      {detailsExpense ? (
        <RecordDetailsModal
          eyebrow="Disbursement voucher"
          title={detailsExpense.id}
          subtitle={`${detailsExpense.payee} · ${detailsExpense.brgy}`}
          onClose={() => setDetailsExpense(null)}
          rows={[
            { label: "Payee / Entity", value: detailsExpense.payee },
            { label: "Barangay", value: detailsExpense.brgy },
            { label: "Category", value: detailsExpense.category },
            {
              label: "Amount",
              value: formatCurrency(detailsExpense.amount),
            },
            { label: "Date submitted", value: detailsExpense.dateSubmitted },
            {
              label: "Expense date",
              value: detailsExpense.expenseDate ?? "Not recorded",
            },
            {
              label: "Payment date",
              value: detailsExpense.paymentDate ?? "Not recorded",
            },
            {
              label: "Payment reference",
              value: detailsExpense.paymentReference ?? "Not supplied",
            },
            { label: "Purpose", value: detailsExpense.purpose },
            {
              label: "Documents",
              value: <StatusBadge status={detailsExpense.compliance} />,
            },
            {
              label: "Audit status",
              value: detailsExpense.audit
                ? AUDIT_STATUS_LABELS[detailsExpense.audit.status]
                : "Not reviewed",
            },
            {
              label: "Findings",
              value: detailsExpense.audit?.findings || "No findings recorded",
            },
            ...(detailsExpense.audit
              ? [
                  {
                    label: "Audit review documents",
                    value: isLoadingDetailAuditDocuments ? (
                      <span className="inline-flex items-center gap-2 text-secondary-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Loading…
                      </span>
                    ) : detailAuditDocumentsError ? (
                      <span className="text-danger">
                        {detailAuditDocumentsError}
                      </span>
                    ) : detailAuditDocuments.length === 0 ? (
                      <span className="text-secondary-foreground">
                        No documents attached
                      </span>
                    ) : (
                      <span className="flex flex-col items-end gap-1">
                        {detailAuditDocuments.map((document) => (
                          <a
                            key={document.id}
                            href={`/api/documents/${document.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 font-bold text-primary underline"
                          >
                            {document.file_name}
                            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                          </a>
                        ))}
                      </span>
                    ),
                  },
                ]
              : []),
            {
              label: "Blockchain",
              value: detailsExpense.txHash ? (
                <a
                  href={`https://sepolia.etherscan.io/tx/${detailsExpense.txHash}`}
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
                onClick={() => setDetailsExpense(null)}
                className="inline-flex items-center rounded-xl border border-border bg-white px-4 py-2 text-xs font-bold text-primary-foreground transition hover:bg-secondary"
              >
                Close
              </button>
              <button
                type="button"
                disabled={!detailsExpense.recordId}
                onClick={() => {
                  setSelectedExpense(detailsExpense);
                  setDetailsExpense(null);
                }}
                className="inline-flex items-center rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {detailsExpense.audit ? "Re-audit vouchers" : "Review vouchers"}
              </button>
            </>
          }
        />
      ) : null}

      {selectedExpense?.recordId ? (
        <AuditReviewModal
          expenseId={selectedExpense.recordId}
          reference={selectedExpense.id}
          payee={selectedExpense.payee}
          category={selectedExpense.category}
          amount={formatCurrency(selectedExpense.amount)}
          barangay={selectedExpense.brgy}
          purpose={selectedExpense.purpose}
          txHash={selectedExpense.txHash}
          latestAudit={selectedExpense.audit}
          onClose={() => setSelectedExpense(null)}
          onSaved={(audit) => {
            setAudits((prev) => ({ ...prev, [audit.expense_id]: audit }));
            setSelectedExpense(null);
            toast.success("Audit review recorded.");
          }}
        />
      ) : null}
    </div>
  );
}
