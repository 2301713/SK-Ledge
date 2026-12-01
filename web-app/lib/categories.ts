import { supabase } from "./supabase";
import { PROJECT_CATEGORIES } from "./dummyData";

export type CategoryKind = "project" | "expense";

export interface ManagedCategory {
  id: string;
  name: string;
  kind: CategoryKind;
  created_at: string;
}

/**
 * Built-in fallbacks. Administrators can add more from the admin dashboard;
 * those additions are merged in so existing records keep their old labels.
 */
export const DEFAULT_PROJECT_CATEGORIES: readonly string[] = PROJECT_CATEGORIES;

export const DEFAULT_EXPENSE_CATEGORIES: readonly string[] = [
  "Sports & Development",
  "Education",
  "Health",
  "Environment",
  "Governance",
  "Office Supplies",
  "Transportation",
  "Communication",
  "Utilities",
  "Other",
];

const DEFAULTS: Record<CategoryKind, readonly string[]> = {
  project: DEFAULT_PROJECT_CATEGORIES,
  expense: DEFAULT_EXPENSE_CATEGORIES,
};

export function defaultsForCategoryKind(kind: CategoryKind): string[] {
  return [...DEFAULTS[kind]];
}

/** Merge case-insensitively while preserving the first spelling seen. */
export function mergeCategoryNames(
  defaults: readonly string[],
  added: readonly string[],
): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];

  for (const name of [...defaults, ...added]) {
    const trimmed = name.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    merged.push(trimmed);
  }

  return merged;
}

export async function fetchCategories(kind: CategoryKind): Promise<string[]> {
  const defaults = defaultsForCategoryKind(kind);

  const { data, error } = await supabase
    .from("categories")
    .select("name")
    .eq("kind", kind)
    .order("name", { ascending: true });

  if (error) {
    console.error(`Failed to load ${kind} categories:`, error.message);
    return defaults;
  }

  return mergeCategoryNames(
    defaults,
    (data ?? []).map((row: { name: string | null }) => row.name ?? ""),
  );
}
