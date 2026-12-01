"use client";

import LogoLoader from "@/components/LogoLoader";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import SideBar from "@/components/dashboard/SideBar";
import TopBar from "@/components/dashboard/ui/TopBar";
import PageHeader from "@/components/dashboard/ui/PageHeader";
import { Card, CardHeader } from "@/components/dashboard/ui/Card";
import { supabase } from "@/lib/supabase";
import { useAuthStore } from "@/lib/useAuthStore";
import { useRecordsSync } from "@/lib/useRecordsSync";
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ExternalLink,
  Loader2,
  ReceiptText,
  Trophy,
} from "lucide-react";

interface ProjectRow {
  id: string;
  name: string | null;
  budget: number;
  barangay: string | null;
  winning_bidder_name: string | null;
}

type RecordTypeFilter = "all" | "allocation" | "expense" | "award";

const RECORD_TYPE_FILTERS: { value: RecordTypeFilter; label: string }[] = [
  { value: "all", label: "All Records" },
  { value: "allocation", label: "Allocations" },
  { value: "expense", label: "Expenses" },
  { value: "award", label: "Awards" },
];

const AWARD_PAGE_SIZE = 5;
const TRANSACTION_PAGE_SIZE = 8;

function Pager({
  page,
  totalPages,
  onChange,
  label,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  label: string;
}) {
  if (totalPages <= 1) return null;

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
      <p className="text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
        {label} · Page {page} of {totalPages}
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onChange(Math.max(1, page - 1))}
          disabled={page === 1}
          className="inline-flex items-center gap-1 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-bold text-primary-foreground transition hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Previous
        </button>
        <button
          type="button"
          onClick={() => onChange(Math.min(totalPages, page + 1))}
          disabled={page === totalPages}
          className="inline-flex items-center gap-1 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-bold text-primary-foreground transition hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export default function CoaRecordsPage() {
  const router = useRouter();
  const { currentUser, isLoading, setCurrentUser, setIsLoading } =
    useAuthStore();
  const authAttemptedRef = useRef(false);

  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [recordTypeFilter, setRecordTypeFilter] =
    useState<RecordTypeFilter>("all");
  const [awardPage, setAwardPage] = useState(1);
  const [transactionPage, setTransactionPage] = useState(1);

  const { records, isLoading: isRecordsLoading } = useRecordsSync({
    enabled: Boolean(currentUser),
    limit: 500,
  });

  useEffect(() => {
    const fetchUserProfile = async () => {
      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          router.push("/login");
          return;
        }

        const { data: profileData, error: profileError } = await supabase
          .from("profiles")
          .select(
            "id, username, full_name, role_type, barangay, email, approval_status",
          )
          .eq("id", user.id)
          .single();

        if (profileError || !profileData) {
          setIsLoading(false);
          router.push("/login");
          return;
        }

        if (profileData.role_type !== "COA") {
          setIsLoading(false);
          router.push("/unauthorized");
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
      } catch (err) {
        console.error("Unexpected error loading profile:", err);
        setIsLoading(false);
        router.push("/login");
      } finally {
        setIsLoading(false);
      }
    };

    if (!authAttemptedRef.current) {
      authAttemptedRef.current = true;
      fetchUserProfile();
    }
  }, [router, setCurrentUser, setIsLoading]);

  useEffect(() => {
    if (!currentUser) return;

    let active = true;

    const fetchProjects = async () => {
      const { data, error } = await supabase
        .from("projects")
        .select("id, name, budget, barangay, winning_bidder_name");

      if (!active) return;

      if (error) {
        console.error("Error fetching award winners:", error.message);
        return;
      }

      setProjects(
        (data ?? []).map((project) => ({
          id: String(project.id),
          name: project.name ?? null,
          budget: Number(project.budget) || 0,
          barangay: project.barangay ?? null,
          winning_bidder_name: project.winning_bidder_name ?? null,
        })),
      );
    };

    void fetchProjects();

    return () => {
      active = false;
    };
  }, [currentUser]);

  const awardWinners = useMemo(
    () => projects.filter((project) => Boolean(project.winning_bidder_name)),
    [projects],
  );

  const filteredRecords = useMemo(() => {
    const matching = records.filter(
      (record) =>
        recordTypeFilter === "all" || record.record_type === recordTypeFilter,
    );
    return [...matching].reverse();
  }, [records, recordTypeFilter]);

  const awardPages = Math.max(
    1,
    Math.ceil(awardWinners.length / AWARD_PAGE_SIZE),
  );
  const currentAwardPage = Math.min(awardPage, awardPages);
  const visibleAwards = awardWinners.slice(
    (currentAwardPage - 1) * AWARD_PAGE_SIZE,
    currentAwardPage * AWARD_PAGE_SIZE,
  );

  const transactionPages = Math.max(
    1,
    Math.ceil(filteredRecords.length / TRANSACTION_PAGE_SIZE),
  );
  const currentTransactionPage = Math.min(transactionPage, transactionPages);
  const visibleRecords = filteredRecords.slice(
    (currentTransactionPage - 1) * TRANSACTION_PAGE_SIZE,
    currentTransactionPage * TRANSACTION_PAGE_SIZE,
  );

  const formatCurrency = (amount: number) =>
    new Intl.NumberFormat("en-PH", {
      style: "currency",
      currency: "PHP",
    }).format(amount);

  if (isLoading) return <LogoLoader />;

  if (!currentUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="max-w-md w-full bg-white rounded-4xl shadow-xl border border-border p-10 text-center">
          <div className="h-16 w-16 bg-danger/10 text-danger rounded-2xl flex items-center justify-center mx-auto mb-6">
            <CircleAlert className="h-7 w-7" />
          </div>
          <h2 className="text-2xl font-black text-primary mb-3 tracking-tight">
            Access Restricted
          </h2>
          <p className="text-sm text-secondary-foreground mb-8 leading-relaxed">
            You do not have the required credentials to view COA records.
          </p>
          <button
            onClick={() => (window.location.href = "/login")}
            className="w-full rounded-xl bg-primary py-4 text-sm font-bold text-white transition-all hover:bg-primary/90"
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
          hideSearch
        />

        <PageHeader
          eyebrow="Commission on Audit"
          title="Records & Awards"
          subtitle="Award winners and ledger transactions across all barangays, with on-chain verification links."
        />

        {/* AWARD WINNERS */}
        <Card>
          <CardHeader
            eyebrow="Procurement"
            title="Award Winners"
            subtitle={`Projects awarded to a winning bidder by SK Chairpersons${
              awardWinners.length > 0
                ? ` · ${awardWinners.length} total`
                : ""
            }.`}
          />

          <div className="space-y-3">
            {awardWinners.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <Trophy className="h-9 w-9 text-secondary-foreground/30" />
                <p className="text-sm font-bold text-secondary-foreground">
                  No award winners yet.
                </p>
                <p className="text-xs text-secondary-foreground">
                  Awarded bids will appear here for audit review.
                </p>
              </div>
            ) : (
              visibleAwards.map((project) => (
                <div
                  key={project.id}
                  className="flex items-start gap-3 rounded-xl border border-border bg-secondary/30 p-3"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-tertiary/20 text-tertiary">
                    <Trophy className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-primary-foreground">
                      {project.name || "Untitled project"}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-secondary-foreground">
                      Winner:{" "}
                      <span className="font-bold text-primary-foreground">
                        {project.winning_bidder_name}
                      </span>
                      {project.barangay ? ` · ${project.barangay}` : ""}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm font-bold tabular-nums text-primary-foreground">
                    {formatCurrency(project.budget)}
                  </span>
                </div>
              ))
            )}
          </div>

          <Pager
            page={currentAwardPage}
            totalPages={awardPages}
            onChange={setAwardPage}
            label={`${awardWinners.length} award${awardWinners.length === 1 ? "" : "s"}`}
          />
        </Card>

        {/* LEDGER TRANSACTIONS */}
        <Card>
          <CardHeader
            eyebrow="Ledger"
            title="Transactions"
            subtitle="Filter the recorded transactions by allocation, expense, or award."
          />

          <div className="mb-4 flex flex-wrap items-center gap-2">
            {RECORD_TYPE_FILTERS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  setRecordTypeFilter(option.value);
                  setTransactionPage(1);
                }}
                className={`rounded-xl px-3 py-1.5 text-[11px] font-bold uppercase tracking-widest transition ${
                  recordTypeFilter === option.value
                    ? "bg-primary text-white shadow-sm"
                    : "border border-border bg-white text-secondary-foreground hover:bg-secondary"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            {isRecordsLoading ? (
              <div className="flex items-center justify-center gap-3 py-10 text-secondary-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
                <p className="text-sm">Loading ledger records...</p>
              </div>
            ) : filteredRecords.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <ReceiptText className="h-9 w-9 text-secondary-foreground/30" />
                <p className="text-sm font-bold text-secondary-foreground">
                  No records match this filter.
                </p>
              </div>
            ) : (
              visibleRecords.map((record, index) => (
                <div
                  key={
                    record.id ??
                    `${record.record_type}-${record.created_at ?? index}`
                  }
                  className="flex items-center gap-3 rounded-xl border border-border bg-secondary/30 p-3"
                >
                  <span
                    className={`inline-flex shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                      record.record_type === "allocation"
                        ? "bg-primary/10 text-primary"
                        : record.record_type === "expense"
                          ? "bg-tertiary/30 text-primary-foreground"
                          : "bg-success/10 text-success"
                    }`}
                  >
                    {record.record_type}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-primary-foreground">
                      {record.purpose || record.payee || "Untitled record"}
                    </p>
                    <p className="truncate text-[11px] text-secondary-foreground">
                      {record.barangay || "Unassigned"}
                      {record.created_at
                        ? ` · ${new Date(
                            record.created_at,
                          ).toLocaleDateString("en-PH", {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })}`
                        : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-sm font-bold tabular-nums text-primary-foreground">
                      {formatCurrency(Number(record.amount) / 100)}
                    </span>
                    {typeof record.blockchain_tx_hash === "string" &&
                    record.blockchain_tx_hash ? (
                      <a
                        href={`https://sepolia.etherscan.io/tx/${record.blockchain_tx_hash}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Verify transaction on Etherscan"
                        aria-label="Verify transaction on Etherscan"
                        className="rounded-lg p-1 text-secondary-foreground transition hover:bg-primary/5 hover:text-primary"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>

          <Pager
            page={currentTransactionPage}
            totalPages={transactionPages}
            onChange={setTransactionPage}
            label={`${filteredRecords.length} record${
              filteredRecords.length === 1 ? "" : "s"
            }`}
          />
        </Card>
      </main>
    </div>
  );
}
