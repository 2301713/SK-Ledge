"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useAvatarUrl } from "@/lib/useAvatarUrl";
import { useToast } from "@/lib/useToast";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import Modal from "@/components/ui/Modal";
import {
  LayoutDashboard,
  FolderKanban,
  UploadCloud,
  UserCircle,
  TrendingUp,
  CheckSquare,
  FileText,
  Globe,
  Receipt,
  FileBarChart,
  ShieldCheck,
  LogOut,
  ChartPie,
  Coins,
  Sliders,
  X,
  Loader2,
  Menu,
  Layers,
  MapPin,
  BookOpen,
  PiggyBank,
  Landmark,
  Users,
} from "lucide-react";

interface SidebarProps {
  userName: string;
  roleType: string;
  barangay?: string;
  avatarUrl?: string;
}

const ROLE_LINKS: Record<
  string,
  { id: string; label: string; href: string; icon: React.ElementType }[]
> = {
  SK_Chairperson: [
    {
      id: "id_1",
      label: "Overview",
      href: "/sk_dashboard",
      icon: LayoutDashboard,
    },
    {
      id: "id_2",
      label: "Projects",
      href: "/sk_dashboard/projects",
      icon: FolderKanban,
    },
    {
      id: "id_4",
      label: "Plan Register",
      href: "/sk_dashboard/plans",
      icon: BookOpen,
    },
    {
      id: "id_3",
      label: "ABYIP",
      href: "/sk_dashboard/abyip",
      icon: ChartPie,
    },
    {
      id: "id_39",
      label: "Annual Budget",
      href: "/sk_dashboard/annual-budget",
      icon: Landmark,
    },
    {
      id: "id_5",
      label: "Reports",
      href: "/sk_dashboard/reports",
      icon: FileBarChart,
    },
    {
      id: "id_6",
      label: "Documents",
      href: "/sk_dashboard/upload",
      icon: UploadCloud,
    },
    {
      id: "id_7",
      label: "Account",
      href: "/sk_dashboard/account",
      icon: UserCircle,
    },
  ],
  // Financial controls belong to the Treasurer; projects and proposals belong
  // to the Chairperson. Pages each role cannot use are not linked here and are
  // rejected by the route guard.
  SK_Treasurer: [
    {
      id: "id_8",
      label: "Overview",
      href: "/sk_dashboard",
      icon: LayoutDashboard,
    },
    {
      id: "id_10",
      label: "ABYIP",
      href: "/sk_dashboard/abyip",
      icon: ChartPie,
    },
    {
      id: "id_40",
      label: "Annual Budget",
      href: "/sk_dashboard/annual-budget",
      icon: Landmark,
    },
    {
      id: "id_33",
      label: "Allocations",
      href: "/sk_dashboard/allocations",
      icon: Coins,
    },
    {
      id: "id_37",
      label: "Funds Received",
      href: "/sk_dashboard/received-funds",
      icon: PiggyBank,
    },
    {
      id: "id_31",
      label: "Ceilings",
      href: "/sk_dashboard/ceiling",
      icon: Sliders,
    },
    {
      id: "id_11",
      label: "Expenses",
      href: "/sk_dashboard/expenses",
      icon: Receipt,
    },
    {
      id: "id_12",
      label: "Reports",
      href: "/sk_dashboard/reports",
      icon: FileBarChart,
    },
    {
      id: "id_13",
      label: "Documents",
      href: "/sk_dashboard/upload",
      icon: UploadCloud,
    },
    {
      id: "id_14",
      label: "Account",
      href: "/sk_dashboard/account",
      icon: UserCircle,
    },
  ],
  COA: [
    {
      id: "id_15",
      label: "Overview",
      href: "/coa_dashboard",
      icon: TrendingUp,
    },
    {
      id: "id_16",
      label: "Confirmations",
      href: "/coa_dashboard/approvals",
      icon: CheckSquare,
    },
    {
      id: "id_17",
      label: "Disbursements",
      href: "/coa_dashboard/disbursements",
      icon: FileText,
    },
    {
      id: "id_36",
      label: "Records",
      href: "/coa_dashboard/records",
      icon: FileBarChart,
    },
    {
      id: "id_19",
      label: "Account",
      href: "/coa_dashboard/account",
      icon: UserCircle,
    },
  ],
  SK_Federation: [
    { id: "id_24", label: "Overview", href: "/skfed_dashboard", icon: Globe },
    {
      id: "id_25",
      label: "Reports",
      href: "/skfed_dashboard/reports",
      icon: FileText,
    },
    {
      id: "id_26",
      label: "Account",
      href: "/skfed_dashboard/account",
      icon: UserCircle,
    },
  ],
  Admin: [
    {
      id: "id_27",
      label: "Overview",
      href: "/admin_dashboard",
      icon: LayoutDashboard,
    },
    {
      id: "id_41",
      label: "Users",
      href: "/admin_dashboard/users",
      icon: Users,
    },
    {
      id: "id_34",
      label: "Categories",
      href: "/admin_dashboard/categories",
      icon: Layers,
    },
    {
      id: "id_35",
      label: "Barangays",
      href: "/admin_dashboard/barangays",
      icon: MapPin,
    },
  ],
};

/** Sidebar sections; each link keeps its own group so related pages sit together. */
const LINK_GROUP: Record<string, string> = {
  id_1: "Main",
  id_8: "Main",
  id_15: "Main",
  id_24: "Main",
  id_27: "Main",
  id_2: "Projects",
  id_4: "Projects",
  id_3: "Projects",
  id_39: "Projects",
  id_10: "Finance",
  id_40: "Finance",
  id_33: "Finance",
  id_37: "Finance",
  id_31: "Finance",
  id_11: "Finance",
  id_16: "Audit",
  id_17: "Audit",
  id_36: "Audit",
  id_5: "Records",
  id_6: "Records",
  id_12: "Records",
  id_13: "Records",
  id_25: "Reports",
  id_7: "Account",
  id_14: "Account",
  id_19: "Account",
  id_26: "Account",
  id_28: "Administration",
  id_41: "Administration",
  id_34: "Administration",
  id_35: "Administration",
};

type NavLink = (typeof ROLE_LINKS)[string][number];

function groupNavLinks(navLinks: NavLink[]): { label: string; links: NavLink[] }[] {
  const groups: { label: string; links: NavLink[] }[] = [];

  for (const link of navLinks) {
    const label = LINK_GROUP[link.id] ?? "Menu";
    const existing = groups.find((group) => group.label === label);
    if (existing) {
      existing.links.push(link);
    } else {
      groups.push({ label, links: [link] });
    }
  }

  return groups;
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="hidden px-3 pb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-white/45 lg:block">
      {children}
    </p>
  );
}

export default function Sidebar({
  userName,
  roleType,
  barangay,
  avatarUrl,
}: SidebarProps) {
  const pathname = usePathname();
  const displayBarangay = barangay
    ? (canonicalizeBarangay(barangay) ?? barangay)
    : undefined;
  const toast = useToast();
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [showNav, setShowNav] = useState(false);

  const resolvedAvatarUrl = useAvatarUrl(avatarUrl);

  const navLinks = ROLE_LINKS[roleType] || [];
  const navGroups = groupNavLinks(navLinks);
  const currentLink = navLinks
    .filter(
      (link) =>
        pathname === link.href || pathname.startsWith(`${link.href}/`),
    )
    .sort((a, b) => b.href.length - a.href.length)[0];
  const currentLabel = currentLink?.label ?? "Dashboard";

  const confirmLogout = async () => {
    setIsLoggingOut(true);
    try {
      await supabase.auth.signOut();
      // Full navigation: clearing the session in-place briefly rendered the
      // dashboard without a user, flashing the unauthorized screen.
      window.location.replace("/login");
    } catch (error) {
      setIsLoggingOut(false);
      toast.error("Failed to logout. Please try again.");
      console.error("Error logging out:", error);
    }
  };

  return (
    <>
      {/* MOBILE TOP BAR */}
      <header className="sticky top-0 z-50 flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-gradient-to-r from-[#071A3D] via-[#0A2A6B] to-primary px-3 py-2 text-white shadow-[0_12px_32px_-16px_rgba(1,56,168,0.65)] backdrop-blur lg:hidden">
        <Link
          href={navLinks[0]?.href ?? "/"}
          className="flex min-w-0 items-center gap-2.5"
        >
          <Image
            src="/skledge-logo.png"
            height={28}
            width={28}
            alt="SK-Ledge Logo"
          />
          <div className="min-w-0">
            <p className="truncate text-sm font-bold leading-tight text-white">
              {currentLabel}
            </p>
            <p className="truncate text-[10px] font-bold uppercase tracking-[0.18em] text-tertiary">
              {roleType.replace("_", " ")}
            </p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setShowNav(true)}
          aria-label="Open navigation"
          aria-expanded={showNav}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-white transition hover:bg-white/20"
        >
          <Menu className="h-4 w-4" />
        </button>
      </header>

      <aside className="sticky top-4 z-50 hidden h-[calc(100vh-2rem)] w-20 shrink-0 flex-col rounded-2xl border border-white/10 bg-gradient-to-b from-[#0A2A6B] via-[#071F4F] to-[#051431] p-3 text-white shadow-[0_18px_45px_-25px_rgba(1,56,168,0.8)] ring-1 ring-inset ring-white/5 lg:flex lg:w-60 lg:p-4">
        {/* BRAND */}
        <div className="flex items-center justify-center gap-2.5 px-0 pb-4 pt-1 lg:justify-start lg:px-2">
          <Image
            src="/skledge-logo.png"
            height={36}
            width={36}
            alt="SK-Ledge Logo"
          />
          <div className="hidden lg:block">
            <p className="text-base font-bold leading-none tracking-tight text-white">
              SK-Ledge
            </p>
            <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.18em] text-tertiary">
              Portal
            </p>
          </div>
        </div>

        {/* MENU */}
        <nav className="no-scrollbar flex-1 overflow-y-auto">
          {navLinks.length > 0 ? (
            <div className="space-y-3">
              {navGroups.map((group) => (
                <div key={group.label}>
                  <SectionLabel>{group.label}</SectionLabel>
                  <div className="space-y-1">
                    {group.links.map((link) => {
                      const isActive = currentLink?.id === link.id;
                      const Icon = link.icon;
                      return (
                        <Link
                          key={link.id}
                          href={link.href}
                          title={link.label}
                          className={`group relative flex items-center justify-center gap-2.5 rounded-xl px-2 py-2 transition-all lg:justify-start lg:px-2.5 ${
                            isActive
                              ? "bg-white/10 text-white ring-1 ring-white/10"
                              : "text-slate-300 hover:bg-white/[0.07] hover:text-white"
                          }`}
                        >
                          {isActive && (
                            <span className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-tertiary" />
                          )}
                          <span
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                              isActive
                                ? "bg-tertiary text-primary shadow-[0_6px_16px_-6px_rgba(251,210,25,0.75)]"
                                : "bg-white/[0.06] text-slate-300 group-hover:bg-white/10 group-hover:text-white"
                            }`}
                          >
                            <Icon className="h-4 w-4" />
                          </span>
                          <span
                            className={`hidden text-[13px] font-semibold lg:inline ${
                              isActive ? "text-white" : "text-slate-200 group-hover:text-white"
                            }`}
                          >
                            {link.label}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="px-3 text-xs text-slate-400">
              No navigation available.
            </p>
          )}
        </nav>

        {/* GENERAL */}
        <div className="pt-4">
          <SectionLabel>General</SectionLabel>
          <div className="flex flex-col items-center gap-2 rounded-xl border border-white/10 bg-white/[0.06] p-2 lg:flex-row lg:justify-between lg:gap-2.5">
            <div className="flex min-w-0 items-center gap-2.5 lg:flex-1">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/10 text-sm font-bold text-white ring-2 ring-tertiary/70">
                {resolvedAvatarUrl ? (
                  <Image
                    src={resolvedAvatarUrl}
                    alt={userName}
                    width={36}
                    height={36}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  userName.charAt(0).toUpperCase()
                )}
              </div>
              <div className="hidden min-w-0 lg:block">
                <p
                  className="truncate text-sm font-semibold text-white"
                  title={userName}
                >
                  {userName}
                </p>
                <p className="truncate text-[9px] font-bold uppercase tracking-normal text-tertiary/90">
                  {roleType.replace("_", " ")}
                </p>
                {displayBarangay && displayBarangay !== "N/A" && (
                  <p className="truncate text-[10px] text-slate-400">
                    {displayBarangay}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowLogoutConfirm(true)}
              title="Sign Out"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-slate-200 shadow-sm transition hover:bg-danger hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* MOBILE NAVIGATION DRAWER */}
      {showNav && (
        <div
          className="fixed inset-0 z-[100] flex bg-slate-950/45 backdrop-blur-sm animate-fadein lg:hidden"
          onClick={() => setShowNav(false)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            onClick={(e) => e.stopPropagation()}
            className="relative flex h-full w-[86%] max-w-xs flex-col overflow-hidden rounded-r-3xl border-r border-white/10 bg-gradient-to-b from-[#0A2A6B] via-[#071F4F] to-[#051431] text-white shadow-[24px_0_60px_-24px_rgba(1,56,168,0.65)] animate-slidein-left"
          >
            <div className="h-1 w-full bg-gradient-to-r from-tertiary via-[#FFE066] to-primary" />

            <header className="flex items-center justify-between gap-4 border-b border-white/10 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <Image
                  src="/skledge-logo.png"
                  height={30}
                  width={30}
                  alt="SK-Ledge Logo"
                />
                <div>
                  <p className="text-sm font-bold leading-none tracking-tight text-white">
                    SK-Ledge
                  </p>
                  <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.2em] text-tertiary">
                    Portal
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowNav(false)}
                aria-label="Close navigation"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-white transition hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <nav className="no-scrollbar flex-1 overflow-y-auto px-2.5 py-3">
              <div className="space-y-3">
                {navGroups.map((group) => (
                  <div key={group.label}>
                    <p className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-white/45">
                      {group.label}
                    </p>
                    <div className="space-y-1">
                      {group.links.map((link) => {
                        const isActive = currentLink?.id === link.id;
                        const Icon = link.icon;
                        return (
                          <Link
                            key={link.id}
                            href={link.href}
                            onClick={() => setShowNav(false)}
                            className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 transition-all ${
                              isActive
                                ? "bg-white/10 text-white ring-1 ring-white/10"
                                : "text-slate-300 hover:bg-white/[0.07] hover:text-white"
                            }`}
                          >
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                                isActive
                                  ? "bg-tertiary text-primary shadow-[0_6px_16px_-6px_rgba(251,210,25,0.75)]"
                                  : "bg-white/[0.06] text-slate-300"
                              }`}
                            >
                              <Icon className="h-4 w-4" />
                            </span>
                            <span className="text-[13px] font-semibold">
                              {link.label}
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </nav>

            <div className="border-t border-white/10 px-2.5 py-3">
              <div className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.06] p-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/10 text-sm font-bold text-white ring-2 ring-tertiary/70">
                  {resolvedAvatarUrl ? (
                    <Image
                      src={resolvedAvatarUrl}
                      alt={userName}
                      width={36}
                      height={36}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    userName.charAt(0).toUpperCase()
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p
                    className="truncate text-sm font-semibold text-white"
                    title={userName}
                  >
                    {userName}
                  </p>
                  <p className="truncate text-[9px] font-bold uppercase tracking-normal text-tertiary/90">
                    {roleType.replace("_", " ")}
                  </p>
                  {displayBarangay && displayBarangay !== "N/A" && (
                    <p className="truncate text-[10px] text-slate-400">
                      {displayBarangay}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowNav(false);
                    setShowLogoutConfirm(true);
                  }}
                  aria-label="Sign out"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-slate-200 shadow-sm transition hover:bg-danger hover:text-white"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* LOGOUT CONFIRMATION MODAL */}
      <Modal
        open={showLogoutConfirm}
        onClose={() => setShowLogoutConfirm(false)}
        labelledBy="logout-title"
        size="sm"
        zIndexClassName="z-[120]"
        dismissible={!isLoggingOut}
      >
        <div className="relative overflow-hidden rounded-t-3xl bg-gradient-to-br from-[#012B80] via-primary to-[#0B48BE] px-5 pb-5 pt-5 text-white">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-10 -top-14 h-36 w-36 rounded-full bg-tertiary/20 blur-3xl"
          />
          <div className="relative flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-tertiary ring-1 ring-white/15">
                <LogOut className="h-4 w-4" />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-tertiary">
                  Session
                </p>
                <h3
                  id="logout-title"
                  className="text-lg font-black tracking-tight text-white"
                >
                  Sign out of your account?
                </h3>
              </div>
            </div>
            <button
              type="button"
              disabled={isLoggingOut}
              onClick={() => setShowLogoutConfirm(false)}
              aria-label="Close sign out confirmation"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-white transition hover:bg-white/20 disabled:opacity-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="relative mt-4 text-sm leading-relaxed text-white/75">
            You are about to end this session on the SK-Ledge official portal.
            You will return to the sign-in page.
          </p>
        </div>

        <div className="space-y-3 px-5 py-4">
          {/* ACTIVE SESSION */}
          <div className="flex items-center gap-3 rounded-xl border border-border bg-secondary/40 p-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary text-sm font-bold text-white">
              {resolvedAvatarUrl ? (
                <Image
                  src={resolvedAvatarUrl}
                  alt={userName}
                  width={40}
                  height={40}
                  className="h-full w-full object-cover"
                />
              ) : (
                userName.charAt(0).toUpperCase()
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-primary-foreground">
                {userName}
              </p>
              <p className="truncate text-[10px] font-bold uppercase tracking-[0.15em] text-secondary-foreground">
                {roleType.replace("_", " ")}
              </p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-[9px] font-bold uppercase tracking-widest text-success">
              <span className="h-1.5 w-1.5 rounded-full bg-success" />
              Active
            </span>
          </div>

          {/* SAFETY NOTE */}
          <div className="flex gap-3 rounded-xl border border-tertiary/40 bg-tertiary/10 p-3">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <p className="text-xs leading-relaxed text-secondary-foreground">
              Your ledger records stay safe on-chain and in the database. Sign
              in again with your registered account to continue auditing or
              managing barangay funds.
            </p>
          </div>
        </div>

        <footer className="flex flex-col gap-2.5 rounded-b-3xl border-t border-border bg-secondary/30 px-5 py-3.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={isLoggingOut}
            onClick={() => setShowLogoutConfirm(false)}
            className="w-full rounded-xl border border-border bg-white px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-secondary active:scale-[0.98] disabled:opacity-50 sm:w-auto sm:min-w-[132px]"
          >
            Stay Signed In
          </button>
          <button
            type="button"
            disabled={isLoggingOut}
            onClick={confirmLogout}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-danger px-4 py-2.5 text-sm font-bold text-white shadow-[0_6px_16px_-8px_rgba(220,38,38,0.6)] transition hover:bg-danger/90 active:scale-[0.98] disabled:opacity-60 sm:w-auto sm:min-w-[132px]"
          >
            {isLoggingOut ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Signing out...</span>
              </>
            ) : (
              <>
                <LogOut className="h-4 w-4" />
                <span>Yes, Log Out</span>
              </>
            )}
          </button>
        </footer>
      </Modal>
    </>
  );
}
