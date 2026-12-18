import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  join(
    process.cwd(),
    "supabase",
    "migrations",
    "20261217110000_multiple_procurement_records.sql",
  ),
  "utf8",
);

describe("multiple procurement records migration", () => {
  it("removes only the one-record-per-project unique index", () => {
    expect(sql).toMatch(
      /drop index if exists public\.procurement_methods_project_id_key/i,
    );
    expect(sql).toMatch(
      /create index if not exists procurement_methods_project_id_idx\s+on public\.procurement_methods \(project_id\)/i,
    );
    expect(sql).not.toMatch(/create unique index/i);
  });

  it("preserves existing records, document links, and write guards", () => {
    expect(sql).not.toMatch(/delete from public\.procurement_methods/i);
    expect(sql).not.toMatch(/truncate/i);
    expect(sql).not.toMatch(/drop table/i);
    expect(sql).not.toMatch(/drop column/i);
    expect(sql).not.toMatch(/procurement_method_id/i);
    expect(sql).toMatch(/comment on table public\.procurement_methods/i);
    expect(sql).toMatch(/Multiple immutable records per project are allowed/i);
  });

  it("does not weaken authorization, validation, or immutability", () => {
    expect(sql).not.toMatch(/grant insert/i);
    expect(sql).not.toMatch(/grant update/i);
    expect(sql).not.toMatch(/grant delete/i);
    expect(sql).not.toMatch(/create policy/i);
    expect(sql).not.toMatch(/drop trigger/i);
    expect(sql).not.toMatch(/drop function/i);
    expect(sql).not.toMatch(/create or replace function/i);
  });
});
