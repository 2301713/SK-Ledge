"use client";

import LogoLoader from "@/components/LogoLoader";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import SideBar from "@/components/dashboard/SideBar";
import PageHeader from "@/components/dashboard/ui/PageHeader";
import { Card, CardHeader } from "@/components/dashboard/ui/Card";
import Select from "@/components/ui/Select";
import AmountPreview from "@/components/AmountPreview";
import { supabase } from "@/lib/supabase";
import { UserAccount } from "@/lib/useAuthStore";
import { useToast } from "@/lib/useToast";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import { formatCentavosAsPeso } from "@/lib/money";
import { validateReceiptFile, RECEIPT_MAX_FILES } from "@/lib/receipts";
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Loader2,
  Plus,
  Save,
  Trash2,
  Upload,
} from "lucide-react";

interface AnnualBudgetDocument {
  id: string;
  file_name: string;
  mime_type?: string | null;
  size_bytes?: number | null;
  sha256?: string | null;
  created_at?: string | null;
}

interface AnnualBudgetLineItem {
  id?: string;
  annual_budget_id?: string;
  abyip_ppa_id: string | null;
  project_id: number | null;
  amount_centavos: number;
  project_name?: string | null;
  project_fiscal_year?: number | null;
  abyip_ppa_reference_code?: string | null;
  abyip_ppa_title?: string | null;
  abyip_ppa_budget_year?: number | null;
}

interface AnnualBudgetRecord {
  id: string;
  barangay: string;
  budget_year: number;
  total_amount_centavos: number;
  approval_body: string | null;
  approval_decision: string | null;
  approval_date: string | null;
  approval_notes: string | null;
  recorded_by: string;
  recorded_at: string;
  line_items: AnnualBudgetLineItem[];
  documents: AnnualBudgetDocument[];
}

interface ProjectOption {
  id: number;
  name: string;
  fiscal_year: number | null;
}

interface PpaOption {
  id: string;
  reference_code: string;
  title: string;
  budget_year: number;
}

interface LinkOptions {
  projects: ProjectOption[];
  abyip_ppas: PpaOption[];
}

interface LineItemDraft {
  key: number;
  ppaId: string;
  projectId: string;
  amount: string;
}

const EMPTY_OPTIONS: LinkOptions = { projects: [], abyip_ppas: [] };

const todayInManila = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

const inputClass =
  "w-full rounded-xl border border-border bg-white px-3 py-3 text-sm font-bold text-primary-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20";

const formatDateTime = (value?: string | null) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
};

export default function AnnualBudgetPage() {
  const router = useRouter();
  const toast = useToast();
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [records, setRecords] = useState<AnnualBudgetRecord[]>([]);
  const [options, setOptions] = useState<LinkOptions>(EMPTY_OPTIONS);
  const [isLoadingRecords, setIsLoadingRecords] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [budgetYear, setBudgetYear] = useState(
    String(new Date().getFullYear()),
  );
  const [totalAmount, setTotalAmount] = useState("");
  const [approvalBody, setApprovalBody] = useState("");
  const [approvalDecision, setApprovalDecision] = useState("");
  const [approvalDate, setApprovalDate] = useState("");
  const [approvalNotes, setApprovalNotes] = useState("");
  const [nextLineKey, setNextLineKey] = useState(1);
  const [lineItems, setLineItems] = useState<LineItemDraft[]>([
    { key: 0, ppaId: "", projectId: "", amount: "" },
  ]);
  const [files, setFiles] = useState<File[]>([]);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const canRecord = currentUser?.role_type === "SK_Treasurer";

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

        if (profileError || !profileData) {
          console.error("Error fetching profile:", profileError?.message);
          return;
        }

        if (
          !["SK_Chairperson", "SK_Treasurer"].includes(profileData.role_type) ||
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
        } as UserAccount);
      } catch (err) {
        console.error("Unexpected error loading profile:", err);
        setLoadError("Failed to load your profile.");
      } finally {
        setIsLoading(false);
      }
    };

    void fetchUserProfile();
  }, [router]);

  const loadData = useCallback(() => {
    return Promise.resolve()
      .then(() => {
        setIsLoadingRecords(true);
      })
      .then(() =>
        fetch("/api/annual-budgets", {
          cache: "no-store",
          credentials: "same-origin",
        }),
      )
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as {
          data?: AnnualBudgetRecord[];
          options?: LinkOptions;
          error?: string;
        } | null;

        if (!response.ok) {
          if (response.status === 401) {
            router.push("/login");
            return null;
          }
          if (response.status === 403) {
            router.push("/unauthorized");
            return null;
          }
          throw new Error(body?.error || "Failed to load Annual Budget records.");
        }

        return body;
      })
      .then((body) => {
        if (!body) return;
        setRecords(Array.isArray(body.data) ? body.data : []);
        if (body.options) {
          setOptions({
            projects: Array.isArray(body.options.projects)
              ? body.options.projects
              : [],
            abyip_ppas: Array.isArray(body.options.abyip_ppas)
              ? body.options.abyip_ppas
              : [],
          });
        }
        setLoadError(null);
      })
      .catch((err) => {
        const message =
          err instanceof Error
            ? err.message
            : "Failed to load Annual Budget records.";
        setLoadError(message);
      })
      .finally(() => {
        setIsLoadingRecords(false);
      });
  }, [router]);

  useEffect(() => {
    if (currentUser) {
      void loadData();
    }
  }, [currentUser, loadData]);

  const resetForm = () => {
    setBudgetYear(String(new Date().getFullYear()));
    setTotalAmount("");
    setApprovalBody("");
    setApprovalDecision("");
    setApprovalDate("");
    setApprovalNotes("");
    setLineItems([{ key: nextLineKey, ppaId: "", projectId: "", amount: "" }]);
    setNextLineKey((key) => key + 1);
    setFiles([]);
    setFileInputKey((key) => key + 1);
  };

  const updateLineItem = (key: number, patch: Partial<LineItemDraft>) => {
    setLineItems((items) =>
      items.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    );
  };

  const addLineItem = () => {
    setLineItems((items) => [
      ...items,
      { key: nextLineKey, ppaId: "", projectId: "", amount: "" },
    ]);
    setNextLineKey((key) => key + 1);
  };

  const removeLineItem = (key: number) => {
    setLineItems((items) =>
      items.length === 1 ? items : items.filter((item) => item.key !== key),
    );
  };

  const handleFilesChange = (selected: File[]) => {
    setFormError(null);
    if (selected.length === 0) {
      setFiles([]);
      return;
    }
    if (selected.length > RECEIPT_MAX_FILES) {
      setFiles([]);
      setFileInputKey((key) => key + 1);
      setFormError(
        `You can attach up to ${RECEIPT_MAX_FILES} supporting documents.`,
      );
      return;
    }
    for (const file of selected) {
      const error = validateReceiptFile(file);
      if (error) {
        setFiles([]);
        setFileInputKey((key) => key + 1);
        setFormError(error);
        return;
      }
    }
    setFiles(selected);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (files.length === 0) {
      setFormError(
        "Attach at least one Annual Budget or approval supporting document before saving.",
      );
      return;
    }

    const invalidLine = lineItems.find(
      (item) => !item.ppaId && !item.projectId,
    );
    if (invalidLine) {
      setFormError("Each line item must link to an ABYIP PPA or a project.");
      return;
    }

    setIsSaving(true);
    try {
      const body = new FormData();
      body.append("budget_year", budgetYear);
      body.append("total_amount", totalAmount);
      body.append("approval_body", approvalBody);
      body.append("approval_decision", approvalDecision);
      body.append("approval_date", approvalDate);
      body.append("approval_notes", approvalNotes);
      body.append(
        "line_items",
        JSON.stringify(
          lineItems.map((item) => ({
            abyip_ppa_id: item.ppaId || null,
            project_id: item.projectId || null,
            amount: item.amount,
          })),
        ),
      );
      for (const file of files) body.append("files", file);

      const response = await fetch("/api/annual-budgets", {
        method: "POST",
        body,
        credentials: "same-origin",
      });
      const payload = (await response.json().catch(() => null)) as {
        data?: unknown;
        error?: string;
      } | null;

      if (!response.ok || !payload?.data) {
        if (response.status === 401) {
          router.push("/login");
          return;
        }
        throw new Error(payload?.error || "Failed to save the Annual Budget.");
      }

      toast.success("Annual Budget recorded with supporting documents.");
      resetForm();
      await loadData();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to save the Annual Budget.";
      setFormError(message);
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  };

  const lineItemLabel = (item: AnnualBudgetLineItem) => {
    const parts: string[] = [];
    if (item.project_id != null) {
      parts.push(
        item.project_name
          ? `Project: ${item.project_name}${item.project_fiscal_year ? ` (${item.project_fiscal_year})` : ""}`
          : `Project #${item.project_id}`,
      );
    }
    if (item.abyip_ppa_id) {
      parts.push(
        item.abyip_ppa_reference_code
          ? `ABYIP: ${item.abyip_ppa_reference_code} — ${item.abyip_ppa_title ?? "PPA"}${item.abyip_ppa_budget_year ? ` (${item.abyip_ppa_budget_year})` : ""}`
          : "ABYIP PPA",
      );
    }
    return parts.join(" • ");
  };

  const selectedYearNumber = useMemo(() => Number(budgetYear), [budgetYear]);
  const ppaOptions = useMemo(
    () =>
      options.abyip_ppas.filter(
        (ppa) =>
          !Number.isInteger(selectedYearNumber) ||
          ppa.budget_year === selectedYearNumber,
      ),
    [options.abyip_ppas, selectedYearNumber],
  );
  const projectOptions = useMemo(
    () =>
      options.projects.filter(
        (project) =>
          !Number.isInteger(selectedYearNumber) ||
          project.fiscal_year === selectedYearNumber,
      ),
    [options.projects, selectedYearNumber],
  );

  if (isLoading) return <LogoLoader />;

  return (
    <div className="flex min-h-screen flex-col gap-4 dashboard-canvas p-4 selection:bg-tertiary selection:text-primary lg:flex-row">
      {currentUser && (
        <SideBar
          userName={currentUser.full_name}
          roleType={currentUser.role_type}
          barangay={currentUser.barangay}
        />
      )}

      <main className="min-w-0 flex-1 space-y-6 py-2 animate-fadein">

        <PageHeader
          eyebrow="SK Officials"
          title="Annual SK Budget"
          subtitle="Record the Annual Budget separately from ABYIP estimates, allocations, and funds received."
        />

        {loadError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 p-4 text-xs font-medium text-danger"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="break-words">{loadError}</span>
          </div>
        )}

        {canRecord ? (
          <Card>
            <CardHeader
              eyebrow="Record"
              title="Record Annual Budget"
              subtitle="Saved records are immutable. Approval details are user-entered evidence only; SK-Ledge does not verify or automate approval by LYDO, COA, or the Sangguniang Bayan."
            />

            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <div className="space-y-2">
                  <label
                    htmlFor="annual-budget-year"
                    className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                  >
                    Budget Year
                  </label>
                  <input
                    id="annual-budget-year"
                    type="number"
                    min={2000}
                    max={2100}
                    step={1}
                    value={budgetYear}
                    onChange={(event) => setBudgetYear(event.target.value)}
                    className={inputClass}
                    placeholder="e.g. 2026"
                    required
                  />
                  <p className="text-[11px] text-secondary-foreground">
                    Use the four-digit budget year that matches the linked
                    projects or ABYIP PPAs.
                  </p>
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="annual-total-amount"
                    className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                  >
                    Total Annual Budget (PHP)
                  </label>
                  <input
                    id="annual-total-amount"
                    type="text"
                    inputMode="decimal"
                    value={totalAmount}
                    onChange={(event) => setTotalAmount(event.target.value)}
                    className={inputClass}
                    placeholder="0.00"
                    required
                  />
                  <AmountPreview value={totalAmount} offChain />
                </div>

                <div className="space-y-2 md:col-span-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    User-entered approval details (optional, not verified)
                  </p>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <input
                      type="text"
                      value={approvalBody}
                      onChange={(event) => setApprovalBody(event.target.value)}
                      maxLength={200}
                      className={inputClass}
                      placeholder="Approving body or office, if entered"
                    />
                    <input
                      type="text"
                      value={approvalDecision}
                      onChange={(event) =>
                        setApprovalDecision(event.target.value)
                      }
                      maxLength={500}
                      className={inputClass}
                      placeholder="Decision as entered, e.g. for review / approved"
                    />
                    <input
                      type="date"
                      value={approvalDate}
                      max={todayInManila()}
                      onChange={(event) => setApprovalDate(event.target.value)}
                      className={inputClass}
                      aria-label="Approval date"
                    />
                    <input
                      type="text"
                      value={approvalNotes}
                      onChange={(event) => setApprovalNotes(event.target.value)}
                      maxLength={1000}
                      className={inputClass}
                      placeholder="Approval notes or reference"
                    />
                  </div>
                  <p className="text-xs text-secondary-foreground">
                    These fields are descriptive. They do not mark the budget as
                    officially approved and are not sent to any outside agency.
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                    Budget Line Items
                  </p>
                  <button
                    type="button"
                    onClick={addLineItem}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-primary px-3 py-1.5 text-xs font-bold text-primary transition hover:bg-primary hover:text-white"
                  >
                    <Plus size={14} />
                    Add line item
                  </button>
                </div>

                {lineItems.map((item, index) => (
                  <div
                    key={item.key}
                    className="grid grid-cols-1 gap-3 rounded-xl border border-border p-3 md:grid-cols-12"
                  >
                    <div className="md:col-span-4">
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                        ABYIP PPA ({index + 1})
                      </label>
                      <Select
                        value={item.ppaId}
                        onChange={(value) =>
                          updateLineItem(item.key, { ppaId: value })
                        }
                      >
                        <option value="">Not linked to a PPA</option>
                        {ppaOptions.map((ppa) => (
                          <option key={ppa.id} value={ppa.id}>
                            {ppa.reference_code} — {ppa.title} ({ppa.budget_year})
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="md:col-span-4">
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                        Project
                      </label>
                      <Select
                        value={item.projectId}
                        onChange={(value) =>
                          updateLineItem(item.key, { projectId: value })
                        }
                      >
                        <option value="">Not linked to a project</option>
                        {projectOptions.map((project) => (
                          <option key={project.id} value={String(project.id)}>
                            {project.name}
                            {project.fiscal_year
                              ? ` (${project.fiscal_year})`
                              : ""}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="md:col-span-3">
                      <label
                        htmlFor={`annual-line-amount-${item.key}`}
                        className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                      >
                        Amount (PHP)
                      </label>
                      <input
                        id={`annual-line-amount-${item.key}`}
                        type="text"
                        inputMode="decimal"
                        value={item.amount}
                        onChange={(event) =>
                          updateLineItem(item.key, {
                            amount: event.target.value,
                          })
                        }
                        className={inputClass}
                        placeholder="0.00"
                        required
                      />
                      <AmountPreview value={item.amount} offChain />
                    </div>
                    <div className="flex items-end justify-end md:col-span-1">
                      <button
                        type="button"
                        onClick={() => removeLineItem(item.key)}
                        disabled={lineItems.length === 1}
                        aria-label="Remove line item"
                        className="rounded-lg border border-border p-2 text-secondary-foreground transition hover:text-danger disabled:opacity-40"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))}
                <p className="text-xs text-secondary-foreground">
                  Line items store amounts for this Annual Budget only. They do
                  not overwrite ABYIP estimates, project budgets, or on-chain
                  allocations. Link a PPA or a project for each line item.
                </p>
              </div>

              <div className="space-y-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                  Annual Budget and Approval Documents
                </label>
                <div className="flex flex-col gap-3 rounded-xl border border-dashed border-border bg-secondary/30 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    <div className="rounded-lg bg-white p-2 text-secondary-foreground shadow-sm">
                      {files.length > 0 ? (
                        <FileText className="h-5 w-5" />
                      ) : (
                        <Upload className="h-5 w-5" />
                      )}
                    </div>
                    <div>
                      <p className="text-sm font-bold text-primary-foreground">
                        {files.length > 0
                          ? `${files.length} file${files.length === 1 ? "" : "s"} selected`
                          : "No supporting documents selected"}
                      </p>
                      <p className="text-xs text-secondary-foreground">
                        Up to 5 PDF, JPEG, PNG, or WebP files, 10 MB each. Stored
                        privately.
                      </p>
                    </div>
                  </div>
                  <label className="cursor-pointer rounded-xl border border-primary px-4 py-2 text-xs font-bold text-primary transition hover:bg-primary hover:text-white">
                    Choose files
                    <input
                      key={fileInputKey}
                      type="file"
                      multiple
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(event) =>
                        handleFilesChange(Array.from(event.target.files ?? []))
                      }
                    />
                  </label>
                </div>
                {files.length > 0 && (
                  <ul className="space-y-1 text-xs text-secondary-foreground">
                    {files.map((file) => (
                      <li key={`${file.name}-${file.size}`} className="break-all">
                        {file.name}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 p-4 text-xs font-medium text-danger"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="break-words">{formError}</span>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex items-center gap-2 rounded-xl bg-primary px-8 py-3 text-sm font-bold text-white shadow-[0_6px_16px_-6px_rgba(1,56,168,0.5)] transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-secondary-foreground/30"
                >
                  {isSaving ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <Save size={16} />
                      Save Annual Budget
                    </>
                  )}
                </button>
              </div>
            </form>
          </Card>
        ) : (
          <div className="rounded-xl border border-border bg-white p-4 text-xs font-medium text-secondary-foreground">
            View only. An approved SK Treasurer records the Annual Budget.
          </div>
        )}

        <Card>
          <CardHeader
            eyebrow="Recorded budgets"
            title="Annual Budget Records"
            subtitle="User-entered records for this barangay. Separate from ABYIP planning estimates, Allocations, and Funds Received."
          />

          {isLoadingRecords && records.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-12 text-center">
              <Loader2 className="mb-3 h-8 w-8 animate-spin text-tertiary" />
              <p className="text-sm font-bold text-secondary-foreground">
                Loading Annual Budget records...
              </p>
            </div>
          ) : records.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-12 text-center">
              <CheckCircle2 className="mb-3 h-10 w-10 text-secondary-foreground/30" />
              <p className="text-sm font-bold text-secondary-foreground">
                No Annual Budget recorded yet
              </p>
              <p className="mt-1 text-xs text-secondary-foreground">
                Saved Annual Budget records appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {records.map((record) => (
                <div
                  key={record.id}
                  className="space-y-3 rounded-2xl border border-border p-4"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-sm font-bold text-primary-foreground">
                        Annual Budget {record.budget_year}
                      </p>
                      <p className="text-xs text-secondary-foreground">
                        {record.barangay} · Recorded {formatDateTime(record.recorded_at)}
                      </p>
                    </div>
                    <p className="text-base font-black text-primary">
                      {formatCentavosAsPeso(Number(record.total_amount_centavos))}
                    </p>
                  </div>

                  {(record.approval_body ||
                    record.approval_decision ||
                    record.approval_date ||
                    record.approval_notes) && (
                    <div className="rounded-xl border border-border bg-secondary/30 p-3 text-xs text-secondary-foreground">
                      <p className="font-bold text-primary-foreground">
                        User-entered approval details (not verified by SK-Ledge)
                      </p>
                      <div className="mt-1 space-y-1">
                        {record.approval_body && (
                          <p>Body: {record.approval_body}</p>
                        )}
                        {record.approval_decision && (
                          <p>Decision: {record.approval_decision}</p>
                        )}
                        {record.approval_date && (
                          <p>Date: {record.approval_date}</p>
                        )}
                        {record.approval_notes && (
                          <p>Notes: {record.approval_notes}</p>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[560px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                          <th className="py-2 pr-4">Linked PPA / Project</th>
                          <th className="py-2 text-right">Assigned Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {record.line_items.map((line, index) => (
                          <tr
                            key={line.id ?? index}
                            className="border-b border-border/60 last:border-0"
                          >
                            <td className="py-2.5 pr-4 text-secondary-foreground">
                              {lineItemLabel(line)}
                            </td>
                            <td className="py-2.5 text-right font-bold text-primary-foreground">
                              {formatCentavosAsPeso(Number(line.amount_centavos))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                      Supporting documents
                    </p>
                    {record.documents.length > 0 ? (
                      <div className="mt-1 flex flex-wrap gap-3">
                        {record.documents.map((document) => (
                          <a
                            key={document.id}
                            href={`/api/documents/${document.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-primary underline-offset-2 hover:underline"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            {document.file_name}
                          </a>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs font-medium text-danger">
                        No supporting document linked
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </main>
    </div>
  );
}
