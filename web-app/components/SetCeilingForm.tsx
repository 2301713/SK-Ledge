"use client";

import { useState } from "react";
import {
  useAccount,
  useReadContract,
  useWriteContract,
  useWaitForTransactionReceipt,
} from "wagmi";
import { CONTRACT_ADDRESS, SK_LEDGE_ABI } from "@/lib/contractConfig";
import { describeWalletError } from "@/lib/walletErrors";
import { Settings, Loader2, CheckCircle2, AlertTriangle } from "lucide-react";
import Select from "@/components/ui/Select";
import AmountPreview from "@/components/AmountPreview";
import { parsePesoInput } from "@/lib/money";
import {
  BATANGAS_BARANGAY_IDENTITIES,
  canonicalizeBarangay,
} from "@/lib/batangasBarangays";

const inputClass =
  "w-full rounded-xl border border-border bg-white py-3 pl-10 pr-3 text-sm font-bold text-primary-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20";

interface SetCeilingFormProps {
  /** The signed-in SK Chairperson's assigned barangay. */
  barangay: string | null;
}

export default function SetCeilingForm({ barangay }: SetCeilingFormProps) {
  const [ceiling, setCeiling] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const canonicalBarangay = barangay ? canonicalizeBarangay(barangay) : null;
  const identity = canonicalBarangay
    ? BATANGAS_BARANGAY_IDENTITIES.find(
        (item) => item.canonical === canonicalBarangay,
      )
    : undefined;

  const { address } = useAccount();

  const { data: ownerAddress } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: SK_LEDGE_ABI,
    functionName: "owner",
  });

  const { data: isAuthorizedForBarangay, isLoading: isAuthorizationLoading } =
    useReadContract({
      address: CONTRACT_ADDRESS,
      abi: SK_LEDGE_ABI,
      functionName: "isOfficialAuthorizedForBarangay",
      args:
        canonicalBarangay && address
          ? [address, canonicalBarangay]
          : undefined,
      query: { enabled: Boolean(canonicalBarangay && address) },
    });

  const isOwner = Boolean(
    address &&
      ownerAddress &&
      address.toLowerCase() === ownerAddress.toLowerCase(),
  );
  // The contract also lets the owner set any ceiling; the per-barangay check
  // only covers delegated officials.
  const canSetCeiling = isOwner || isAuthorizedForBarangay === true;
  const authorizationKnown =
    Boolean(ownerAddress) && !isAuthorizationLoading && Boolean(address);
  const showAuthorizationError =
    Boolean(address) && authorizationKnown && !canSetCeiling;

  const {
    data: hash,
    writeContract,
    isPending,
    error,
    reset,
  } = useWriteContract();

  const { isLoading: isConfirming, isSuccess: isConfirmed } =
    useWaitForTransactionReceipt({
      hash,
    });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    reset();
    setFormError(null);
    if (!canonicalBarangay || !ceiling || showAuthorizationError) return;

    const parsedCeiling = parsePesoInput(ceiling);
    if (!parsedCeiling.ok) {
      setFormError(parsedCeiling.error);
      return;
    }

    writeContract({
      address: CONTRACT_ADDRESS,
      abi: SK_LEDGE_ABI,
      functionName: "setAllocationCeiling",
      args: [canonicalBarangay, BigInt(parsedCeiling.centavos)],
      gas: BigInt(500000),
    });
  };

  if (!canonicalBarangay) {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 p-3.5 text-xs font-medium text-danger">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          Your profile has no valid barangay assigned, so a ceiling cannot be
          set. Ask an admin to assign your barangay first.
        </span>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="space-y-2">
          <label className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
            Barangay Name
          </label>
          <div className="relative">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
              <Settings className="h-5 w-5 text-secondary-foreground" />
            </div>
            <Select
              leading
              value={canonicalBarangay}
              disabled
              onChange={() => {}}
              aria-describedby="ceiling-barangay-note"
            >
              <option value={canonicalBarangay}>
                {identity
                  ? `${identity.barangay}, ${identity.municipality}`
                  : canonicalBarangay}
              </option>
            </Select>
          </div>
          <p
            id="ceiling-barangay-note"
            className="text-[10px] font-medium text-secondary-foreground"
          >
            Locked to your assigned barangay.
          </p>
        </div>

        <div className="space-y-2">
          <label
            htmlFor="ceiling-amount"
            className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
          >
            Ceiling Amount (PHP)
          </label>
          <div className="relative">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
              <span className="text-sm font-bold text-secondary-foreground">
                ₱
              </span>
            </div>
            <input
              id="ceiling-amount"
              type="text"
              inputMode="decimal"
              value={ceiling}
              onChange={(e) => {
                setCeiling(e.target.value);
                setFormError(null);
              }}
              placeholder="e.g. 100000"
              required
              aria-invalid={Boolean(formError)}
              className={inputClass}
            />
          </div>
          <AmountPreview value={ceiling} />
          {formError && (
            <p role="alert" className="text-xs font-medium text-danger">
              {formError}
            </p>
          )}
        </div>
      </div>

      {!address && (
        <div className="flex items-start gap-2 rounded-xl border border-pending/30 bg-pending/10 p-3.5 text-xs font-medium text-pending">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Connect your wallet to set this barangay&apos;s ceiling.</span>
        </div>
      )}

      {showAuthorizationError && (
        <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 p-3.5 text-xs font-medium text-danger">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            This wallet is not authorized to set the ceiling for{" "}
            {canonicalBarangay}. Only the contract owner or an authorized
            official of this barangay can do that. Ask the contract owner to
            authorize your wallet for {canonicalBarangay} first.
          </span>
        </div>
      )}

      <button
        type="submit"
        disabled={isPending || isConfirming || !address || showAuthorizationError}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-bold tracking-wide text-white shadow-[0_6px_16px_-6px_rgba(1,56,168,0.5)] transition-all hover:bg-primary/90 hover:shadow-lg hover:shadow-primary/20 active:scale-95 disabled:cursor-not-allowed disabled:bg-secondary-foreground/30 md:w-auto"
      >
        {isPending || isConfirming ? (
          <>
            <Loader2 size={16} className="animate-spin" />
            {isConfirming ? "Confirming on Blockchain..." : "Broadcasting..."}
          </>
        ) : (
          "Update Ceiling"
        )}
      </button>

      {isConfirmed && (
        <div className="flex items-center gap-2 rounded-xl border border-success/30 bg-success/10 p-3.5 text-xs font-medium text-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          Allocation ceiling successfully confirmed on blockchain!
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 p-3.5 text-xs font-medium text-danger">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="break-words">
            {describeWalletError(
              error,
              "The ceiling update failed. Please try again.",
            )}
          </span>
        </div>
      )}
    </form>
  );
}
