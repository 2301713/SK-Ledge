import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import { COA_AUDIT_SUPPORT_KIND } from "@/lib/auditEvidence";
import { isProjectDecisionDocumentKind } from "@/lib/projectDecision";
import { GENERATED_REPORT_DOCUMENT_KIND } from "@/lib/reportArchive";
import { ANNUAL_BUDGET_SUPPORT_KIND } from "@/lib/annualBudgets";
import { BAC_RECOMMENDATION_DOCUMENT_KIND } from "@/lib/bidBacRecommendation";
import { RECEIPT_BUCKET } from "@/lib/receipts";

export const runtime = "nodejs";

const VIEW_ROLES = new Set([
  "Admin",
  "COA",
  "SK_Federation",
  "SK_Chairperson",
  "SK_Treasurer",
]);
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
          cookieStore.set(name, value, options)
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
        401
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
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!UUID_RE.test(id)) {
      return errorResponse("Invalid receipt reference.", 400);
    }

    const auth = await getAuthenticatedUser();
    if ("error" in auth) return auth.error;

    const { user, admin } = auth;
    const { data: document, error: documentError } = await admin
      .from("documents")
      .select(
        "id, uploaded_by, storage_path, document_kind, project_id, received_fund_id, procurement_method_id, procurement_document_type, abyip_ppa_id, allocation_id, expense_audit_id, annual_budget_id, expense_id"
      )
      .eq("id", id)
      .maybeSingle();

    if (documentError) {
      console.error("Failed to load receipt metadata.", {
        code: documentError.code,
      });
      return errorResponse("Failed to load the receipt.", 500);
    }

    if (!document) {
      return errorResponse("Receipt not found.", 404);
    }

    const isReceivedFundDocument = Boolean(document.received_fund_id);
    const isProcurementDocument =
      Boolean(document.procurement_method_id) ||
      Boolean(document.procurement_document_type);
    const isAbyipBudgetDocument = Boolean(document.abyip_ppa_id);
    const isAllocationDocument = Boolean(document.allocation_id);
    const isCoaAuditDocument =
      Boolean(document.expense_audit_id) ||
      document.document_kind === COA_AUDIT_SUPPORT_KIND;
    const isReportArchiveDocument =
      document.document_kind === GENERATED_REPORT_DOCUMENT_KIND;
    const isAnnualBudgetDocument =
      Boolean(document.annual_budget_id) ||
      document.document_kind === ANNUAL_BUDGET_SUPPORT_KIND;
    const isBacRecommendationDocument =
      document.document_kind === BAC_RECOMMENDATION_DOCUMENT_KIND;
    const restricted =
      isProjectDecisionDocumentKind(document.document_kind) ||
      isReceivedFundDocument ||
      isProcurementDocument ||
      isAbyipBudgetDocument ||
      isAllocationDocument ||
      isCoaAuditDocument ||
      isReportArchiveDocument ||
      isAnnualBudgetDocument ||
      isBacRecommendationDocument;

    if (restricted || document.uploaded_by !== user.id) {
      const { data: profile, error: profileError } = await admin
        .from("profiles")
        .select("role_type, approval_status, barangay")
        .eq("id", user.id)
        .maybeSingle();

      if (profileError) {
        console.error("Failed to load receipt viewer profile.", {
          code: profileError.code,
        });
        return errorResponse("Failed to verify receipt permissions.", 500);
      }

      if (
        !profile ||
        profile.approval_status !== "approved" ||
        !VIEW_ROLES.has(profile.role_type)
      ) {
        return errorResponse(
          "Forbidden. You may not view this receipt.",
          403
        );
      }

      // Received-fund support is restricted to approved viewers of the
      // barangay that owns the entry, even for the uploader. Oversight roles
      // keep their existing cross-barangay read access.
      if (isReceivedFundDocument) {
        const { data: fund, error: fundError } = await admin
          .from("received_funds")
          .select("id, barangay")
          .eq("id", document.received_fund_id)
          .maybeSingle();

        if (fundError) {
          console.error("Failed to load received-fund document owner.", {
            code: fundError.code,
          });
          return errorResponse(
            "Failed to verify document permissions.",
            500
          );
        }

        const globalViewer = ["Admin", "COA", "SK_Federation"].includes(
          profile.role_type
        );

        if (!fund || (!globalViewer && !["SK_Chairperson", "SK_Treasurer"].includes(profile.role_type))) {
          return errorResponse(
            "Forbidden. You may not view this received-fund document.",
            403
          );
        }

        if (!globalViewer) {
          const fundBarangay = canonicalizeBarangay(fund.barangay ?? "");
          const officialBarangay = canonicalizeBarangay(profile.barangay ?? "");

          if (!fundBarangay || fundBarangay !== officialBarangay) {
            return errorResponse(
              "Forbidden. You may not view received-fund documents from another barangay.",
              403
            );
          }
        }
      } else if (isProcurementDocument) {
        const { data: method, error: methodError } = await admin
          .from("procurement_methods")
          .select("id, barangay")
          .eq("id", document.procurement_method_id)
          .maybeSingle();

        if (methodError) {
          console.error("Failed to load procurement document owner.", {
            code: methodError.code,
          });
          return errorResponse(
            "Failed to verify document permissions.",
            500,
          );
        }

        if (!method) {
          return errorResponse(
            "Forbidden. You may not view this procurement document.",
            403,
          );
        }

        const globalViewer = ["Admin", "COA", "SK_Federation"].includes(
          profile.role_type,
        );

        if (!globalViewer) {
          if (
            !["SK_Chairperson", "SK_Treasurer"].includes(profile.role_type)
          ) {
            return errorResponse(
              "Forbidden. You may not view this procurement document.",
              403,
            );
          }

          const methodBarangay = canonicalizeBarangay(method.barangay ?? "");
          const officialBarangay = canonicalizeBarangay(profile.barangay ?? "");

          if (
            !methodBarangay ||
            methodBarangay !== officialBarangay
          ) {
            return errorResponse(
              "Forbidden. You may not view procurement documents from another barangay.",
              403,
            );
          }
        }
      } else if (isAbyipBudgetDocument || isAllocationDocument) {
        const globalViewer = ["Admin", "COA", "SK_Federation"].includes(
          profile.role_type,
        );

        if (!globalViewer && !["SK_Chairperson", "SK_Treasurer"].includes(profile.role_type)) {
          return errorResponse(
            "Forbidden. You may not view this budget or allocation evidence.",
            403,
          );
        }

        if (!globalViewer) {
          const parentTable = isAbyipBudgetDocument
            ? "abyip_ppas"
            : "allocations";
          const parentId = isAbyipBudgetDocument
            ? document.abyip_ppa_id
            : document.allocation_id;

          const { data: parentRow, error: parentError } = await admin
            .from(parentTable)
            .select("id, barangay")
            .eq("id", parentId)
            .maybeSingle();

          if (parentError) {
            console.error("Failed to load budget evidence parent.", {
              code: parentError.code,
            });
            return errorResponse(
              "Failed to verify document permissions.",
              500,
            );
          }

          const parentBarangay = canonicalizeBarangay(
            parentRow?.barangay ?? "",
          );
          const officialBarangay = canonicalizeBarangay(
            profile.barangay ?? "",
          );

          if (!parentRow || !parentBarangay || parentBarangay !== officialBarangay) {
            return errorResponse(
              "Forbidden. You may not view budget or allocation evidence from another barangay.",
              403,
            );
          }
        }
      } else if (isCoaAuditDocument) {
        // Audit review documents follow the existing expense_audits read
        // policy: approved COA and Admin users only.
        const auditViewer = ["Admin", "COA"].includes(profile.role_type);

        if (!auditViewer) {
          return errorResponse(
            "Forbidden. You may not view COA audit review documents.",
            403,
          );
        }

        if (!document.expense_audit_id || !document.expense_id) {
          return errorResponse(
            "Forbidden. The audit review link could not be verified.",
            403,
          );
        }

        const { data: review, error: reviewError } = await admin
          .from("expense_audits")
          .select("id, expense_id")
          .eq("id", document.expense_audit_id)
          .maybeSingle();

        if (reviewError) {
          console.error("Failed to load COA audit document review.", {
            code: reviewError.code,
          });
          return errorResponse(
            "Failed to verify document permissions.",
            500,
          );
        }

        if (!review || review.expense_id !== document.expense_id) {
          return errorResponse(
            "Forbidden. The audit review link could not be verified.",
            403,
          );
        }
      } else if (isReportArchiveDocument) {
        // Generated report archives are readable by approved oversight roles
        // in any barangay and by approved SK officials in the archive barangay.
        const globalViewer = ["Admin", "COA", "SK_Federation"].includes(
          profile.role_type,
        );

        if (
          !globalViewer &&
          !["SK_Chairperson", "SK_Treasurer"].includes(profile.role_type)
        ) {
          return errorResponse(
            "Forbidden. You may not view this archived report.",
            403,
          );
        }

        const { data: archive, error: archiveError } = await admin
          .from("report_archives")
          .select("id, barangay")
          .eq("document_id", document.id)
          .maybeSingle();

        if (archiveError) {
          console.error("Failed to load archived report owner.", {
            code: archiveError.code,
          });
          return errorResponse(
            "Failed to verify document permissions.",
            500,
          );
        }

        if (!archive) {
          return errorResponse(
            "Forbidden. The report archive link could not be verified.",
            403,
          );
        }

        if (!globalViewer) {
          const archiveBarangay = canonicalizeBarangay(
            archive.barangay ?? "",
          );
          const officialBarangay = canonicalizeBarangay(
            profile.barangay ?? "",
          );

          if (
            !archiveBarangay ||
            !officialBarangay ||
            archiveBarangay !== officialBarangay
          ) {
            return errorResponse(
              "Forbidden. You may not view archived reports from another barangay.",
              403,
            );
          }
        }
      } else if (isAnnualBudgetDocument) {
        // Annual Budget support is readable by approved oversight roles in
        // any barangay and by approved SK officials in the budget barangay.
        const globalViewer = ["Admin", "COA", "SK_Federation"].includes(
          profile.role_type,
        );

        if (
          !globalViewer &&
          !["SK_Chairperson", "SK_Treasurer"].includes(profile.role_type)
        ) {
          return errorResponse(
            "Forbidden. You may not view this Annual Budget document.",
            403,
          );
        }

        const { data: budget, error: budgetError } = await admin
          .from("annual_budgets")
          .select("id, barangay")
          .eq("id", document.annual_budget_id)
          .maybeSingle();

        if (budgetError) {
          console.error("Failed to load Annual Budget document owner.", {
            code: budgetError.code,
          });
          return errorResponse(
            "Failed to verify document permissions.",
            500,
          );
        }

        if (!budget) {
          return errorResponse(
            "Forbidden. The Annual Budget link could not be verified.",
            403,
          );
        }

        if (!globalViewer) {
          const budgetBarangay = canonicalizeBarangay(budget.barangay ?? "");
          const officialBarangay = canonicalizeBarangay(
            profile.barangay ?? "",
          );

          if (
            !budgetBarangay ||
            !officialBarangay ||
            budgetBarangay !== officialBarangay
          ) {
            return errorResponse(
              "Forbidden. You may not view Annual Budget documents from another barangay.",
              403,
            );
          }
        }
      } else if (isBacRecommendationDocument) {
        // Signed BAC recommendations follow the same viewers as procurement
        // records: approved oversight roles in any barangay and approved SK
        // officials in the recommendation barangay. Vendors are excluded.
        const globalViewer = ["Admin", "COA", "SK_Federation"].includes(
          profile.role_type,
        );

        if (
          !globalViewer &&
          !["SK_Chairperson", "SK_Treasurer"].includes(profile.role_type)
        ) {
          return errorResponse(
            "Forbidden. You may not view this BAC recommendation document.",
            403,
          );
        }

        const { data: recommendation, error: recommendationError } = await admin
          .from("bid_bac_recommendations")
          .select("id, bid_id, project_id, barangay")
          .eq("document_id", document.id)
          .maybeSingle();

        if (recommendationError) {
          console.error("Failed to load BAC recommendation document owner.", {
            code: recommendationError.code,
          });
          return errorResponse(
            "Failed to verify document permissions.",
            500,
          );
        }

        if (!recommendation) {
          return errorResponse(
            "Forbidden. You may not view this BAC recommendation document.",
            403,
          );
        }

        if (!globalViewer) {
          const recommendationBarangay = canonicalizeBarangay(
            recommendation.barangay ?? "",
          );
          const officialBarangay = canonicalizeBarangay(
            profile.barangay ?? "",
          );

          if (
            !recommendationBarangay ||
            !officialBarangay ||
            recommendationBarangay !== officialBarangay
          ) {
            return errorResponse(
              "Forbidden. You may not view BAC recommendation documents from another barangay.",
              403,
            );
          }
        }
      } else if (restricted) {
        // Meeting minutes and resolutions are restricted to the approved SK
        // Chairperson of the project's barangay, even for the uploader.
        if (profile.role_type !== "SK_Chairperson" || !document.project_id) {
          return errorResponse(
            "Forbidden. You may not view this project decision document.",
            403
          );
        }

        const { data: project, error: projectError } = await admin
          .from("projects")
          .select("id, barangay, location")
          .eq("id", document.project_id)
          .maybeSingle();

        if (projectError) {
          console.error("Failed to load decision document project.", {
            code: projectError.code,
          });
          return errorResponse(
            "Failed to verify document permissions.",
            500
          );
        }

        const projectBarangay =
          canonicalizeBarangay(project?.location ?? "") ||
          canonicalizeBarangay(project?.barangay ?? "");
        const officialBarangay = canonicalizeBarangay(profile.barangay ?? "");

        if (!project || !projectBarangay || projectBarangay !== officialBarangay) {
          return errorResponse(
            "Forbidden. You may not view this project decision document.",
            403
          );
        }
      }
    }

    const { data, error } = await admin.storage
      .from(RECEIPT_BUCKET)
      .createSignedUrl(document.storage_path, 600);

    if (error || !data?.signedUrl) {
      console.error("Failed to sign receipt URL.", {
        message: error?.message ?? "No signed URL returned",
      });
      return errorResponse("Receipt file was not found.", 404);
    }

    return NextResponse.redirect(data.signedUrl);
  } catch (error) {
    console.error("Unexpected receipt lookup failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!UUID_RE.test(id)) {
      return errorResponse("Invalid document reference.", 400);
    }

    const auth = await getAuthenticatedUser();
    if ("error" in auth) return auth.error;

    const { user, admin } = auth;
    const { data: document, error: documentError } = await admin
      .from("documents")
      .select("id, uploaded_by, storage_path, document_kind")
      .eq("id", id)
      .maybeSingle();

    if (documentError) {
      console.error("Failed to load document for removal.", {
        code: documentError.code,
      });
      return errorResponse("Failed to load the document.", 500);
    }

    if (!document) {
      return errorResponse("Document not found.", 404);
    }

    if (document.uploaded_by !== user.id) {
      return errorResponse(
        "Forbidden. Only the uploader may remove this document.",
        403
      );
    }

    if (!isProjectDecisionDocumentKind(document.document_kind)) {
      return errorResponse(
        "Only unfiled meeting minutes and resolutions can be removed.",
        403
      );
    }

    const { data: minutesLink, error: minutesError } = await admin
      .from("project_decisions")
      .select("id")
      .eq("minutes_document_id", id)
      .maybeSingle();

    const { data: resolutionLink, error: resolutionError } = await admin
      .from("project_decisions")
      .select("id")
      .eq("resolution_document_id", id)
      .maybeSingle();

    if (minutesError || resolutionError) {
      console.error("Failed to check decision document links.", {
        code: minutesError?.code ?? resolutionError?.code,
      });
      return errorResponse("Failed to check the document links.", 500);
    }

    if (minutesLink || resolutionLink) {
      return errorResponse(
        "This document is already linked to a saved decision and cannot be removed.",
        409
      );
    }

    const { error: removeError } = await admin.storage
      .from(RECEIPT_BUCKET)
      .remove([document.storage_path]);

    if (removeError) {
      console.error("Failed to remove document object.", {
        message: removeError.message,
      });
      return errorResponse("Failed to remove the document file.", 500);
    }

    const { error: deleteError } = await admin
      .from("documents")
      .delete()
      .eq("id", id);

    if (deleteError) {
      console.error("Failed to remove document metadata.", {
        code: deleteError.code,
      });
      return errorResponse("Failed to remove the document record.", 500);
    }

    return NextResponse.json({ data: { id } });
  } catch (error) {
    console.error("Unexpected document removal failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}
