import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import {
  REPORT_ARCHIVE_OVERSIGHT_ROLES,
  REPORT_ARCHIVE_VIEW_ROLES,
} from "@/lib/reportArchive";

export const runtime = "nodejs";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const errorResponse = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

async function getAuthenticatedUser() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    return { error: errorResponse("Server configuration error.", 500) };
  }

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

  if (authError || !user) {
    return {
      error: errorResponse(
        "Unauthenticated. Valid session cookie required.",
        401,
      ),
    };
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  return { user, admin };
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    if (!UUID_RE.test(id)) {
      return errorResponse("Invalid report archive reference.", 400);
    }

    const auth = await getAuthenticatedUser();
    if ("error" in auth) return auth.error;

    const { user, admin } = auth;

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("role_type, approval_status, barangay")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      console.error("Failed to load report archive viewer profile.", {
        code: profileError.code,
      });
      return errorResponse("Failed to verify archive permissions.", 500);
    }

    const role = profile?.role_type ?? "";
    if (
      !profile ||
      profile.approval_status !== "approved" ||
      !(REPORT_ARCHIVE_VIEW_ROLES as readonly string[]).includes(role)
    ) {
      return errorResponse(
        "Forbidden. An approved SK official or oversight account is required to view archived reports.",
        403,
      );
    }

    const { data: archive, error: archiveError } = await admin
      .from("report_archives")
      .select(
        "id, document_id, report_kind, period_start, period_end, include_receipts, barangay, uploaded_by, recorded_at",
      )
      .eq("id", id)
      .maybeSingle();

    if (archiveError) {
      console.error("Failed to load archived report.", {
        code: archiveError.code,
      });
      return errorResponse("Failed to load the archived report.", 500);
    }

    if (!archive) {
      return errorResponse("Archived report not found.", 404);
    }

    const isGlobalViewer = (
      REPORT_ARCHIVE_OVERSIGHT_ROLES as readonly string[]
    ).includes(role);

    if (!isGlobalViewer) {
      const officialBarangay = canonicalizeBarangay(profile.barangay ?? "");
      const archiveBarangay = canonicalizeBarangay(
        String(archive.barangay ?? ""),
      );

      if (
        !officialBarangay ||
        !archiveBarangay ||
        archiveBarangay !== officialBarangay
      ) {
        return errorResponse(
          "Forbidden. You may not view archived reports from another barangay.",
          403,
        );
      }
    }

    const documentId = String(archive.document_id ?? "");
    const { data: document, error: documentError } = await admin
      .from("documents")
      .select("id, file_name, mime_type, size_bytes, sha256, created_at")
      .eq("id", documentId)
      .maybeSingle();

    if (documentError) {
      console.error("Failed to load archived report file metadata.", {
        code: documentError.code,
      });
      return errorResponse("Failed to load the archived report file.", 500);
    }

    if (!document) {
      return errorResponse(
        "The archived report file metadata was not found.",
        404,
      );
    }

    const { data: linkRows, error: linksError } = await admin
      .from("report_archive_links")
      .select("report_archive_id, project_id, expense_id")
      .eq("report_archive_id", id);

    if (linksError) {
      console.error("Failed to load archived report links.", {
        code: linksError.code,
      });
      return errorResponse("Failed to load archived report links.", 500);
    }

    const links = { projectIds: [] as number[], expenseIds: [] as string[] };
    for (const link of (linkRows ?? []) as Record<string, unknown>[]) {
      if (link.project_id !== null && link.project_id !== undefined) {
        links.projectIds.push(Number(link.project_id));
      }
      if (typeof link.expense_id === "string") {
        links.expenseIds.push(link.expense_id);
      }
    }

    return NextResponse.json({
      data: {
        id: String(archive.id),
        documentId,
        reportKind: archive.report_kind,
        periodStart: archive.period_start,
        periodEnd: archive.period_end,
        includeReceipts: Boolean(archive.include_receipts),
        barangay: archive.barangay,
        uploadedBy: archive.uploaded_by,
        recordedAt: archive.recorded_at,
        document: {
          id: documentId,
          fileName: document.file_name,
          mimeType: document.mime_type,
          sizeBytes: document.size_bytes,
          sha256: document.sha256,
          createdAt: document.created_at,
        },
        links,
        url: `/api/documents/${documentId}`,
      },
    });
  } catch (error) {
    console.error("Unexpected archived report detail failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}
