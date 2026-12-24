import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  join(
    process.cwd(),
    "supabase",
    "migrations",
    "20261224100000_bid_bac_recommendations.sql",
  ),
  "utf8",
);

describe("bid BAC recommendations migration", () => {
  it("locks direct official bid status updates while preserving vendor withdrawal", () => {
    expect(sql).toMatch(
      /drop policy if exists "bids_officials_update" on public\.bids/i,
    );
    expect(sql).toMatch(/create or replace function public\.guard_bid_update\(\)/i);
    expect(sql).toMatch(/lower\(trim\(coalesce\(new\.status, ''\)\)\) = 'withdrawn'/i);
    expect(sql).toMatch(
      /auth\.uid\(\) = coalesce\(old\.user_id, old\.vendor_id\)/i,
    );
    expect(sql).toMatch(
      /Bid status may only be changed by vendor withdrawal or authorized server actions/i,
    );
    expect(sql).not.toMatch(/SK_Treasurer.*recommended/i);
  });

  it("adds a BAC recommendation record linked to one exact bid and private document", () => {
    expect(sql).toMatch(
      /create table if not exists public\.bid_bac_recommendations/i,
    );
    expect(sql).toMatch(
      /bid_id uuid not null unique references public\.bids\(id\) on delete restrict/i,
    );
    expect(sql).toMatch(
      /document_id uuid not null unique\s+references public\.documents\(id\) on delete restrict/i,
    );
    expect(sql).toMatch(
      /recorded_by uuid not null\s+references public\.profiles\(id\) on delete restrict/i,
    );
    expect(sql).toMatch(/bac_author_name text not null/i);
    expect(sql).toMatch(/bac_author_role text not null/i);
    expect(sql).not.toMatch(/recommendation_date/i);
    expect(sql).not.toMatch(/bac_recommendation.*date/i);
  });

  it("adds the private BAC document kind and rejects unrelated document links", () => {
    expect(sql).toMatch(/'bac_recommendation'/);
    expect(sql).toMatch(/documents_bac_recommendation_parent_check/i);
    expect(sql).toMatch(/documents_bac_recommendation_select_guard/i);
    expect(sql).toMatch(/documents_bac_recommendation_insert_guard/i);
    expect(sql).toMatch(/documents_bac_recommendation_immutable_trigger/i);
    expect(sql).toMatch(/Vendors cannot read BAC recommendation metadata/i);
    expect(sql).toMatch(/document_kind <> 'bac_recommendation'/i);
  });

  it("creates a service-role-only atomic recording function", () => {
    expect(sql).toMatch(
      /create or replace function public\.record_bac_recommendation\(/i,
    );
    expect(sql).toMatch(/p_bid_id uuid/);
    expect(sql).toMatch(/p_recorded_by uuid/);
    expect(sql).toMatch(
      /split_part\(p_storage_path, '\/', 2\) <> 'bac-recommendations'/i,
    );
    expect(sql).toMatch(
      /split_part\(p_storage_path, '\/', 3\) <> p_bid_id::text/i,
    );
    expect(sql).toMatch(/BAC_RECOMMENDATION_RECORDER_NOT_AUTHORIZED/);
    expect(sql).toMatch(/BAC_RECOMMENDATION_PROJECT_NOT_APPROVED/);
    expect(sql).toMatch(/BAC_RECOMMENDATION_ALREADY_RECORDED/);
    expect(sql).toMatch(
      /not in \('pending', 'recommended'\)/i,
    );
    expect(sql).toMatch(
      /update public\.bids\s+set status = 'recommended'/i,
    );
    expect(sql).toMatch(
      /revoke all on function public\.record_bac_recommendation\(/i,
    );
    expect(sql).toMatch(
      /grant execute on function public\.record_bac_recommendation\(/i,
    );
    expect(sql).toMatch(/to service_role;/i);
  });

  it("keeps recommendation records immutable and has no client write policies", () => {
    expect(sql).toMatch(/bid_bac_recommendations_immutable_trigger/i);
    expect(sql).toMatch(
      /revoke all on public\.bid_bac_recommendations from public, anon, authenticated/i,
    );
    expect(sql).toMatch(
      /grant select on public\.bid_bac_recommendations to authenticated/i,
    );
    expect(sql).toMatch(
      /No insert\/update\/delete policies or grants exist for anon\/authenticated/i,
    );
    expect(sql).not.toMatch(
      /create policy[^;]*on public\.bid_bac_recommendations\s+for (insert|update|delete)/i,
    );
    expect(sql).not.toMatch(
      /grant (insert|update|delete|all) on public\.bid_bac_recommendations to authenticated/i,
    );
  });
});
