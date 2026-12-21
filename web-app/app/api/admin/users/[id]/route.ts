import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const errorResponse = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

const normalizeStatus = (value?: string | null) =>
  (value ?? "").trim().toLowerCase();

/**
 * Deletes a rejected account from Supabase Auth. The profile row is linked to
 * the Auth user with ON DELETE CASCADE, so it is removed in the same step.
 */
export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;

    if (!UUID_RE.test(id)) {
      return errorResponse("Invalid account identifier.", 400);
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      console.error(
        "Rejected account deletion is missing required Supabase configuration.",
      );
      return errorResponse("Server configuration error.", 500);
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
      return errorResponse(
        "Unauthenticated. Valid session cookie required.",
        401,
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    });

    const { data: reviewer, error: reviewerError } = await supabaseAdmin
      .from("profiles")
      .select("id, role_type, approval_status")
      .eq("id", user.id)
      .maybeSingle();

    if (reviewerError) {
      console.error("Failed to load admin profile for account deletion.", {
        code: reviewerError.code,
      });
      return errorResponse("Failed to verify administrator access.", 500);
    }

    if (
      !reviewer ||
      reviewer.role_type !== "Admin" ||
      normalizeStatus(reviewer.approval_status) !== "approved"
    ) {
      return errorResponse(
        "Only an approved administrator can delete accounts.",
        403,
      );
    }

    if (id === user.id) {
      return errorResponse(
        "You cannot delete your own account from the user directory.",
        400,
      );
    }

    const { data: target, error: targetError } = await supabaseAdmin
      .from("profiles")
      .select("id, username, email, full_name, role_type, approval_status")
      .eq("id", id)
      .maybeSingle();

    if (targetError) {
      console.error("Failed to load rejected account before deletion.", {
        code: targetError.code,
      });
      return errorResponse("Failed to load the account.", 500);
    }

    if (!target) {
      return errorResponse("Account not found.", 404);
    }

    if (normalizeStatus(target.approval_status) !== "rejected") {
      return errorResponse("Only rejected accounts can be deleted.", 409);
    }

    const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(
      id,
    );

    if (deleteError) {
      const linkedRecords = /foreign key|constraint|violat/i.test(
        deleteError.message ?? "",
      );

      console.error("Failed to delete rejected account.", {
        status: deleteError.status,
        linkedRecords,
      });

      return linkedRecords
        ? errorResponse(
            "This account has linked records and cannot be deleted.",
            409,
          )
        : errorResponse("Failed to delete the account.", 500);
    }

    // The foreign key cascade normally removes the profile. Verify it and
    // remove any remaining profile row so the directory stays accurate.
    const { data: remainingProfile, error: verifyError } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .eq("id", id)
      .maybeSingle();

    if (verifyError) {
      console.error("Failed to verify profile deletion.", {
        code: verifyError.code,
      });
      return errorResponse("Account deleted, but profile verification failed.", 500);
    }

    if (remainingProfile) {
      const { error: profileDeleteError } = await supabaseAdmin
        .from("profiles")
        .delete()
        .eq("id", id);

      if (profileDeleteError) {
        console.error("Failed to delete remaining profile row.", {
          code: profileDeleteError.code,
        });
        return errorResponse(
          "Login deleted, but the profile record could not be removed.",
          500,
        );
      }
    }

    return NextResponse.json({
      message: "Rejected account deleted.",
      id,
    });
  } catch (error) {
    console.error("Unexpected rejected account deletion failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Failed to delete the account.", 500);
  }
}
