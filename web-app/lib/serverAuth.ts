import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import { canRecordProjectDecision } from "@/lib/projectApproval";
import {
  PROCUREMENT_BARANGAY_ROLES,
  PROCUREMENT_RECORDER_ROLE,
  PROCUREMENT_VIEW_ROLES,
} from "@/lib/procurementMethods";
import {
  RECEIVED_FUND_BARANGAY_ROLES,
  RECEIVED_FUND_VIEW_ROLES,
} from "@/lib/receivedFunds";
import {
  BUDGET_EVIDENCE_BARANGAY_ROLES,
  BUDGET_EVIDENCE_UPLOAD_ROLES,
  BUDGET_EVIDENCE_VIEW_ROLES,
} from "@/lib/budgetEvidence";
import {
  ANNUAL_BUDGET_BARANGAY_ROLES,
  ANNUAL_BUDGET_VIEW_ROLES,
  ANNUAL_BUDGET_WRITER_ROLE,
} from "@/lib/annualBudgets";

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

export interface ApprovedTreasurer {
  user: { id: string };
  profile: ChairpersonProfile;
  admin: SupabaseClient;
  barangay: string;
}

export interface ReceivedFundViewer {
  user: { id: string };
  profile: ChairpersonProfile;
  admin: SupabaseClient;
  /** Canonical barangay for SK roles; null for cross-barangay oversight roles. */
  barangay: string | null;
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

/**
 * Server-side guard for received-fund writes. Only an approved SK Treasurer
 * with a valid canonical barangay may create or change received-fund records.
 */
export async function requireApprovedTreasurer(): Promise<
  { error: NextResponse } | ApprovedTreasurer
> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    console.error("Received-fund API is missing required Supabase configuration.");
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
    console.error("Failed to load received-fund API profile.", {
      code: profileError.code,
    });
    return { error: errorResponse("Failed to verify your permissions.", 500) };
  }

  if (
    !profile ||
    profile.role_type !== "SK_Treasurer" ||
    profile.approval_status !== "approved"
  ) {
    return {
      error: errorResponse(
        "Forbidden. Only an approved SK Treasurer may manage received funds.",
        403,
      ),
    };
  }

  const barangay = canonicalizeBarangay(profile.barangay ?? "");
  if (!barangay) {
    return {
      error: errorResponse(
        "Your profile must have a valid canonical barangay before managing received funds.",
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

/**
 * Server-side guard for received-fund reads. Approved officials can read their
 * own barangay; approved oversight roles can read all barangays.
 */
export async function requireApprovedReceivedFundViewer(): Promise<
  { error: NextResponse } | ReceivedFundViewer
> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    console.error("Received-fund lookup is missing required Supabase configuration.");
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
    console.error("Failed to load received-fund viewer profile.", {
      code: profileError.code,
    });
    return { error: errorResponse("Failed to verify your permissions.", 500) };
  }

  if (
    !profile ||
    profile.approval_status !== "approved" ||
    !(RECEIVED_FUND_VIEW_ROLES as readonly string[]).includes(
      profile.role_type ?? "",
    )
  ) {
    return {
      error: errorResponse(
        "Forbidden. You may not view received-fund records.",
        403,
      ),
    };
  }

  const roleNeedsBarangay = (
    RECEIVED_FUND_BARANGAY_ROLES as readonly string[]
  ).includes(profile.role_type ?? "");

  if (!roleNeedsBarangay) {
    return {
      user: { id: user.id },
      profile: profile as ChairpersonProfile,
      admin,
      barangay: null,
    };
  }

  const barangay = canonicalizeBarangay(profile.barangay ?? "");
  if (!barangay) {
    return {
      error: errorResponse(
        "Your profile must have a valid canonical barangay before viewing received funds.",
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

async function loadApprovedProfileForProcurement(): Promise<
  | { error: NextResponse }
  | {
      user: { id: string };
      profile: ChairpersonProfile;
      admin: SupabaseClient;
    }
> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    console.error("Procurement API is missing required Supabase configuration.");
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
    console.error("Failed to load procurement API profile.", {
      code: profileError.code,
    });
    return { error: errorResponse("Failed to verify your permissions.", 500) };
  }

  if (!profile || profile.approval_status !== "approved") {
    return {
      error: errorResponse(
        "Forbidden. An approved profile is required to manage procurement records.",
        403,
      ),
    };
  }

  return {
    user: { id: user.id },
    profile: profile as ChairpersonProfile,
    admin,
  };
}

/**
 * Server-side guard for procurement-method writes. Only an approved SK
 * Chairperson with a valid canonical barangay may record a method.
 */
export async function requireApprovedProcurementRecorder(): Promise<
  { error: NextResponse } | ApprovedChairperson
> {
  const context = await loadApprovedProfileForProcurement();
  if ("error" in context) return context;

  const { user, profile, admin } = context;

  if (profile.role_type !== PROCUREMENT_RECORDER_ROLE) {
    return {
      error: errorResponse(
        "Forbidden. Only an approved SK Chairperson may record procurement methods.",
        403,
      ),
    };
  }

  const barangay = canonicalizeBarangay(profile.barangay ?? "");
  if (!barangay) {
    return {
      error: errorResponse(
        "Your profile must have a valid canonical barangay before recording procurement methods.",
        403,
      ),
    };
  }

  return { user, profile, admin, barangay };
}

/**
 * Server-side guard for recording an external BAC recommendation. Only an
 * approved SK Chairperson with a valid canonical barangay may record it.
 */
export async function requireApprovedBidRecommendationRecorder(): Promise<
  { error: NextResponse } | ApprovedChairperson
> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    console.error(
      "Bid recommendation API is missing required Supabase configuration.",
    );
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
    console.error("Failed to load bid recommendation API profile.", {
      code: profileError.code,
    });
    return { error: errorResponse("Failed to verify your permissions.", 500) };
  }

  if (!profile || profile.approval_status !== "approved") {
    return {
      error: errorResponse(
        "Forbidden. An approved profile is required to record a BAC recommendation.",
        403,
      ),
    };
  }

  if (profile.role_type !== "SK_Chairperson") {
    return {
      error: errorResponse(
        "Forbidden. Only an approved SK Chairperson may record a BAC recommendation.",
        403,
      ),
    };
  }

  const barangay = canonicalizeBarangay(profile.barangay ?? "");
  if (!barangay) {
    return {
      error: errorResponse(
        "Your profile must have a valid canonical barangay before recording a BAC recommendation.",
        403,
      ),
    };
  }

  return { user, profile: profile as ChairpersonProfile, admin, barangay };
}

/**
 * Server-side guard for procurement-method reads. Approved SK officials can
 * read their own barangay; approved oversight roles can read all barangays.
 */
export async function requireApprovedProcurementViewer(): Promise<
  { error: NextResponse } | ReceivedFundViewer
> {
  const context = await loadApprovedProfileForProcurement();
  if ("error" in context) return context;

  const { user, profile, admin } = context;

  if (
    !(PROCUREMENT_VIEW_ROLES as readonly string[]).includes(
      profile.role_type ?? "",
    )
  ) {
    return {
      error: errorResponse(
        "Forbidden. You may not view procurement-method records.",
        403,
      ),
    };
  }

  const roleNeedsBarangay = (
    PROCUREMENT_BARANGAY_ROLES as readonly string[]
  ).includes(profile.role_type ?? "");

  if (!roleNeedsBarangay) {
    return { user, profile, admin, barangay: null };
  }

  const barangay = canonicalizeBarangay(profile.barangay ?? "");
  if (!barangay) {
    return {
      error: errorResponse(
        "Your profile must have a valid canonical barangay before viewing procurement-method records.",
        403,
      ),
    };
  }

  return { user, profile, admin, barangay };
}

async function loadApprovedProfileForBudgetEvidence(): Promise<
  | { error: NextResponse }
  | {
      user: { id: string };
      profile: ChairpersonProfile;
      admin: SupabaseClient;
    }
> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    console.error("Budget evidence API is missing required Supabase configuration.");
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
    console.error("Failed to load budget evidence API profile.", {
      code: profileError.code,
    });
    return { error: errorResponse("Failed to verify your permissions.", 500) };
  }

  if (!profile || profile.approval_status !== "approved") {
    return {
      error: errorResponse(
        "Forbidden. An approved profile is required to manage budget or allocation evidence.",
        403,
      ),
    };
  }

  return {
    user: { id: user.id },
    profile: profile as ChairpersonProfile,
    admin,
  };
}

/**
 * Server-side guard for budget/allocation evidence uploads. The caller must be
 * an approved SK official with a valid canonical barangay. The route checks
 * that the role matches the parent record type.
 */
export async function requireApprovedBudgetEvidenceUploader(): Promise<
  { error: NextResponse } | ApprovedChairperson
> {
  const context = await loadApprovedProfileForBudgetEvidence();
  if ("error" in context) return context;

  const { user, profile, admin } = context;

  if (
    profile.role_type !== BUDGET_EVIDENCE_UPLOAD_ROLES.abyip &&
    profile.role_type !== BUDGET_EVIDENCE_UPLOAD_ROLES.allocation
  ) {
    return {
      error: errorResponse(
        "Forbidden. Only an approved SK Chairperson may attach ABYIP budget evidence, and only an approved SK Treasurer may attach allocation evidence.",
        403,
      ),
    };
  }

  const barangay = canonicalizeBarangay(profile.barangay ?? "");
  if (!barangay) {
    return {
      error: errorResponse(
        "Your profile must have a valid canonical barangay before attaching evidence.",
        403,
      ),
    };
  }

  return { user, profile, admin, barangay };
}

/**
 * Server-side guard for budget/allocation evidence reads. Approved SK
 * officials can read their own barangay; approved oversight roles can read
 * any barangay.
 */
export async function requireApprovedBudgetEvidenceViewer(): Promise<
  { error: NextResponse } | ReceivedFundViewer
> {
  const context = await loadApprovedProfileForBudgetEvidence();
  if ("error" in context) return context;

  const { user, profile, admin } = context;

  if (
    !(BUDGET_EVIDENCE_VIEW_ROLES as readonly string[]).includes(
      profile.role_type ?? "",
    )
  ) {
    return {
      error: errorResponse(
        "Forbidden. You may not view budget or allocation evidence.",
        403,
      ),
    };
  }

  const roleNeedsBarangay = (
    BUDGET_EVIDENCE_BARANGAY_ROLES as readonly string[]
  ).includes(profile.role_type ?? "");

  if (!roleNeedsBarangay) {
    return { user, profile, admin, barangay: null };
  }

  const barangay = canonicalizeBarangay(profile.barangay ?? "");
  if (!barangay) {
    return {
      error: errorResponse(
        "Your profile must have a valid canonical barangay before viewing budget or allocation evidence.",
        403,
      ),
    };
  }

  return { user, profile, admin, barangay };
}

async function loadApprovedProfileForAnnualBudget(): Promise<
  | { error: NextResponse }
  | {
      user: { id: string };
      profile: ChairpersonProfile;
      admin: SupabaseClient;
    }
> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    console.error("Annual Budget API is missing required Supabase configuration.");
    return { error: errorResponse("Server configuration error.", 500) };
  }

  const cookieStore = await cookies();
  const supabaseAuth = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        cookiesToSet.forEach(({ name, value, options }) => {
          cookieStore.set(name, value, options);
        });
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
    console.error("Failed to load Annual Budget API profile.", {
      code: profileError.code,
    });
    return { error: errorResponse("Failed to verify your permissions.", 500) };
  }

  if (!profile || profile.approval_status !== "approved") {
    return {
      error: errorResponse(
        "Forbidden. An approved profile is required to manage Annual Budget records.",
        403,
      ),
    };
  }

  return {
    user: { id: user.id },
    profile: profile as ChairpersonProfile,
    admin,
  };
}

/**
 * Server-side guard for Annual Budget writes. Only an approved SK Treasurer
 * with a valid canonical barangay may record an Annual Budget.
 */
export async function requireApprovedAnnualBudgetRecorder(): Promise<
  { error: NextResponse } | ApprovedTreasurer
> {
  const context = await loadApprovedProfileForAnnualBudget();
  if ("error" in context) return context;

  const { user, profile, admin } = context;

  if (profile.role_type !== ANNUAL_BUDGET_WRITER_ROLE) {
    return {
      error: errorResponse(
        "Forbidden. Only an approved SK Treasurer may record the Annual Budget.",
        403,
      ),
    };
  }

  const barangay = canonicalizeBarangay(profile.barangay ?? "");
  if (!barangay) {
    return {
      error: errorResponse(
        "Your profile must have a valid canonical barangay before recording the Annual Budget.",
        403,
      ),
    };
  }

  return { user, profile, admin, barangay };
}

/**
 * Server-side guard for Annual Budget reads. Approved SK officials can read
 * their own barangay; approved oversight roles can read all barangays.
 */
export async function requireApprovedAnnualBudgetViewer(): Promise<
  { error: NextResponse } | ReceivedFundViewer
> {
  const context = await loadApprovedProfileForAnnualBudget();
  if ("error" in context) return context;

  const { user, profile, admin } = context;

  if (
    !(ANNUAL_BUDGET_VIEW_ROLES as readonly string[]).includes(
      profile.role_type ?? "",
    )
  ) {
    return {
      error: errorResponse(
        "Forbidden. You may not view Annual Budget records.",
        403,
      ),
    };
  }

  const roleNeedsBarangay = (
    ANNUAL_BUDGET_BARANGAY_ROLES as readonly string[]
  ).includes(profile.role_type ?? "");

  if (!roleNeedsBarangay) {
    return { user, profile, admin, barangay: null };
  }

  const barangay = canonicalizeBarangay(profile.barangay ?? "");
  if (!barangay) {
    return {
      error: errorResponse(
        "Your profile must have a valid canonical barangay before viewing Annual Budget records.",
        403,
      ),
    };
  }

  return { user, profile, admin, barangay };
}
