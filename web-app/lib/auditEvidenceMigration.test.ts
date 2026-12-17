import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  join(
    process.cwd(),
    "supabase",
    "migrations",
    "20261216160000_coa_audit_review_documents.sql",
  ),
  "utf8",
);

describe("COA audit review documents migration", () => {
  it("links documents to an exact audit review and its expense", () => {
    expect(sql).toMatch(
      /alter table public\.documents\s+add column if not exists expense_audit_id uuid/i,
    );
    expect(sql).toMatch(
      /foreign key \(expense_audit_id\) references public\.expense_audits\(id\)/i,
    );
    expect(sql).toContain("coa_audit_support");
    expect(sql).toMatch(/documents_expense_audit_sha256_unique/i);
    expect(sql).toMatch(/documents_evidence_parent_check/i);
    expect(sql).not.toMatch(/insert into public\.expenses/i);
    expect(sql).not.toMatch(/update public\.expenses/i);
    expect(sql).not.toMatch(/delete from public\.expense_audits/i);
  });

  it("validates review and expense linkage and keeps rows immutable", () => {
    expect(sql).toMatch(
      /create or replace function public\.validate_coa_audit_support_document/i,
    );
    expect(sql).toMatch(/documents_coa_audit_validation_trigger/i);
    expect(sql).toMatch(/COA_AUDIT_SUPPORT_REVIEW_NOT_FOUND/);
    expect(sql).toMatch(/COA_AUDIT_SUPPORT_EXPENSE_MISMATCH/);
    expect(sql).toMatch(
      /create or replace function public\.prevent_coa_audit_support_mutation/i,
    );
    expect(sql).toMatch(/documents_coa_audit_immutable_trigger/i);
    expect(sql).toMatch(/COA_AUDIT_SUPPORT_IMMUTABLE/);
  });

  it("restricts reads to COA and Admin and blocks direct authenticated inserts", () => {
    expect(sql).toMatch(/create policy documents_coa_audit_select_guard/i);
    expect(sql).toMatch(/as restrictive for select to authenticated/i);
    expect(sql).toMatch(/create policy documents_coa_audit_insert_guard/i);
    expect(sql).toMatch(/as restrictive for insert to authenticated/i);
    expect(sql).toMatch(
      /public\.is_official\(array\['COA'::text, 'Admin'::text\]\)/i,
    );
  });

  it("saves the review and documents together in a service-role RPC", () => {
    expect(sql).toMatch(
      /create or replace function public\.attach_coa_audit_review/i,
    );
    expect(sql).toMatch(/v_profile\.role_type <> 'COA'/i);
    expect(sql).toMatch(/COA_AUDIT_SUPPORT_ACTOR_NOT_AUTHORIZED/);
    expect(sql).toMatch(/COA_AUDIT_SUPPORT_EXPENSE_VOIDED/);
    expect(sql).toMatch(/v_expense\.voided/i);
    expect(sql).toMatch(/insert into public\.expense_audits/i);
    expect(sql).toMatch(/insert into public\.documents/i);
    expect(sql).toMatch(/revoke all on function public\.attach_coa_audit_review/i);
    expect(sql).toMatch(/grant execute on function public\.attach_coa_audit_review/i);
    expect(sql).toMatch(/to service_role;/i);
  });
});
