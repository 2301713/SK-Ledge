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
import { useRecordsSync } from "@/lib/useRecordsSync";
import SideBar from "@/components/dashboard/SideBar";
import PageHeader from "@/components/dashboard/ui/PageHeader";
import StatCard from "@/components/dashboard/ui/StatCard";
import { Card, CardHeader } from "@/components/dashboard/ui/Card";
import TablePager from "@/components/dashboard/ui/TablePager";
import CeilingHistoryModal from "@/components/ceiling/CeilingHistoryModal";
import CoaReviewNotice from "@/components/coa/CoaReviewNotice";
import { supabase } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/lib/useAuthStore";
import {
  CheckSquare,
  FileText,
  TrendingUp,
  AlertCircle,
  CircleAlert,
  Building2,
  Loader2,
} from "lucide-react";

type OnChainRecord = {
  id: bigint;
  barangay: string;
  amount: bigint;
  timestamp: bigint;
  recordType: string;
  approved: boolean;
};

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

const CEILING_PAGE_SIZE = 10;

const URGENT_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const URGENT_CUTOFF_MS = Date.now() - URGENT_AGE_MS;

export default function COADashboard() {
  const { currentUser, isLoading, setCurrentUser, setIsLoading } =
    useAuthStore();
  const router = useRouter();
  const authAttemptedRef = useRef(false);
  const [registeredBarangays, setRegisteredBarangays] = useState<
    RegisteredBarangay[]
  >([]);
  const [officialBarangays, setOfficialBarangays] = useState<string[]>([]);
  const [districtFilter, setDistrictFilter] = useState<"all" | number>("all");
  const [ceilingPage, setCeilingPage] = useState(1);
  const [historyBarangay, setHistoryBarangay] = useState<string | null>(null);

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
      // Ceiling rows describe barangays with an approved SK government. Vendors
      // also store a barangay on their profile, but that must never register a
      // barangay here.
      const [profilesResult, barangaysResult] = await Promise.all([
        supabase
          .from("profiles")
          .select("barangay, role_type, approval_status")
          .in("role_type", ["SK_Chairperson", "SK_Treasurer"])
          .eq("approval_status", "approved"),
        supabase
          .from("barangays")
          .select("name, municipality, district")
          .order("name", { ascending: true }),
      ]);

      if (!active) return;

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

    return {
      pendingApprovals: pendingRecords.length,
      pendingDisbursements: records.filter(
        (record) => record.record_type === "expense",
      ).length,
      urgentFlags: urgentRecords.length,
    };
  }, [onChainRecords, records]);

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

  const ceilingTotalPages = Math.max(
    1,
    Math.ceil(filteredCeilingRows.length / CEILING_PAGE_SIZE),
  );
  const ceilingCurrentPage = Math.min(ceilingPage, ceilingTotalPages);
  const pagedCeilingRows = filteredCeilingRows.slice(
    (ceilingCurrentPage - 1) * CEILING_PAGE_SIZE,
    ceilingCurrentPage * CEILING_PAGE_SIZE,
  );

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
      <div className="min-h-screen flex items-center justify-center dashboard-canvas p-6">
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
    <div className="flex min-h-screen flex-col lg:flex-row gap-4 dashboard-canvas p-4 selection:bg-tertiary selection:text-primary">
      <SideBar
        userName={currentUser.full_name}
        roleType={currentUser.role_type}
        barangay={currentUser.barangay}
      />

      <main className="min-w-0 flex-1 space-y-6 py-2 animate-fadein">

        <PageHeader
          variant="hero"
          eyebrow="Commission on Audit"
          title="Audit Overview"
          subtitle={`${today} · ${pendingApprovalCount} pending confirmations and ${pendingDisbursementCount} pending disbursements across municipal jurisdictions.`}
          badge={{
            label: "Official workspace",
            value: "Commission on Audit",
            icon: <Building2 className="h-5 w-5" />,
          }}
        />

        <CoaReviewNotice />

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
            accent="information"
            trend="Awaiting COA review record"
          />
          <StatCard
            label="Urgent Flags"
            value={isChainLoading ? "—" : urgentFlags}
            icon={AlertCircle}
            accent="danger"
            trend="Pending confirmations over 7 days old"
          />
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
              onClick={() => {
                setDistrictFilter("all");
                setCeilingPage(1);
              }}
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
                onClick={() => {
                  setDistrictFilter(number);
                  setCeilingPage(1);
                }}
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
                    <th className="px-4 py-3 text-right">History</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {pagedCeilingRows.map((row) => (
                    <tr
                      key={row.canonical}
                      className="transition-colors hover:bg-secondary/50"
                    >
                      <td className="px-4 py-2.5">
                        <p className="font-bold text-primary-foreground">
                          {row.name}
                        </p>
                        <p className="text-[11px] text-secondary-foreground">
                          {row.municipality}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 text-secondary-foreground">
                        {row.district
                          ? `District ${row.district}`
                          : "Unassigned"}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold text-primary-foreground tabular-nums">
                        {row.isConfigured
                          ? formatCurrency(row.ceiling)
                          : "Not Set"}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-secondary-foreground">
                        {formatCurrency(row.allocated)}
                      </td>
                      <td className="px-4 py-2.5">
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
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setHistoryBarangay(row.canonical)}
                          className="rounded-xl border border-border bg-white px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-secondary-foreground transition hover:bg-secondary hover:text-primary"
                        >
                          History
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <TablePager
            page={ceilingCurrentPage}
            totalPages={ceilingTotalPages}
            totalItems={filteredCeilingRows.length}
            pageSize={CEILING_PAGE_SIZE}
            onChange={setCeilingPage}
            label="barangays"
          />
        </Card>
      </main>

      {historyBarangay ? (
        <CeilingHistoryModal
          barangay={historyBarangay}
          onClose={() => setHistoryBarangay(null)}
        />
      ) : null}
    </div>
  );
}
