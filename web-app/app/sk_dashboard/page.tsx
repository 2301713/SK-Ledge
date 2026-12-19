"use client";

import LogoLoader from "@/components/LogoLoader";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import SideBar from "@/components/dashboard/SideBar";
import StatCard from "@/components/dashboard/ui/StatCard";
import { Card } from "@/components/dashboard/ui/Card";
import { supabase } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/lib/useAuthStore";
import { sumBarangayCentavos } from "@/lib/spending";
import { CONTRACT_ADDRESS, SK_LEDGE_ABI } from "@/lib/contractConfig";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import { projectDisplayStatus } from "@/lib/projectApproval";
import { useReadContract } from "wagmi";
import {
  ChevronRight,
  CheckCircle2,
  Clock,
  FolderKanban,
  PiggyBank,
  Receipt,
  TrendingUp,
  Wallet,
  CircleAlert,
  Landmark,
  MapPin,
} from "lucide-react";

export default function SKDashboard() {
  const { currentUser, isLoading, setCurrentUser, setIsLoading } = useAuthStore();
  const router = useRouter();
  const authAttemptedRef = useRef(false);
  const [projects, setProjects] = useState<
    { id: string; name: string; category: string; status: string; budget: number }[]
  >([]);
  const canonicalBarangay = currentUser?.barangay
    ? canonicalizeBarangay(currentUser.barangay)
    : null;

  const { data: ledgerRecords } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: SK_LEDGE_ABI,
    functionName: "getAllRecords",
    query: { enabled: Boolean(canonicalBarangay) },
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

        if (profileError) {
          console.error("Error fetching profile:", profileError.message);
          setIsLoading(false);
          setTimeout(() => router.push("/login"), 100);
          return;
        }

        if (profileData) {
          if (
            profileData.role_type !== "SK_Chairperson" &&
            profileData.role_type !== "SK_Treasurer"
          ) {
            console.warn("Unauthorized access: User is not an SK Official");
            setIsLoading(false);
            setTimeout(() => router.push("/unauthorized"), 100);
            return;
          }

          setCurrentUser({
            id: profileData.id,
            username: profileData.username,
            full_name: profileData.full_name || profileData.username,
            role_type: profileData.role_type,
            barangay: profileData.barangay || "No Barangay Assigned",
            email: profileData.email,
            approval_status: profileData.approval_status,
          });

          setIsLoading(false);
        } else {
          console.warn("No profile data found");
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

  useEffect(() => {
    const fetchProjects = async () => {
      if (!canonicalBarangay) return;

      const { data, error } = await supabase
        .from("projects")
        .select("*")
        .eq("barangay", canonicalBarangay)
        .order("created_at", { ascending: false });

      if (error) {
        console.error("Error fetching projects:", error.message);
        return;
      }

      if (data) {
        setProjects(
          data.map((item) => ({
            id: String(item.id),
            name: item.name || "Unnamed Project",
            category: item.category || "General Fund",
            status: (item.status as string) || "Pending",
            budget: Number(item.budget) || 0,
          })),
        );
      }
    };

    fetchProjects();
  }, [canonicalBarangay]);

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
            You do not have the required credentials or an active session to
            view this official dashboard.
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

  // Totals come from the contract ledger, the same source the expense ceiling
  // guard uses, so the two screens cannot disagree.
  const ledgerEntries = (ledgerRecords ?? []).map((record) => ({
    type: record.recordType,
    barangay: record.barangay,
    amount: record.amount,
    voided: record.voided,
  }));

  // Ledger amounts are stored in centavos; the UI shows pesos.
  const totalAllocated =
    sumBarangayCentavos(ledgerEntries, "allocation", canonicalBarangay) / 100;
  const totalSpent =
    sumBarangayCentavos(ledgerEntries, "expense", canonicalBarangay) / 100;
  const percentageSpent =
    totalAllocated > 0 ? (totalSpent / totalAllocated) * 100 : 0;
  const availableFunds = totalAllocated - totalSpent;

  const pendingCount = projects.filter(
    (p) => p.status === "Proposed" || p.status === "Pending",
  ).length;
  const approvedCount = projects.filter((p) =>
    ["Approved", "Open for Bidding", "Awarded", "Completed"].includes(p.status),
  ).length;
  const today = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  return (
    <div className="dashboard-canvas flex min-h-screen flex-col gap-4 p-4 selection:bg-tertiary selection:text-primary lg:flex-row">
      <SideBar
        userName={currentUser.full_name}
        roleType={currentUser.role_type}
        barangay={currentUser.barangay}
      />

      <main className="min-w-0 flex-1 space-y-6 py-2 animate-fadein">
        <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#012B80] via-primary to-[#0B48BE] p-5 text-white shadow-[0_18px_45px_-25px_rgba(1,56,168,0.8)] sm:p-6">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-tertiary/20 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 right-1/3 h-48 w-48 rounded-full bg-white/10 blur-3xl"
          />
          <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-white/90">
                <MapPin className="h-3.5 w-3.5 text-tertiary" />
                Barangay {currentUser.barangay}
              </p>
              <h1 className="mt-3 text-2xl font-black tracking-tight sm:text-3xl">
                Welcome back, {currentUser.full_name.split(" ")[0]}
                <span className="text-tertiary">!</span>
              </h1>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/75">
                {today} · {pendingCount} project(s) awaiting a recorded SK
                Council decision and {approvedCount} with a recorded Approved
                decision or beyond.
              </p>
            </div>
            <div className="flex items-center gap-3 self-start rounded-2xl border border-white/15 bg-white/10 p-3 pr-5 backdrop-blur-sm lg:self-auto">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-tertiary text-primary shadow-[0_6px_18px_-8px_rgba(251,210,25,0.8)]">
                <Landmark className="h-4 w-4" />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-tertiary">
                  Official workspace
                </p>
                <p className="text-sm font-bold text-white">
                  {currentUser.role_type.replace("_", " ")}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* STAT ROW */}
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Total Allocation"
            value={formatCurrency(totalAllocated)}
            icon={Wallet}
            variant="brand"
            className="bg-gradient-to-br from-primary via-[#0A43B8] to-[#01246B] ring-1 ring-white/10"
            trend={`${projects.length} projects proposed`}
            trendIcon={FolderKanban}
          />
          <StatCard
            label="Total Spent"
            value={formatCurrency(totalSpent)}
            icon={Receipt}
            accent="gold"
            trend={`${percentageSpent.toFixed(0)}% utilized`}
            trendIcon={TrendingUp}
          />
          <StatCard
            label="Available Funds"
            value={formatCurrency(availableFunds)}
            icon={PiggyBank}
            accent="success"
            trend="Remaining for the fiscal year"
          />
          <StatCard
            label="Pending Reviews"
            value={pendingCount}
            icon={Clock}
            accent="pending"
            trend={`${approvedCount} approved so far`}
            trendIcon={CheckCircle2}
          />
        </div>

        {/* ACTIVE PROPOSALS */}
        <Card className="overflow-hidden p-0">
          <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-white shadow-[0_6px_18px_-8px_rgba(1,56,168,0.55)]">
                <FolderKanban className="h-4 w-4" />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
                  Ledger
                </p>
                <h2 className="text-base font-bold tracking-tight text-primary-foreground">
                  Active Proposals
                </h2>
                <p className="text-xs text-secondary-foreground">
                  Recent entries in the ledger
                </p>
              </div>
            </div>
            <span className="inline-flex w-fit items-center rounded-full border border-primary/15 bg-primary/5 px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-primary">
              {projects.length} project{projects.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="space-y-3 p-4 sm:p-5">
            {projects.map((p) => {
              const displayStatus = projectDisplayStatus(p);
              const isActive = [
                "Approved",
                "Open for Bidding",
                "Awarded",
                "Completed",
              ].includes(displayStatus);
              const isPending =
                displayStatus === "Proposed" || displayStatus === "Pending";
              const iconTone = isActive
                ? "bg-success/10 text-success"
                : isPending
                  ? "bg-pending/10 text-pending"
                  : displayStatus === "Closed"
                    ? "bg-secondary text-secondary-foreground"
                    : "bg-danger/10 text-danger";

              return (
                <Link
                  key={p.id}
                  href={`/sk_dashboard/bids/${p.id}`}
                  className="group flex flex-col justify-between gap-4 rounded-2xl border border-border bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-[0_12px_28px_-20px_rgba(1,56,168,0.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 md:flex-row md:items-center"
                >
                  <div className="flex items-center gap-4 md:w-1/3">
                    <div
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-border/70 shadow-sm transition-colors ${iconTone}`}
                    >
                      <FolderKanban className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="break-words font-bold leading-tight text-primary-foreground transition-colors group-hover:text-primary">
                        {p.name}
                      </p>
                      <p className="mt-0.5 text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                        ID: PRJ-
                        {p.id.length > 8
                          ? p.id.slice(0, 8).toUpperCase()
                          : p.id.padStart(4, "0")}
                      </p>
                    </div>
                  </div>

                  <div className="md:w-1/4">
                    <span className="inline-flex whitespace-nowrap rounded-lg border border-primary/10 bg-primary/5 px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-primary shadow-sm">
                      {p.category}
                    </span>
                  </div>

                  <div className="md:w-1/4">
                    <span
                      className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-[10px] font-bold uppercase tracking-widest ${
                        isActive
                          ? "bg-success/10 text-success"
                          : isPending
                            ? "bg-pending/10 text-pending"
                            : displayStatus === "Closed"
                              ? "bg-secondary text-secondary-foreground"
                              : "bg-danger/10 text-danger"
                      }`}
                    >
                      {isActive && <CheckCircle2 className="h-3.5 w-3.5" />}
                      {isPending && <Clock className="h-3.5 w-3.5" />}
                      {displayStatus}
                    </span>
                  </div>

                  <div className="text-left md:w-1/4 md:text-right">
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                      Budget
                    </p>
                    <span className="text-lg font-bold tracking-tight text-primary-foreground">
                      {formatCurrency(p.budget)}
                    </span>
                  </div>

                  <ChevronRight className="hidden h-5 w-5 shrink-0 text-secondary-foreground transition-colors group-hover:text-primary md:block" />
                </Link>
              );
            })}

            {projects.length === 0 && (
              <div className="rounded-2xl border border-dashed border-primary/15 bg-primary/[0.02] p-8 text-center">
                <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-tertiary/20 text-[#7A5B00]">
                  <FolderKanban className="h-5 w-5" />
                </div>
                <p className="text-sm font-bold text-primary-foreground">
                  No active projects found.
                </p>
              </div>
            )}
          </div>
        </Card>
      </main>
    </div>
  );
}
