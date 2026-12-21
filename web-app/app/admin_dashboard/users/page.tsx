"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import SideBar from "@/components/dashboard/SideBar";
import PageHeader from "@/components/dashboard/ui/PageHeader";
import LogoLoader from "@/components/LogoLoader";
import Modal from "@/components/ui/Modal";
import { Card, CardHeader } from "@/components/dashboard/ui/Card";
import TablePager from "@/components/dashboard/ui/TablePager";
import StatusBadge from "@/components/dashboard/ui/StatusBadge";
import { supabase } from "@/lib/supabase";
import { useAuthStore } from "@/lib/useAuthStore";
import { useToast } from "@/lib/useToast";
import {
  AlertCircle,
  AlertTriangle,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";

interface UserRow {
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

type StatusFilter = "all" | "pending" | "approved" | "rejected";

const PAGE_SIZE = 10;

const normalizeStatus = (value?: string | null) => {
  const normalized = value?.toString().trim().toLowerCase();
  if (!normalized || normalized === "null" || normalized === "undefined") {
    return "pending";
  }
  return normalized;
};

const formatRole = (value?: string | null) =>
  (value || "Unknown").replace(/_/g, " ");

export default function AdminUsersPage() {
  const router = useRouter();
  const toast = useToast();
  const {
    currentUser,
    isLoading,
    setCurrentUser,
    setIsLoading,
    setUserProfile,
  } = useAuthStore();

  const [users, setUsers] = useState<UserRow[]>([]);
  const [page, setPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [accountToDelete, setAccountToDelete] = useState<UserRow | null>(null);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const lastLoadKeyRef = useRef<number | null>(null);

  useEffect(() => {
    if (lastLoadKeyRef.current === reloadKey) return;
    lastLoadKeyRef.current = reloadKey;

    const loadUser = async () => {
      try {
        setLoadError(null);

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

        const { data: userRows, error: usersError } = await supabase
          .from("profiles")
          .select(
            "id, username, full_name, role_type, barangay, email, approval_status, account_status, avatar_url",
          )
          .order("full_name", { ascending: true });

        if (usersError) throw usersError;
        setUsers((userRows as UserRow[]) || []);
      } catch (error) {
        console.error("Failed to load admin users", error);
        const message = "Could not load the user directory.";
        setLoadError(message);
        toast.error(message);
      } finally {
        setHasLoaded(true);
        setIsLoading(false);
      }
    };

    void loadUser();
  }, [reloadKey, router, setCurrentUser, setIsLoading, setUserProfile, toast]);

  const filteredUsers = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return users.filter((account) => {
      const matchesStatus =
        statusFilter === "all" ||
        normalizeStatus(account.approval_status) === statusFilter;

      if (!matchesStatus) return false;
      if (!query) return true;

      const searchable = [
        account.full_name,
        account.username,
        account.email,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return searchable.includes(query);
    });
  }, [users, searchQuery, statusFilter]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 || statusFilter !== "all";

  const totalPages = Math.max(
    1,
    Math.ceil(filteredUsers.length / PAGE_SIZE),
  );
  const currentPage = Math.min(page, totalPages);
  const pagedUsers = filteredUsers.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  const emptyMessage =
    users.length === 0
      ? "No registered accounts found."
      : "No accounts match your search or filter.";

  const handleRetry = () => {
    setHasLoaded(false);
    setLoadError(null);
    setReloadKey((key) => key + 1);
  };

  const clearFilters = () => {
    setSearchQuery("");
    setStatusFilter("all");
    setPage(1);
  };

  const openDeleteModal = (account: UserRow) => {
    setAccountToDelete(account);
    setDeleteModalOpen(true);
  };

  const closeDeleteModal = () => {
    setDeleteModalOpen(false);
    setAccountToDelete(null);
  };

  const handleDelete = async () => {
    if (!accountToDelete || isDeleting) return;

    const target = accountToDelete;
    setIsDeleting(true);

    try {
      const response = await fetch(
        `/api/admin/users/${encodeURIComponent(target.id)}`,
        { method: "DELETE" },
      );

      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!response.ok) {
        throw new Error(result.error || "Account deletion failed.");
      }

      setUsers((prev) => prev.filter((user) => user.id !== target.id));
      setDeleteModalOpen(false);
      toast.success(
        `Deleted rejected account for ${target.full_name || target.email}.`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Account deletion failed.",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  if (isLoading || !hasLoaded) return <LogoLoader />;

  const accountCount = users.length;
  const accountSubtitle = `${accountCount} registered ${
    accountCount === 1 ? "account" : "accounts"
  } across the SK-Ledge platform.`;

  return (
    <div className="flex min-h-screen flex-col lg:flex-row gap-2 dashboard-canvas p-2 sm:gap-4 sm:p-4">
      {currentUser && (
        <SideBar
          userName={currentUser.full_name}
          roleType={currentUser.role_type}
          barangay={currentUser.barangay}
        />
      )}

      <main className="min-w-0 flex-1 space-y-6 py-2 animate-fadein">
        <PageHeader
          variant="hero"
          eyebrow="Admin Dashboard"
          title="All Users"
          subtitle={accountSubtitle}
          badge={{
            label: "Official workspace",
            value: "System Administrator",
            icon: <Users className="h-5 w-5" />,
          }}
        />

        <Card>
          <CardHeader
            eyebrow="Directory"
            title="Registered accounts"
            subtitle="View every SK-Ledge account across all roles and approval statuses."
          />

          {loadError ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-danger/20 bg-danger/5 px-4 py-10 text-center">
              <AlertCircle className="h-8 w-8 text-danger" />
              <div>
                <p className="text-sm font-bold text-primary-foreground">
                  Could not load users
                </p>
                <p className="mt-1 text-sm text-secondary-foreground">
                  {loadError}
                </p>
              </div>
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white transition hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <RefreshCw className="h-4 w-4" />
                Try again
              </button>
            </div>
          ) : (
            <>
              <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="relative min-w-0 flex-1">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary-foreground"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(event) => {
                      setSearchQuery(event.target.value);
                      setPage(1);
                    }}
                    placeholder="Search by name, username, or email"
                    aria-label="Search accounts"
                    className="w-full rounded-xl border border-border bg-white py-2.5 pl-10 pr-3 text-sm font-medium text-primary-foreground outline-none transition placeholder:text-secondary-foreground/70 focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={statusFilter}
                    onChange={(event) => {
                      setStatusFilter(event.target.value as StatusFilter);
                      setPage(1);
                    }}
                    aria-label="Filter by approval status"
                    className="rounded-xl border border-border bg-white px-3 py-2.5 text-sm font-semibold text-primary-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                  >
                    <option value="all">All statuses</option>
                    <option value="pending">Pending</option>
                    <option value="approved">Approved</option>
                    <option value="rejected">Rejected</option>
                  </select>

                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="rounded-xl border border-border bg-white px-3 py-2.5 text-xs font-semibold text-secondary-foreground transition hover:bg-secondary hover:text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* DESKTOP TABLE */}
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full min-w-[820px] text-left text-sm">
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
                        Approval
                      </th>
                      <th className="px-3 py-3 text-right text-[11px] font-bold uppercase tracking-[0.16em] text-secondary-foreground">
                        Access
                      </th>
                      <th className="px-3 py-3 text-right text-[11px] font-bold uppercase tracking-[0.16em] text-secondary-foreground">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {pagedUsers.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-3 py-10 text-center text-sm text-secondary-foreground"
                        >
                          {emptyMessage}
                        </td>
                      </tr>
                    ) : (
                      pagedUsers.map((account) => {
                        const status = normalizeStatus(
                          account.approval_status,
                        );
                        const displayName =
                          account.full_name || account.email || "Unnamed account";

                        return (
                          <tr
                            key={account.id}
                            className="transition hover:bg-secondary/40"
                          >
                            <td className="px-3 py-2.5">
                              <div className="flex items-center gap-3">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary text-xs font-bold text-white">
                                  {account.avatar_url ? (
                                    <Image
                                      src={account.avatar_url}
                                      alt={displayName}
                                      width={36}
                                      height={36}
                                      className="h-full w-full object-cover"
                                    />
                                  ) : (
                                    displayName.charAt(0).toUpperCase()
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <p className="break-words font-semibold text-primary-foreground">
                                    {displayName}
                                  </p>
                                  <p className="break-all text-xs text-secondary-foreground">
                                    {account.email}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-primary-foreground">
                              {formatRole(account.role_type)}
                            </td>
                            <td className="px-3 py-2.5 text-primary-foreground">
                              {account.barangay || "N/A"}
                            </td>
                            <td className="px-3 py-2.5">
                              <StatusBadge status={status} showDot />
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <span
                                className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                                  account.account_status === false
                                    ? "bg-danger/10 text-danger"
                                    : "bg-success/10 text-success"
                                }`}
                              >
                                {account.account_status === false
                                  ? "Disabled"
                                  : "Active"}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              {status === "rejected" ? (
                                <button
                                  type="button"
                                  onClick={() => openDeleteModal(account)}
                                  aria-label={`Delete rejected account for ${displayName}`}
                                  className="inline-flex items-center gap-1.5 rounded-xl border border-danger/40 bg-white px-2.5 py-1.5 text-xs font-bold text-danger transition hover:bg-danger hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  Delete
                                </button>
                              ) : (
                                <span className="text-xs text-secondary-foreground">
                                  —
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* MOBILE CARDS */}
              <div className="space-y-3 lg:hidden">
                {pagedUsers.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-border px-4 py-10 text-center text-sm text-secondary-foreground">
                    {emptyMessage}
                  </p>
                ) : (
                  pagedUsers.map((account) => {
                    const status = normalizeStatus(account.approval_status);
                    const displayName =
                      account.full_name || account.email || "Unnamed account";

                    return (
                      <article
                        key={account.id}
                        className="rounded-2xl border border-border bg-white p-4"
                      >
                        <div className="flex items-start gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary text-xs font-bold text-white">
                            {account.avatar_url ? (
                              <Image
                                src={account.avatar_url}
                                alt={displayName}
                                width={40}
                                height={40}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              displayName.charAt(0).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="break-words font-semibold text-primary-foreground">
                              {displayName}
                            </p>
                            <p className="break-all text-xs text-secondary-foreground">
                              {account.email}
                            </p>
                          </div>
                          <div className="shrink-0">
                            <StatusBadge status={status} showDot />
                          </div>
                        </div>

                        <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-secondary/40 p-3 text-xs">
                          <div>
                            <dt className="font-bold uppercase tracking-wider text-secondary-foreground">
                              Role
                            </dt>
                            <dd className="mt-1 font-semibold text-primary-foreground">
                              {formatRole(account.role_type)}
                            </dd>
                          </div>
                          <div>
                            <dt className="font-bold uppercase tracking-wider text-secondary-foreground">
                              Barangay
                            </dt>
                            <dd className="mt-1 font-semibold text-primary-foreground">
                              {account.barangay || "N/A"}
                            </dd>
                          </div>
                          <div>
                            <dt className="font-bold uppercase tracking-wider text-secondary-foreground">
                              Access
                            </dt>
                            <dd className="mt-1">
                              <span
                                className={`inline-block rounded-full px-2.5 py-1 text-[11px] font-bold ${
                                  account.account_status === false
                                    ? "bg-danger/10 text-danger"
                                    : "bg-success/10 text-success"
                                }`}
                              >
                                {account.account_status === false
                                  ? "Disabled"
                                  : "Active"}
                              </span>
                            </dd>
                          </div>
                        </dl>

                        {status === "rejected" && (
                          <button
                            type="button"
                            onClick={() => openDeleteModal(account)}
                            aria-label={`Delete rejected account for ${displayName}`}
                            className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-danger/40 bg-white px-3 py-2.5 text-xs font-bold text-danger transition hover:bg-danger hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete rejected account
                          </button>
                        )}
                      </article>
                    );
                  })
                )}
              </div>

              <TablePager
                page={currentPage}
                totalPages={totalPages}
                totalItems={filteredUsers.length}
                pageSize={PAGE_SIZE}
                onChange={setPage}
                label="users"
              />
            </>
          )}
        </Card>
      </main>

      <Modal
        open={deleteModalOpen}
        onClose={closeDeleteModal}
        labelledBy="delete-rejected-account-title"
        size="sm"
        zIndexClassName="z-[100]"
        dismissible={!isDeleting}
        closeOnBackdrop={!isDeleting}
      >
        {(modalClose) =>
          accountToDelete ? (
            <>
              <div className="h-1 w-full bg-danger" />

              <div className="flex items-start justify-between gap-4 px-5 pt-5">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-danger/10 text-danger">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <button
                  type="button"
                  onClick={modalClose}
                  disabled={isDeleting}
                  aria-label="Close delete account confirmation"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-white text-secondary-foreground transition hover:bg-secondary disabled:opacity-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="px-5 py-4">
                <h3
                  id="delete-rejected-account-title"
                  className="text-xl font-black tracking-tight text-primary-foreground"
                >
                  Delete rejected account?
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-secondary-foreground">
                  This permanently removes the sign-in and profile for this
                  account. This action cannot be undone.
                </p>

                <div className="mt-4 rounded-2xl border border-border bg-secondary/30 p-4">
                  <p className="break-words font-bold text-primary-foreground">
                    {accountToDelete.full_name || accountToDelete.email}
                  </p>
                  <p className="mt-1 break-all text-xs text-secondary-foreground">
                    {accountToDelete.email}
                  </p>
                  <p className="mt-1 text-xs text-secondary-foreground">
                    Role: {formatRole(accountToDelete.role_type)}
                  </p>
                </div>

                <p className="mt-3 text-xs leading-relaxed text-secondary-foreground">
                  The person can sign in with Google again to create a new
                  account.
                </p>
              </div>

              <div className="space-y-2 border-t border-border px-5 py-4">
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={isDeleting}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-danger px-4 py-3 text-sm font-bold text-white shadow-[0_6px_16px_-8px_rgba(220,38,38,0.6)] transition hover:bg-danger/90 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isDeleting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Deleting…
                    </>
                  ) : (
                    <>
                      <Trash2 className="h-4 w-4" />
                      Delete account
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={modalClose}
                  disabled={isDeleting}
                  className="w-full rounded-xl border border-border bg-white px-4 py-3 text-sm font-semibold text-primary-foreground transition hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </>
          ) : null
        }
      </Modal>
    </div>
  );
}
