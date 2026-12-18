import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  join(
    process.cwd(),
    "supabase",
    "migrations",
    "20261218100000_procurement_supplier_documents.sql",
  ),
  "utf8",
);

describe("procurement supplier documents migration", () => {
  it("preserves legacy records with an optional explicit activity type", () => {
    expect(sql).toMatch(
      /alter table public\.procurement_methods\s+add column if not exists activity_type text/i,
    );
    expect(sql).toMatch(
      /activity_type is null\s+or activity_type = 'direct_acquisition_goods'/i,
    );
    expect(sql).toMatch(/direct_acquisition_goods/);
    expect(sql).not.toMatch(/update public\.procurement_methods/i);
    expect(sql).not.toMatch(/delete from public\.procurement_methods/i);
    expect(sql).not.toMatch(/drop table/i);
  });

  it("adds fixed supplier document types, one per type per purchase", () => {
    expect(sql).toMatch(
      /alter table public\.documents\s+add column if not exists procurement_document_type text/i,
    );
    expect(sql).toMatch(/'business_permit'/);
    expect(sql).toMatch(/'dti_registration'/);
    expect(sql).toMatch(/'cor'/);
    expect(sql).not.toMatch(/philgeps/i);
    expect(sql).not.toMatch(/fda/i);
    expect(sql).toMatch(
      /create unique index if not exists documents_procurement_method_type_key\s+on public\.documents \(procurement_method_id, procurement_document_type\)\s+where procurement_method_id is not null\s+and procurement_document_type is not null/i,
    );
  });

  it("validates typed document links and keeps procurement documents immutable", () => {
    expect(sql).toMatch(
      /create or replace function public\.validate_procurement_supplier_document/i,
    );
    expect(sql).toMatch(/PROCUREMENT_SUPPLIER_DOCUMENT_INVALID_LINK/);
    expect(sql).toMatch(/PROCUREMENT_SUPPLIER_DOCUMENT_NOT_ALLOWED/);
    expect(sql).toMatch(
      /create trigger documents_procurement_supplier_validation_trigger/i,
    );
    expect(sql).toMatch(
      /create or replace function public\.prevent_procurement_document_mutation/i,
    );
    expect(sql).toMatch(
      /create trigger documents_procurement_immutable_trigger/i,
    );
    expect(sql).toMatch(/when \(old\.procurement_method_id is not null\)/i);
  });

  it("replaces the RPC and requires all three documents only for the typed purchase", () => {
    expect(sql).toMatch(
      /drop function if exists public\.record_procurement_method\(/i,
    );
    expect(sql).toMatch(/p_activity_type text/);
    expect(sql).toMatch(/p_document_types text\[\]/);
    expect(sql).toMatch(/PROCUREMENT_METHOD_RECORDER_NOT_AUTHORIZED/);
    expect(sql).toMatch(/PROCUREMENT_METHOD_INVALID_ACTIVITY_TYPE/);
    expect(sql).toMatch(/PROCUREMENT_METHOD_INVALID_DOCUMENT_TYPE/);
    expect(sql).toMatch(/PROCUREMENT_METHOD_DUPLICATE_DOCUMENT_TYPE/);
    expect(sql).toMatch(/PROCUREMENT_METHOD_SUPPLIER_DOCUMENTS_NOT_ALLOWED/);
    expect(sql).toMatch(/PROCUREMENT_METHOD_REQUIRED_DOCUMENTS_MISSING/);
    expect(sql).toMatch(/procurement_document_type/);
    expect(sql).toMatch(
      /revoke all on function public\.record_procurement_method\(/i,
    );
    expect(sql).toMatch(
      /grant execute on function public\.record_procurement_method\(/i,
    );
    expect(sql).toMatch(/to service_role;/i);
  });

  it("does not weaken client write rules or touch hosted/deployment settings", () => {
    expect(sql).not.toMatch(/create policy/i);
    expect(sql).not.toMatch(/grant insert on public\.documents to authenticated/i);
    expect(sql).not.toMatch(/grant all on public\.procurement_methods to authenticated/i);
    expect(sql).not.toMatch(/update public\.documents/i);
    expect(sql).not.toMatch(/delete from public\.documents/i);
  });
});
