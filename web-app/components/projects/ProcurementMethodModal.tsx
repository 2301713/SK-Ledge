"use client";

import { useEffect, useState } from "react";
import { FileText, Loader2, Plus, X } from "lucide-react";
import Select from "@/components/ui/Select";

interface ProcurementProject {
  id: number;
  name: string;
  status: string;
}

interface MethodDocument {
  id: string;
  file_name?: string | null;
  mime_type?: string | null;
  size_bytes?: number | null;
  created_at?: string | null;
}

interface MethodRecord {
  id: string;
  project_id: number;
  bid_id?: string | null;
  award_id?: string | null;
  method_description: string;
  recorded_by?: string | null;
  recorded_at?: string | null;
  documents?: MethodDocument[];
}

interface BidOption {
  id: string;
  vendor_name?: string | null;
  amount_php?: number | string | null;
  status?: string | null;
}

interface AwardOption {
  id: string;
  blockchain_tx_hash?: string | null;
  amount?: number | string | null;
  purpose?: string | null;
}

interface ProcurementMethodModalProps {
  project: ProcurementProject;
  roleType: string | null | undefined;
  approvalStatus: string | null | undefined;
  onClose: () => void;
}

const inputClass =
  "w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm font-semibold text-primary-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20";

const readError = async (response: Response) => {
  try {
    const body = (await response.json()) as { error?: string };
    return body.error ?? "The request failed. Please try again.";
  } catch {
    return "The request failed. Please try again.";
  }
};

const formatDate = (value: string | null | undefined) =>
  value
    ? new Date(value).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "—";

const formatFileSize = (bytes: number | null | undefined) => {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

export default function ProcurementMethodModal({
  project,
  roleType,
  approvalStatus,
  onClose,
}: ProcurementMethodModalProps) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [records, setRecords] = useState<MethodRecord[]>([]);
  const [bids, setBids] = useState<BidOption[]>([]);
  const [awards, setAwards] = useState<AwardOption[]>([]);

  const [showForm, setShowForm] = useState(false);
  const [description, setDescription] = useState("");
  const [bidId, setBidId] = useState("");
  const [awardId, setAwardId] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [descriptionError, setDescriptionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canRecord =
    roleType === "SK_Chairperson" &&
    (approvalStatus ?? "").toLowerCase() === "approved";

  useEffect(() => {
    let active = true;

    void (async () => {
      try {
        const response = await fetch(
          `/api/procurement-methods?project_id=${project.id}`,
          { method: "GET" },
        );
        if (!response.ok) {
          throw new Error(await readError(response));
        }
        const body = (await response.json()) as {
          data?: MethodRecord[] | MethodRecord | null;
          options?: { bids?: BidOption[]; awards?: AwardOption[] };
        };
        if (!active) return;
        const loadedRecords = Array.isArray(body.data)
          ? body.data
          : body.data
            ? [body.data]
            : [];
        setRecords(loadedRecords);
        setBids(body.options?.bids ?? []);
        setAwards(body.options?.awards ?? []);
        if (
          roleType === "SK_Chairperson" &&
          (approvalStatus ?? "").toLowerCase() === "approved" &&
          loadedRecords.length === 0
        ) {
          setShowForm(true);
        }
      } catch (err) {
        if (!active) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : "Failed to load the procurement records.",
        );
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [project.id, roleType, approvalStatus]);

  const validateDescription = (value: string): string | null => {
    const trimmed = value.trim();
    if (!trimmed) {
      return "Enter the procurement method or description.";
    }
    if (trimmed.length > 1000) {
      return "The procurement method description must be 1000 characters or fewer.";
    }
    return null;
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const nextDescriptionError = validateDescription(description);
    if (nextDescriptionError) {
      setDescriptionError(nextDescriptionError);
      document.getElementById("procurement-method-description")?.focus();
      return;
    }
    setDescriptionError(null);

    const form = new FormData();
    form.append("project_id", String(project.id));
    form.append("method_description", description);
    if (bidId) form.append("bid_id", bidId);
    if (awardId) form.append("award_id", awardId);
    for (const file of files) {
      form.append("files", file);
    }

    setBusy(true);
    try {
      const response = await fetch("/api/procurement-methods", {
        method: "POST",
        body: form,
      });

      if (!response.ok) {
        throw new Error(await readError(response));
      }

      const body = (await response.json()) as { data?: MethodRecord };
      if (!body.data) {
        throw new Error("The saved procurement record was not returned.");
      }
      setRecords((current) => [...current, body.data as MethodRecord]);
      setDescription("");
      setBidId("");
      setAwardId("");
      setFiles([]);
      setFileInputKey((current) => current + 1);
      setShowForm(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not record the procurement activity.",
      );
    } finally {
      setBusy(false);
    }
  };

  const findBid = (record: MethodRecord) =>
    record.bid_id
      ? bids.find((bid) => bid.id === record.bid_id) ?? null
      : null;
  const findAward = (record: MethodRecord) =>
    record.award_id
      ? awards.find((award) => award.id === record.award_id) ?? null
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="procurement-method-title"
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-border bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-4 border-b border-border bg-secondary/30 px-6 py-5">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-secondary-foreground">
              Procurement Activities
            </p>
            <h2
              id="procurement-method-title"
              className="mt-1 break-words text-xl font-black text-primary-foreground"
            >
              {project.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close procurement records dialog"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-white text-secondary-foreground transition hover:bg-secondary"
          >
            <X size={18} />
          </button>
        </header>

        <div className="space-y-4 px-6 py-6">
          {loading ? (
            <p className="flex items-center gap-2 text-sm text-secondary-foreground">
              <Loader2 size={16} className="animate-spin" />
              Loading procurement records...
            </p>
          ) : loadError ? (
            <p
              role="alert"
              className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs font-semibold text-danger"
            >
              {loadError}
            </p>
          ) : (
            <>
              {records.length > 0 && (
                <div className="space-y-3">
                  {records.map((record, index) => {
                    const linkedBid = findBid(record);
                    const linkedAward = findAward(record);
                    return (
                      <article
                        key={record.id}
                        className="space-y-3 rounded-2xl border border-border bg-secondary/30 p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                            Procurement Record {index + 1}
                          </p>
                          <span className="text-[11px] text-secondary-foreground">
                            Recorded {formatDate(record.recorded_at)}
                          </span>
                        </div>
                        <p className="whitespace-pre-wrap break-words text-sm font-semibold text-primary-foreground">
                          {record.method_description}
                        </p>
                        <div className="space-y-1 text-xs text-secondary-foreground">
                          <p>
                            <span className="font-bold text-primary-foreground">
                              Linked bid:
                            </span>{" "}
                            {record.bid_id
                              ? linkedBid
                                ? `${linkedBid.vendor_name || "Vendor"} (${linkedBid.status || "bid"})`
                                : "Linked bid record"
                              : "None"}
                          </p>
                          <p>
                            <span className="font-bold text-primary-foreground">
                              Linked award:
                            </span>{" "}
                            {record.award_id
                              ? linkedAward
                                ? linkedAward.blockchain_tx_hash ||
                                  linkedAward.purpose ||
                                  "Award record"
                                : "Linked award record"
                              : "None"}
                          </p>
                        </div>

                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                            Supporting Documents
                          </p>
                          {(record.documents ?? []).length === 0 ? (
                            <p className="mt-1 text-xs text-secondary-foreground">
                              No supporting documents were attached.
                            </p>
                          ) : (
                            <ul className="mt-2 space-y-2">
                              {(record.documents ?? []).map((document) => (
                                <li
                                  key={document.id}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-white p-3 text-xs"
                                >
                                  <span className="flex min-w-0 items-center gap-2 font-semibold text-primary-foreground">
                                    <FileText size={14} className="shrink-0" />
                                    <span className="break-words">
                                      {document.file_name ||
                                        "Supporting document"}
                                    </span>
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
                      </article>
                    );
                  })}
                </div>
              )}

              {records.length === 0 && !showForm && (
                <p className="text-sm text-secondary-foreground">
                  No procurement activity has been recorded for this project.
                  {canRecord
                    ? " You can add one now."
                    : " Only an approved SK Chairperson can record it."}
                </p>
              )}

              {records.length > 0 && (
                <p className="text-[11px] text-secondary-foreground">
                  Each record stores what the user entered. A saved method, bid,
                  award, or file fingerprint does not prove legal compliance.
                </p>
              )}

              {canRecord && !showForm && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setShowForm(true);
                  }}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-primary/20 bg-primary/5 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-primary transition hover:bg-primary hover:text-white"
                >
                  <Plus size={14} />
                  {records.length > 0
                    ? "Add Another Procurement Record"
                    : "Record Procurement Activity"}
                </button>
              )}

              {showForm && canRecord && (
                <form onSubmit={handleSubmit} noValidate className="space-y-4">
                  <p className="rounded-2xl border border-primary/15 bg-primary/[0.04] p-3 text-xs leading-relaxed text-secondary-foreground">
                    Record a separate entry for each purchase or procurement
                    activity. This is optional and is not required for every
                    project. Use the official wording from your SK records.
                    Supporting documents are optional and stay with this
                    record.
                  </p>

                  <div className="space-y-1">
                    <label
                      htmlFor="procurement-method-description"
                      className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                    >
                      Procurement Method / Description
                    </label>
                    <textarea
                      id="procurement-method-description"
                      rows={3}
                      value={description}
                      onChange={(event) => {
                        setDescription(event.target.value);
                        if (descriptionError) setDescriptionError(null);
                      }}
                      aria-invalid={descriptionError ? "true" : undefined}
                      aria-describedby={
                        descriptionError
                          ? "procurement-method-description-error"
                          : undefined
                      }
                      className={`${inputClass} resize-none ${
                        descriptionError
                          ? "border-danger focus:border-danger focus:ring-danger/20"
                          : ""
                      }`}
                      placeholder="Enter the procurement method used, as written in the SK records"
                    />
                    <div className="flex items-start justify-between gap-2">
                      {descriptionError ? (
                        <p
                          id="procurement-method-description-error"
                          role="alert"
                          className="text-xs font-semibold text-danger"
                        >
                          {descriptionError}
                        </p>
                      ) : (
                        <span />
                      )}
                      <span
                        className={`shrink-0 text-[11px] ${
                          description.trim().length > 1000
                            ? "font-bold text-danger"
                            : "text-secondary-foreground"
                        }`}
                      >
                        {description.trim().length}/1000
                      </span>
                    </div>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                      Linked Bid (optional)
                    </span>
                    <Select value={bidId} onChange={setBidId}>
                      <option value="">No linked bid</option>
                      {bids.map((bid) => (
                        <option key={bid.id} value={bid.id}>
                          {bid.vendor_name || "Vendor"} —{" "}
                          {bid.amount_php != null
                            ? `₱${Number(bid.amount_php).toLocaleString(
                                "en-PH",
                                {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                },
                              )}`
                            : "No amount"}{" "}
                          ({bid.status || "pending"})
                        </option>
                      ))}
                    </Select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                      Linked Award (optional)
                    </span>
                    <Select value={awardId} onChange={setAwardId}>
                      <option value="">No linked award</option>
                      {awards.map((award) => (
                        <option key={award.id} value={award.id}>
                          {award.blockchain_tx_hash
                            ? `${award.blockchain_tx_hash.slice(0, 12)}...`
                            : award.purpose || "Award record"}
                        </option>
                      ))}
                    </Select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                      Supporting Documents (optional)
                    </span>
                    <input
                      key={fileInputKey}
                      type="file"
                      multiple
                      accept="image/*,.pdf"
                      onChange={(event) =>
                        setFiles(Array.from(event.target.files ?? []))
                      }
                      className="w-full rounded-xl border border-border bg-white px-3 py-2 text-xs"
                    />
                    <span className="mt-1 block text-[11px] text-secondary-foreground">
                      JPG, PNG, WebP, or PDF. Up to 10 MB each. Files stay
                      private, attach to this record only, and are available
                      through authorized access only.
                    </span>
                  </label>

                  {error && (
                    <p
                      role="alert"
                      className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs font-semibold text-danger"
                    >
                      {error}
                    </p>
                  )}

                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        if (records.length > 0) {
                          setShowForm(false);
                        } else {
                          onClose();
                        }
                      }}
                      className="rounded-xl border border-border px-4 py-2.5 text-xs font-bold text-primary-foreground transition hover:bg-secondary"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-primary/90 disabled:opacity-50"
                    >
                      {busy && <Loader2 size={14} className="animate-spin" />}
                      Save Procurement Record
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
