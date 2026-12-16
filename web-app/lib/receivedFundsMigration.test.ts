import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  join(
    process.cwd(),
    "supabase",
    "migrations",
    "20261216120000_received_funds.sql",
  ),
  "utf8",
);

describe("received funds migration", () => {
  it("adds the barangay-scoped received_funds table and optional links", () => {
    expect(sql).toMatch(/create table if not exists public\.received_funds/i);
    expect(sql).toMatch(/amount_centavos bigint not null/i);
    expect(sql).toMatch(/check \(amount_centavos > 0/i);
    expect(sql).toMatch(/recorded_by uuid not null/i);
    expect(sql).toMatch(/recorded_at timestamptz not null default now\(\)/i);
    expect(sql).toMatch(
      /project_id bigint references public\.projects\(id\) on delete restrict/i,
    );
    expect(sql).toMatch(
      /abyip_ppa_id uuid references public\.abyip_ppas\(id\) on delete restrict/i,
    );
  });

  it("links private supporting documents with a dedicated kind", () => {
    expect(sql).toMatch(
      /alter table public\.documents\s+add column if not exists received_fund_id uuid/i,
    );
    expect(sql).toMatch(
      /foreign key \(received_fund_id\) references public\.received_funds\(id\)/i,
    );
    expect(sql).toContain("funds_received_support");
  });

  it("enforces dates, links, and immutability in the database", () => {
    expect(sql).toMatch(/create or replace function public\.validate_received_fund/i);
    expect(sql).toMatch(/RECEIVED_FUND_DATE_IN_FUTURE/);
    expect(sql).toMatch(/RECEIVED_FUND_PROJECT_BARANGAY_MISMATCH/);
    expect(sql).toMatch(/RECEIVED_FUND_PPA_BARANGAY_MISMATCH/);
    expect(sql).toMatch(/RECEIVED_FUND_PROJECT_PPA_MISMATCH/);
    expect(sql).toMatch(/create trigger received_funds_validation_trigger/i);
    expect(sql).toMatch(/create or replace function public\.prevent_received_fund_mutation/i);
    expect(sql).toMatch(/create trigger received_funds_immutable_trigger/i);
  });

  it("restricts reads and blocks direct client writes", () => {
    expect(sql).toMatch(/alter table public\.received_funds enable row level security/i);
    expect(sql).toMatch(/revoke all on public\.received_funds from public, anon, authenticated/i);
    expect(sql).toMatch(/grant select on public\.received_funds to authenticated/i);
    expect(sql).toMatch(/grant all on public\.received_funds to service_role/i);
    expect(sql).toMatch(/create policy "received_funds_view"/i);
    expect(sql).toMatch(/public\.is_official\(array\['SK_Chairperson'::text, 'SK_Treasurer'::text\]\)/i);
    expect(sql).not.toMatch(/create policy .* on public\.received_funds for insert/i);
    expect(sql).not.toMatch(/create policy .* on public\.received_funds for update/i);
    expect(sql).not.toMatch(/create policy .* on public\.received_funds for delete/i);

    expect(sql).toMatch(/create policy documents_received_fund_select_guard/i);
    expect(sql).toMatch(/as restrictive for select to authenticated/i);
    expect(sql).toMatch(/create policy documents_received_fund_insert_guard/i);
    expect(sql).toMatch(/as restrictive for insert to authenticated/i);
  });

  it("saves the entry and document atomically through a service-role RPC", () => {
    expect(sql).toMatch(/create or replace function public\.record_received_fund/i);
    expect(sql).toMatch(/insert into public\.received_funds/i);
    expect(sql).toMatch(/insert into public\.documents/i);
    expect(sql).toMatch(/RECEIVED_FUND_RECORDER_NOT_AUTHORIZED/);
    expect(sql).toMatch(/revoke all on function public\.record_received_fund/i);
    expect(sql).toMatch(/grant execute on function public\.record_received_fund/i);
    expect(sql).toMatch(/to service_role;/i);
  });
});
