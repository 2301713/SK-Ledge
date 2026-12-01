import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { isAddress } from "viem";
import { RECORD_TABLES, RECORD_TYPES } from "@/lib/records";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const errorResponse = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

/**
 * Public lookup of the transaction hash behind an on-chain record so the
 * public explorer can link each row to Etherscan. Only the record id and its
 * transaction hash are exposed; both are already public on-chain.
 */
export async function GET(req: NextRequest) {
  try {
    const contractAddress = req.nextUrl.searchParams
      .get("contract_address")
      ?.trim();

    if (!contractAddress || !isAddress(contractAddress)) {
      return errorResponse(
        "A valid contract_address query parameter is required.",
        400,
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceRoleKey) {
      console.error(
        "Record verification lookup is missing required Supabase configuration.",
      );
      return errorResponse("Server configuration error.", 500);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    });

    const results = await Promise.all(
      RECORD_TYPES.map(async (recordType) => {
        const { data, error } = await admin
          .from(RECORD_TABLES[recordType])
          .select("blockchain_record_id, blockchain_tx_hash, contract_address")
          .eq("contract_address", contractAddress)
          .not("blockchain_record_id", "is", null)
          .not("blockchain_tx_hash", "is", null)
          .limit(2000);

        if (error) {
          console.error("Failed to read record transaction hashes.", {
            table: RECORD_TABLES[recordType],
            code: error.code,
          });
          return null;
        }

        return (data ?? []).map((row) => ({
          record_type: recordType,
          blockchain_record_id: row.blockchain_record_id,
          blockchain_tx_hash: row.blockchain_tx_hash,
          contract_address: row.contract_address,
        }));
      }),
    );

    if (results.some((result) => result === null)) {
      return errorResponse(
        "Failed to read record transaction hashes.",
        500,
      );
    }

    return NextResponse.json({ data: results.flat() });
  } catch (error) {
    console.error("Unexpected record verification lookup failure.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return errorResponse("Internal server error.", 500);
  }
}
