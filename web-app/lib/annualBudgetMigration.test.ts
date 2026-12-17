import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  join(
    process.cwd(),
    "supabase",
    "migrations",
    "20261217100000_annual_budgets.sql",
  ),
  "utf8",
);

describe("annual budget migration", () => {
  it("adds barangay/year Annual Budget records and separate line items", () => {
    expect(sql).toMatch(/create table if not exists public\.annual_budgets/i);
    expect(sql).toMatch(/budget_year smallint not null check \(budget_year between 2000 and 2100\)/i);
    expect(sql).toMatch(/total_amount_centavos bigint not null/i);
    expect(sql).toMatch(/unique index if not exists annual_budgets_barangay_year_key/i);
    expect(sql).toMatch(/create table if not exists public\.annual_budget_line_items/i);
    expect(sql).toMatch(/abyip_ppa_id uuid references public\.abyip_ppas\(id\)/i);
    expect(sql).toMatch(/project_id bigint references public\.projects\(id\)/i);
    expect(sql).toMatch(/annual_budget_line_items_target_check/i);
  });

  it("links private documents with a dedicated kind and parent constraint", () => {
    expect(sql).toMatch(
      /alter table public\.documents\s+add column if not exists annual_budget_id uuid/i,
    );
    expect(sql).toMatch(
      /foreign key \(annual_budget_id\) references public\.annual_budgets\(id\)/i,
    );
    expect(sql).toContain("annual_budget_support");
    expect(sql).toMatch(/document_kind = 'annual_budget_support'/);
    expect(sql).toMatch(/documents_annual_budget_sha256_unique/i);
  });

  it("validates same-barangay/year links and makes records immutable", () => {
    expect(sql).toMatch(/create or replace function public\.validate_annual_budget/i);
    expect(sql).toMatch(/ANNUAL_BUDGET_APPROVAL_DATE_IN_FUTURE/);
    expect(sql).toMatch(/create or replace function public\.validate_annual_budget_line_item/i);
    expect(sql).toMatch(/ANNUAL_BUDGET_PPA_BARANGAY_MISMATCH/);
    expect(sql).toMatch(/ANNUAL_BUDGET_PPA_YEAR_MISMATCH/);
    expect(sql).toMatch(/ANNUAL_BUDGET_PROJECT_BARANGAY_MISMATCH/);
    expect(sql).toMatch(/ANNUAL_BUDGET_PROJECT_YEAR_MISMATCH/);
    expect(sql).toMatch(/ANNUAL_BUDGET_PROJECT_PPA_MISMATCH/);
    expect(sql).toMatch(/create trigger annual_budgets_immutable_trigger/i);
    expect(sql).toMatch(/create trigger annual_budget_line_items_immutable_trigger/i);
    expect(sql).toMatch(/documents_annual_budget_immutable_trigger/i);
  });

  it("restricts reads by role and barangay and blocks direct client writes", () => {
    expect(sql).toMatch(/alter table public\.annual_budgets enable row level security/i);
    expect(sql).toMatch(/alter table public\.annual_budget_line_items enable row level security/i);
    expect(sql).toMatch(/revoke all on public\.annual_budgets from public, anon, authenticated/i);
    expect(sql).toMatch(/grant select on public\.annual_budgets to authenticated/i);
    expect(sql).toMatch(/create policy "annual_budgets_view"/i);
    expect(sql).toMatch(/public\.is_official\(array\['SK_Chairperson'::text, 'SK_Treasurer'::text\]\)/i);
    expect(sql).toMatch(/create policy documents_annual_budget_select_guard/i);
    expect(sql).toMatch(/create policy documents_annual_budget_insert_guard/i);
    expect(sql).not.toMatch(/create policy .* on public\.annual_budgets for insert/i);
    expect(sql).not.toMatch(/create policy .* on public\.annual_budgets for update/i);
    expect(sql).not.toMatch(/create policy .* on public\.annual_budgets for delete/i);
  });

  it("saves the budget, line items, and documents atomically through a service-role RPC", () => {
    expect(sql).toMatch(/create or replace function public\.record_annual_budget/i);
    expect(sql).toMatch(/v_profile\.role_type <> 'SK_Treasurer'/i);
    expect(sql).toMatch(/ANNUAL_BUDGET_RECORDER_NOT_AUTHORIZED/);
    expect(sql).toMatch(/insert into public\.annual_budgets/i);
    expect(sql).toMatch(/insert into public\.annual_budget_line_items/i);
    expect(sql).toMatch(/insert into public\.documents/i);
    expect(sql).toMatch(/revoke all on function public\.record_annual_budget/i);
    expect(sql).toMatch(/grant execute on function public\.record_annual_budget/i);
    expect(sql).toMatch(/to service_role;/i);
  });
});
