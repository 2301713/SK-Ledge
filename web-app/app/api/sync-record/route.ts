import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import {
  createPublicClient,
  decodeEventLog,
  decodeFunctionData,
  http,
  isAddress,
  TransactionNotFoundError,
  TransactionReceiptNotFoundError,
} from "viem";
import { sepolia } from "viem/chains";
import { SK_LEDGE_ABI, CONTRACT_ADDRESS } from "@/lib/contractConfig";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import {
  expensePaymentDetailsWriteError,
  hasExpenseDetailFields,
  validateExpenseDetailsPayload,
  type ValidatedExpenseDetails,
} from "@/lib/expenseDetails";

export const runtime = "nodejs";

const RECORD_TYPES = ["allocation", "expense", "award"] as const;
const RECORD_TYPE_SET: ReadonlySet<string> = new Set(RECORD_TYPES);
type RecordType = (typeof RECORD_TYPES)[number];

// Financial records belong to the SK Treasurer; awards follow the two-person
// bid decision, which both SK officials take part in.
const ROLE_PERMISSIONS: Record<RecordType, readonly string[]> = {
  allocation: ["SK_Treasurer"],
  expense: ["SK_Treasurer"],
  award: ["SK_Chairperson", "SK_Treasurer"],
};

const EVENT_RECORD_TYPES: Record<RecordType, string> = {
  allocation: "Allocation",
  expense: "Expense",
  award: "Award",
};

const errorResponse = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

// MetaMask upgrades accounts to smart accounts and executes contract calls
// through its Delegation Manager, so the transaction's recipient is the
// delegator rather than the SkLedge contract. The RecordAdded event emitted by
// the contract is what proves the call actually reached the ledger.
const TRUSTED_CALL_ROUTERS: ReadonlySet<string> = new Set([
  "0xdb9b1e94b5b69df7e401ddbede43491141047db3", // MetaMask Delegation Manager
]);

function isTrustedRecipient(
  address: string | null | undefined,
  expectedContract: string,
) {
  if (!address) return false;
  const normalized = address.toLowerCase();
  return (
    normalized === expectedContract.toLowerCase() ||
    TRUSTED_CALL_ROUTERS.has(normalized)
  );
}

function isRecordType(value: unknown): value is RecordType {
  return typeof value === "string" && RECORD_TYPE_SET.has(value);
}

export async function POST(req: NextRequest) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      console.error("Sync record is missing required Supabase configuration.");
      return errorResponse("Server configuration error.", 500);
    }

    const recoverySecret = process.env.SYNC_RECOVERY_SECRET;
    const recoveryUserId = req.headers.get("x-skledge-recovery-user-id");
    const isInternalRecovery =
      Boolean(recoverySecret) &&
      req.headers.get("x-skledge-recovery-secret") === recoverySecret &&
      Boolean(recoveryUserId);

    let user: { id: string } | null = null;
    if (isInternalRecovery) {
      user = { id: recoveryUserId as string };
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
        data: { user: authenticatedUser },
        error: authError,
      } = await supabaseAuth.auth.getUser();

      if (authError) {
        if (authError.status && authError.status < 500) {
          return errorResponse("Unauthenticated. Valid session cookie required.", 401);
        }

        console.error("Supabase authentication failed.", {
          status: authError.status ?? "unknown",
        });
        return errorResponse("Authentication service unavailable.", 500);
      }

      if (!authenticatedUser) {
        return errorResponse("Unauthenticated. Valid session cookie required.", 401);
      }

      user = authenticatedUser;
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    });

    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("role_type, approval_status, barangay, wallet_address")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      console.error("Failed to load sync-record profile.", {
        code: profileError.code,
      });
      return errorResponse("Failed to verify user permissions.", 500);
    }

    if (
      !profile?.role_type ||
      profile.approval_status !== "approved"
    ) {
      return errorResponse("Forbidden. An approved user profile is required.", 403);
    }

    if (!profile.wallet_address || !isAddress(profile.wallet_address)) {
      return errorResponse(
        "Forbidden. Bind your blockchain wallet to your approved profile first.",
        403,
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return errorResponse("Request body must contain valid JSON.", 400);
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return errorResponse("Request body must be a JSON object.", 400);
    }

    const payload = body as Record<string, unknown>;
    const {
      type,
      blockchain_tx_hash,
      amount,
      contract_address,
      official_address,
      barangay,
      purpose,
      project_id,
      category,
      expense_date,
      payment_date,
      payment_reference,
    } = payload;

    if (!isRecordType(type)) {
      return errorResponse(
        "Invalid record type. Must be 'allocation', 'expense', or 'award'.",
        400,
      );
    }

    if (!ROLE_PERMISSIONS[type].includes(profile.role_type)) {
      return errorResponse(
        `Forbidden. Role '${profile.role_type}' is not authorized to record ${type}s.`,
        403,
      );
    }

    if (
      typeof blockchain_tx_hash !== "string" ||
      !/^0x[a-fA-F0-9]{64}$/.test(blockchain_tx_hash)
    ) {
      return errorResponse(
        "Invalid blockchain_tx_hash. Must be a 0x-prefixed 64-character hex string.",
        400,
      );
    }
    const transactionHash = blockchain_tx_hash.toLowerCase() as `0x${string}`;

    if (
      typeof amount !== "number" ||
      !Number.isSafeInteger(amount) ||
      amount <= 0
    ) {
      return errorResponse(
        "Invalid amount. Must be a positive integer representing centavos.",
        400,
      );
    }

    if (
      typeof contract_address !== "string" ||
      !isAddress(contract_address)
    ) {
      return errorResponse("Invalid contract_address format.", 400);
    }

    if (
      typeof official_address !== "string" ||
      !isAddress(official_address)
    ) {
      return errorResponse("Invalid official_address format.", 400);
    }

    if (
      official_address.toLowerCase() !== profile.wallet_address.toLowerCase()
    ) {
      return errorResponse(
        "Forbidden. The signing wallet does not match your approved profile wallet.",
        403,
      );
    }

    if (typeof barangay !== "string" || barangay.length > 120) {
      return errorResponse(
        "Invalid barangay. Select a registered canonical barangay.",
        400,
      );
    }
    const canonicalBarangay = canonicalizeBarangay(barangay);
    if (!canonicalBarangay) {
      return errorResponse(
        "Invalid or ambiguous barangay. Select its municipality and use the registered canonical identity.",
        400,
      );
    }

    if (
      ["SK_Chairperson", "SK_Treasurer"].includes(profile.role_type) &&
      canonicalizeBarangay(profile.barangay ?? "") !== canonicalBarangay
    ) {
      return errorResponse(
        "Forbidden. The submitted barangay does not match your approved profile.",
        403,
      );
    }

    if (
      typeof purpose !== "string" ||
      purpose.trim().length === 0 ||
      purpose.length > 1000
    ) {
      return errorResponse(
        "Invalid purpose. It must contain 1 to 1000 characters.",
        400,
      );
    }

    let projectId: string | undefined;
    if (type === "award") {
      if (
        typeof project_id !== "string" ||
        project_id.trim().length === 0 ||
        project_id.length > 128
      ) {
        return errorResponse(
          "project_id is required for award records and must be a valid string.",
          400,
        );
      }
      projectId = project_id.trim();
    } else if (type === "expense" && project_id !== undefined && project_id !== null) {
      if (
        typeof project_id !== "string" ||
        project_id.trim().length === 0 ||
        project_id.length > 128
      ) {
        return errorResponse(
          "project_id must be a valid string when linking an expense to an ABYIP project.",
          400,
        );
      }
      projectId = project_id.trim();
    } else if (project_id !== undefined && project_id !== null) {
      return errorResponse(
        "project_id is only valid for award and expense records.",
        400,
      );
    }

    let expenseCategory: string | undefined;
    if (type === "expense" && category !== undefined && category !== null) {
      if (
        typeof category !== "string" ||
        category.trim().length === 0 ||
        category.length > 120
      ) {
        return errorResponse(
          "Invalid category. It must contain 1 to 120 characters.",
          400,
        );
      }
      expenseCategory = category.trim();
    }

    // Expense date and optional payment details are off-chain metadata on the
    // expense record only. They are validated here and never added to a
    // contract call or transaction purpose.
    let expenseDetails: ValidatedExpenseDetails | null = null;
    if (type === "expense") {
      const validatedDetails = validateExpenseDetailsPayload(payload);
      if ("error" in validatedDetails) {
        return errorResponse(validatedDetails.error, 400);
      }
      expenseDetails = validatedDetails.value;
    } else if (hasExpenseDetailFields(payload)) {
      return errorResponse(
        "Expense date and payment details are only valid for expense records.",
        400,
      );
    }

    const expectedContract = CONTRACT_ADDRESS;
    if (
      !isAddress(expectedContract) ||
      expectedContract.toLowerCase() ===
        "0x0000000000000000000000000000000000000000"
    ) {
      console.error("Sync record is missing a valid contract address.");
      return errorResponse("Server contract configuration error.", 500);
    }

    if (contract_address.toLowerCase() !== expectedContract.toLowerCase()) {
      return errorResponse(
        "Submitted contract_address does not match system target contract.",
        400,
      );
    }

    const tableName =
      type === "allocation"
        ? "allocations"
        : type === "expense"
          ? "expenses"
          : "awards";

    if (projectId) {
      const { data: project, error: projectError } = await supabaseAdmin
        .from("projects")
        .select("id, barangay, category")
        .eq("id", projectId)
        .maybeSingle();

      if (projectError) {
        console.error("Failed to verify linked project.", {
          code: projectError.code,
        });
        return errorResponse("Failed to verify linked project.", 500);
      }

      if (!project) {
        return errorResponse("Linked project was not found.", 400);
      }

      if (type === "expense") {
        if (canonicalizeBarangay(project.barangay ?? "") !== canonicalBarangay) {
          return errorResponse(
            "The linked project belongs to a different barangay.",
            403,
          );
        }
        if (!expenseCategory && typeof project.category === "string") {
          expenseCategory = project.category;
        }
      }
    }

    const { data: existingRecord, error: duplicateCheckError } =
      await supabaseAdmin
        .from(tableName)
        .select("id")
        .ilike("blockchain_tx_hash", transactionHash)
        .limit(1)
        .maybeSingle();

    if (duplicateCheckError) {
      console.error("Failed to check sync-record duplicate.", {
        code: duplicateCheckError.code,
      });
      return errorResponse("Failed to check for duplicate transactions.", 500);
    }

    if (existingRecord) {
      return errorResponse(
        "Duplicate transaction. Record with this hash already exists.",
        409,
      );
    }

    const rpcUrl = process.env.SEPOLIA_RPC_URL || "https://rpc.sepolia.org";
    const publicClient = createPublicClient({
      chain: sepolia,
      transport: http(rpcUrl),
    });

    let transaction;
    let receipt;
    try {
      [transaction, receipt] = await Promise.all([
        publicClient.getTransaction({ hash: transactionHash }),
        publicClient.getTransactionReceipt({ hash: transactionHash }),
      ]);
    } catch (error) {
      if (
        error instanceof TransactionNotFoundError ||
        error instanceof TransactionReceiptNotFoundError
      ) {
        return errorResponse(
          "Transaction receipt not found on Sepolia network.",
          422,
        );
      }

      console.error("Sepolia transaction verification failed.", {
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      return errorResponse("Blockchain verification service unavailable.", 503);
    }

    if (receipt.status !== "success") {
      return errorResponse(
        "Transaction failed or has not been confirmed on-chain.",
        422,
      );
    }

    if (
      !isTrustedRecipient(transaction.to, expectedContract) ||
      !isTrustedRecipient(receipt.to, expectedContract) ||
      transaction.from.toLowerCase() !== receipt.from.toLowerCase()
    ) {
      return errorResponse(
        "Transaction recipient does not match target contract address.",
        422,
      );
    }

    // A smart-account wallet submits the call through its router, so the outer
    // calldata is the redemption rather than addRecord. The RecordAdded event
    // check below then carries the barangay, amount, record type, and official.
    const isRoutedCall =
      (transaction.to as string).toLowerCase() !==
      expectedContract.toLowerCase();

    if (!isRoutedCall) {
      let decodedCall;
      try {
        decodedCall = decodeFunctionData({
          abi: SK_LEDGE_ABI,
          data: transaction.input,
        });
      } catch {
        return errorResponse(
          "Transaction call data does not match a valid record submission.",
          422,
        );
      }

      if (decodedCall.functionName !== "addRecord") {
        return errorResponse(
          "Transaction did not call the record submission function.",
          422,
        );
      }

      const [callBarangay, callAmount, callPurpose, callRecordType] =
        decodedCall.args;
      const canonicalCallBarangay =
        typeof callBarangay === "string"
          ? canonicalizeBarangay(callBarangay)
          : null;
      if (
        canonicalCallBarangay !== canonicalBarangay ||
        callAmount !== BigInt(amount) ||
        callPurpose !== purpose ||
        callRecordType !== EVENT_RECORD_TYPES[type]
      ) {
        return errorResponse(
          "Transaction call data does not match the submitted record details.",
          422,
        );
      }
    }

    let recordAddedEventCount = 0;
    let matchingRecordEventFound = false;
    let matchingRecordId: number | null = null;
    for (const log of receipt.logs) {
      if (log.address.toLowerCase() !== expectedContract.toLowerCase()) {
        continue;
      }

      let decodedLog;
      try {
        decodedLog = decodeEventLog({
          abi: SK_LEDGE_ABI,
          data: log.data,
          topics: log.topics,
        });
      } catch {
        continue;
      }

      if (decodedLog.eventName !== "RecordAdded") {
        continue;
      }

      recordAddedEventCount += 1;
      const args = decodedLog.args;
      if (
        args.official.toLowerCase() === official_address.toLowerCase() &&
        args.official.toLowerCase() === transaction.from.toLowerCase() &&
        args.barangay === canonicalBarangay &&
        args.amount === BigInt(amount) &&
        args.recordType === EVENT_RECORD_TYPES[type]
      ) {
        matchingRecordEventFound = true;
        matchingRecordId = Number(args.id);
      }
    }

    if (recordAddedEventCount !== 1 || !matchingRecordEventFound) {
      return errorResponse(
        "On-chain RecordAdded event data does not match submitted payload.",
        422,
      );
    }

    const insertPayload: Record<string, unknown> = {
      user_id: user.id,
      blockchain_tx_hash: transactionHash,
      contract_address: expectedContract,
      official_address,
      barangay: canonicalBarangay,
      amount,
      purpose,
      created_at: new Date().toISOString(),
      blockchain_record_id: matchingRecordId,
    };

    if (projectId) {
      insertPayload.project_id = projectId;
    }

    if (type === "expense" && expenseCategory) {
      insertPayload.category = expenseCategory;
    }

    const recoveryPayload: Record<string, unknown> = {
      type,
      blockchain_tx_hash: transactionHash,
      contract_address: expectedContract,
      official_address,
      barangay: canonicalBarangay,
      amount,
      purpose,
      ...(projectId ? { project_id: projectId } : {}),
      ...(type === "expense" && expenseCategory
        ? { category: expenseCategory }
        : {}),
      ...(type === "expense" && expenseDetails
        ? {
            expense_date: expenseDetails.expense_date,
            payment_date: expenseDetails.payment_date,
            payment_reference: expenseDetails.payment_reference,
          }
        : {}),
    };

    const queueRecovery = async (message: string) => {
      const { error: recoveryError } = await supabaseAdmin
        .from("blockchain_sync_failures")
        .upsert(
          {
            user_id: user.id,
            record_type: type,
            blockchain_tx_hash: transactionHash,
            payload: recoveryPayload,
            status: "pending",
            last_error: message,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "blockchain_tx_hash" },
        );

      if (recoveryError) {
        console.error("Failed to record blockchain sync recovery item.", {
          code: recoveryError.code,
        });
      }
    };

    const { data: insertedData, error: insertError } = await supabaseAdmin
      .from(tableName)
      .insert([insertPayload])
      .select()
      .single();

    if (insertError) {
      if (insertError.code === "23505") {
        const { data: duplicateAfterConflict, error: conflictCheckError } =
          await supabaseAdmin
            .from(tableName)
            .select("id")
            .ilike("blockchain_tx_hash", transactionHash)
            .limit(1)
            .maybeSingle();

        if (conflictCheckError) {
          console.error("Failed to verify duplicate after insert conflict.", {
            code: conflictCheckError.code,
          });
          return errorResponse("Failed to verify duplicate transaction.", 500);
        }

        if (duplicateAfterConflict) {
          return errorResponse(
            "Duplicate transaction. Record with this hash already exists.",
            409,
          );
        }
      }

      console.error("Failed to insert verified sync record.", {
        code: insertError.code,
      });

      await queueRecovery(insertError.message);

      return errorResponse("Failed to insert record into database.", 500);
    }

    let savedDetails: ValidatedExpenseDetails | null = null;

    if (type === "expense" && expenseDetails) {
      const expenseId =
        typeof insertedData?.id === "string" ? insertedData.id : null;
      const detailsPayload = {
        expense_id: expenseId,
        recorded_by: user.id,
        expense_date: expenseDetails.expense_date,
        payment_date: expenseDetails.payment_date,
        payment_reference: expenseDetails.payment_reference,
      };

      const { error: detailsError } = await supabaseAdmin
        .from("expense_payment_details")
        .insert(detailsPayload);

      if (detailsError || !expenseId) {
        if (detailsError) {
          console.error("Failed to save expense payment details.", {
            code: detailsError.code,
          });
        }

        // Roll back the expense row so the recovery queue can replay the
        // full record without creating a duplicate transaction hash.
        const { error: rollbackError } = await supabaseAdmin
          .from("expenses")
          .delete()
          .eq("id", insertedData?.id ?? "");

        if (rollbackError) {
          console.error("Failed to roll back expense after details failure.", {
            code: rollbackError.code,
          });
          return errorResponse(
            "Failed to save expense payment details and could not roll back the expense record. Contact an administrator.",
            500,
          );
        }

        const mapped = detailsError
          ? expensePaymentDetailsWriteError(detailsError)
          : { error: "Failed to save the expense payment details.", status: 500 };

        await queueRecovery(detailsError?.message || mapped.error);

        return errorResponse(mapped.error, mapped.status);
      }

      savedDetails = expenseDetails;
    }

    return NextResponse.json(
      {
        message: "Record synchronized and verified successfully.",
        data: {
          ...insertedData,
          ...(savedDetails
            ? {
                expense_date: savedDetails.expense_date,
                payment_date: savedDetails.payment_date,
                payment_reference: savedDetails.payment_reference,
              }
            : {}),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("Unexpected sync-record failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}
