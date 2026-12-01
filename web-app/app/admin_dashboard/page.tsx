"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import SideBar from "@/components/dashboard/SideBar";
import TopBar from "@/components/dashboard/ui/TopBar";
import PageHeader from "@/components/dashboard/ui/PageHeader";
import StatCard from "@/components/dashboard/ui/StatCard";
import LogoLoader from "@/components/LogoLoader";
import { supabase } from "@/lib/supabase";
import { useAuthStore } from "@/lib/useAuthStore";
import React from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  TrendingDown,
  TrendingUp,
  Users,
} from "lucide-react";

interface DashboardStats {
  totalAccounts: number;
  pendingAccounts: number;
  approvedAccounts: number;
  rejectedAccounts: number;
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const {
    currentUser,
    isLoading,
    setCurrentUser,
    setIsLoading,
    setUserProfile,
  } = useAuthStore();

  const [stats, setStats] = React.useState<DashboardStats>({
    totalAccounts: 0,
    pendingAccounts: 0,
    approvedAccounts: 0,
    rejectedAccounts: 0,
  });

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

        // Fetch account statistics
        const { data: allAccounts, error: accountsError } = await supabase
          .from("profiles")
          .select(
            "id, approval_status, username, full_name, role_type, barangay, email",
          );

        if (!accountsError && allAccounts) {
          const pending = allAccounts.filter(
            (a) => a.approval_status === "pending",
          ).length;
          const approved = allAccounts.filter(
            (a) => a.approval_status === "approved",
          ).length;
          const rejected = allAccounts.filter(
            (a) => a.approval_status === "rejected",
          ).length;

          setStats({
            totalAccounts: allAccounts.length,
            pendingAccounts: pending,
            approvedAccounts: approved,
            rejectedAccounts: rejected,
          });
        }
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

  const pct = (numerator: number, denominator: number) =>
    denominator > 0 ? Math.round((numerator / denominator) * 100) : 0;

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
          hideSearch
        />

        <PageHeader
          eyebrow="Admin Dashboard"
          title="System Overview"
          subtitle="Manage user accounts, approvals, and access across the SK-Ledge platform."
        />

        {/* STAT ROW */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6 xl:grid-cols-4">
          <StatCard
            label="Total Accounts"
            value={stats.totalAccounts}
            icon={Users}
            variant="brand"
            trend={`${stats.approvedAccounts} approved accounts`}
            trendIcon={TrendingUp}
          />
          <StatCard
            label="Pending"
            value={stats.pendingAccounts}
            icon={Clock}
            trend={`${pct(stats.pendingAccounts, stats.totalAccounts)}% of all accounts`}
            trendIcon={AlertCircle}
          />
          <StatCard
            label="Approved"
            value={stats.approvedAccounts}
            icon={CheckCircle2}
            trend={`${pct(stats.approvedAccounts, stats.totalAccounts)}% of all accounts`}
            trendIcon={TrendingUp}
          />
          <StatCard
            label="Rejected"
            value={stats.rejectedAccounts}
            icon={AlertCircle}
            trend={`${pct(stats.rejectedAccounts, stats.totalAccounts)}% of all accounts`}
            trendIcon={TrendingDown}
          />
        </div>

      </main>
    </div>
  );
}
