import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  join(
    process.cwd(),
    "supabase",
    "migrations",
    "20261216140000_procurement_methods.sql",
  ),
  "utf8",
);

describe("procurement methods migration", () => {
  it("adds the barangay-scoped procurement_methods table with optional links", () => {
    expect(sql).toMatch(/create table if not exists public\.procurement_methods/i);
    expect(sql).toMatch(
      /project_id bigint not null references public\.projects\(id\) on delete restrict/i,
    );
    expect(sql).toMatch(
      /bid_id uuid references public\.bids\(id\) on delete restrict/i,
    );
    expect(sql).toMatch(
      /award_id uuid references public\.awards\(id\) on delete restrict/i,
    );
    expect(sql).toMatch(/method_description text not null/i);
    expect(sql).toMatch(/recorded_by uuid not null/i);
    expect(sql).toMatch(/recorded_at timestamptz not null default now\(\)/i);
    expect(sql).toMatch(/create unique index if not exists procurement_methods_project_id_key/i);
  });

  it("links private supporting documents with a dedicated kind", () => {
    expect(sql).toMatch(
      /alter table public\.documents\s+add column if not exists procurement_method_id uuid/i,
    );
    expect(sql).toMatch(
      /foreign key \(procurement_method_id\) references public\.procurement_methods\(id\)/i,
    );
    expect(sql).toContain("procurement_support");
  });

  it("enforces project, bid, award, and immutability rules in the database", () => {
    expect(sql).toMatch(/create or replace function public\.validate_procurement_method/i);
    expect(sql).toMatch(/PROCUREMENT_METHOD_PROJECT_NOT_FOUND/);
    expect(sql).toMatch(/PROCUREMENT_METHOD_PROJECT_BARANGAY_MISMATCH/);
    expect(sql).toMatch(/PROCUREMENT_METHOD_BID_PROJECT_MISMATCH/);
    expect(sql).toMatch(/PROCUREMENT_METHOD_AWARD_PROJECT_MISMATCH/);
    expect(sql).toMatch(/create trigger procurement_methods_validation_trigger/i);
    expect(sql).toMatch(
      /create or replace function public\.prevent_procurement_method_mutation/i,
    );
    expect(sql).toMatch(/create trigger procurement_methods_immutable_trigger/i);
  });

  it("restricts reads and blocks direct client writes", () => {
    expect(sql).toMatch(
      /alter table public\.procurement_methods enable row level security/i,
    );
    expect(sql).toMatch(
      /revoke all on public\.procurement_methods from public, anon, authenticated/i,
    );
    expect(sql).toMatch(/grant select on public\.procurement_methods to authenticated/i);
    expect(sql).toMatch(/grant all on public\.procurement_methods to service_role/i);
    expect(sql).toMatch(/create policy "procurement_methods_view"/i);
    expect(sql).toMatch(
      /public\.is_official\(array\['SK_Chairperson'::text, 'SK_Treasurer'::text\]\)/i,
    );
    expect(sql).not.toMatch(/create policy .* on public\.procurement_methods for insert/i);
    expect(sql).not.toMatch(/create policy .* on public\.procurement_methods for update/i);
    expect(sql).not.toMatch(/create policy .* on public\.procurement_methods for delete/i);

    expect(sql).toMatch(/create policy documents_procurement_select_guard/i);
    expect(sql).toMatch(/as restrictive for select to authenticated/i);
    expect(sql).toMatch(/create policy documents_procurement_insert_guard/i);
    expect(sql).toMatch(/as restrictive for insert to authenticated/i);
  });

  it("saves the method and its supporting documents atomically through a service-role RPC", () => {
    expect(sql).toMatch(
      /create or replace function public\.record_procurement_method/i,
    );
    expect(sql).toMatch(/insert into public\.procurement_methods/i);
    expect(sql).toMatch(/insert into public\.documents/i);
    expect(sql).toMatch(/PROCUREMENT_METHOD_RECORDER_NOT_AUTHORIZED/);
    expect(sql).toMatch(/revoke all on function public\.record_procurement_method/i);
    expect(sql).toMatch(/grant execute on function public\.record_procurement_method/i);
    expect(sql).toMatch(/to service_role;/i);
  });
});
