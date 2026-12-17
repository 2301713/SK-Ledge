"use client";

import { useCallback, useEffect, useState } from "react";
import { FileText, Loader2, Paperclip, X } from "lucide-react";

export type BudgetEvidenceParentType = "abyip" | "allocation";

interface AllocationIdentity {
  contract_address: string;
  blockchain_tx_hash: string;
  blockchain_record_id: number;
}

interface EvidenceDocument {
  id: string;
  document_kind?: string | null;
  evidence_label?: string | null;
  file_name?: string | null;
  mime_type?: string | null;
  size_bytes?: number | null;
  sha256?: string | null;
  created_at?: string | null;
}

interface BudgetEvidenceModalProps {
  parentType: BudgetEvidenceParentType;
  parentId: string;
  parentLabel: string;
  parentMeta?: string;
  allocationIdentity?: AllocationIdentity;
  roleType: string | null | undefined;
  approvalStatus: string | null | undefined;
  onClose: () => void;
}

const readError = async (response: Response) => {
  try {
    const body = (await response.json()) as { error?: string };
    return body.error ?? "The request failed. Please try again.";
  } catch {
    return "The request failed. Please try again.";
  }
};

const formatFileSize = (bytes: number | null | undefined) => {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

export default function BudgetEvidenceModal({
  parentType,
  parentId,
  parentLabel,
  parentMeta,
  allocationIdentity,
  roleType,
  approvalStatus,
  onClose,
}: BudgetEvidenceModalProps) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [documents, setDocuments] = useState<EvidenceDocument[]>([]);
  const [label, setLabel] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const canAttach =
    (approvalStatus ?? "").toLowerCase() === "approved" &&
    ((parentType === "abyip" && roleType === "SK_Chairperson") ||
      (parentType === "allocation" && roleType === "SK_Treasurer"));

  const loadDocuments = useCallback(
    async (active: () => boolean) => {
      try {
        const params = new URLSearchParams({
          parent_type: parentType,
          parent_id: parentId,
        });
        const response = await fetch(`/api/budget-evidence?${params}`, {
          method: "GET",
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error(await readError(response));
        }
        const body = (await response.json()) as {
          data?: { documents?: EvidenceDocument[] };
        };
        if (!active()) return;
        setDocuments(body.data?.documents ?? []);
        setLoadError(null);
      } catch (err) {
        if (!active()) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : "Failed to load the supporting documents.",
        );
      } finally {
        if (active()) setLoading(false);
      }
    },
    [parentId, parentType],
  );

  useEffect(() => {
    let active = true;
    void loadDocuments(() => active);
    return () => {
      active = false;
    };
  }, [loadDocuments]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (files.length === 0) {
      setError("Attach at least one supporting document.");
      return;
    }

    const form = new FormData();
    form.append("parent_type", parentType);
    form.append("parent_id", parentId);
    if (label.trim()) form.append("label", label.trim());
    if (parentType === "allocation" && allocationIdentity) {
      form.append("contract_address", allocationIdentity.contract_address);
      form.append("blockchain_tx_hash", allocationIdentity.blockchain_tx_hash);
      form.append(
        "blockchain_record_id",
        String(allocationIdentity.blockchain_record_id),
      );
    }
    for (const file of files) form.append("files", file);

    setBusy(true);
    try {
      const response = await fetch("/api/budget-evidence", {
        method: "POST",
        body: form,
      });

      if (!response.ok) {
        throw new Error(await readError(response));
      }

      setFiles([]);
      setLabel("");
      setSuccess("Supporting document saved.");
      await loadDocuments(() => true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not save the supporting document.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="budget-evidence-title"
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-border bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-4 border-b border-border bg-secondary/30 px-6 py-5">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-secondary-foreground">
              {parentType === "abyip"
                ? "ABYIP Budget Evidence"
                : "Allocation Evidence"}
            </p>
            <h2
              id="budget-evidence-title"
              className="mt-1 break-words text-xl font-black text-primary-foreground"
            >
              {parentLabel}
            </h2>
            {parentMeta && (
              <p className="mt-1 break-words text-xs text-secondary-foreground">
                {parentMeta}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close evidence dialog"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-white text-secondary-foreground transition hover:bg-secondary"
          >
            <X size={18} />
          </button>
        </header>

        <div className="space-y-4 px-6 py-6">
          <p className="rounded-2xl border border-primary/15 bg-primary/[0.04] p-3 text-xs leading-relaxed text-secondary-foreground">
            {parentType === "abyip"
              ? "Attaching a document adds private supporting evidence to this saved ABYIP budget entry. It does not change the budget amount."
              : "Attaching a document adds private supporting evidence to this saved Allocation record. It does not create another allocation and does not change the allocated amount."}{" "}
            A document or fingerprint records what was uploaded. It does not
            prove approval, receipt of funds, or authenticity.
          </p>

          {loading ? (
            <p className="flex items-center gap-2 text-sm text-secondary-foreground">
              <Loader2 size={16} className="animate-spin" />
              Loading supporting documents...
            </p>
          ) : loadError ? (
            <p
              role="alert"
              className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs font-semibold text-danger"
            >
              {loadError}
            </p>
          ) : (
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                Attached Documents
              </p>
              {documents.length === 0 ? (
                <p className="mt-1 text-xs text-secondary-foreground">
                  No supporting documents are attached to this record.
                </p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {documents.map((document) => (
                    <li
                      key={document.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-xs"
                    >
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="flex min-w-0 items-center gap-2 font-semibold text-primary-foreground">
                          <FileText size={14} className="shrink-0" />
                          <span className="break-words">
                            {document.evidence_label ||
                              document.file_name ||
                              "Supporting document"}
                          </span>
                        </span>
                        {document.evidence_label && document.file_name && (
                          <span className="break-words pl-6 text-secondary-foreground">
                            {document.file_name}
                          </span>
                        )}
                      </span>
                      <span className="flex items-center gap-3 text-secondary-foreground">
                        {formatFileSize(document.size_bytes)}
                        <a
                          href={`/api/documents/${document.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="font-bold text-primary hover:underline"
                        >
                          Open
                        </a>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {canAttach && parentType === "allocation" && !allocationIdentity && (
            <p className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs font-semibold text-danger">
              This allocation has no verified ledger transaction identity, so
              evidence cannot be attached.
            </p>
          )}

          {canAttach && (parentType === "abyip" || allocationIdentity) && (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div className="space-y-1">
                <label
                  htmlFor="budget-evidence-label"
                  className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                >
                  Document Label (optional)
                </label>
                <input
                  id="budget-evidence-label"
                  type="text"
                  maxLength={200}
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                  placeholder="e.g. Approved ABYIP page or source document"
                  className="w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm font-semibold text-primary-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="budget-evidence-files"
                  className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                >
                  Supporting Documents
                </label>
                <input
                  id="budget-evidence-files"
                  type="file"
                  multiple
                  accept="image/*,.pdf"
                  onChange={(event) =>
                    setFiles(Array.from(event.target.files ?? []))
                  }
                  className="w-full rounded-xl border border-border bg-white px-3 py-2 text-xs"
                />
                <span className="mt-1 block text-[11px] text-secondary-foreground">
                  JPG, PNG, WebP, or PDF. Up to 10 MB each and 5 files per
                  upload. Files stay private and are available through
                  authorized access only.
                </span>
              </div>

              {(error || success) && (
                <p
                  role={error ? "alert" : "status"}
                  className={
                    error
                      ? "rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs font-semibold text-danger"
                      : "rounded-xl border border-success/30 bg-success/10 p-3 text-xs font-semibold text-success"
                  }
                >
                  {error ?? success}
                </p>
              )}

              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-border px-4 py-2.5 text-xs font-bold text-primary-foreground transition hover:bg-secondary"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-primary/90 disabled:opacity-50"
                >
                  {busy ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Paperclip size={14} />
                  )}
                  Save Supporting Document
                </button>
              </div>
            </form>
          )}

          {!canAttach && (
            <p className="text-xs text-secondary-foreground">
              {parentType === "abyip"
                ? "Only an approved SK Chairperson can attach ABYIP budget evidence for this barangay."
                : "Only an approved SK Treasurer can attach evidence for this barangay's allocations."}
            </p>
          )}

          <div className="flex justify-end">
            {!canAttach && (
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-border px-4 py-2.5 text-xs font-bold text-primary-foreground transition hover:bg-secondary"
              >
                Close
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
