"use client";

import { useEffect, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  FileText,
  Gavel,
  Loader2,
  UploadCloud,
  X,
  XCircle,
} from "lucide-react";
import Modal from "@/components/ui/Modal";
import Select from "@/components/ui/Select";
import {
  canRecordProjectDecision,
  isProjectApproved,
  projectDisplayStatus,
} from "@/lib/projectApproval";
import {
  MEETING_MINUTES_KIND,
  RESOLUTION_KIND,
} from "@/lib/projectDecision";

export interface ApprovalProject {
  id: number;
  name: string;
  status: string;
  is_open_for_bidding: boolean;
  bid_deadline?: string | null;
  approval_date?: string | null;
  approval_remarks?: string | null;
  rejection_date?: string | null;
  rejection_reason?: string | null;
  approval_document_id?: string | null;
  status_updated_at?: string | null;
  approver?: { full_name?: string | null } | null;
}

interface DecisionDocumentInfo {
  id: string;
  file_name?: string | null;
  mime_type?: string | null;
  size_bytes?: number | null;
  sha256?: string | null;
}

interface ProjectDecision {
  id: string;
  project_id: number;
  outcome: "Approved" | "Rejected";
  meeting_date: string;
  resolution_number: string;
  resolution_date: string;
  preparer_name: string;
  preparer_role: string;
  chairperson_id: string;
  chairperson_approved_at: string;
  decision_remarks: string;
  recorded_by: string;
  recorded_at: string;
  minutes_document_id: string;
  resolution_document_id: string;
  minutes_document?: DecisionDocumentInfo | null;
  resolution_document?: DecisionDocumentInfo | null;
  chairperson?: { full_name?: string | null } | null;
  recorder?: { full_name?: string | null } | null;
}

interface ProjectApprovalModalProps {
  project: ApprovalProject;
  roleType: string | null | undefined;
  approvalStatus: string | null | undefined;
  onClose: () => void;
  onUpdated: () => void;
}

const inputClass =
  "w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm font-semibold text-primary-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20";

const today = () => new Date().toISOString().slice(0, 10);

const formatDate = (value: string | null | undefined) => {
  if (!value) return "—";

  // Date-only values (meeting/resolution dates) are calendar dates, so parse
  // them in local time instead of shifting them through UTC.
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00`)
    : new Date(value);

  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

const formatDateTime = (value: string | null | undefined) =>
  value
    ? new Date(value).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "—";

const readError = async (response: Response) => {
  try {
    const body = (await response.json()) as { error?: string };
    return body.error ?? "The request failed. Please try again.";
  } catch {
    return "The request failed. Please try again.";
  }
};

const documentLink = (
  document: DecisionDocumentInfo | null | undefined,
  fallbackId: string | null | undefined,
  label: string,
) => {
  const id = document?.id ?? fallbackId;
  if (!id) {
    return (
      <span className="text-secondary-foreground">No document filed</span>
    );
  }

  return (
    <a
      href={`/api/documents/${id}`}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 font-bold text-primary hover:underline"
    >
      <FileText size={13} /> {document?.file_name || label}
    </a>
  );
};

export default function ProjectApprovalModal({
  project,
  roleType,
  approvalStatus,
  onClose,
  onUpdated,
}: ProjectApprovalModalProps) {
  const isChairperson = canRecordProjectDecision(roleType, approvalStatus);
  const [outcome, setOutcome] = useState<"Approved" | "Rejected">("Approved");
  const [meetingDate, setMeetingDate] = useState(today());
  const [resolutionNumber, setResolutionNumber] = useState("");
  const [resolutionDate, setResolutionDate] = useState(today());
  const [preparerName, setPreparerName] = useState("");
  const [preparerRole, setPreparerRole] = useState("");
  const [chairpersonApprovalDate, setChairpersonApprovalDate] =
    useState(today());
  const [remarks, setRemarks] = useState("");
  const [minutesFile, setMinutesFile] = useState<File | null>(null);
  const [resolutionFile, setResolutionFile] = useState<File | null>(null);
  const [deadline, setDeadline] = useState("");
  const [decision, setDecision] = useState<ProjectDecision | null>(null);
  const [decisionLoading, setDecisionLoading] = useState(isChairperson);
  const [busy, setBusy] = useState<"save" | "publish" | "close" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isProposed = project.status === "Proposed";
  const isApproved = isProjectApproved(project);

  useEffect(() => {
    if (!isChairperson) return;

    let active = true;

    void fetch(`/api/projects/${project.id}/approval`, { method: "GET" })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(await readError(response));
        }
        return (await response.json()) as { data?: ProjectDecision | null };
      })
      .then((body) => {
        if (active) setDecision(body.data ?? null);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not load the decision record.",
          );
        }
      })
      .finally(() => {
        if (active) setDecisionLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isChairperson, project.id]);

  const post = async (payload: Record<string, unknown>) => {
    const response = await fetch(`/api/projects/${project.id}/approval`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      throw new Error(await readError(response));
    }

    return response.json();
  };

  const uploadDecisionDocument = async (file: File, documentKind: string) => {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("document_kind", documentKind);
    formData.append("project_id", String(project.id));

    const response = await fetch("/api/documents", {
      method: "POST",
      body: formData,
    });

    if (!response.ok) {
      throw new Error(await readError(response));
    }

    const body = (await response.json()) as { data?: { id?: string } };
    if (!body.data?.id) {
      throw new Error("The document could not be saved.");
    }

    return body.data.id;
  };

  const removeUnfiledDocument = async (documentId: string) => {
    try {
      await fetch(`/api/documents/${documentId}`, { method: "DELETE" });
    } catch {
      // The approval API also cleans up both files when the save fails.
    }
  };

  const handleSaveDecision = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!minutesFile || !resolutionFile) {
      setError(
        "Upload both the meeting minutes and the resolution before saving the decision.",
      );
      return;
    }

    setBusy("save");

    try {
      const minutesDocumentId = await uploadDecisionDocument(
        minutesFile,
        MEETING_MINUTES_KIND,
      );

      let resolutionDocumentId: string;
      try {
        resolutionDocumentId = await uploadDecisionDocument(
          resolutionFile,
          RESOLUTION_KIND,
        );
      } catch (uploadError) {
        await removeUnfiledDocument(minutesDocumentId);
        throw uploadError;
      }

      await post({
        action: outcome === "Approved" ? "approve" : "reject",
        outcome,
        meeting_date: meetingDate,
        resolution_number: resolutionNumber,
        resolution_date: resolutionDate,
        preparer_name: preparerName,
        preparer_role: preparerRole,
        chairperson_approval_date: chairpersonApprovalDate,
        approval_remarks: outcome === "Approved" ? remarks : undefined,
        rejection_reason: outcome === "Rejected" ? remarks : undefined,
        minutes_document_id: minutesDocumentId,
        resolution_document_id: resolutionDocumentId,
      });

      onUpdated();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save the decision.",
      );
    } finally {
      setBusy(null);
    }
  };

  const handlePublish = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy("publish");

    try {
      await post({ action: "publish_bidding", bid_deadline: deadline });
      onUpdated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open bidding.");
    } finally {
      setBusy(null);
    }
  };

  const handleCloseBidding = async () => {
    setError(null);
    setBusy("close");

    try {
      await post({ action: "close_bidding" });
      onUpdated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not close bidding.");
    } finally {
      setBusy(null);
    }
  };

  const recordedOutcome = decision?.outcome ?? project.status;
  const showDecision = decision !== null;

  return (
    <Modal
      onClose={onClose}
      labelledBy="project-approval-title"
      size="2xl"
    >
      {(close) => (
        <>
        <header className="flex items-start justify-between gap-4 border-b border-border bg-secondary/30 px-6 py-5">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-secondary-foreground">
              SK Council Decision Record
            </p>
            <h2
              id="project-approval-title"
              className="mt-1 truncate text-xl font-black text-primary-foreground"
            >
              {project.name}
            </h2>
            <p className="mt-1 text-xs text-secondary-foreground">
              Current status:{" "}
              <span className="font-bold text-primary-foreground">
                {projectDisplayStatus(project)}
              </span>
              {" · "}Last changed {formatDate(project.status_updated_at)}
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close approval dialog"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-white text-secondary-foreground transition hover:bg-secondary"
          >
            <X size={18} />
          </button>
        </header>

        <div className="space-y-6 px-6 py-6">
          <p className="rounded-2xl border border-primary/15 bg-primary/[0.04] p-4 text-xs leading-relaxed text-secondary-foreground">
            This record captures the SK Council&apos;s decision. The SK
            Chairperson records that outcome and approves the minutes and
            resolution prepared by the Secretary. SK-Ledge records what an
            authorized user enters. It does not verify the vote, meeting,
            quorum, or legal validity of the decision.
          </p>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs font-semibold text-danger"
            >
              {error}
            </div>
          )}

          {decisionLoading && (
            <p className="flex items-center gap-2 text-xs font-semibold text-secondary-foreground">
              <Loader2 size={14} className="animate-spin" /> Loading decision
              record…
            </p>
          )}

          {/* SAVED DECISION RECORD */}
          {showDecision && (
            <section
              className={`space-y-3 rounded-2xl border p-4 ${
                recordedOutcome === "Approved"
                  ? "border-success/30 bg-success/[0.06]"
                  : "border-danger/30 bg-danger/[0.06]"
              }`}
            >
              <div className="space-y-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                  Recorded SK Council decision
                </p>
                <div
                  className={`flex items-center gap-2 text-sm font-bold ${
                    recordedOutcome === "Approved" ? "text-success" : "text-danger"
                  }`}
                >
                  {recordedOutcome === "Approved" ? (
                    <CheckCircle2 size={16} />
                  ) : (
                    <XCircle size={16} />
                  )}
                  {recordedOutcome}
                </div>
              </div>
              <dl className="grid gap-3 text-xs sm:grid-cols-2">
                <div>
                  <dt className="font-bold uppercase tracking-wider text-secondary-foreground">
                    Meeting date
                  </dt>
                  <dd className="mt-0.5 font-semibold text-primary-foreground">
                    {formatDate(decision.meeting_date)}
                  </dd>
                </div>
                <div>
                  <dt className="font-bold uppercase tracking-wider text-secondary-foreground">
                    Resolution number
                  </dt>
                  <dd className="mt-0.5 font-semibold text-primary-foreground">
                    {decision.resolution_number}
                  </dd>
                </div>
                <div>
                  <dt className="font-bold uppercase tracking-wider text-secondary-foreground">
                    Resolution date
                  </dt>
                  <dd className="mt-0.5 font-semibold text-primary-foreground">
                    {formatDate(decision.resolution_date)}
                  </dd>
                </div>
                <div>
                  <dt className="font-bold uppercase tracking-wider text-secondary-foreground">
                    Chairperson document approval
                  </dt>
                  <dd className="mt-0.5 font-semibold text-primary-foreground">
                    {decision.chairperson?.full_name || "SK Chairperson"} ·{" "}
                    {formatDate(decision.chairperson_approved_at)}
                  </dd>
                </div>
                <div>
                  <dt className="font-bold uppercase tracking-wider text-secondary-foreground">
                    Prepared by
                  </dt>
                  <dd className="mt-0.5 font-semibold text-primary-foreground">
                    {decision.preparer_name} · {decision.preparer_role}
                  </dd>
                </div>
                <div>
                  <dt className="font-bold uppercase tracking-wider text-secondary-foreground">
                    Recorded by
                  </dt>
                  <dd className="mt-0.5 font-semibold text-primary-foreground">
                    {decision.recorder?.full_name || "SK Chairperson"} ·{" "}
                    {formatDateTime(decision.recorded_at)}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="font-bold uppercase tracking-wider text-secondary-foreground">
                    Council decision remarks
                  </dt>
                  <dd className="mt-0.5 whitespace-pre-wrap font-medium text-primary-foreground">
                    {decision.decision_remarks || "—"}
                  </dd>
                </div>
                <div>
                  <dt className="font-bold uppercase tracking-wider text-secondary-foreground">
                    Meeting minutes
                  </dt>
                  <dd className="mt-0.5">
                    {documentLink(
                      decision.minutes_document,
                      decision.minutes_document_id,
                      "View meeting minutes",
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="font-bold uppercase tracking-wider text-secondary-foreground">
                    Resolution
                  </dt>
                  <dd className="mt-0.5">
                    {documentLink(
                      decision.resolution_document,
                      decision.resolution_document_id,
                      "View resolution",
                    )}
                  </dd>
                </div>
              </dl>
            </section>
          )}

          {/* LEGACY APPROVED RECORD */}
          {!showDecision && isApproved && (
            <section className="space-y-3 rounded-2xl border border-success/30 bg-success/[0.06] p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-success">
                <CheckCircle2 size={16} /> Recorded project outcome: Approved
              </div>
              <dl className="grid gap-3 text-xs sm:grid-cols-2">
                <div>
                  <dt className="font-bold uppercase tracking-wider text-secondary-foreground">
                    Recorded decision date
                  </dt>
                  <dd className="mt-0.5 font-semibold text-primary-foreground">
                    {formatDate(project.approval_date)}
                  </dd>
                </div>
                <div>
                  <dt className="font-bold uppercase tracking-wider text-secondary-foreground">
                    Recorded by
                  </dt>
                  <dd className="mt-0.5 font-semibold text-primary-foreground">
                    {project.approver?.full_name || "SK Chairperson"}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="font-bold uppercase tracking-wider text-secondary-foreground">
                    Decision remarks
                  </dt>
                  <dd className="mt-0.5 whitespace-pre-wrap font-medium text-primary-foreground">
                    {project.approval_remarks || "—"}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="font-bold uppercase tracking-wider text-secondary-foreground">
                    Resolution document
                  </dt>
                  <dd className="mt-0.5">
                    {documentLink(
                      null,
                      project.approval_document_id,
                      "View document",
                    )}
                  </dd>
                </div>
              </dl>
            </section>
          )}

          {/* LEGACY REJECTED RECORD */}
          {!showDecision && project.status === "Rejected" && (
            <section className="space-y-2 rounded-2xl border border-danger/30 bg-danger/[0.06] p-4 text-xs">
              <div className="flex items-center gap-2 text-sm font-bold text-danger">
                <XCircle size={16} /> Recorded project outcome: Rejected
              </div>
              <p>
                <span className="font-bold text-secondary-foreground">
                  Recorded on:
                </span>{" "}
                <span className="font-semibold text-primary-foreground">
                  {formatDate(project.rejection_date)}
                </span>
              </p>
              <p className="whitespace-pre-wrap font-medium text-primary-foreground">
                {project.rejection_reason || "—"}
              </p>
            </section>
          )}

          {/* DECISION FORM: Chairperson only, Proposed only */}
          {isProposed && isChairperson && (
            <form
              onSubmit={handleSaveDecision}
              className="space-y-4 rounded-2xl border border-border p-4"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-primary-foreground">
                <Gavel size={16} className="text-primary" />
                Record SK Council Decision
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="block space-y-1">
                  <label
                    htmlFor="project-decision-outcome"
                    className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                  >
                    Recorded SK Council decision
                  </label>
                  <Select
                    id="project-decision-outcome"
                    required
                    value={outcome}
                    onChange={(value) =>
                      setOutcome(value === "Rejected" ? "Rejected" : "Approved")
                    }
                    wrapperClassName="mt-1"
                  >
                    <option value="Approved">Approved</option>
                    <option value="Rejected">Rejected</option>
                  </Select>
                </div>

                <label className="block space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Meeting date
                  </span>
                  <input
                    type="date"
                    required
                    value={meetingDate}
                    onChange={(event) => setMeetingDate(event.target.value)}
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Resolution number
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={resolutionNumber}
                    onChange={(event) => setResolutionNumber(event.target.value)}
                    placeholder="e.g. SK Resolution No. 2026-014"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Resolution date
                  </span>
                  <input
                    type="date"
                    required
                    value={resolutionDate}
                    onChange={(event) => setResolutionDate(event.target.value)}
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Preparer name
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={200}
                    value={preparerName}
                    onChange={(event) => setPreparerName(event.target.value)}
                    placeholder="Name of the person who prepared the documents"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Preparer role / title
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={200}
                    value={preparerRole}
                    onChange={(event) => setPreparerRole(event.target.value)}
                    placeholder="e.g. SK Secretary"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Chairperson document-approval date
                  </span>
                  <input
                    type="date"
                    required
                    value={chairpersonApprovalDate}
                    onChange={(event) =>
                      setChairpersonApprovalDate(event.target.value)
                    }
                    className={inputClass}
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                  Decision remarks / notes
                </span>
                <textarea
                  required
                  maxLength={1000}
                  rows={3}
                  value={remarks}
                  onChange={(event) => setRemarks(event.target.value)}
                  placeholder={
                    outcome === "Approved"
                      ? "Reference the resolution or record the Council decision."
                      : "State why the Council did not approve the proposal."
                  }
                  className={inputClass}
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Meeting minutes file
                  </span>
                  <span className="flex min-w-0 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-border bg-secondary/30 px-3 py-2.5 text-xs font-semibold text-secondary-foreground transition hover:border-primary focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
                    <UploadCloud size={15} className="shrink-0 text-primary" />
                    <span className="min-w-0 truncate" title={minutesFile?.name}>
                      {minutesFile ? minutesFile.name : "Choose a PDF or image"}
                    </span>
                    <input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      className="sr-only"
                      onChange={(event) =>
                        setMinutesFile(event.target.files?.[0] ?? null)
                      }
                    />
                  </span>
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Resolution file
                  </span>
                  <span className="flex min-w-0 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-border bg-secondary/30 px-3 py-2.5 text-xs font-semibold text-secondary-foreground transition hover:border-primary focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
                    <UploadCloud size={15} className="shrink-0 text-primary" />
                    <span className="min-w-0 truncate" title={resolutionFile?.name}>
                      {resolutionFile
                        ? resolutionFile.name
                        : "Choose a PDF or image"}
                    </span>
                    <input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      className="sr-only"
                      onChange={(event) =>
                        setResolutionFile(event.target.files?.[0] ?? null)
                      }
                    />
                  </span>
                </label>
              </div>

              <p className="text-[11px] leading-relaxed text-secondary-foreground">
                Both files are required. The Secretary prepares the minutes and
                resolution, and the Chairperson approves those documents. The
                meeting date, resolution date, and Chairperson document-approval
                date are recorded separately.
              </p>

              <button
                type="submit"
                disabled={busy !== null}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-primary/90 disabled:opacity-50"
              >
                {busy === "save" ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <CheckCircle2 size={14} />
                )}
                Save Decision Record
              </button>
            </form>
          )}

          {isProposed && !isChairperson && (
            <p className="rounded-2xl border border-dashed border-border bg-secondary/40 p-4 text-xs font-medium text-secondary-foreground">
              Only the SK Chairperson may record the SK Council decision for this
              project.
            </p>
          )}

          {/* BIDDING CONTROLS: approved projects only */}
          {isApproved && isChairperson && (
            <section className="space-y-3 rounded-2xl border border-border p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-primary-foreground">
                <Gavel size={16} className="text-primary" />
                Bidding controls
              </div>

              <p className="rounded-xl border border-border bg-secondary/30 p-3 text-[11px] leading-relaxed text-secondary-foreground">
                Bidding can proceed without waiting for a COA review. The
                Chairperson reports that COA checks project papers before funds
                are released. SK-Ledge records user-entered review notes and
                documents only; it does not conduct the review or release funds.
              </p>

              {project.is_open_for_bidding ? (
                <div className="space-y-3 text-xs">
                  <p className="font-semibold text-secondary-foreground">
                    Bidding is open until{" "}
                    <span className="text-primary-foreground">
                      {formatDate(project.bid_deadline)}
                    </span>
                    .
                  </p>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={handleCloseBidding}
                    className="inline-flex items-center gap-2 rounded-xl border border-border px-4 py-2 text-xs font-bold text-primary-foreground transition hover:bg-secondary disabled:opacity-50"
                  >
                    {busy === "close" && (
                      <Loader2 size={13} className="animate-spin" />
                    )}
                    Close Bidding
                  </button>
                </div>
              ) : (
                <form onSubmit={handlePublish} className="space-y-3">
                  <label className="block space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                      Bid deadline
                    </span>
                    <input
                      type="date"
                      required
                      value={deadline}
                      onChange={(event) => setDeadline(event.target.value)}
                      className={inputClass}
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={busy !== null}
                    className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-primary/90 disabled:opacity-50"
                  >
                    {busy === "publish" ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <Calendar size={13} />
                    )}
                    Open for Bidding
                  </button>
                </form>
              )}
            </section>
          )}
        </div>
        </>
      )}
    </Modal>
  );
}
