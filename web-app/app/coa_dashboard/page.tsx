"use client";

import LogoLoader from "@/components/LogoLoader";
import { useEffect, useMemo, useRef, useState } from "react";
import { useReadContract, useReadContracts } from "wagmi";
import type { ContractFunctionParameters } from "viem";
import { CONTRACT_ADDRESS, SK_LEDGE_ABI } from "@/lib/contractConfig";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import {
  BATANGAS_DISTRICT_NUMBERS,
  districtForBarangay,
  districtForMunicipality,
  splitCanonicalBarangay,
} from "@/lib/batangasDistricts";
import { sumAmountCentavos } from "@/lib/records";
import { useRecordsSync } from "@/lib/useRecordsSync";
import SideBar from "@/components/dashboard/SideBar";
import TopBar from "@/components/dashboard/ui/TopBar";
import PageHeader from "@/components/dashboard/ui/PageHeader";
import StatCard from "@/components/dashboard/ui/StatCard";
import AccountsBarChart from "@/components/dashboard/ui/AccountsBarChart";
import { Card, CardHeader } from "@/components/dashboard/ui/Card";
import { supabase } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/lib/useAuthStore";
import {
  CheckSquare,
  FileText,
  TrendingUp,
  AlertCircle,
  Wallet,
  BadgeCheck,
  PiggyBank,
  CircleAlert,
  Trophy,
  Building2,
  ReceiptText,
  Loader2,
  ExternalLink,
} from "lucide-react";

type OnChainRecord = {
  id: bigint;
  barangay: string;
  amount: bigint;
  timestamp: bigint;
  recordType: string;
  approved: boolean;
};

interface ProjectRow {
  id: string;
  name: string | null;
  budget: number;
  barangay: string | null;
  winning_bidder_name: string | null;
  status: string | null;
}

interface RegisteredBarangay {
  name: string;
  municipality: string;
  district: number | null;
}

interface BarangayOption {
  canonical: string;
  name: string;
  municipality: string;
  district: number | null;
  isRegistered: boolean;
}

type RecordTypeFilter = "all" | "allocation" | "expense" | "award";

const RECORD_TYPE_FILTERS: { value: RecordTypeFilter; label: string }[] = [
  { value: "all", label: "All Records" },
  { value: "allocation", label: "Allocations" },
  { value: "expense", label: "Expenses" },
  { value: "award", label: "Awards" },
];

const URGENT_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const URGENT_CUTOFF_MS = Date.now() - URGENT_AGE_MS;

export default function COADashboard() {
  const { currentUser, isLoading, setCurrentUser, setIsLoading } =
    useAuthStore();
  const router = useRouter();
  const authAttemptedRef = useRef(false);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [registeredBarangays, setRegisteredBarangays] = useState<
    RegisteredBarangay[]
  >([]);
  const [officialBarangays, setOfficialBarangays] = useState<string[]>([]);
  const [districtFilter, setDistrictFilter] = useState<"all" | number>("all");
  const [recordTypeFilter, setRecordTypeFilter] =
    useState<RecordTypeFilter>("all");

  const { records, isLoading: isRecordsLoading } = useRecordsSync({
    enabled: Boolean(currentUser),
    limit: 500,
  });

  const { data: onChainRecords, isLoading: isChainLoading } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: SK_LEDGE_ABI,
    functionName: "getAllRecords",
    query: { enabled: Boolean(currentUser) },
  });

  useEffect(() => {
    if (!currentUser) return;

    let active = true;
    const fetchReferenceData = async () => {
      const [projectsResult, profilesResult, barangaysResult] =
        await Promise.all([
          supabase
            .from("projects")
            .select(
              "id, name, budget, barangay, winning_bidder_name, status",
            ),
          supabase.from("profiles").select("barangay"),
          supabase
            .from("barangays")
            .select("name, municipality, district")
            .order("name", { ascending: true }),
        ]);

      if (!active) return;

      if (projectsResult.error) {
        console.error(
          "Error fetching audit projects:",
          projectsResult.error.message,
        );
      } else {
        setProjects(
          (projectsResult.data ?? []).map((project) => ({
            id: String(project.id),
            name: project.name ?? null,
            budget: Number(project.budget) || 0,
            barangay: project.barangay ?? null,
            winning_bidder_name: project.winning_bidder_name ?? null,
            status: project.status ?? null,
          })),
        );
      }

      if (profilesResult.error) {
        console.error(
          "Error fetching barangay assignments:",
          profilesResult.error.message,
        );
      } else {
        const canonical = (profilesResult.data ?? []).flatMap(
          (profile: { barangay: string | null }) => {
            const resolved = profile.barangay
              ? canonicalizeBarangay(profile.barangay)
              : null;
            return resolved ? [resolved] : [];
          },
        );
        setOfficialBarangays([...new Set(canonical)].sort());
      }

      if (barangaysResult.error) {
        console.error(
          "Error fetching registered barangays:",
          barangaysResult.error.message,
        );
      } else {
        setRegisteredBarangays(
          (barangaysResult.data ?? []).flatMap(
            (row: {
              name: string | null;
              municipality: string | null;
              district: number | null;
            }) =>
              row.name && row.municipality
                ? [
                    {
                      name: row.name,
                      municipality: row.municipality,
                      district: row.district,
                    },
                  ]
                : [],
          ),
        );
      }
    };

    void fetchReferenceData();
    return () => {
      active = false;
    };
  }, [currentUser]);

  const overview = useMemo(() => {
    const chainRecords = (onChainRecords ?? []) as readonly OnChainRecord[];
    const pendingRecords = chainRecords.filter((record) => !record.approved);
    const urgentRecords = pendingRecords.filter(
      (record) => Number(record.timestamp) * 1000 < URGENT_CUTOFF_MS,
    );

    const totalBudget = projects.reduce(
      (sum, project) => sum + project.budget,
      0,
    );
    const approvedAmount = sumAmountCentavos(records, "award") / 100;

    return {
      pendingApprovals: pendingRecords.length,
      pendingDisbursements: records.filter(
        (record) => record.record_type === "expense",
      ).length,
      urgentFlags: urgentRecords.length,
      totalBudget,
      approvedAmount,
      remainingBudget: Math.max(totalBudget - approvedAmount, 0),
    };
  }, [onChainRecords, records, projects]);

  const barangayOptions = useMemo<BarangayOption[]>(() => {
    const merged = new Map<string, BarangayOption>();

    for (const canonical of officialBarangays) {
      const { barangay, municipality } = splitCanonicalBarangay(canonical);
      merged.set(canonical, {
        canonical,
        name: barangay,
        municipality,
        district: districtForBarangay(canonical),
        isRegistered: false,
      });
    }

    for (const row of registeredBarangays) {
      const canonical = `${row.name}, ${row.municipality}`;
      if (merged.has(canonical)) continue;
      merged.set(canonical, {
        canonical,
        name: row.name,
        municipality: row.municipality,
        district: row.district ?? districtForMunicipality(row.municipality),
        isRegistered: true,
      });
    }

    return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [officialBarangays, registeredBarangays]);

  const ceilingCalls = useMemo<
    ContractFunctionParameters<typeof SK_LEDGE_ABI>[]
  >(
    () =>
      barangayOptions.map((barangay) => ({
        address: CONTRACT_ADDRESS,
        abi: SK_LEDGE_ABI,
        functionName: "allocationCeilings",
        args: [barangay.canonical],
      })),
    [barangayOptions],
  );

  const allocatedCalls = useMemo<
    ContractFunctionParameters<typeof SK_LEDGE_ABI>[]
  >(
    () =>
      barangayOptions.map((barangay) => ({
        address: CONTRACT_ADDRESS,
        abi: SK_LEDGE_ABI,
        functionName: "getAllocated",
        args: [barangay.canonical],
      })),
    [barangayOptions],
  );

  const { data: ceilingsData, isLoading: isCeilingsLoading } = useReadContracts({
    contracts: ceilingCalls,
  });
  const { data: allocatedData } = useReadContracts({
    contracts: allocatedCalls,
  });

  const ceilingRows = useMemo(
    () =>
      barangayOptions.map((barangay, index) => {
        const ceilingRaw =
          (ceilingsData?.[index] as { result?: bigint } | undefined)?.result ??
          BigInt(0);
        const allocatedRaw =
          (allocatedData?.[index] as { result?: bigint } | undefined)?.result ??
          BigInt(0);

        const ceiling = Number(ceilingRaw) / 100;
        const allocated = Number(allocatedRaw) / 100;
        const percentage =
          ceiling > 0
            ? Math.min(Math.round((allocated / ceiling) * 100), 100)
            : 0;

        return {
          ...barangay,
          ceiling,
          allocated,
          percentage,
          isConfigured: ceiling > 0,
        };
      }),
    [barangayOptions, ceilingsData, allocatedData],
  );

  const filteredCeilingRows = useMemo(
    () =>
      districtFilter === "all"
        ? ceilingRows
        : ceilingRows.filter((row) => row.district === districtFilter),
    [ceilingRows, districtFilter],
  );

  const awardWinners = useMemo(
    () => projects.filter((project) => Boolean(project.winning_bidder_name)),
    [projects],
  );

  const filteredRecords = useMemo(() => {
    const matching = records.filter(
      (record) =>
        recordTypeFilter === "all" || record.record_type === recordTypeFilter,
    );
    return [...matching].reverse().slice(0, 10);
  }, [records, recordTypeFilter]);

  const pendingApprovalCount = overview.pendingApprovals;
  const pendingDisbursementCount = overview.pendingDisbursements;
  const urgentFlags = overview.urgentFlags;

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

        if (profileError) {
          console.error("Error fetching profile:", profileError.message);
          setIsLoading(false);
          setTimeout(() => router.push("/login"), 100);
          return;
        }

        if (profileData) {
          // Verify that this user is actually a COA
          if (profileData.role_type !== "COA") {
            console.warn("Unauthorized access: User is not a COA");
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
          // No profile data found
          console.warn("No profile data found for user");
          setIsLoading(false);
          setTimeout(() => router.push("/login"), 100);
          return;
        }
      } catch (err) {
        console.error("Unexpected error loading profile:", err);
        setIsLoading(false);
        setTimeout(() => router.push("/login"), 100);
      }
    };

    // Only fetch once per component mount
    if (!authAttemptedRef.current) {
      authAttemptedRef.current = true;
      fetchUserProfile();
    }
  }, [setCurrentUser, setIsLoading, router]);

  const today = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat("en-PH", {
      style: "currency",
      currency: "PHP",
    }).format(amount);
  };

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
            You do not have the required credentials to view the COA Dashboard.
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
          hideSearch
        />

        <PageHeader
          eyebrow="Commission on Audit"
          title="Audit Overview"
          subtitle={`${today} · ${pendingApprovalCount} pending confirmations and ${pendingDisbursementCount} pending disbursements across municipal jurisdictions.`}
          actions={
            <>
              <button
                onClick={() => router.push("/coa_dashboard/approvals")}
                className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white shadow-[0_6px_16px_-6px_rgba(1,56,168,0.5)] transition hover:bg-primary/90"
              >
                <CheckSquare className="h-4 w-4" />
                Review Confirmations
              </button>
              <button
                onClick={() => router.push("/coa_dashboard/disbursements")}
                className="inline-flex items-center gap-2 rounded-xl border border-border bg-white px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-secondary"
              >
                <FileText className="h-4 w-4" />
                Review Disbursements
              </button>
            </>
          }
        />

        {/* STAT ROW */}
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
          <StatCard
            label="Pending Confirmations"
            value={isChainLoading ? "—" : pendingApprovalCount}
            icon={CheckSquare}
            variant="brand"
            trend="Across municipal jurisdictions"
            trendIcon={TrendingUp}
          />
          <StatCard
            label="Pending Disbursements"
            value={isRecordsLoading ? "—" : pendingDisbursementCount}
            icon={FileText}
            trend="Awaiting audit review"
          />
          <StatCard
            label="Urgent Flags"
            value={isChainLoading ? "—" : urgentFlags}
            icon={AlertCircle}
            trend="Pending confirmations over 7 days old"
          />
        </div>

        {/* CHART + FINANCIAL SUMMARY */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader
              eyebrow="Volume Analysis"
              title="Pending Request Volume"
              subtitle="Confirmations vs disbursements awaiting action"
              action={
                <span className="rounded-lg border border-border bg-secondary/60 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                  Live
                </span>
              }
            />
            <AccountsBarChart
              data={[
                { label: "Confirmations", value: pendingApprovalCount },
                { label: "Disbursements", value: pendingDisbursementCount },
              ]}
              highlightIndex={0}
              unit="pending"
            />
          </Card>

          <div className="space-y-6">
            <Card>
              <CardHeader eyebrow="Financial" title="Budget Overview" />
              <div className="space-y-4">
                <div className="flex items-center gap-3 rounded-2xl border border-border bg-secondary/40 p-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-tertiary/20 text-tertiary">
                    <Wallet className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-lg font-bold tracking-tight text-primary-foreground">
                      {formatCurrency(overview.totalBudget)}
                    </p>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                      Total Budget
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 rounded-2xl border border-border bg-secondary/40 p-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-success/10 text-success">
                    <BadgeCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-lg font-bold tracking-tight text-primary-foreground">
                      {formatCurrency(overview.approvedAmount)}
                    </p>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                      Approved
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 rounded-2xl border border-border bg-secondary/40 p-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <PiggyBank className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-lg font-bold tracking-tight text-primary-foreground">
                      {formatCurrency(overview.remainingBudget)}
                    </p>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                      Remaining
                    </p>
                  </div>
                </div>
              </div>
            </Card>
          </div>
        </div>

        {/* BARANGAY BUDGET CEILINGS */}
        <Card>
          <CardHeader
            eyebrow="Ceilings"
            title="Barangay Budget Ceilings"
            subtitle="Funding caps set by SK Treasurers, filterable by Batangas legislative district."
            action={
              <span className="rounded-lg border border-border bg-secondary/60 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                Live on-chain
              </span>
            }
          />

          <div className="mb-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setDistrictFilter("all")}
              className={`rounded-xl px-4 py-2 text-xs font-bold uppercase tracking-widest transition ${
                districtFilter === "all"
                  ? "bg-primary text-white shadow-sm"
                  : "border border-border bg-white text-secondary-foreground hover:bg-secondary"
              }`}
            >
              All Districts
            </button>
            {BATANGAS_DISTRICT_NUMBERS.map((number) => (
              <button
                key={number}
                type="button"
                onClick={() => setDistrictFilter(number)}
                className={`rounded-xl px-4 py-2 text-xs font-bold uppercase tracking-widest transition ${
                  districtFilter === number
                    ? "bg-primary text-white shadow-sm"
                    : "border border-border bg-white text-secondary-foreground hover:bg-secondary"
                }`}
              >
                District {number}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto">
            {isCeilingsLoading ? (
              <div className="flex items-center justify-center gap-3 py-12 text-secondary-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
                <p className="text-sm">Loading barangay ceilings...</p>
              </div>
            ) : filteredCeilingRows.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-12 text-center">
                <Building2 className="h-9 w-9 text-secondary-foreground/30" />
                <p className="text-sm font-bold text-secondary-foreground">
                  No barangays match this district.
                </p>
                <p className="text-xs text-secondary-foreground">
                  Ceilings appear once an SK Treasurer sets one for a barangay.
                </p>
              </div>
            ) : (
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                    <th className="px-4 py-3">Barangay</th>
                    <th className="px-4 py-3">District</th>
                    <th className="px-4 py-3 text-right">Ceiling Cap</th>
                    <th className="px-4 py-3 text-right">Allocated</th>
                    <th className="min-w-[180px] px-4 py-3">Utilization</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredCeilingRows.map((row) => (
                    <tr
                      key={row.canonical}
                      className="transition-colors hover:bg-secondary/50"
                    >
                      <td className="px-4 py-3.5">
                        <p className="font-bold text-primary-foreground">
                          {row.name}
                        </p>
                        <p className="text-[11px] text-secondary-foreground">
                          {row.municipality}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-secondary-foreground">
                        {row.district
                          ? `District ${row.district}`
                          : "Unassigned"}
                      </td>
                      <td className="px-4 py-3.5 text-right font-bold text-primary-foreground tabular-nums">
                        {row.isConfigured
                          ? formatCurrency(row.ceiling)
                          : "Not Set"}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-secondary-foreground">
                        {formatCurrency(row.allocated)}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-secondary">
                            <div
                              className={`h-full rounded-full ${
                                row.percentage >= 90
                                  ? "bg-danger"
                                  : row.percentage >= 70
                                    ? "bg-pending"
                                    : "bg-success"
                              }`}
                              style={{ width: `${row.percentage}%` }}
                            />
                          </div>
                          <span className="w-10 text-right text-[11px] font-bold text-secondary-foreground">
                            {row.percentage}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* AWARD WINNERS */}
          <Card>
            <CardHeader
              eyebrow="Procurement"
              title="Recent Award Winners"
              subtitle="Projects awarded to a winning bidder by SK Chairpersons."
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
                awardWinners.slice(0, 6).map((project) => (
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
                  onClick={() => setRecordTypeFilter(option.value)}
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
                filteredRecords.map((record, index) => (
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
          </Card>
        </div>
      </main>
    </div>
  );
}
