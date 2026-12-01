"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import SideBar from "@/components/dashboard/SideBar";
import TopBar from "@/components/dashboard/ui/TopBar";
import PageHeader from "@/components/dashboard/ui/PageHeader";
import LogoLoader from "@/components/LogoLoader";
import { Card, CardHeader } from "@/components/dashboard/ui/Card";
import TablePager from "@/components/dashboard/ui/TablePager";
import StatusBadge from "@/components/dashboard/ui/StatusBadge";
import { supabase } from "@/lib/supabase";
import { useAuthStore } from "@/lib/useAuthStore";
import { useToast } from "@/lib/useToast";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import { AlertCircle, Check, CheckCircle2, Clock, Loader2, Users, X } from "lucide-react";

interface AccountRow {
  id: string;
  full_name: string;
  username: string;
  email: string;
  role_type: string;
  barangay: string;
  approval_status: string;
  account_status?: boolean | null;
  avatar_url?: string | null;
}

const PAGE_SIZE = 8;

const normalizeStatus = (value?: string | null) => {
  const normalized = value?.toString().trim().toLowerCase();
  if (!normalized || normalized === "null" || normalized === "undefined") {
    return "pending";
  }
  return normalized;
};

export default function AdminDashboardPage() {
  const router = useRouter();
  const toast = useToast();
  const {
    currentUser,
    isLoading,
    setCurrentUser,
    setIsLoading,
    setUserProfile,
  } = useAuthStore();

  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [search, setSearch] = useState("");
  const [accountType, setAccountType] = useState<"all" | "web" | "vendor">(
    "all",
  );
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState<string | null>(null);
  const authAttemptedRef = useRef(false);

  useEffect(() => {
    const loadUser = async () => {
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
          router.push("/login");
          return;
        }

        if (profileData.role_type !== "Admin") {
          router.push("/unauthorized");
          return;
        }

        const profile = {
          id: profileData.id,
          username: profileData.username,
          full_name: profileData.full_name || profileData.username,
          role_type: profileData.role_type,
          barangay: profileData.barangay || "N/A",
          email: profileData.email,
          approval_status: profileData.approval_status,
        };

        setCurrentUser(profile);
        setUserProfile(profile);

        const { data: accountRows, error: accountsError } = await supabase
          .from("profiles")
          .select(
            "id, username, full_name, role_type, barangay, email, approval_status, account_status, avatar_url",
          )
          .order("full_name", { ascending: true });

        if (accountsError) throw accountsError;
        setAccounts((accountRows as AccountRow[]) || []);
      } catch (error) {
        console.error("Failed to load admin dashboard", error);
      } finally {
        setIsLoading(false);
      }
    };

    if (!authAttemptedRef.current) {
      authAttemptedRef.current = true;
      loadUser();
    }
  }, [router, setCurrentUser, setIsLoading, setUserProfile]);

  const stats = useMemo(() => {
    const count = (status: string) =>
      accounts.filter(
        (account) => normalizeStatus(account.approval_status) === status,
      ).length;

    return {
      total: accounts.length,
      pending: count("pending"),
      approved: count("approved"),
      rejected: count("rejected"),
    };
  }, [accounts]);

  const pendingAccounts = useMemo(
    () =>
      accounts.filter(
        (account) =>
          normalizeStatus(account.approval_status) === "pending" &&
          account.account_status !== false,
      ),
    [accounts],
  );

  const accountTypeCounts = useMemo(
    () => ({
      all: pendingAccounts.length,
      web: pendingAccounts.filter((account) => account.role_type !== "Vendor")
        .length,
      vendor: pendingAccounts.filter(
        (account) => account.role_type === "Vendor",
      ).length,
    }),
    [pendingAccounts],
  );

  const filteredAccounts = useMemo(() => {
    const typeFiltered = pendingAccounts.filter((account) => {
      if (accountType === "all") return true;
      const isVendor = account.role_type === "Vendor";
      return accountType === "vendor" ? isVendor : !isVendor;
    });

    const query = search.trim().toLowerCase();
    if (!query) return typeFiltered;
    return typeFiltered.filter((account) =>
      [
        account.full_name,
        account.username,
        account.email,
        account.role_type,
        account.barangay,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  }, [accountType, pendingAccounts, search]);

  const totalPages = Math.max(1, Math.ceil(filteredAccounts.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedAccounts = filteredAccounts.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  const handleStatusChange = async (
    id: string,
    status: "approved" | "rejected",
  ) => {
    setBusyId(id);

    try {
      const account = accounts.find((item) => item.id === id);
      if (
        status === "approved" &&
        account &&
        ["SK_Chairperson", "SK_Treasurer"].includes(account.role_type) &&
        canonicalizeBarangay(account.barangay) !== account.barangay
      ) {
        throw new Error(
          "This SK account cannot be approved until it has a valid canonical barangay.",
        );
      }

      const { error } = await supabase
        .from("profiles")
        .update({ approval_status: status })
        .eq("id", id);

      if (error) throw error;

      setAccounts((prev) =>
        prev.map((account) =>
          account.id === id ? { ...account, approval_status: status } : account,
        ),
      );

      toast.success(`Account has been successfully ${status}!`);
    } catch (error: unknown) {
      console.error("Failed to update account status:", error);
      toast.error(
        `Failed to update status: ${(error as Error).message || "Database permission denied."}`,
      );
    } finally {
      setBusyId(null);
    }
  };

  if (isLoading) return <LogoLoader />;

  return (
    <div className="flex min-h-screen flex-col lg:flex-row gap-2 bg-background p-2 sm:gap-4 sm:p-4">
      {currentUser && (
        <SideBar
          userName={currentUser.full_name}
          roleType={currentUser.role_type}
          barangay={currentUser.barangay}
        />
      )}

      <main className="min-w-0 flex-1 space-y-6 py-2 animate-fadein">
        <TopBar
          userName={currentUser?.full_name ?? "Admin"}
          userEmail={currentUser?.email}
          searchValue={search}
          onSearchChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
        />

        <PageHeader
          eyebrow="Admin Dashboard"
          title="System Overview"
          subtitle={`${stats.pending} account(s) pending your review across the SK-Ledge platform.`}
        />

        {/* ACCOUNT SUMMARY */}
        <Card>
          <CardHeader
            eyebrow="Accounts"
            title="Platform accounts"
            subtitle="Every registered account, grouped by approval status."
          />

          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <div className="rounded-2xl border border-border bg-secondary/40 p-4">
              <div className="flex items-center gap-2 text-secondary-foreground">
                <Users className="h-4 w-4" />
                <p className="text-[10px] font-bold uppercase tracking-widest">
                  Total
                </p>
              </div>
              <p className="mt-2 text-3xl font-bold tracking-tight text-primary-foreground">
                {stats.total}
              </p>
              <p className="mt-1 text-[11px] font-medium text-secondary-foreground">
                Registered accounts
              </p>
            </div>

            <div className="rounded-2xl border border-primary/15 bg-primary/5 p-4">
              <div className="flex items-center gap-2 text-primary">
                <Clock className="h-4 w-4" />
                <p className="text-[10px] font-bold uppercase tracking-widest">
                  Pending
                </p>
              </div>
              <p className="mt-2 text-3xl font-bold tracking-tight text-primary">
                {stats.pending}
              </p>
              <p className="mt-1 text-[11px] font-medium text-secondary-foreground">
                Awaiting your review
              </p>
            </div>

            <div className="rounded-2xl border border-success/20 bg-success/5 p-4">
              <div className="flex items-center gap-2 text-success">
                <CheckCircle2 className="h-4 w-4" />
                <p className="text-[10px] font-bold uppercase tracking-widest">
                  Approved
                </p>
              </div>
              <p className="mt-2 text-3xl font-bold tracking-tight text-primary-foreground">
                {stats.approved}
              </p>
              <p className="mt-1 text-[11px] font-medium text-secondary-foreground">
                With platform access
              </p>
            </div>

            <div className="rounded-2xl border border-danger/20 bg-danger/5 p-4">
              <div className="flex items-center gap-2 text-danger">
                <AlertCircle className="h-4 w-4" />
                <p className="text-[10px] font-bold uppercase tracking-widest">
                  Rejected
                </p>
              </div>
              <p className="mt-2 text-3xl font-bold tracking-tight text-primary-foreground">
                {stats.rejected}
              </p>
              <p className="mt-1 text-[11px] font-medium text-secondary-foreground">
                Access denied
              </p>
            </div>
          </div>
        </Card>

        {/* APPROVAL QUEUE */}
        <Card>
          <CardHeader
            eyebrow="Approvals"
            title="Pending account reviews"
            subtitle="Approve or reject new access requests from SK-Ledge web users and vendors."
          />

          <div className="mb-5 flex flex-wrap items-center gap-1 self-start rounded-2xl bg-secondary/70 p-1 text-xs font-semibold">
            {(
              [
                { value: "all", label: "All" },
                { value: "web", label: "Web users" },
                { value: "vendor", label: "Vendors" },
              ] as const
            ).map(({ value, label }) => (
              <button
                key={value}
                onClick={() => {
                  setAccountType(value);
                  setPage(1);
                }}
                className={`rounded-xl px-3.5 py-2 transition-all ${
                  accountType === value
                    ? "bg-white font-bold text-primary shadow-sm"
                    : "text-secondary-foreground hover:text-primary-foreground"
                }`}
              >
                {label}
                <span
                  className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] ${
                    accountType === value
                      ? "bg-primary/10 text-primary"
                      : "bg-white text-secondary-foreground"
                  }`}
                >
                  {accountTypeCounts[value]}
                </span>
              </button>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="px-3 py-3 text-[11px] font-bold uppercase tracking-[0.16em] text-secondary-foreground">
                    Name
                  </th>
                  <th className="px-3 py-3 text-[11px] font-bold uppercase tracking-[0.16em] text-secondary-foreground">
                    Role
                  </th>
                  <th className="px-3 py-3 text-[11px] font-bold uppercase tracking-[0.16em] text-secondary-foreground">
                    Barangay
                  </th>
                  <th className="px-3 py-3 text-[11px] font-bold uppercase tracking-[0.16em] text-secondary-foreground">
                    Status
                  </th>
                  <th className="px-3 py-3 text-right text-[11px] font-bold uppercase tracking-[0.16em] text-secondary-foreground">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pagedAccounts.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-3 py-10 text-center text-sm text-secondary-foreground"
                    >
                      No pending account reviews match the current filters.
                    </td>
                  </tr>
                ) : (
                  pagedAccounts.map((account) => {
                    const status = normalizeStatus(account.approval_status);

                    return (
                      <tr
                        key={account.id}
                        className="transition hover:bg-secondary/40"
                      >
                        <td className="px-3 py-4">
                          <div className="flex items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary text-xs font-bold text-white">
                              {account.avatar_url ? (
                                <Image
                                  src={account.avatar_url}
                                  alt={account.full_name}
                                  width={36}
                                  height={36}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                (account.full_name || "?")
                                  .charAt(0)
                                  .toUpperCase()
                              )}
                            </div>
                            <div>
                              <p className="font-semibold text-primary-foreground">
                                {account.full_name}
                              </p>
                              <p className="text-xs text-secondary-foreground">
                                {account.email}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-4 text-primary-foreground">
                          {account.role_type}
                        </td>
                        <td className="px-3 py-4 text-primary-foreground">
                          {account.barangay || "N/A"}
                        </td>
                        <td className="px-3 py-4">
                          <StatusBadge status={status} showDot />
                        </td>
                        <td className="px-3 py-4">
                          <div className="flex justify-end gap-2">
                            <button
                              onClick={() =>
                                handleStatusChange(account.id, "approved")
                              }
                              disabled={busyId === account.id}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-success px-3 py-2 text-xs font-bold text-white transition hover:bg-success/90 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {busyId === account.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Check className="h-4 w-4" />
                              )}
                              Approve
                            </button>
                            <button
                              onClick={() =>
                                handleStatusChange(account.id, "rejected")
                              }
                              disabled={busyId === account.id}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-danger px-3 py-2 text-xs font-bold text-white transition hover:bg-danger/90 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {busyId === account.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <X className="h-4 w-4" />
                              )}
                              Reject
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <TablePager
            page={currentPage}
            totalPages={totalPages}
            totalItems={filteredAccounts.length}
            pageSize={PAGE_SIZE}
            onChange={setPage}
            label="pending accounts"
          />
        </Card>
      </main>
    </div>
  );
}
