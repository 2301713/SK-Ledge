import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  join(
    process.cwd(),
    "supabase",
    "migrations",
    "20261217090000_generated_report_archives.sql",
  ),
  "utf8",
);

const mergeSql = readFileSync(
  join(
    process.cwd(),
    "supabase",
    "migrations",
    "20261219110000_merge_report_archive_links.sql",
  ),
  "utf8",
);

describe("generated report archives migration", () => {
  it("adds archive metadata and optional source-record links", () => {
    expect(sql).toMatch(/create table if not exists public\.report_archives/i);
    expect(sql).toMatch(/report_kind text not null check \(report_kind in \('liquidation', 'financial-summary'\)\)/i);
    expect(sql).toMatch(/period_start date not null/i);
    expect(sql).toMatch(/period_end date not null/i);
    expect(sql).toMatch(/report_archives_period_check check \(period_end >= period_start\)/i);
    expect(sql).toMatch(/create table if not exists public\.report_archive_links/i);
    expect(sql).toMatch(/project_id bigint references public\.projects\(id\)/i);
    expect(sql).toMatch(/expense_id uuid references public\.expenses\(id\)/i);
    expect(sql).toMatch(/generated_report/);
  });

  it("keeps generated reports distinct from uploaded liquidation files", () => {
    expect(sql).toMatch(/document_kind = 'generated_report'/);
    expect(sql).toMatch(/document_kind <> 'generated_report'/);
    expect(sql).toMatch(/documents_report_archive_insert_guard/i);
    expect(sql).toMatch(/liquidation_report \(externally uploaded\)/i);
    expect(sql).not.toMatch(/insert into public\.expenses/i);
    expect(sql).not.toMatch(/update public\.expenses/i);
    expect(sql).not.toMatch(/delete from public\.expenses/i);
  });

  it("validates links against barangay and period and keeps rows immutable", () => {
    expect(sql).toMatch(/create or replace function public\.validate_report_archive_link/i);
    expect(sql).toMatch(/REPORT_ARCHIVE_LINK_BARANGAY_MISMATCH/);
    expect(sql).toMatch(/REPORT_ARCHIVE_LINK_NOT_SOURCE/);
    expect(sql).toMatch(/REPORT_ARCHIVE_LINK_TARGET_NOT_FOUND/);
    expect(sql).toMatch(/report_archive_links_validation_trigger/i);
    expect(sql).toMatch(/prevent_report_archive_mutation/i);
    expect(sql).toMatch(/report_archives_immutable_trigger/i);
    expect(sql).toMatch(/documents_generated_report_immutable_trigger/i);
    expect(sql).toMatch(/REPORT_ARCHIVE_IMMUTABLE/);
  });

  it("restricts reads by role and barangay and blocks direct authenticated inserts", () => {
    expect(sql).toMatch(/create policy report_archives_view/i);
    expect(sql).toMatch(/create policy report_archive_links_view/i);
    expect(sql).toMatch(/create policy documents_report_archive_select_guard/i);
    expect(sql).toMatch(/as restrictive for select to authenticated/i);
    expect(sql).toMatch(/public\.is_official\(array\['Admin'::text, 'COA'::text, 'SK_Federation'::text\]\)/i);
    expect(sql).toMatch(/ra\.barangay = public\.current_barangay\(\)/i);
    expect(sql).toMatch(/as restrictive for insert to authenticated/i);
    expect(sql).toMatch(/revoke all on public\.report_archives from anon, authenticated/i);
  });

  it("saves the document, archive, and links together in a service-role RPC", () => {
    expect(sql).toMatch(/create or replace function public\.archive_generated_report/i);
    expect(sql).toMatch(/v_profile\.role_type not in \('SK_Chairperson', 'SK_Treasurer'\)/i);
    expect(sql).toMatch(/REPORT_ARCHIVE_ACTOR_NOT_AUTHORIZED/);
    expect(sql).toMatch(/insert into public\.documents/i);
    expect(sql).toMatch(/insert into public\.report_archives/i);
    expect(sql).toMatch(/insert into public\.report_archive_links/i);
    expect(sql).toMatch(/revoke all on function public\.archive_generated_report/i);
    expect(sql).toMatch(/grant execute on function public\.archive_generated_report/i);
    expect(sql).toMatch(/to service_role;/i);
  });
});

describe("report archive links merge migration", () => {
  it("stores linked project and expense IDs on report_archives and backfills them", () => {
    expect(mergeSql).toMatch(/alter table public\.report_archives/i);
    expect(mergeSql).toMatch(/add column if not exists project_ids bigint\[\] not null default '\{\}'::bigint\[\]/i);
    expect(mergeSql).toMatch(/add column if not exists expense_ids uuid\[\] not null default '\{\}'::uuid\[\]/i);
    expect(mergeSql).toMatch(/update public\.report_archives ra/i);
    expect(mergeSql).toMatch(/from public\.report_archive_links l/i);
    expect(mergeSql).toMatch(/drop table if exists public\.report_archive_links/i);
    expect(mergeSql).toMatch(/drop function if exists public\.validate_report_archive_link/i);
  });

  it("validates linked IDs on the archive row and saves them in the RPC", () => {
    expect(mergeSql).toMatch(/create or replace function public\.validate_report_archive/i);
    expect(mergeSql).toMatch(/foreach v_project_id in array coalesce\(new\.project_ids/i);
    expect(mergeSql).toMatch(/foreach v_expense_id in array coalesce\(new\.expense_ids/i);
    expect(mergeSql).toMatch(/REPORT_ARCHIVE_LINK_TARGET_NOT_FOUND/);
    expect(mergeSql).toMatch(/REPORT_ARCHIVE_LINK_BARANGAY_MISMATCH/);
    expect(mergeSql).toMatch(/REPORT_ARCHIVE_LINK_NOT_SOURCE/);
    expect(mergeSql).toMatch(/create or replace function public\.archive_generated_report/i);
    expect(mergeSql).toMatch(/project_ids,\s*expense_ids/i);
    expect(mergeSql).not.toMatch(/insert into public\.report_archive_links/i);
  });
});
