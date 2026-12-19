import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  join(
    process.cwd(),
    "supabase",
    "migrations",
    "20261216130000_expense_payment_details.sql",
  ),
  "utf8",
);

const mergeSql = readFileSync(
  join(
    process.cwd(),
    "supabase",
    "migrations",
    "20261219100000_merge_expense_payment_details.sql",
  ),
  "utf8",
);

describe("expense payment details migration", () => {
  it("adds a separate expense-linked details table with optional payment fields", () => {
    expect(sql).toMatch(
      /create table if not exists public\.expense_payment_details/i,
    );
    expect(sql).toMatch(
      /expense_id uuid primary key references public\.expenses\(id\) on delete restrict/i,
    );
    expect(sql).toMatch(/expense_date date not null/i);
    expect(sql).toMatch(/payment_date date,/i);
    expect(sql).toMatch(/payment_reference text,/i);
    expect(sql).toMatch(/length\(btrim\(payment_reference\)\) between 1 and 120/i);
    expect(sql).toMatch(/recorded_by uuid not null references public\.profiles\(id\)/i);
    expect(sql).toMatch(/recorded_at timestamptz not null default now\(\)/i);
  });

  it("enforces date validation and immutability in the database", () => {
    expect(sql).toMatch(
      /create or replace function public\.validate_expense_payment_details/i,
    );
    expect(sql).toContain("EXPENSE_DETAIL_DATE_IN_FUTURE");
    expect(sql).toMatch(
      /create trigger expense_payment_details_validation_trigger/i,
    );
    expect(sql).toMatch(
      /create or replace function public\.prevent_expense_payment_detail_mutation/i,
    );
    expect(sql).toMatch(
      /create trigger expense_payment_details_immutable_trigger/i,
    );
  });

  it("blocks anon and authenticated access and grants service role only", () => {
    expect(sql).toMatch(
      /alter table public\.expense_payment_details enable row level security/i,
    );
    expect(sql).toMatch(
      /revoke all on public\.expense_payment_details\s+from public, anon, authenticated/i,
    );
    expect(sql).toMatch(
      /grant select, insert on public\.expense_payment_details to service_role/i,
    );
    expect(sql).not.toMatch(
      /create policy .* on public\.expense_payment_details/i,
    );
  });
});

describe("expense payment details merge migration", () => {
  it("moves payment fields onto expenses and backfills existing rows", () => {
    expect(mergeSql).toMatch(/alter table public\.expenses/i);
    expect(mergeSql).toMatch(/add column if not exists expense_date date/i);
    expect(mergeSql).toMatch(/add column if not exists payment_date date/i);
    expect(mergeSql).toMatch(/add column if not exists payment_reference text/i);
    expect(mergeSql).toMatch(/add column if not exists payment_recorded_by uuid/i);
    expect(mergeSql).toMatch(/add column if not exists payment_recorded_at timestamptz/i);
    expect(mergeSql).toMatch(/update public\.expenses e/i);
    expect(mergeSql).toMatch(/from public\.expense_payment_details d/i);
    expect(mergeSql).toMatch(/drop table if exists public\.expense_payment_details/i);
  });

  it("keeps validation and immutability on the expense row", () => {
    expect(mergeSql).toMatch(/create or replace function public\.validate_expense_payment_fields/i);
    expect(mergeSql).toMatch(/expenses_payment_validation_trigger/i);
    expect(mergeSql).toMatch(/create or replace function public\.prevent_expense_payment_field_mutation/i);
    expect(mergeSql).toMatch(/expenses_payment_immutable_trigger/i);
    expect(mergeSql).toContain("EXPENSE_DETAIL_DATE_IN_FUTURE");
    expect(mergeSql).toContain("EXPENSE_PAYMENT_DETAILS_IMMUTABLE");
  });

  it("limits direct authenticated reads to columns without payment details", () => {
    expect(mergeSql).toMatch(/revoke select on public\.expenses from authenticated/i);
    expect(mergeSql).toMatch(/grant select \(/i);
    expect(mergeSql).toMatch(/on public\.expenses to authenticated/i);
    const grant = mergeSql.slice(mergeSql.search(/grant select \(/i));
    expect(grant).not.toMatch(/expense_date|payment_date|payment_reference|payment_recorded_by/i);
  });
});
