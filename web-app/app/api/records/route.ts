import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import { EXPENSE_DETAIL_VIEW_ROLES } from "@/lib/expenseDetails";
import {
  isRecordType,
  RECORD_TABLES,
  RECORD_TYPES,
  type LedgerRecord,
  type RecordType,
} from "@/lib/records";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_LIMIT = 200;
const MAX_LIMIT = 500;
const BARANGAY_SCOPED_ROLES = ["SK_Chairperson", "SK_Treasurer"];
const PUBLIC_COLUMNS = "amount, created_at, barangay";

const errorResponse = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

function parseLimit(rawLimit: string | null): number | null {
  if (rawLimit === null) {
    return DEFAULT_LIMIT;
  }

  if (!/^\d+$/.test(rawLimit)) {
    return null;
  }

  const limit = Number(rawLimit);
  if (limit < 1 || limit > MAX_LIMIT) {
    return null;
  }

  return limit;
}

/**
 * Parse a YYYY-MM-DD filter. Returns undefined when absent and null when the
 * value is not a real calendar date.
 */
function parseDateParam(raw: string | null): string | null | undefined {
  if (raw === null) {
    return undefined;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return null;
  }

  const parsed = new Date(`${raw}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== raw) {
    return null;
  }

  return raw;
}

export async function GET(req: NextRequest) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      console.error("Records endpoint is missing required Supabase configuration.");
      return errorResponse("Server configuration error.", 500);
    }

    const isPublicScope = req.nextUrl.searchParams.get("scope") === "public";

    const typeParam = req.nextUrl.searchParams.get("type");
    const requestedType = typeParam === null || typeParam === "all" ? null : typeParam;
    if (requestedType !== null && !isRecordType(requestedType)) {
      return errorResponse(
        "Invalid type. Must be 'allocation', 'expense', 'award', or 'all'.",
        400,
      );
    }

    const limit = parseLimit(req.nextUrl.searchParams.get("limit"));
    if (limit === null) {
      return errorResponse(
        `Invalid limit. Must be an integer between 1 and ${MAX_LIMIT}.`,
        400,
      );
    }

    const fromDate = parseDateParam(req.nextUrl.searchParams.get("from"));
    if (fromDate === null) {
      return errorResponse("Invalid from date. Use YYYY-MM-DD.", 400);
    }

    const toDate = parseDateParam(req.nextUrl.searchParams.get("to"));
    if (toDate === null) {
      return errorResponse("Invalid to date. Use YYYY-MM-DD.", 400);
    }

    if (fromDate && toDate && fromDate > toDate) {
      return errorResponse("Invalid date range. from must not be after to.", 400);
    }

    const barangayParam = req.nextUrl.searchParams.get("barangay");
    let requestedBarangay: string | null = null;
    if (barangayParam !== null) {
      if (barangayParam.length > 120) {
        return errorResponse("Invalid barangay filter.", 400);
      }

      requestedBarangay = canonicalizeBarangay(barangayParam);
      if (!requestedBarangay) {
        return errorResponse(
          "Invalid barangay filter. Use a registered canonical barangay.",
          400,
        );
      }
    }

    const types: readonly RecordType[] = requestedType
      ? [requestedType as RecordType]
      : RECORD_TYPES;

    let readClient: SupabaseClient;
    let scopedBarangay = requestedBarangay;
    let selectColumns = "*";
    let viewerProfile: {
      role_type: string | null;
      approval_status: string | null;
      barangay: string | null;
    } | null = null;

    if (isPublicScope) {
      // Public reads use the anon key so row-level security decides what is
      // exposed, and only the columns the public portal renders are selected.
      readClient = createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
          detectSessionInUrl: false,
        },
      });
      selectColumns = PUBLIC_COLUMNS;
    } else {
      const cookieStore = await cookies();
      const supabaseAuth = createServerClient(supabaseUrl, supabaseAnonKey, {
        cookies: {
          getAll: () => cookieStore.getAll(),
          setAll: (cookiesToSet) => {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          },
        },
      });

      const {
        data: { user },
        error: authError,
      } = await supabaseAuth.auth.getUser();

      if (authError && (!authError.status || authError.status >= 500)) {
        console.error("Supabase authentication failed.", {
          status: authError.status ?? "unknown",
        });
        return errorResponse("Authentication service unavailable.", 500);
      }

      if (!user) {
        return errorResponse(
          "Unauthenticated. Valid session cookie required.",
          401,
        );
      }

      readClient = createClient(supabaseUrl, serviceRoleKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
          detectSessionInUrl: false,
        },
      });

      const { data: profile, error: profileError } = await readClient
        .from("profiles")
        .select("role_type, approval_status, barangay")
        .eq("id", user.id)
        .maybeSingle();

      if (profileError) {
        console.error("Failed to load records profile.", {
          code: profileError.code,
        });
        return errorResponse("Failed to verify user permissions.", 500);
      }

      if (
        !profile?.role_type ||
        profile.approval_status !== "approved"
      ) {
        return errorResponse(
          "Forbidden. An approved user profile is required.",
          403,
        );
      }

      viewerProfile = profile;

      if (BARANGAY_SCOPED_ROLES.includes(profile.role_type)) {
        const profileBarangay = canonicalizeBarangay(profile.barangay ?? "");
        if (!profileBarangay) {
          return errorResponse(
            "Forbidden. Your profile has no valid canonical barangay.",
            403,
          );
        }

        if (requestedBarangay && requestedBarangay !== profileBarangay) {
          return errorResponse(
            "Forbidden. You may only read records for your own barangay.",
            403,
          );
        }

        scopedBarangay = profileBarangay;
      }
    }

    const results = await Promise.all(
      types.map(async (recordType) => {
        let query = readClient
          .from(RECORD_TABLES[recordType])
          .select(selectColumns)
          .order("created_at", { ascending: false })
          .limit(limit);

        // Only surface rows written against the active contract. Older rows
        // stay in the database for history but must not appear in the ledger
        // after a fresh deployment.
        const activeContractAddress =
          process.env.NEXT_PUBLIC_CONTRACT_ADDRESS?.trim();
        if (activeContractAddress) {
          query = query.eq("contract_address", activeContractAddress);
        }

        // The public projection carries no voided flag, so a voided
        // expense must never reach the public portal totals.
        if (isPublicScope && recordType === "expense") {
          query = query.eq("voided", false);
        }

        if (scopedBarangay) {
          query = query.eq("barangay", scopedBarangay);
        }

        // Period boundaries follow Philippine calendar days.
        if (fromDate) {
          query = query.gte("created_at", `${fromDate}T00:00:00+08:00`);
        }
        if (toDate) {
          query = query.lte("created_at", `${toDate}T23:59:59.999+08:00`);
        }

        const { data, error } = await query;
        if (error) {
          console.error("Failed to read ledger records.", {
            table: RECORD_TABLES[recordType],
            code: error.code,
          });
          return null;
        }

        const rows = (data ?? []) as unknown as Record<string, unknown>[];
        return rows.map(
          (row) =>
            ({
              ...row,
              record_type: recordType,
            }) as LedgerRecord,
        );
      }),
    );

    if (results.some((result) => result === null)) {
      return errorResponse("Failed to read records from the database.", 500);
    }

    const records = (results as LedgerRecord[][])
      .flat()
      .sort((a, b) => {
        const aTime = a.created_at ? Date.parse(a.created_at) : 0;
        const bTime = b.created_at ? Date.parse(b.created_at) : 0;
        return bTime - aTime;
      })
      .slice(0, limit);

    // Off-chain expense date and payment details are attached only for the
    // authenticated view of approved authorized roles. SK roles were already
    // scoped to their own barangay above; oversight roles keep cross-barangay
    // read access. The public projection never includes these fields.
    const canViewExpenseDetails =
      !isPublicScope &&
      Boolean(viewerProfile?.approval_status === "approved") &&
      (EXPENSE_DETAIL_VIEW_ROLES as readonly string[]).includes(
        viewerProfile?.role_type ?? "",
      );

    if (canViewExpenseDetails) {
      const expenseIds = [
        ...new Set(
          records
            .filter(
              (record) =>
                record.record_type === "expense" &&
                typeof record.id === "string",
            )
            .map((record) => record.id as string),
        ),
      ];

      if (expenseIds.length > 0) {
        const { data: detailRows, error: detailError } = await readClient
          .from("expense_payment_details")
          .select(
            "expense_id, expense_date, payment_date, payment_reference",
          )
          .in("expense_id", expenseIds);

        if (detailError) {
          console.error("Failed to read expense payment details.", {
            code: detailError.code,
          });
          return errorResponse(
            "Failed to read expense payment details.",
            500,
          );
        }

        const detailsByExpense = new Map<
          string,
          {
            expense_date?: string | null;
            payment_date?: string | null;
            payment_reference?: string | null;
          }
        >();

        for (const row of detailRows ?? []) {
          const expenseId = String(row.expense_id ?? "");
          if (!expenseId) continue;
          detailsByExpense.set(expenseId, {
            expense_date:
              typeof row.expense_date === "string" ? row.expense_date : null,
            payment_date:
              typeof row.payment_date === "string" ? row.payment_date : null,
            payment_reference:
              typeof row.payment_reference === "string"
                ? row.payment_reference
                : null,
          });
        }

        for (const record of records) {
          if (record.record_type !== "expense") continue;
          const details =
            typeof record.id === "string"
              ? detailsByExpense.get(record.id)
              : undefined;
          if (!details) continue;
          record.expense_date = details.expense_date ?? null;
          record.payment_date = details.payment_date ?? null;
          record.payment_reference = details.payment_reference ?? null;
        }
      }
    }

    return NextResponse.json({
      data: records,
      meta: {
        count: records.length,
        types,
        barangay: scopedBarangay,
        limit,
        from: fromDate ?? null,
        to: toDate ?? null,
        scope: isPublicScope ? "public" : "authenticated",
        synced_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error("Unexpected records endpoint failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}
