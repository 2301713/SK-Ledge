"use client";

import LogoLoader from "@/components/LogoLoader";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, BookOpen, Calendar, ListChecks, Plus } from "lucide-react";

import SideBar from "@/components/dashboard/SideBar";
import PageHeader from "@/components/dashboard/ui/PageHeader";
import { Card, CardHeader } from "@/components/dashboard/ui/Card";
import { supabase } from "@/lib/supabase";
import { UserAccount } from "@/lib/useAuthStore";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import Select from "@/components/ui/Select";
import BudgetEvidenceModal from "@/components/projects/BudgetEvidenceModal";
import {
  planTotal,
  type AbyipPpa,
  type CbydpObjective,
} from "@/lib/projectPlan";

const CURRENT_YEAR = new Date().getFullYear();

const inputClass =
  "w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm font-semibold text-primary-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20";

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
  }).format(Number(amount) || 0);

const readError = async (response: Response) => {
  try {
    const body = (await response.json()) as { error?: string };
    return body.error ?? "The request failed. Please try again.";
  } catch {
    return "The request failed. Please try again.";
  }
};

interface CbydpFormState {
  youth_development_concern: string;
  objective: string;
  performance_indicator: string;
  target_start_year: string;
  target_end_year: string;
  ps_budget: string;
  mooe_budget: string;
  co_budget: string;
  responsible_office: string;
}

interface AbyipFormState {
  reference_code: string;
  title: string;
  description: string;
  expected_result: string;
  performance_indicator: string;
  implementation_period: string;
  budget_year: string;
  ps_budget: string;
  mooe_budget: string;
  co_budget: string;
  responsible_office: string;
  cbydp_objective_id: string;
}

const emptyCbydpForm = (): CbydpFormState => ({
  youth_development_concern: "",
  objective: "",
  performance_indicator: "",
  target_start_year: String(CURRENT_YEAR),
  target_end_year: String(CURRENT_YEAR + 2),
  ps_budget: "",
  mooe_budget: "",
  co_budget: "",
  responsible_office: "",
});

const emptyAbyipForm = (): AbyipFormState => ({
  reference_code: "",
  title: "",
  description: "",
  expected_result: "",
  performance_indicator: "",
  implementation_period: "",
  budget_year: String(CURRENT_YEAR),
  ps_budget: "",
  mooe_budget: "",
  co_budget: "",
  responsible_office: "",
  cbydp_objective_id: "",
});

export default function PlansPage() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [objectives, setObjectives] = useState<CbydpObjective[]>([]);
  const [ppas, setPpas] = useState<AbyipPpa[]>([]);
  const [cbydpForm, setCbydpForm] = useState<CbydpFormState>(emptyCbydpForm);
  const [abyipForm, setAbyipForm] = useState<AbyipFormState>(emptyAbyipForm);
  const [cbydpError, setCbydpError] = useState<string | null>(null);
  const [abyipError, setAbyipError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"cbydp" | "abyip" | null>(null);
  const [evidencePpa, setEvidencePpa] = useState<AbyipPpa | null>(null);
  const [activeTab, setActiveTab] = useState<"cbydp" | "abyip">("cbydp");

  const objectiveById = useMemo(
    () => new Map(objectives.map((objective) => [objective.id, objective])),
    [objectives],
  );

  const loadPlans = async () => {
    const response = await fetch("/api/plans", { method: "GET" });
    if (!response.ok) {
      throw new Error(await readError(response));
    }
    const body = (await response.json()) as {
      data?: {
        cbydp_objectives?: CbydpObjective[];
        abyip_ppas?: AbyipPpa[];
      };
    };
    setObjectives(body.data?.cbydp_objectives ?? []);
    setPpas(body.data?.abyip_ppas ?? []);
  };

  useEffect(() => {
    const fetchUserProfile = async () => {
      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          router.push("/login");
          return;
        }

        const { data: profileData, error: profileError } = await supabase
          .from("profiles")
          .select(
            "id, username, role_type, full_name, barangay, email, approval_status",
          )
          .eq("id", user.id)
          .single();

        if (profileError) {
          console.error("Error fetching profile:", profileError.message);
          return;
        }

        if (
          profileData.role_type !== "SK_Chairperson" ||
          profileData.approval_status !== "approved"
        ) {
          router.push("/unauthorized");
          return;
        }

        const canonicalBarangay = canonicalizeBarangay(
          profileData.barangay ?? "",
        );
        if (!canonicalBarangay) {
          router.push("/unauthorized");
          return;
        }

        setCurrentUser({
          id: profileData.id,
          username: profileData.username,
          full_name: profileData.full_name || profileData.username,
          role_type: profileData.role_type,
          barangay: canonicalBarangay,
          email: profileData.email,
          approval_status: profileData.approval_status,
        });

        try {
          await loadPlans();
        } catch (err) {
          console.error("Error loading plan references:", err);
        }
      } catch (err) {
        console.error("Unexpected error loading profile:", err);
      } finally {
        setIsLoading(false);
      }
    };

    fetchUserProfile();
  }, [router]);

  const handleCreateCbydp = async (event: React.FormEvent) => {
    event.preventDefault();
    setCbydpError(null);
    setBusy("cbydp");

    try {
      const response = await fetch("/api/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "cbydp", ...cbydpForm }),
      });
      if (!response.ok) {
        throw new Error(await readError(response));
      }
      setCbydpForm(emptyCbydpForm());
      await loadPlans();
    } catch (err) {
      setCbydpError(
        err instanceof Error ? err.message : "Could not save the CBYDP objective.",
      );
    } finally {
      setBusy(null);
    }
  };

  const handleCreateAbyip = async (event: React.FormEvent) => {
    event.preventDefault();
    setAbyipError(null);
    setBusy("abyip");

    try {
      const response = await fetch("/api/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "abyip", ...abyipForm }),
      });
      if (!response.ok) {
        throw new Error(await readError(response));
      }
      setAbyipForm(emptyAbyipForm());
      await loadPlans();
    } catch (err) {
      setAbyipError(
        err instanceof Error ? err.message : "Could not save the ABYIP PPA.",
      );
    } finally {
      setBusy(null);
    }
  };

  if (isLoading) return <LogoLoader />;
  if (!currentUser) return null;

  const cbydpTotal = planTotal(
    cbydpForm.ps_budget,
    cbydpForm.mooe_budget,
    cbydpForm.co_budget,
  );
  const abyipTotal = planTotal(
    abyipForm.ps_budget,
    abyipForm.mooe_budget,
    abyipForm.co_budget,
  );
  const selectedObjective = abyipForm.cbydp_objective_id
    ? objectiveById.get(abyipForm.cbydp_objective_id)
    : undefined;

  return (
    <div className="flex min-h-screen flex-col gap-4 dashboard-canvas p-4 selection:bg-tertiary selection:text-primary lg:flex-row">
      <SideBar
        userName={currentUser.full_name}
        roleType={currentUser.role_type}
        barangay={currentUser.barangay}
      />

      <main className="min-w-0 flex-1 space-y-6 py-2 animate-fadein">

        <PageHeader
          eyebrow="Youth Plan Register"
          title="CBYDP and ABYIP References"
          subtitle={`Barangay-scoped plan references for ${currentUser.barangay}. SK-Ledge records these entries; it does not create or approve an official plan.`}
          actions={
            <Link
              href="/sk_dashboard/projects"
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-white px-4 py-2 text-sm font-bold text-primary-foreground transition hover:bg-secondary"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Projects
            </Link>
          }
        />

        <p className="rounded-2xl border border-primary/15 bg-primary/[0.04] p-4 text-xs leading-relaxed text-secondary-foreground">
          These fields follow the SK Chairperson interview notes. The CBYDP
          objective link on an ABYIP PPA is optional. Reference codes are free
          text, and no plan-entry approval or matching rule is inferred.
        </p>

        <div
          role="tablist"
          aria-label="Plan type"
          className="inline-flex w-full max-w-md gap-1 rounded-2xl border border-border bg-white p-1.5 shadow-sm"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "cbydp"}
            onClick={() => setActiveTab("cbydp")}
            className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
              activeTab === "cbydp"
                ? "bg-primary text-white shadow-[0_6px_16px_-8px_rgba(1,56,168,0.55)]"
                : "text-secondary-foreground hover:bg-secondary hover:text-primary-foreground"
            }`}
          >
            <BookOpen className="h-4 w-4" />
            CBYDP
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                activeTab === "cbydp"
                  ? "bg-white/15 text-white"
                  : "bg-secondary text-secondary-foreground"
              }`}
            >
              {objectives.length}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "abyip"}
            onClick={() => setActiveTab("abyip")}
            className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
              activeTab === "abyip"
                ? "bg-primary text-white shadow-[0_6px_16px_-8px_rgba(1,56,168,0.55)]"
                : "text-secondary-foreground hover:bg-secondary hover:text-primary-foreground"
            }`}
          >
            <ListChecks className="h-4 w-4" />
            ABYIP
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                activeTab === "abyip"
                  ? "bg-white/15 text-white"
                  : "bg-secondary text-secondary-foreground"
              }`}
            >
              {ppas.length}
            </span>
          </button>
        </div>

        <div className="space-y-6">
          {/* CBYDP OBJECTIVE FORM */}
          <Card className={activeTab === "cbydp" ? "" : "hidden"}>
            <CardHeader
              eyebrow="CBYDP"
              title="Add CBYDP Objective"
              subtitle="Three-year youth development plan reference. The target period may span multiple years."
            />
            <form onSubmit={handleCreateCbydp} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Youth development concern
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={500}
                    value={cbydpForm.youth_development_concern}
                    onChange={(event) =>
                      setCbydpForm({
                        ...cbydpForm,
                        youth_development_concern: event.target.value,
                      })
                    }
                    placeholder="e.g. Youth education and participation"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Objective
                  </span>
                  <textarea
                    required
                    rows={3}
                    maxLength={2000}
                    value={cbydpForm.objective}
                    onChange={(event) =>
                      setCbydpForm({
                        ...cbydpForm,
                        objective: event.target.value,
                      })
                    }
                    placeholder="Objective stated in the CBYDP"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Performance indicator
                  </span>
                  <textarea
                    rows={2}
                    maxLength={2000}
                    value={cbydpForm.performance_indicator}
                    onChange={(event) =>
                      setCbydpForm({
                        ...cbydpForm,
                        performance_indicator: event.target.value,
                      })
                    }
                    placeholder="How progress will be measured (optional)"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Target start year
                  </span>
                  <input
                    type="number"
                    required
                    min={2000}
                    max={2100}
                    value={cbydpForm.target_start_year}
                    onChange={(event) =>
                      setCbydpForm({
                        ...cbydpForm,
                        target_start_year: event.target.value,
                      })
                    }
                    placeholder="e.g. 2026"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Target end year
                  </span>
                  <input
                    type="number"
                    required
                    min={2000}
                    max={2100}
                    value={cbydpForm.target_end_year}
                    onChange={(event) =>
                      setCbydpForm({
                        ...cbydpForm,
                        target_end_year: event.target.value,
                      })
                    }
                    placeholder="e.g. 2028"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    PS budget (PHP)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={cbydpForm.ps_budget}
                    onChange={(event) =>
                      setCbydpForm({
                        ...cbydpForm,
                        ps_budget: event.target.value,
                      })
                    }
                    placeholder="0.00"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    MOOE budget (PHP)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={cbydpForm.mooe_budget}
                    onChange={(event) =>
                      setCbydpForm({
                        ...cbydpForm,
                        mooe_budget: event.target.value,
                      })
                    }
                    placeholder="0.00"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    CO budget (PHP)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={cbydpForm.co_budget}
                    onChange={(event) =>
                      setCbydpForm({
                        ...cbydpForm,
                        co_budget: event.target.value,
                      })
                    }
                    placeholder="0.00"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Responsible office
                  </span>
                  <input
                    type="text"
                    maxLength={200}
                    value={cbydpForm.responsible_office}
                    onChange={(event) =>
                      setCbydpForm({
                        ...cbydpForm,
                        responsible_office: event.target.value,
                      })
                    }
                    placeholder="e.g. SK Council"
                    className={inputClass}
                  />
                </label>
              </div>

              <p className="text-xs font-semibold text-secondary-foreground">
                Total budget (PS + MOOE + CO):{" "}
                <span className="text-primary-foreground">
                  {formatCurrency(cbydpTotal)}
                </span>
              </p>

              {cbydpError && (
                <p
                  role="alert"
                  className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs font-semibold text-danger"
                >
                  {cbydpError}
                </p>
              )}

              <button
                type="submit"
                disabled={busy !== null}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-primary/90 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                {busy === "cbydp" ? "Saving..." : "Save CBYDP Objective"}
              </button>
            </form>
          </Card>

          {/* ABYIP PPA FORM */}
          <Card className={activeTab === "abyip" ? "" : "hidden"}>
            <CardHeader
              eyebrow="ABYIP"
              title="Add ABYIP PPA"
              subtitle="Annual Barangay Youth Investment Plan reference with its Budget Year."
            />
            <form onSubmit={handleCreateAbyip} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Reference code
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={abyipForm.reference_code}
                    onChange={(event) =>
                      setAbyipForm({
                        ...abyipForm,
                        reference_code: event.target.value,
                      })
                    }
                    placeholder="As written in the ABYIP"
                    className={inputClass}
                  />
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
                    value={abyipForm.budget_year}
                    onChange={(event) =>
                      setAbyipForm({
                        ...abyipForm,
                        budget_year: event.target.value,
                      })
                    }
                    placeholder="e.g. 2026"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    PPA title
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={500}
                    value={abyipForm.title}
                    onChange={(event) =>
                      setAbyipForm({ ...abyipForm, title: event.target.value })
                    }
                    placeholder="Program or project title in the ABYIP"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Description
                  </span>
                  <textarea
                    rows={2}
                    maxLength={2000}
                    value={abyipForm.description}
                    onChange={(event) =>
                      setAbyipForm({
                        ...abyipForm,
                        description: event.target.value,
                      })
                    }
                    placeholder="Short description of the PPA (optional)"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Expected result
                  </span>
                  <textarea
                    rows={2}
                    maxLength={2000}
                    value={abyipForm.expected_result}
                    onChange={(event) =>
                      setAbyipForm({
                        ...abyipForm,
                        expected_result: event.target.value,
                      })
                    }
                    placeholder="Expected result of the PPA (optional)"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Performance indicator
                  </span>
                  <textarea
                    rows={2}
                    maxLength={2000}
                    value={abyipForm.performance_indicator}
                    onChange={(event) =>
                      setAbyipForm({
                        ...abyipForm,
                        performance_indicator: event.target.value,
                      })
                    }
                    placeholder="How progress will be measured (optional)"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Period of implementation
                  </span>
                  <input
                    type="text"
                    maxLength={500}
                    value={abyipForm.implementation_period}
                    onChange={(event) =>
                      setAbyipForm({
                        ...abyipForm,
                        implementation_period: event.target.value,
                      })
                    }
                    placeholder="As written in the ABYIP"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    PS budget (PHP)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={abyipForm.ps_budget}
                    onChange={(event) =>
                      setAbyipForm({
                        ...abyipForm,
                        ps_budget: event.target.value,
                      })
                    }
                    placeholder="0.00"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    MOOE budget (PHP)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={abyipForm.mooe_budget}
                    onChange={(event) =>
                      setAbyipForm({
                        ...abyipForm,
                        mooe_budget: event.target.value,
                      })
                    }
                    placeholder="0.00"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    CO budget (PHP)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={abyipForm.co_budget}
                    onChange={(event) =>
                      setAbyipForm({
                        ...abyipForm,
                        co_budget: event.target.value,
                      })
                    }
                    placeholder="0.00"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Responsible office
                  </span>
                  <input
                    type="text"
                    maxLength={200}
                    value={abyipForm.responsible_office}
                    onChange={(event) =>
                      setAbyipForm({
                        ...abyipForm,
                        responsible_office: event.target.value,
                      })
                    }
                    placeholder="e.g. SK Council"
                    className={inputClass}
                  />
                </label>

                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Related CBYDP objective (optional)
                  </span>
                  <Select
                    value={abyipForm.cbydp_objective_id}
                    onChange={(objectiveId) =>
                      setAbyipForm({
                        ...abyipForm,
                        cbydp_objective_id: objectiveId,
                      })
                    }
                  >
                    <option value="">No linked CBYDP objective</option>
                    {objectives.map((objective) => (
                      <option key={objective.id} value={objective.id}>
                        {objective.youth_development_concern} —{" "}
                        {objective.objective.slice(0, 60)}
                        {objective.objective.length > 60 ? "…" : ""} (
                        {objective.target_start_year}–
                        {objective.target_end_year})
                      </option>
                    ))}
                  </Select>
                  {selectedObjective && (
                    <span className="mt-1 block text-[11px] font-medium text-secondary-foreground">
                      Budget Year must fall within{" "}
                      {selectedObjective.target_start_year}–
                      {selectedObjective.target_end_year}.
                    </span>
                  )}
                </label>
              </div>

              <p className="text-xs font-semibold text-secondary-foreground">
                Total budget (PS + MOOE + CO):{" "}
                <span className="text-primary-foreground">
                  {formatCurrency(abyipTotal)}
                </span>
              </p>

              {abyipError && (
                <p
                  role="alert"
                  className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs font-semibold text-danger"
                >
                  {abyipError}
                </p>
              )}

              <button
                type="submit"
                disabled={busy !== null}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-primary/90 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                {busy === "abyip" ? "Saving..." : "Save ABYIP PPA"}
              </button>
            </form>
          </Card>
        </div>

        {/* SAVED REFERENCES */}
        <div className="space-y-6">
          <Card className={activeTab === "cbydp" ? "" : "hidden"}>
            <CardHeader
              eyebrow="CBYDP"
              title={`Saved Objectives (${objectives.length})`}
              subtitle="Recorded CBYDP objectives for your barangay."
            />
            {objectives.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border bg-secondary/40 p-4 text-center text-xs font-medium text-secondary-foreground">
                No CBYDP objectives recorded yet.
              </p>
            ) : (
              <div className="space-y-3">
                {objectives.map((objective) => (
                  <article
                    key={objective.id}
                    className="rounded-2xl border border-border bg-secondary/30 p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="font-bold text-primary-foreground">
                        {objective.youth_development_concern}
                      </p>
                      <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-bold text-primary">
                        <Calendar className="h-3 w-3" />
                        {objective.target_start_year}–
                        {objective.target_end_year}
                      </span>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap font-medium text-secondary-foreground">
                      {objective.objective}
                    </p>
                    {objective.performance_indicator && (
                      <p className="mt-2 text-secondary-foreground">
                        Indicator: {objective.performance_indicator}
                      </p>
                    )}
                    <p className="mt-2 font-semibold text-secondary-foreground">
                      Total budget: {formatCurrency(objective.total_budget)}
                      {objective.responsible_office
                        ? ` · ${objective.responsible_office}`
                        : ""}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </Card>

          <Card className={activeTab === "abyip" ? "" : "hidden"}>
            <CardHeader
              eyebrow="ABYIP"
              title={`Saved PPAs (${ppas.length})`}
              subtitle="Recorded ABYIP PPA references for your barangay."
            />
            {ppas.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border bg-secondary/40 p-4 text-center text-xs font-medium text-secondary-foreground">
                No ABYIP PPAs recorded yet.
              </p>
            ) : (
              <div className="space-y-3">
                {ppas.map((ppa) => {
                  const objective = ppa.cbydp_objective_id
                    ? objectiveById.get(ppa.cbydp_objective_id)
                    : undefined;
                  return (
                    <article
                      key={ppa.id}
                      className="rounded-2xl border border-border bg-secondary/30 p-4 text-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="font-bold text-primary-foreground">
                          {ppa.reference_code} — {ppa.title}
                        </p>
                        <span className="rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-bold text-primary">
                          {ppa.budget_year}
                        </span>
                      </div>
                      {ppa.description && (
                        <p className="mt-2 whitespace-pre-wrap font-medium text-secondary-foreground">
                          {ppa.description}
                        </p>
                      )}
                      {ppa.expected_result && (
                        <p className="mt-2 text-secondary-foreground">
                          Expected result: {ppa.expected_result}
                        </p>
                      )}
                      {ppa.performance_indicator && (
                        <p className="mt-1 text-secondary-foreground">
                          Indicator: {ppa.performance_indicator}
                        </p>
                      )}
                      {ppa.implementation_period && (
                        <p className="mt-1 text-secondary-foreground">
                          Period: {ppa.implementation_period}
                        </p>
                      )}
                      <p className="mt-2 font-semibold text-secondary-foreground">
                        Total budget: {formatCurrency(ppa.total_budget)}
                        {ppa.responsible_office
                          ? ` · ${ppa.responsible_office}`
                          : ""}
                      </p>
                      {ppa.cbydp_objective_id && (
                        <p className="mt-2 flex items-start gap-1.5 text-secondary-foreground">
                          <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                          <span>
                            CBYDP objective:{" "}
                            {objective
                              ? `${objective.youth_development_concern} — ${objective.objective}`
                              : "Linked objective unavailable"}
                          </span>
                        </p>
                      )}
                      <div className="mt-3 flex justify-end">
                        <button
                          type="button"
                          onClick={() => setEvidencePpa(ppa)}
                          className="rounded-xl border border-border bg-white px-3 py-2 text-[11px] font-bold text-primary-foreground transition hover:bg-secondary"
                        >
                          Budget Evidence
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </Card>
        </div>

        <p className="flex items-start gap-2 text-[11px] leading-relaxed text-secondary-foreground">
          <ListChecks className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
          Plan records stay in the app database only. They are not written to the
          smart contract and do not prove official plan approval, funding, or
          project implementation.
        </p>
      </main>

      {evidencePpa && (
        <BudgetEvidenceModal
          key={evidencePpa.id}
          parentType="abyip"
          parentId={evidencePpa.id}
          parentLabel={`${evidencePpa.reference_code} — ${evidencePpa.title}`}
          parentMeta={`Budget Year ${evidencePpa.budget_year} · Total budget ${formatCurrency(evidencePpa.total_budget)}`}
          roleType={currentUser.role_type}
          approvalStatus={currentUser.approval_status}
          onClose={() => setEvidencePpa(null)}
        />
      )}
    </div>
  );
}
