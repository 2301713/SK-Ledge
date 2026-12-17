import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  join(
    process.cwd(),
    "supabase",
    "migrations",
    "20261216150000_budget_allocation_evidence.sql",
  ),
  "utf8",
);

describe("budget and allocation evidence migration", () => {
  it("links documents to existing ABYIP PPA and Allocation rows without duplicating amounts", () => {
    expect(sql).toMatch(
      /alter table public\.documents\s+add column if not exists abyip_ppa_id uuid/i,
    );
    expect(sql).toMatch(
      /alter table public\.documents\s+add column if not exists allocation_id uuid/i,
    );
    expect(sql).toMatch(
      /foreign key \(abyip_ppa_id\) references public\.abyip_ppas\(id\)/i,
    );
    expect(sql).toMatch(
      /foreign key \(allocation_id\) references public\.allocations\(id\)/i,
    );
    expect(sql).toContain("abyip_budget_support");
    expect(sql).toContain("allocation_support");
    expect(sql).toMatch(/documents_evidence_parent_check/i);
    expect(sql).not.toMatch(/insert into public\.allocations/i);
    expect(sql).not.toMatch(/update public\.allocations/i);
    expect(sql).not.toMatch(/insert into public\.abyip_ppas/i);
    expect(sql).not.toMatch(/update public\.abyip_ppas/i);
  });

  it("enforces parent existence, allocation ledger identity, and immutability", () => {
    expect(sql).toMatch(
      /create or replace function public\.validate_budget_evidence_document/i,
    );
    expect(sql).toMatch(/BUDGET_EVIDENCE_PARENT_NOT_FOUND/);
    expect(sql).toMatch(/BUDGET_EVIDENCE_ALLOCATION_UNVERIFIED/);
    expect(sql).toMatch(
      /create trigger documents_budget_evidence_validation_trigger/i,
    );
    expect(sql).toMatch(
      /create or replace function public\.prevent_budget_evidence_mutation/i,
    );
    expect(sql).toMatch(
      /create trigger documents_budget_evidence_immutable_trigger/i,
    );
    expect(sql).toMatch(/BUDGET_EVIDENCE_IMMUTABLE/);
  });

  it("guards reads and blocks direct authenticated inserts of evidence", () => {
    expect(sql).toMatch(
      /create policy documents_budget_evidence_select_guard/i,
    );
    expect(sql).toMatch(/as restrictive for select to authenticated/i);
    expect(sql).toMatch(
      /create policy documents_budget_evidence_insert_guard/i,
    );
    expect(sql).toMatch(/as restrictive for insert to authenticated/i);
    expect(sql).toMatch(
      /public\.is_official\(\s*array\[\s*'SK_Chairperson'::text,\s*'SK_Treasurer'::text\s*\]\s*\)/i,
    );
    expect(sql).toMatch(/p\.barangay = public\.current_barangay\(\)/i);
    expect(sql).toMatch(/a\.barangay = public\.current_barangay\(\)/i);
  });

  it("validates actor role, barangay, and allocation identity in a service-role RPC", () => {
    expect(sql).toMatch(
      /create or replace function public\.attach_budget_evidence/i,
    );
    expect(sql).toMatch(/v_profile\.role_type <> 'SK_Chairperson'/i);
    expect(sql).toMatch(/v_profile\.role_type <> 'SK_Treasurer'/i);
    expect(sql).toMatch(/BUDGET_EVIDENCE_PARENT_BARANGAY_MISMATCH/);
    expect(sql).toMatch(
      /v_allocation\.blockchain_record_id <> p_blockchain_record_id/i,
    );
    expect(sql).toMatch(/insert into public\.documents/i);
    expect(sql).toMatch(/revoke all on function public\.attach_budget_evidence/i);
    expect(sql).toMatch(/grant execute on function public\.attach_budget_evidence/i);
    expect(sql).toMatch(/to service_role;/i);
  });
});
