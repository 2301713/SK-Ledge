"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  FileText,
  Loader2,
  ShieldCheck,
  X,
} from "lucide-react";
import FileUploadField from "@/components/ui/FileUploadField";
import Modal from "@/components/ui/Modal";
import {
  BAC_AUTHOR_NAME_MAX,
  BAC_AUTHOR_ROLE_MAX,
  BAC_RECOMMENDATION_DISCLAIMER,
  BAC_REMARKS_MAX,
} from "@/lib/bidBacRecommendation";
import { validateReceiptFile } from "@/lib/receipts";

export interface BacRecommendationFormInput {
  bacAuthorName: string;
  bacAuthorRole: string;
  recommendationRemarks: string;
  file: File;
}

interface BacRecommendationModalProps {
  open: boolean;
  bidId: string;
  vendorName: string;
  amountLabel: string;
  onClose: () => void;
  onSubmit: (input: BacRecommendationFormInput) => Promise<void>;
}

export default function BacRecommendationModal({
  open,
  bidId,
  vendorName,
  amountLabel,
  onClose,
  onSubmit,
}: BacRecommendationModalProps) {
  const [bacAuthorName, setBacAuthorName] = useState("");
  const [bacAuthorRole, setBacAuthorRole] = useState("");
  const [recommendationRemarks, setRecommendationRemarks] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBacAuthorName("");
    setBacAuthorRole("");
    setRecommendationRemarks("");
    setFile(null);
    setError(null);
    setIsSubmitting(false);
  }, [bidId, open]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    setError(null);

    const trimmedName = bacAuthorName.trim();
    const trimmedRole = bacAuthorRole.trim();
    const trimmedRemarks = recommendationRemarks.trim();

    if (!trimmedName) {
      setError("Enter the BAC author name.");
      return;
    }
    if (!trimmedRole) {
      setError("Enter the BAC role or designation.");
      return;
    }
    if (!file) {
      setError("Attach the signed BAC recommendation file.");
      return;
    }

    setIsSubmitting(true);
    try {
      await onSubmit({
        bacAuthorName: trimmedName,
        bacAuthorRole: trimmedRole,
        recommendationRemarks: trimmedRemarks,
        file,
      });
    } catch (submitError) {
      setError(
        submitError instanceof Error && submitError.message
          ? submitError.message
          : "Failed to record the BAC recommendation.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="bac-recommendation-title"
      size="lg"
      zIndexClassName="z-[100]"
      dismissible={!isSubmitting}
      closeOnBackdrop={!isSubmitting}
    >
      {(modalClose) => (
        <>
          <div className="h-1 w-full bg-primary" />

          <div className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-6">
            <div className="flex min-w-0 items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <FileText className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h3
                  id="bac-recommendation-title"
                  className="text-lg font-black tracking-tight text-primary-foreground sm:text-xl"
                >
                  Record BAC recommendation
                </h3>
                <p className="mt-1 text-xs text-secondary-foreground">
                  Enter the BAC attribution and attach the signed file.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={modalClose}
              disabled={isSubmitting}
              aria-label="Close BAC recommendation form"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-white text-secondary-foreground transition hover:bg-secondary disabled:opacity-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit}>
            <div className="space-y-4 px-5 py-4 sm:px-6">
              <div className="rounded-2xl border border-border bg-secondary/30 p-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                  Selected bid
                </p>
                <p className="mt-1 break-words font-bold text-primary-foreground">
                  {vendorName}
                </p>
                <p className="mt-0.5 text-xs text-secondary-foreground">
                  {amountLabel}
                </p>
              </div>

              <p className="text-sm leading-relaxed text-secondary-foreground">
                Record the recommendation the BAC already made outside
                SK-Ledge for this bid. You are entering the BAC&apos;s
                recommendation as the SK Chairperson; you are not making the
                recommendation.
              </p>

              <div className="flex items-start gap-2 rounded-2xl border border-information/25 bg-information/5 p-3 text-xs leading-relaxed text-secondary-foreground">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-information" />
                <p>{BAC_RECOMMENDATION_DISCLAIMER}</p>
              </div>

              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="bac-author-name"
                    className="block text-xs font-bold uppercase tracking-wider text-secondary-foreground"
                  >
                    BAC author name
                  </label>
                  <input
                    id="bac-author-name"
                    type="text"
                    required
                    maxLength={BAC_AUTHOR_NAME_MAX}
                    value={bacAuthorName}
                    onChange={(event) => setBacAuthorName(event.target.value)}
                    disabled={isSubmitting}
                    placeholder="Name of the BAC author or signatory"
                    className="mt-1.5 w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm font-medium text-primary-foreground outline-none transition placeholder:text-secondary-foreground/70 focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
                  />
                </div>

                <div>
                  <label
                    htmlFor="bac-author-role"
                    className="block text-xs font-bold uppercase tracking-wider text-secondary-foreground"
                  >
                    BAC role or designation
                  </label>
                  <input
                    id="bac-author-role"
                    type="text"
                    required
                    maxLength={BAC_AUTHOR_ROLE_MAX}
                    value={bacAuthorRole}
                    onChange={(event) => setBacAuthorRole(event.target.value)}
                    disabled={isSubmitting}
                    placeholder="For example: BAC Chairperson"
                    className="mt-1.5 w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm font-medium text-primary-foreground outline-none transition placeholder:text-secondary-foreground/70 focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
                  />
                </div>

                <div>
                  <label
                    htmlFor="bac-recommendation-remarks"
                    className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-wider text-secondary-foreground"
                  >
                    <span>Recommendation summary (optional)</span>
                    <span className="font-medium normal-case tracking-normal">
                      {recommendationRemarks.length}/{BAC_REMARKS_MAX}
                    </span>
                  </label>
                  <textarea
                    id="bac-recommendation-remarks"
                    rows={3}
                    maxLength={BAC_REMARKS_MAX}
                    value={recommendationRemarks}
                    onChange={(event) =>
                      setRecommendationRemarks(event.target.value)
                    }
                    disabled={isSubmitting}
                    placeholder="Optional short summary entered from the BAC record"
                    className="mt-1.5 w-full resize-y rounded-xl border border-border bg-white px-3 py-2.5 text-sm font-medium text-primary-foreground outline-none transition placeholder:text-secondary-foreground/70 focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
                  />
                </div>

                <FileUploadField
                  id="bac-recommendation-file"
                  label="Signed BAC recommendation file"
                  files={file ? [file] : []}
                  onFilesChange={(files) => {
                    setError(null);
                    setFile(files[0] ?? null);
                  }}
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  required
                  disabled={isSubmitting}
                  validateFile={validateReceiptFile}
                  emptyText="No signed BAC recommendation selected"
                  hint="Upload the signed recommendation the BAC issued outside SK-Ledge. PDF, JPEG, PNG, or WebP. Maximum 10 MB."
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2.5 text-xs font-medium text-danger"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="break-words">{error}</span>
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-border px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
              <button
                type="button"
                onClick={modalClose}
                disabled={isSubmitting}
                className="w-full rounded-xl border border-border bg-white px-4 py-3 text-sm font-semibold text-primary-foreground transition hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50 sm:w-auto"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white transition hover:bg-primary/90 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Saving recommendation…
                  </>
                ) : (
                  <>
                    <FileText className="h-4 w-4" />
                    Save BAC recommendation
                  </>
                )}
              </button>
            </div>
          </form>
        </>
      )}
    </Modal>
  );
}
