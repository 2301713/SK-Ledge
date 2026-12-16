import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import { canRecordProjectDecision } from "@/lib/projectApproval";

export interface ChairpersonProfile {
  id: string;
  role_type: string | null;
  approval_status: string | null;
  barangay: string | null;
  full_name?: string | null;
  username?: string | null;
}

export interface ApprovedChairperson {
  user: { id: string };
  profile: ChairpersonProfile;
  admin: SupabaseClient;
  barangay: string;
}

const errorResponse = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

/**
 * Server-side guard for plan and project-link writes. Only an approved SK
 * Chairperson with a valid canonical barangay may continue.
 */
export async function requireApprovedChairperson(): Promise<
  { error: NextResponse } | ApprovedChairperson
> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    console.error("Plan/project API is missing required Supabase configuration.");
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

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("id, role_type, approval_status, barangay, full_name, username")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    console.error("Failed to load plan/project API profile.", {
      code: profileError.code,
    });
    return { error: errorResponse("Failed to verify your permissions.", 500) };
  }

  if (!canRecordProjectDecision(profile?.role_type, profile?.approval_status)) {
    return {
      error: errorResponse(
        "Forbidden. Only an approved SK Chairperson may manage project plan references.",
        403,
      ),
    };
  }

  const barangay = canonicalizeBarangay(profile?.barangay ?? "");
  if (!barangay) {
    return {
      error: errorResponse(
        "Your profile must have a valid canonical barangay before managing plan references.",
        403,
      ),
    };
  }

  return {
    user: { id: user.id },
    profile: profile as ChairpersonProfile,
    admin,
    barangay,
  };
}
