"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BookOpen, Loader2, X } from "lucide-react";
import Select from "@/components/ui/Select";
import {
  planDisplayLabel,
  type AbyipPpa,
  type CbydpObjective,
} from "@/lib/projectPlan";

interface LinkableProject {
  id: number;
  name: string;
  status: string;
  fiscal_year?: number | null;
  abyip_ppa_id?: string | null;
}

interface ProjectPlanLinkModalProps {
  project: LinkableProject;
  ppas: AbyipPpa[];
  objectives: CbydpObjective[];
  onClose: () => void;
  onUpdated: () => void;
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

export default function ProjectPlanLinkModal({
  project,
  ppas,
  objectives,
  onClose,
  onUpdated,
}: ProjectPlanLinkModalProps) {
  const [planId, setPlanId] = useState(project.abyip_ppa_id ?? "");
  const [fiscalYear, setFiscalYear] = useState(
    String(project.fiscal_year ?? new Date().getFullYear()),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const objectiveById = useMemo(
    () => new Map(objectives.map((objective) => [objective.id, objective])),
    [objectives],
  );

  const selectedPpa = planId
    ? ppas.find((ppa) => ppa.id === planId) ?? null
    : null;
  const selectedObjective =
    selectedPpa?.cbydp_objective_id != null
      ? objectiveById.get(selectedPpa.cbydp_objective_id) ?? null
      : null;

  const handlePlanChange = (nextId: string) => {
    setPlanId(nextId);
    const nextPpa = nextId
      ? ppas.find((ppa) => ppa.id === nextId) ?? null
      : null;
    if (nextPpa) {
      setFiscalYear(String(nextPpa.budget_year));
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);

    try {
      const response = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          abyip_ppa_id: planId || null,
          fiscal_year: fiscalYear,
        }),
      });

      if (!response.ok) {
        throw new Error(await readError(response));
      }

      onUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update the plan link.",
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
        aria-labelledby="project-plan-link-title"
        className="w-full max-w-xl overflow-hidden rounded-3xl border border-border bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-4 border-b border-border bg-secondary/30 px-6 py-5">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-secondary-foreground">
              Project Plan Link
            </p>
            <h2
              id="project-plan-link-title"
              className="mt-1 truncate text-xl font-black text-primary-foreground"
            >
              {project.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close plan link dialog"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-white text-secondary-foreground transition hover:bg-secondary"
          >
            <X size={18} />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-6">
          <p className="rounded-2xl border border-primary/15 bg-primary/[0.04] p-3 text-xs leading-relaxed text-secondary-foreground">
            The plan link is optional. When an ABYIP PPA is selected, the Budget
            Year follows that PPA&apos;s year. Choosing no plan link leaves the
            project unlinked.
          </p>

          <label className="block space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
              ABYIP PPA reference
            </span>
            <Select value={planId} onChange={handlePlanChange}>
              <option value="">No plan link</option>
              {ppas.map((ppa) => (
                <option key={ppa.id} value={ppa.id}>
                  {planDisplayLabel(ppa)}
                </option>
              ))}
            </Select>
            {ppas.length === 0 && (
              <span className="mt-1 block text-[11px] text-secondary-foreground">
                No ABYIP PPAs are recorded for your barangay yet.{" "}
                <Link
                  href="/sk_dashboard/plans"
                  className="font-bold text-primary hover:underline"
                >
                  Open the Plan Register
                </Link>
                .
              </span>
            )}
          </label>

          <label className="block space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
              Budget Year
            </span>
            <input
              type="number"
              required
              min={2000}
              max={2100}
              disabled={selectedPpa !== null}
              value={fiscalYear}
              onChange={(event) => setFiscalYear(event.target.value)}
              className={`${inputClass} disabled:bg-secondary/60`}
            />
            {selectedPpa && (
              <span className="mt-1 block text-[11px] text-secondary-foreground">
                Set from the selected ABYIP PPA year ({selectedPpa.budget_year}).
              </span>
            )}
          </label>

          {selectedPpa && (
            <div className="rounded-2xl border border-border bg-secondary/30 p-3 text-xs">
              <p className="font-bold text-primary-foreground">
                {selectedPpa.reference_code} — {selectedPpa.title}
              </p>
              {selectedObjective ? (
                <p className="mt-1 flex items-start gap-1.5 text-secondary-foreground">
                  <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                  <span>
                    CBYDP objective: {selectedObjective.youth_development_concern}{" "}
                    — {selectedObjective.objective} (
                    {selectedObjective.target_start_year}–
                    {selectedObjective.target_end_year})
                  </span>
                </p>
              ) : (
                <p className="mt-1 text-secondary-foreground">
                  No CBYDP objective is linked to this ABYIP PPA.
                </p>
              )}
            </div>
          )}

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
              onClick={onClose}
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
              Save Plan Link
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
