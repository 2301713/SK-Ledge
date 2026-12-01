"use client";

import LogoLoader from "@/components/LogoLoader";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import SideBar from "@/components/dashboard/SideBar";
import TopBar from "@/components/dashboard/ui/TopBar";
import PageHeader from "@/components/dashboard/ui/PageHeader";
import { Card, CardHeader } from "@/components/dashboard/ui/Card";
import { supabase } from "@/lib/supabase";
import { useAuthStore } from "@/lib/useAuthStore";
import { useToast } from "@/lib/useToast";
import {
  mergeCategoryNames,
  defaultsForCategoryKind,
  type CategoryKind,
} from "@/lib/categories";
import { Layers, Loader2, Plus, Tag, Trash2 } from "lucide-react";

interface CategoryRow {
  id: string;
  name: string;
  kind: CategoryKind;
  created_at: string;
}

const SECTIONS: {
  kind: CategoryKind;
  title: string;
  subtitle: string;
  placeholder: string;
}[] = [
  {
    kind: "project",
    title: "Project Proposal Categories",
    subtitle:
      "Available to every SK Chairperson when filing a new project proposal.",
    placeholder: "e.g. Disaster Preparedness",
  },
  {
    kind: "expense",
    title: "Expense Categories",
    subtitle:
      "Available to every SK Treasurer when recording allocations and expenses.",
    placeholder: "e.g. Medical Supplies",
  },
];

export default function AdminCategoriesPage() {
  const router = useRouter();
  const toast = useToast();
  const {
    currentUser,
    isLoading,
    setCurrentUser,
    setIsLoading,
    setUserProfile,
  } = useAuthStore();

  const [rows, setRows] = useState<CategoryRow[]>([]);
  const [drafts, setDrafts] = useState<Record<CategoryKind, string>>({
    project: "",
    expense: "",
  });
  const [busyKind, setBusyKind] = useState<CategoryKind | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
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

        const { data: categoryRows, error: categoriesError } = await supabase
          .from("categories")
          .select("id, name, kind, created_at")
          .order("created_at", { ascending: true });

        if (categoriesError) throw categoriesError;
        setRows((categoryRows ?? []) as CategoryRow[]);
      } catch (error) {
        console.error("Failed to load categories", error);
        toast.error("Could not load the category catalog.");
      } finally {
        setIsLoading(false);
      }
    };

    if (!authAttemptedRef.current) {
      authAttemptedRef.current = true;
      loadUser();
    }
  }, [router, setCurrentUser, setIsLoading, setUserProfile, toast]);

  const addedFor = (kind: CategoryKind) =>
    rows.filter((row) => row.kind === kind).map((row) => row.name);

  const optionsFor = (kind: CategoryKind) =>
    mergeCategoryNames(defaultsForCategoryKind(kind), addedFor(kind));

  const handleAdd = async (kind: CategoryKind) => {
    const name = drafts[kind].trim();
    if (!name) {
      toast.error("Enter a category name first.");
      return;
    }

    if (optionsFor(kind).some((option) => option.toLowerCase() === name.toLowerCase())) {
      toast.error(`"${name}" already exists in this list.`);
      return;
    }

    setBusyKind(kind);
    try {
      const { data, error } = await supabase
        .from("categories")
        .insert({ name, kind })
        .select("id, name, kind, created_at")
        .single();

      if (error) throw error;

      setRows((prev) => [...prev, data as CategoryRow]);
      setDrafts((prev) => ({ ...prev, [kind]: "" }));
      toast.success(`"${name}" added. It is now available system-wide.`);
    } catch (error) {
      console.error("Failed to add category", error);
      toast.error(
        error instanceof Error ? error.message : "Could not add the category.",
      );
    } finally {
      setBusyKind(null);
    }
  };

  const handleRemove = async (row: CategoryRow) => {
    setRemovingId(row.id);
    try {
      const { error } = await supabase
        .from("categories")
        .delete()
        .eq("id", row.id);

      if (error) throw error;

      setRows((prev) => prev.filter((item) => item.id !== row.id));
      toast.success(`"${row.name}" removed.`);
    } catch (error) {
      console.error("Failed to remove category", error);
      toast.error("Could not remove the category.");
    } finally {
      setRemovingId(null);
    }
  };

  if (isLoading) return <LogoLoader />;

  return (
    <div className="flex min-h-screen flex-col gap-2 bg-background p-2 sm:gap-4 sm:p-4 lg:flex-row">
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
          title="Category Catalog"
          subtitle="Add project proposal and expense categories. Everything you add here is used across all barangays."
        />

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-6">
          {SECTIONS.map((section) => (
            <Card key={section.kind}>
              <CardHeader
                eyebrow={
                  section.kind === "project" ? "Proposals" : "Finance"
                }
                title={section.title}
                subtitle={section.subtitle}
              />

              <div className="flex flex-col gap-3 sm:flex-row">
                <input
                  type="text"
                  value={drafts[section.kind]}
                  onChange={(event) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [section.kind]: event.target.value,
                    }))
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void handleAdd(section.kind);
                    }
                  }}
                  placeholder={section.placeholder}
                  className="w-full rounded-xl border border-border bg-white px-4 py-2.5 text-sm font-semibold text-primary-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
                <button
                  type="button"
                  onClick={() => void handleAdd(section.kind)}
                  disabled={busyKind === section.kind}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busyKind === section.kind ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  Add
                </button>
              </div>

              <div className="mt-4 space-y-2">
                {optionsFor(section.kind).map((name) => {
                  const row = rows.find(
                    (item) =>
                      item.kind === section.kind &&
                      item.name.toLowerCase() === name.toLowerCase(),
                  );

                  return (
                    <div
                      key={`${section.kind}-${name}`}
                      className="flex items-center gap-3 rounded-xl border border-border bg-secondary/30 px-3 py-2.5"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-primary">
                        {section.kind === "project" ? (
                          <Layers className="h-4 w-4" />
                        ) : (
                          <Tag className="h-4 w-4" />
                        )}
                      </span>
                      <span className="flex-1 truncate text-sm font-semibold text-primary-foreground">
                        {name}
                      </span>
                      {row ? (
                        <button
                          type="button"
                          onClick={() => void handleRemove(row)}
                          disabled={removingId === row.id}
                          className="rounded-lg p-1.5 text-secondary-foreground transition hover:bg-danger/10 hover:text-danger disabled:opacity-50"
                          aria-label={`Remove ${name}`}
                        >
                          {removingId === row.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Trash2 className="h-4 w-4" />
                          )}
                        </button>
                      ) : (
                        <span className="text-[10px] font-bold uppercase tracking-widest text-secondary-foreground/60">
                          Default
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          ))}
        </div>
      </main>
    </div>
  );
}
