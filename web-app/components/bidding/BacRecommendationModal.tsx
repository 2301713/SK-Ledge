"use client";

import { useEffect, useState, type FormEvent } from "react";
import { FileText, Loader2, ShieldCheck, Upload, X } from "lucide-react";
import Modal from "@/components/ui/Modal";
import {
  BAC_AUTHOR_NAME_MAX,
  BAC_AUTHOR_ROLE_MAX,
  BAC_RECOMMENDATION_DISCLAIMER,
  BAC_REMARKS_MAX,
} from "@/lib/bidBacRecommendation";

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
  const [fileInputKey, setFileInputKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBacAuthorName("");
    setBacAuthorRole("");
    setRecommendationRemarks("");
    setFile(null);
    setFileInputKey((key) => key + 1);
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

          <div className="flex items-start justify-between gap-4 px-5 pt-5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <FileText className="h-5 w-5" />
            </div>
            <button
              type="button"
              onClick={modalClose}
              disabled={isSubmitting}
              aria-label="Close BAC recommendation form"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-white text-secondary-foreground transition hover:bg-secondary disabled:opacity-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit}>
            <div className="px-5 py-4">
              <h3
                id="bac-recommendation-title"
                className="text-xl font-black tracking-tight text-primary-foreground"
              >
                Record BAC recommendation
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-secondary-foreground">
                Record the recommendation the BAC already made outside
                SK-Ledge for this bid. You are entering the BAC&apos;s
                recommendation as the SK Chairperson; you are not making the
                recommendation.
              </p>

              <div className="mt-4 flex items-start gap-2 rounded-2xl border border-information/25 bg-information/5 p-3 text-xs leading-relaxed text-secondary-foreground">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-information" />
                <p>{BAC_RECOMMENDATION_DISCLAIMER}</p>
              </div>

              <div className="mt-4 rounded-2xl border border-border bg-secondary/30 p-4">
                <p className="break-words font-bold text-primary-foreground">
                  {vendorName}
                </p>
                <p className="mt-1 text-xs text-secondary-foreground">
                  {amountLabel}
                </p>
              </div>

              <div className="mt-4 space-y-4">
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
                    className="block text-xs font-bold uppercase tracking-wider text-secondary-foreground"
                  >
                    Recommendation summary (optional)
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

                <div>
                  <label
                    htmlFor="bac-recommendation-file"
                    className="block text-xs font-bold uppercase tracking-wider text-secondary-foreground"
                  >
                    Signed BAC recommendation file
                  </label>
                  <input
                    key={fileInputKey}
                    id="bac-recommendation-file"
                    type="file"
                    required
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    onChange={(event) =>
                      setFile(event.target.files?.[0] ?? null)
                    }
                    disabled={isSubmitting}
                    className="mt-1.5 block w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-primary-foreground file:mr-3 file:rounded-lg file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-primary-foreground disabled:opacity-60"
                  />
                  <p className="mt-1.5 flex items-center gap-1.5 text-xs text-secondary-foreground">
                    <Upload className="h-3.5 w-3.5" />
                    PDF, JPEG, PNG, or WebP. Maximum 10 MB.
                  </p>
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2.5 text-xs font-medium text-danger"
                >
                  {error}
                </div>
              )}
            </div>

            <div className="space-y-2 border-t border-border px-5 py-4">
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white transition hover:bg-primary/90 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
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
              <button
                type="button"
                onClick={modalClose}
                disabled={isSubmitting}
                className="w-full rounded-xl border border-border bg-white px-4 py-3 text-sm font-semibold text-primary-foreground transition hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </form>
        </>
      )}
    </Modal>
  );
}
