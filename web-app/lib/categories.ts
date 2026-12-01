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

/**
 * Reads the admin-managed catalog. The built-in names are seeded into the
 * table on the first admin visit, so administrators can delete them too; the
 * constants above only act as a fallback while the table is still empty.
 */
export async function fetchCategories(kind: CategoryKind): Promise<string[]> {
  const { data, error } = await supabase
    .from("categories")
    .select("name")
    .eq("kind", kind)
    .order("name", { ascending: true });

  if (error) {
    console.error(`Failed to load ${kind} categories:`, error.message);
    return defaultsForCategoryKind(kind);
  }

  const names = (data ?? []).map((row: { name: string | null }) => row.name ?? "");
  return names.length > 0
    ? mergeCategoryNames([], names)
    : defaultsForCategoryKind(kind);
}

/**
 * Seeds the built-in catalog for a kind that has none of the defaults yet.
 * Once a kind has defaults in the table they are ordinary rows, so deleting
 * one sticks instead of being re-added on the next page load.
 */
export async function seedDefaultCategories(
  kind: CategoryKind,
  existingNames: readonly string[],
): Promise<ManagedCategory[]> {
  const existing = new Set(
    existingNames.map((name) => name.trim().toLowerCase()),
  );
  const defaults = defaultsForCategoryKind(kind);

  if (defaults.some((name) => existing.has(name.toLowerCase()))) {
    return [];
  }

  const { data, error } = await supabase
    .from("categories")
    .insert(defaults.map((name) => ({ name, kind })))
    .select("id, name, kind, created_at");

  if (error) {
    console.error(`Failed to seed ${kind} categories:`, error.message);
    return [];
  }

  return (data ?? []) as ManagedCategory[];
}
