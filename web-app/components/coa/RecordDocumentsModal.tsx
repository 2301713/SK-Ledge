"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { ExternalLink, FileText, Loader2, ShieldCheck, X } from "lucide-react";

interface RecordDocumentsModalProps {
  recordType: string;
  blockchainRecordId: number;
  reference: string;
  barangay: string;
  onClose: () => void;
}

interface RecordDocument {
  id: string;
  file_name: string;
  size_bytes: number;
  sha256: string;
  document_kind: string | null;
  created_at: string;
}

const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const KIND_LABELS: Record<string, string> = {
  receipt: "Receipt",
  liquidation_report: "Liquidation report",
  supporting_document: "Supporting document",
  project_approval: "Project approval",
};

export default function RecordDocumentsModal({
  recordType,
  blockchainRecordId,
  reference,
  barangay,
  onClose,
}: RecordDocumentsModalProps) {
  const [documents, setDocuments] = useState<RecordDocument[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    let active = true;

    const loadDocuments = async () => {
      setIsLoading(true);
      setError(null);

      try {
        const { data, error: documentsError } = await supabase
          .from("documents")
          .select(
            "id, file_name, size_bytes, sha256, document_kind, created_at",
          )
          .eq("record_type", recordType)
          .eq("blockchain_record_id", blockchainRecordId)
          .order("created_at", { ascending: false });

        if (!active) return;

        if (documentsError) {
          throw new Error(documentsError.message);
        }

        setDocuments((data ?? []) as RecordDocument[]);
      } catch (err) {
        if (active) {
          console.error("Failed to load record documents:", err);
          setError(
            err instanceof Error ? err.message : "Could not load documents.",
          );
        }
      } finally {
        if (active) setIsLoading(false);
      }
    };

    void loadDocuments();

    return () => {
      active = false;
    };
  }, [recordType, blockchainRecordId]);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-primary-foreground/40 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Documents for ${reference}`}
      onClick={onClose}
    >
      <div
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-border bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border p-5">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
              Supporting Documents
            </p>
            <h2 className="mt-1 text-lg font-black tracking-tight text-primary-foreground">
              {reference}
            </h2>
            <p className="text-xs text-secondary-foreground">{barangay}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-secondary-foreground transition hover:bg-secondary"
            aria-label="Close documents"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-5">
          {isLoading ? (
            <div className="flex items-center justify-center gap-3 py-10 text-secondary-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />
              <p className="text-sm">Loading documents…</p>
            </div>
          ) : error ? (
            <p className="py-8 text-center text-sm font-semibold text-danger">
              {error}
            </p>
          ) : documents.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <ShieldCheck className="h-9 w-9 text-secondary-foreground/30" />
              <p className="text-sm font-bold text-secondary-foreground">
                No documents filed for this record.
              </p>
              <p className="text-xs text-secondary-foreground">
                The SK official has not attached a receipt or supporting
                document yet.
              </p>
            </div>
          ) : (
            documents.map((document) => (
              <a
                key={document.id}
                href={`/api/documents/${document.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 rounded-2xl border border-border bg-secondary/30 p-3 transition hover:border-primary/30 hover:bg-secondary/60"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-primary">
                  <FileText className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-primary-foreground">
                    {document.file_name}
                  </p>
                  <p className="mt-0.5 text-[11px] text-secondary-foreground">
                    {KIND_LABELS[document.document_kind ?? "receipt"] ??
                      "Document"}{" "}
                    · {formatSize(document.size_bytes)}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[10px] text-secondary-foreground/70">
                    SHA-256: {document.sha256.slice(0, 24)}…
                  </p>
                </div>
                <ExternalLink className="h-4 w-4 shrink-0 text-secondary-foreground" />
              </a>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
