import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  join(
    process.cwd(),
    "supabase",
    "migrations",
    "20261216110000_project_plan_linkage.sql",
  ),
  "utf8",
);

describe("project plan linkage migration", () => {
  it("adds the barangay-scoped plan tables and optional project link", () => {
    expect(sql).toMatch(/create table if not exists public\.cbydp_objectives/i);
    expect(sql).toMatch(/create table if not exists public\.abyip_ppas/i);
    expect(sql).toMatch(
      /alter table public\.projects\s+add column if not exists abyip_ppa_id uuid/i,
    );
    expect(sql).not.toMatch(/abyip_ppa_id uuid not null/i);
    expect(sql).toMatch(
      /foreign key \(abyip_ppa_id\) references public\.abyip_ppas\(id\) on delete set null/i,
    );
  });

  it("enforces same-barangay links and Budget Year rules with triggers", () => {
    expect(sql).toMatch(/create or replace function public\.validate_project_plan_link/i);
    expect(sql).toMatch(/ABYIP_PPA_BARANGAY_MISMATCH/);
    expect(sql).toMatch(/BUDGET_YEAR_MISMATCH/);
    expect(sql).toMatch(/BUDGET_YEAR_OUTSIDE_CBYDP_PERIOD/);
    expect(sql).toMatch(/create trigger projects_plan_link_trigger/i);
    expect(sql).toMatch(/create trigger abyip_ppas_plan_link_trigger/i);
    expect(sql).toMatch(/create trigger cbydp_objectives_plan_update_trigger/i);
  });

  it("restricts plan records to approved Chairpersons in their own barangay", () => {
    for (const policy of [
      "cbydp_objectives_chairperson_select",
      "cbydp_objectives_chairperson_insert",
      "cbydp_objectives_chairperson_update",
      "abyip_ppas_chairperson_select",
      "abyip_ppas_chairperson_insert",
      "abyip_ppas_chairperson_update",
    ]) {
      expect(sql).toContain(`create policy "${policy}"`);
    }

    expect(sql).toMatch(
      /public\.is_official\(array\['SK_Chairperson'::text\]\)\s+and barangay = public\.current_barangay\(\)/i,
    );
    expect(sql).toMatch(/revoke all on public\.cbydp_objectives from public, anon/i);
    expect(sql).toMatch(/revoke all on public\.abyip_ppas from public, anon/i);
  });

  it("removes the Treasurer from the project update policy", () => {
    const projectPolicy = sql.match(
      /create policy "projects_officials_update"[\s\S]*?;/i,
    )?.[0];

    expect(projectPolicy).toBeDefined();
    expect(projectPolicy).toMatch(/SK_Chairperson/);
    expect(projectPolicy).not.toMatch(/SK_Treasurer/);
  });
});
