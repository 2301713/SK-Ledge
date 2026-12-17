"use client";

import LogoLoader from "@/components/LogoLoader";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import SideBar from "@/components/dashboard/SideBar";
import TopBar from "@/components/dashboard/ui/TopBar";
import PageHeader from "@/components/dashboard/ui/PageHeader";
import { Card, CardHeader } from "@/components/dashboard/ui/Card";
import { supabase } from "@/lib/supabase";
import { UserAccount } from "@/lib/useAuthStore";
import { useToast } from "@/lib/useToast";
import type { LedgerRecord } from "@/lib/records";
import { loadReportReceivedFunds } from "@/lib/reportReceivedFunds";
import {
  HALF_YEAR_OPTIONS,
  MONTH_OPTIONS,
  QUARTER_OPTIONS,
  REPORT_PERIOD_OPTIONS,
  defaultCustomRange,
  isValidCustomRange,
  manilaCalendarToday,
  presetDateRange,
  resolveReportDateRange,
  type ReportDateRange,
  type ReportPeriodCalendar,
  type ReportPeriodPreset,
} from "@/lib/reportPeriods";
import {
  buildReport,
  formatPercent,
  formatPesos,
  reportFileName,
  type GeneratedReport,
  type ReceiptLookup,
  type ReceivedFundEntry,
  type ReportKind,
  type ReportMeta,
} from "@/lib/reports";
import {
  Archive,
  Download,
  Loader2,
  Calendar,
  CheckCircle2,
  AlertCircle,
  ChevronRight,
  Receipt,
  TrendingUp,
} from "lucide-react";

interface ArchivedReport {
  id: string;
  documentId: string;
  reportKind: ReportKind;
  periodStart: string;
  periodEnd: string;
  includeReceipts: boolean;
  barangay: string;
  recordedAt: string;
  document: {
    fileName: string;
    sha256: string;
    sizeBytes: number;
  } | null;
  links: { projectIds: number[]; expenseIds: string[] };
  url: string;
}

interface SourceLinkOptions {
  projects: { id: number; label: string }[];
  expenses: { id: string; label: string }[];
}

const REPORT_KIND_LABELS: Record<ReportKind, string> = {
  liquidation: "Liquidation Report",
  "financial-summary": "Financial Summary",
};

interface ReportTemplate {
  id: string;
  name: string;
  description: string;
  icon: React.ReactNode;
  required: boolean;
}

const REPORT_TEMPLATES: ReportTemplate[] = [
  {
    id: "liquidation",
    name: "Liquidation Report",
    description: "COA-compliant expense liquidation with receipts verification",
    icon: <Receipt className="w-5 h-5" />,
    required: true,
  },
  {
    id: "financial-summary",
    name: "Financial Summary",
    description: "Monthly/quarterly budget utilization and remaining funds",
    icon: <TrendingUp className="w-5 h-5" />,
    required: false,
  },
];

const inputClass =
  "w-full rounded-xl border border-border bg-white py-3 pl-10 pr-3 text-sm font-bold text-primary-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:bg-secondary/40 disabled:text-secondary-foreground";

const selectClass =
  "w-full rounded-xl border border-border bg-white px-3 py-3 text-sm font-bold text-primary-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20";

function calendarFromDate(today: { year: number; month: number }): ReportPeriodCalendar {
  return {
    year: today.year,
    month: today.month,
    quarter: Math.floor((today.month - 1) / 3) + 1,
    half: today.month <= 6 ? 1 : 2,
  };
}

const RECEIPT_QUERY_CHUNK = 200;

async function fetchReceiptsByExpense(
  expenseIds: string[],
): Promise<ReceiptLookup> {
  const lookup: ReceiptLookup = {};

  for (let index = 0; index < expenseIds.length; index += RECEIPT_QUERY_CHUNK) {
    const chunk = expenseIds.slice(index, index + RECEIPT_QUERY_CHUNK);
    const { data, error } = await supabase
      .from("documents")
      .select("expense_id, file_name, sha256")
      .in("expense_id", chunk);

    if (error) {
      throw new Error(`Failed to load receipt records: ${error.message}`);
    }

    for (const document of data ?? []) {
      const expenseId = document.expense_id as string | null;
      if (!expenseId) continue;

      (lookup[expenseId] ??= []).push({
        fileName: String(document.file_name),
        sha256: String(document.sha256),
      });
    }
  }

  return lookup;
}

/** jsPDF is large, so it is only fetched when a report is actually downloaded. */
async function downloadReportPdf(report: GeneratedReport) {
  const { downloadReportPdf: download } = await import("@/lib/reportPdf");
  download(report);
}

export default function ReportsPage() {
  const router = useRouter();
  const toast = useToast();
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [currentStep, setCurrentStep] = useState(1);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedReports, setGeneratedReports] = useState<
    GeneratedReport[] | null
  >(null);
  const [sourceLinkOptions, setSourceLinkOptions] =
    useState<SourceLinkOptions | null>(null);
  const [savingArchiveKind, setSavingArchiveKind] =
    useState<ReportKind | null>(null);
  const [linkSelections, setLinkSelections] = useState<
    Record<string, { projectIds: number[]; expenseIds: string[] }>
  >({});
  const [archivedReports, setArchivedReports] = useState<ArchivedReport[]>([]);
  const [isLoadingArchived, setIsLoadingArchived] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [archiveFilters, setArchiveFilters] = useState({
    reportKind: "",
    periodStart: "",
    periodEnd: "",
  });

  // Step 1: Report Selection
  const [selectedReports, setSelectedReports] = useState<string[]>([
    "liquidation",
  ]);

  // Step 2: Date Range
  const [periodPreset, setPeriodPreset] =
    useState<ReportPeriodPreset>("custom");
  const [periodCalendar, setPeriodCalendar] = useState<ReportPeriodCalendar>(
    () => calendarFromDate(manilaCalendarToday()),
  );
  const [customRange, setCustomRange] = useState<ReportDateRange>(() =>
    defaultCustomRange(),
  );
  const [dateRange, setDateRange] = useState<ReportDateRange>(() =>
    defaultCustomRange(),
  );

  // Step 3: Filters
  const [filters, setFilters] = useState({
    category: "",
    project: "",
    includeReceipts: true,
  });

  useEffect(() => {
    const fetchUserProfile = async () => {
      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          console.error("No active user session found.");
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

        if (profileData) {
          if (
            !["SK_Chairperson", "SK_Treasurer"].includes(profileData.role_type)
          ) {
            console.warn(
              "Unauthorized access: Only SK officials can generate reports.",
            );
            router.push("/unauthorized");
            return;
          }

          const profile = {
            id: profileData.id,
            username: profileData.username,
            full_name: profileData.full_name || profileData.username,
            role_type: profileData.role_type,
            barangay: profileData.barangay || "No Barangay Assigned",
            email: profileData.email,
            approval_status: profileData.approval_status,
          };

          setCurrentUser(profile as UserAccount);
        }
      } catch (err) {
        console.error("Unexpected error loading profile:", err);
      } finally {
        setIsLoading(false);
      }
    };

    fetchUserProfile();
  }, [router]);

  const loadArchivedReports = async (filters = archiveFilters) => {
    setIsLoadingArchived(true);
    setArchiveError(null);

    try {
      const params = new URLSearchParams();
      if (filters.reportKind) params.set("report_kind", filters.reportKind);
      if (filters.periodStart) params.set("period_start", filters.periodStart);
      if (filters.periodEnd) params.set("period_end", filters.periodEnd);
      const query = params.toString();

      const response = await fetch(
        `/api/report-archives${query ? `?${query}` : ""}`,
        { cache: "no-store", credentials: "same-origin" },
      );
      const body = (await response.json().catch(() => null)) as {
        data?: ArchivedReport[];
        error?: string;
      } | null;

      if (!response.ok) {
        throw new Error(body?.error || "Failed to load archived reports.");
      }

      setArchivedReports(Array.isArray(body?.data) ? body.data : []);
    } catch (err) {
      setArchivedReports([]);
      setArchiveError(
        err instanceof Error
          ? err.message
          : "Failed to load archived reports.",
      );
    } finally {
      setIsLoadingArchived(false);
    }
  };

  useEffect(() => {
    if (!currentUser) return;
    void loadArchivedReports(archiveFilters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, archiveFilters]);

  const toggleReportSelection = (reportId: string) => {
    const template = REPORT_TEMPLATES.find((t) => t.id === reportId);
    if (template?.required) return;

    setSelectedReports((prev) =>
      prev.includes(reportId)
        ? prev.filter((id) => id !== reportId)
        : [...prev, reportId],
    );
  };

  const nextStep = () => {
    if (currentStep < 3) {
      setCurrentStep((prev) => prev + 1);
    }
  };

  const prevStep = () => {
    if (currentStep > 1) {
      setCurrentStep((prev) => prev - 1);
    }
  };

  const validateCurrentStep = () => {
    switch (currentStep) {
      case 1:
        return selectedReports.length > 0;
      case 2:
        return (
          periodPreset !== "custom" ||
          isValidCustomRange(dateRange.startDate, dateRange.endDate)
        );
      case 3:
        return true; // Filters are optional
      default:
        return false;
    }
  };

  const selectPeriodPreset = (preset: ReportPeriodPreset) => {
    setPeriodPreset(preset);
    setDateRange(
      resolveReportDateRange(preset, periodCalendar, customRange),
    );
  };

  const updatePeriodCalendar = (patch: Partial<ReportPeriodCalendar>) => {
    const next = { ...periodCalendar, ...patch };
    setPeriodCalendar(next);
    if (periodPreset !== "custom") {
      setDateRange(presetDateRange(periodPreset, next));
    }
  };

  const updateCustomRange = (patch: Partial<ReportDateRange>) => {
    const next = { ...customRange, ...patch };
    setCustomRange(next);
    setDateRange(next);
  };

  const generateReports = async () => {
    if (!currentUser) {
      toast.error("Your profile is still loading. Try again in a moment.");
      return;
    }

    setIsGenerating(true);
    setGeneratedReports(null);

    try {
      const params = new URLSearchParams({
        limit: "500",
        from: dateRange.startDate,
        to: dateRange.endDate,
      });
      const response = await fetch(`/api/records?${params.toString()}`, {
        cache: "no-store",
        credentials: "same-origin",
      });
      const body = (await response.json().catch(() => null)) as {
        data?: LedgerRecord[];
        error?: string;
      } | null;

      if (!response.ok) {
        throw new Error(body?.error || "Failed to load ledger records.");
      }

      const records = Array.isArray(body?.data) ? body.data : [];

      let receivedFunds: ReceivedFundEntry[] = [];
      let receivedFundsTruncated = false;
      if (selectedReports.includes("financial-summary")) {
        const funds = await loadReportReceivedFunds(
          dateRange.startDate,
          dateRange.endDate,
        );
        receivedFunds = funds.entries;
        receivedFundsTruncated = funds.truncated;
      }

      let receipts: ReceiptLookup = {};
      if (filters.includeReceipts) {
        const expenseIds = [
          ...new Set(
            records
              .filter(
                (record) =>
                  record.record_type === "expense" &&
                  typeof record.id === "string",
              )
              .map((record) => record.id as string),
          ),
        ];

        if (expenseIds.length > 0) {
          receipts = await fetchReceiptsByExpense(expenseIds);
        }
      }

      const meta: ReportMeta = {
        barangay: currentUser.barangay,
        periodStart: dateRange.startDate,
        periodEnd: dateRange.endDate,
        generatedBy: currentUser.full_name,
        generatedAt: new Date().toISOString(),
        includeReceipts: filters.includeReceipts,
      };

      const reports = selectedReports.map((kind) =>
        buildReport(kind as ReportKind, records, receipts, meta, {
          receivedFunds,
          receivedFundsTruncated,
        }),
      );

      const expenseRows = records.filter(
        (record) =>
          record.record_type === "expense" && typeof record.id === "string",
      );
      const projectIds = new Set<number>();
      for (const record of records) {
        if (
          record.record_type === "expense" &&
          record.project_id !== null &&
          record.project_id !== undefined &&
          /^[1-9]\d*$/.test(String(record.project_id))
        ) {
          projectIds.add(Number(record.project_id));
        }
      }

      setSourceLinkOptions({
        projects: [...projectIds].map((id) => ({
          id,
          label: `Project #${id}`,
        })),
        expenses: expenseRows.map((record) => ({
          id: record.id as string,
          label: `${String(record.dv_number ?? record.reference_number ?? record.id)} — ${String(record.payee ?? "Expense")} (₱${formatPesos(Number(record.amount) || 0)})`,
        })),
      });
      setLinkSelections({});
      setGeneratedReports(reports);
      toast.success(
        `Generated ${reports.length} report${reports.length === 1 ? "" : "s"}. Download ${reports.length === 1 ? "it" : "them"} below.`,
      );
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Failed to generate reports.";
      toast.error(message);
    } finally {
      setIsGenerating(false);
    }
  };

  const toggleProjectLink = (kind: ReportKind, id: number) => {
    setLinkSelections((prev) => {
      const current = prev[kind] ?? { projectIds: [], expenseIds: [] };
      return {
        ...prev,
        [kind]: {
          ...current,
          projectIds: current.projectIds.includes(id)
            ? current.projectIds.filter((value) => value !== id)
            : [...current.projectIds, id],
        },
      };
    });
  };

  const toggleExpenseLink = (kind: ReportKind, id: string) => {
    setLinkSelections((prev) => {
      const current = prev[kind] ?? { projectIds: [], expenseIds: [] };
      return {
        ...prev,
        [kind]: {
          ...current,
          expenseIds: current.expenseIds.includes(id)
            ? current.expenseIds.filter((value) => value !== id)
            : [...current.expenseIds, id],
        },
      };
    });
  };

  const saveReportArchive = async (report: GeneratedReport) => {
    if (!currentUser) {
      toast.error("Your profile is still loading. Try again in a moment.");
      return;
    }

    setSavingArchiveKind(report.kind);

    try {
      let bytes: ArrayBuffer;
      try {
        const { buildReportPdf } = await import("@/lib/reportPdf");
        bytes = buildReportPdf(report).output("arraybuffer") as ArrayBuffer;
      } catch (err) {
        console.error("Failed to build report PDF.", err);
        throw new Error("Failed to build the PDF file. Try again.");
      }

      const fileName = reportFileName(
        report.kind,
        report.meta.barangay,
        report.meta.periodStart,
        report.meta.periodEnd,
      );
      const form = new FormData();
      form.append(
        "file",
        new File([bytes], fileName, { type: "application/pdf" }),
      );
      form.append("report_kind", report.kind);
      form.append("period_start", report.meta.periodStart);
      form.append("period_end", report.meta.periodEnd);
      form.append("include_receipts", String(report.meta.includeReceipts));

      const links = linkSelections[report.kind] ?? {
        projectIds: [],
        expenseIds: [],
      };
      for (const projectId of links.projectIds) {
        form.append("project_ids", String(projectId));
      }
      for (const expenseId of links.expenseIds) {
        form.append("expense_ids", expenseId);
      }

      const response = await fetch("/api/report-archives", {
        method: "POST",
        body: form,
        credentials: "same-origin",
      });
      const body = (await response.json().catch(() => null)) as {
        data?: { id?: string };
        error?: string;
      } | null;

      if (!response.ok || !body?.data?.id) {
        throw new Error(
          body?.error || "Failed to save the report to the private vault.",
        );
      }

      toast.success("Report saved to the private vault.");
      await loadArchivedReports();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Failed to save the report to the private vault.",
      );
    } finally {
      setSavingArchiveKind(null);
    }
  };

  if (isLoading) return <LogoLoader />;

  return (
    <div className="flex min-h-screen flex-col lg:flex-row gap-4 bg-background p-4 selection:bg-tertiary selection:text-primary">
      {currentUser && (
        <SideBar
          userName={currentUser.full_name}
          roleType={currentUser.role_type}
          barangay={currentUser.barangay}
        />
      )}

      <main className="min-w-0 flex-1 space-y-6 py-2 animate-fadein">
        <TopBar
          userName={currentUser?.full_name ?? "SK Official"}
          userEmail={currentUser?.email}
          hideSearch
        />

        <PageHeader
          eyebrow="SK Officials"
          title="Report Generator"
          subtitle="COA-compliant automated reporting."
          actions={
            <div className="flex items-center gap-2 rounded-2xl border border-border bg-white px-3 py-2 shadow-sm">
              {[1, 2, 3].map((step) => (
                <div key={step} className="flex items-center">
                  <div
                    className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${
                      step <= currentStep
                        ? "bg-primary text-white"
                        : "bg-secondary text-secondary-foreground"
                    }`}
                  >
                    {step}
                  </div>
                  {step < 3 && (
                    <ChevronRight className="mx-1 h-4 w-4 text-secondary-foreground/50" />
                  )}
                </div>
              ))}
            </div>
          }
        />

        {/* STEP 1: REPORT SELECTION */}
        {currentStep === 1 && (
          <div className="space-y-6 animate-fadein">
            <div className="text-center mb-4">
              <h2 className="text-2xl font-bold tracking-tight text-primary-foreground">
                Select Reports
              </h2>
              <p className="mt-1 text-sm text-secondary-foreground">
                Choose which COA-compliant reports to generate
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {REPORT_TEMPLATES.map((template) => (
                <div
                  key={template.id}
                  onClick={() => toggleReportSelection(template.id)}
                  className={`cursor-pointer rounded-3xl border-2 p-6 transition-all ${
                    selectedReports.includes(template.id)
                      ? "border-primary bg-primary/5"
                      : "border-border bg-white hover:border-secondary-foreground/30"
                  }`}
                >
                  <div className="flex items-start gap-4">
                    <div
                      className={`rounded-xl p-2 ${
                        selectedReports.includes(template.id)
                          ? "bg-primary text-white"
                          : "bg-secondary text-secondary-foreground"
                      }`}
                    >
                      {template.icon}
                    </div>
                    <div className="flex-1">
                      <div className="mb-2 flex items-center gap-2">
                        <h3 className="font-bold text-primary-foreground">
                          {template.name}
                        </h3>
                        {template.required && (
                          <span className="rounded-full bg-danger/10 px-2 py-1 text-xs font-bold text-danger">
                            Required
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-secondary-foreground">
                        {template.description}
                      </p>
                    </div>
                    {selectedReports.includes(template.id) && (
                      <CheckCircle2 className="h-5 w-5 text-primary" />
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* STEP 2: DATE RANGE */}
        {currentStep === 2 && (
          <div className="space-y-6 animate-fadein">
            <div className="text-center mb-4">
              <h2 className="text-2xl font-bold tracking-tight text-primary-foreground">
                Select Date Range
              </h2>
              <p className="mt-1 text-sm text-secondary-foreground">
                Specify the reporting period
              </p>
            </div>

            <Card className="mx-auto max-w-md">
              <div className="space-y-6">
                <div className="space-y-2">
                  <label
                    htmlFor="report-period-preset"
                    className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                  >
                    Reporting Period
                  </label>
                  <select
                    id="report-period-preset"
                    value={periodPreset}
                    onChange={(event) =>
                      selectPeriodPreset(
                        event.target.value as ReportPeriodPreset,
                      )
                    }
                    className={selectClass}
                  >
                    {REPORT_PERIOD_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-secondary-foreground">
                    Presets only fill the start and end dates. They are not
                    official templates or legal deadlines.
                  </p>
                </div>

                {periodPreset !== "custom" && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <label
                        htmlFor="report-period-year"
                        className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                      >
                        Year
                      </label>
                      <input
                        id="report-period-year"
                        type="number"
                        min={1000}
                        max={9999}
                        step={1}
                        value={periodCalendar.year}
                        onChange={(event) => {
                          const year = Number(event.target.value);
                          if (
                            Number.isInteger(year) &&
                            year >= 1000 &&
                            year <= 9999
                          ) {
                            updatePeriodCalendar({ year });
                          }
                        }}
                        className={selectClass}
                      />
                    </div>

                    {periodPreset === "monthly" && (
                      <div className="space-y-2">
                        <label
                          htmlFor="report-period-month"
                          className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                        >
                          Month
                        </label>
                        <select
                          id="report-period-month"
                          value={periodCalendar.month}
                          onChange={(event) =>
                            updatePeriodCalendar({
                              month: Number(event.target.value),
                            })
                          }
                          className={selectClass}
                        >
                          {MONTH_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {periodPreset === "quarterly" && (
                      <div className="space-y-2">
                        <label
                          htmlFor="report-period-quarter"
                          className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                        >
                          Quarter
                        </label>
                        <select
                          id="report-period-quarter"
                          value={periodCalendar.quarter}
                          onChange={(event) =>
                            updatePeriodCalendar({
                              quarter: Number(event.target.value),
                            })
                          }
                          className={selectClass}
                        >
                          {QUARTER_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {periodPreset === "semi-annual" && (
                      <div className="space-y-2">
                        <label
                          htmlFor="report-period-half"
                          className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                        >
                          Half-year
                        </label>
                        <select
                          id="report-period-half"
                          value={periodCalendar.half}
                          onChange={(event) =>
                            updatePeriodCalendar({
                              half: Number(event.target.value),
                            })
                          }
                          className={selectClass}
                        >
                          {HALF_YEAR_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <label
                    htmlFor="report-period-start"
                    className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                  >
                    Start Date
                  </label>
                  <div className="relative">
                    <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                      <Calendar className="h-5 w-5 text-secondary-foreground" />
                    </div>
                    <input
                      id="report-period-start"
                      type="date"
                      value={dateRange.startDate}
                      disabled={periodPreset !== "custom"}
                      onChange={(e) =>
                        updateCustomRange({ startDate: e.target.value })
                      }
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="report-period-end"
                    className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                  >
                    End Date
                  </label>
                  <div className="relative">
                    <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                      <Calendar className="h-5 w-5 text-secondary-foreground" />
                    </div>
                    <input
                      id="report-period-end"
                      type="date"
                      value={dateRange.endDate}
                      disabled={periodPreset !== "custom"}
                      onChange={(e) =>
                        updateCustomRange({ endDate: e.target.value })
                      }
                      className={inputClass}
                    />
                  </div>
                </div>

                {periodPreset !== "custom" && (
                  <p className="text-xs text-secondary-foreground">
                    Preset dates are read-only. Choose Custom dates to edit
                    them.
                  </p>
                )}

                {periodPreset === "custom" &&
                  dateRange.startDate &&
                  dateRange.endDate &&
                  dateRange.startDate > dateRange.endDate && (
                    <div className="flex items-center gap-2 rounded-xl border border-danger/30 bg-danger/10 p-3">
                      <AlertCircle className="h-5 w-5 text-danger" />
                      <p className="text-sm font-medium text-danger">
                        Start date cannot be after end date
                      </p>
                    </div>
                  )}
              </div>
            </Card>
          </div>
        )}

        {/* STEP 3: FILTERS & GENERATE */}
        {currentStep === 3 && (
          <div className="space-y-6 animate-fadein">
            <div className="text-center mb-4">
              <h2 className="text-2xl font-bold tracking-tight text-primary-foreground">
                Review & Generate
              </h2>
              <p className="mt-1 text-sm text-secondary-foreground">
                Configure filters and generate your reports
              </p>
            </div>

            {/* SUMMARY */}
            <div className="rounded-3xl border border-border bg-secondary/40 p-6">
              <h3 className="mb-4 font-bold text-primary-foreground">
                Report Summary
              </h3>
              <div className="space-y-2 text-sm text-secondary-foreground">
                <p>
                  <span className="font-semibold text-primary-foreground">
                    Reports:
                  </span>{" "}
                  {selectedReports
                    .map(
                      (id) => REPORT_TEMPLATES.find((t) => t.id === id)?.name,
                    )
                    .join(", ")}
                </p>
                <p>
                  <span className="font-semibold text-primary-foreground">
                    Period:
                  </span>{" "}
                  {dateRange.startDate} to {dateRange.endDate}
                </p>
                <p>
                  <span className="font-semibold text-primary-foreground">
                    Generated by:
                  </span>{" "}
                  {currentUser?.full_name}
                </p>
              </div>
            </div>

            {/* OPTIONAL FILTERS */}
            <Card>
              <CardHeader
                eyebrow="Optional"
                title="Filters"
              />
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    id="includeReceipts"
                    checked={filters.includeReceipts}
                    onChange={(e) =>
                      setFilters((prev) => ({
                        ...prev,
                        includeReceipts: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
                  />
                  <label
                    htmlFor="includeReceipts"
                    className="text-sm font-medium text-primary-foreground"
                  >
                    Include digital receipt attachments
                  </label>
                </div>
              </div>
            </Card>

            {/* GENERATE BUTTON */}
            <div className="flex justify-center pt-2">
              <button
                onClick={generateReports}
                disabled={isGenerating}
                className="flex items-center gap-3 rounded-xl bg-primary px-8 py-4 text-sm font-bold text-white shadow-[0_6px_16px_-6px_rgba(1,56,168,0.5)] transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-secondary-foreground/30"
              >
                {isGenerating ? (
                  <div className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                ) : (
                  <Download size={18} />
                )}
                {isGenerating
                  ? "Generating Reports..."
                  : "Generate COA Reports"}
              </button>
            </div>

            {/* GENERATED DOWNLOADS */}
            {generatedReports && (
              <Card>
                <CardHeader eyebrow="Ready to file" title="Generated reports" />
                <div className="space-y-3">
                  {generatedReports.map((report) => {
                    const summary =
                      report.kind === "liquidation"
                        ? `${report.rows.length} expense row${report.rows.length === 1 ? "" : "s"} • ₱${formatPesos(report.totalCentavos)} total${report.missingReceipts ? ` • ${report.missingReceipts} without receipts` : ""}`
                        : `Utilization ${formatPercent(report.totals.utilization)} • ₱${formatPesos(report.totals.expenseCentavos)} expenses • ₱${formatPesos(report.totals.remainingCentavos)} remaining • Recorded Funds Received ₱${formatPesos(report.totals.receivedFundsCentavos)}`;

                    const links = linkSelections[report.kind] ?? {
                      projectIds: [],
                      expenseIds: [],
                    };

                    return (
                      <div
                        key={report.kind}
                        className="space-y-3 rounded-2xl border border-border p-4"
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <p className="font-bold text-primary-foreground">
                              {REPORT_KIND_LABELS[report.kind]}
                            </p>
                            <p className="text-xs text-secondary-foreground">
                              {summary}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => void downloadReportPdf(report)}
                              className="flex items-center justify-center gap-2 rounded-xl border border-primary px-4 py-2 text-sm font-bold text-primary transition-colors hover:bg-primary hover:text-white"
                            >
                              <Download size={16} />
                              Download PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => void saveReportArchive(report)}
                              disabled={savingArchiveKind !== null}
                              className="flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-secondary-foreground/30"
                            >
                              {savingArchiveKind === report.kind ? (
                                <Loader2 size={16} className="animate-spin" />
                              ) : (
                                <Archive size={16} />
                              )}
                              {savingArchiveKind === report.kind
                                ? "Saving..."
                                : "Save to vault"}
                            </button>
                          </div>
                        </div>

                        {sourceLinkOptions &&
                        (sourceLinkOptions.projects.length > 0 ||
                          sourceLinkOptions.expenses.length > 0) ? (
                          <details className="rounded-xl border border-border bg-secondary/30 p-3">
                            <summary className="cursor-pointer text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                              Optional record links ({links.projectIds.length + links.expenseIds.length} selected)
                            </summary>
                            <p className="mt-1 text-[10px] text-secondary-foreground">
                              Only link records that are source records of this report. Links are optional and must belong to your barangay.
                            </p>
                            {sourceLinkOptions.projects.length > 0 ? (
                              <div className="mt-3">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                                  Projects
                                </p>
                                <div className="mt-1 flex flex-wrap gap-2">
                                  {sourceLinkOptions.projects.map((project) => (
                                    <label
                                      key={project.id}
                                      className="flex items-center gap-1.5 rounded-lg border border-border bg-white px-2 py-1 text-[11px] text-primary-foreground"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={links.projectIds.includes(project.id)}
                                        onChange={() =>
                                          toggleProjectLink(report.kind, project.id)
                                        }
                                      />
                                      {project.label}
                                    </label>
                                  ))}
                                </div>
                              </div>
                            ) : null}
                            {sourceLinkOptions.expenses.length > 0 ? (
                              <div className="mt-3">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                                  Expenses
                                </p>
                                <div className="mt-1 max-h-40 space-y-1 overflow-y-auto">
                                  {sourceLinkOptions.expenses.slice(0, 100).map((expense) => (
                                    <label
                                      key={expense.id}
                                      className="flex items-center gap-1.5 text-[11px] text-primary-foreground"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={links.expenseIds.includes(expense.id)}
                                        onChange={() =>
                                          toggleExpenseLink(report.kind, expense.id)
                                        }
                                      />
                                      <span className="truncate">{expense.label}</span>
                                    </label>
                                  ))}
                                </div>
                                {sourceLinkOptions.expenses.length > 100 ? (
                                  <p className="mt-1 text-[10px] text-secondary-foreground">
                                    Showing the first 100 expenses in this period.
                                  </p>
                                ) : null}
                              </div>
                            ) : null}
                          </details>
                        ) : null}
                      </div>
                    );
                  })}

                  {generatedReports.some((report) => report.truncated) && (
                    <p className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs font-medium text-danger">
                      The selected period has 500 or more ledger records. Reports
                      cover only the 500 most recent records; narrow the date range
                      for a complete filing.
                    </p>
                  )}

                  {generatedReports.some(
                    (report) =>
                      report.kind === "financial-summary" &&
                      report.receivedFundsTruncated,
                  ) && (
                    <p className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs font-medium text-danger">
                      The selected period has 500 or more saved funds-received
                      entries. Recorded Funds Received covers only 500 entries;
                      narrow the date range for a complete filing.
                    </p>
                  )}

                  <p className="text-xs text-secondary-foreground">
                    Files are generated locally from ledger data for your barangay.
                    Recorded Funds Received uses saved funds-received entries for
                    the selected period and is not added to any other total.
                    Download them, or save a copy to the private vault. Archived
                    reports record the generated file; they are not an official COA
                    approval.
                  </p>
                </div>
              </Card>
            )}
          </div>
        )}

        {/* NAVIGATION BUTTONS */}
        <div className="flex items-center justify-between border-t border-border pt-6">
          <button
            onClick={prevStep}
            disabled={currentStep === 1}
            className="font-medium text-secondary-foreground transition-colors hover:text-primary-foreground disabled:text-secondary-foreground/40"
          >
            Previous
          </button>

          <div className="text-sm text-secondary-foreground">
            Step {currentStep} of 3
          </div>

          {currentStep < 3 ? (
            <button
              onClick={nextStep}
              disabled={!validateCurrentStep()}
              className="rounded-xl bg-primary px-6 py-2 font-medium text-white transition-colors hover:bg-primary/90 disabled:bg-secondary-foreground/30"
            >
              Next
            </button>
          ) : (
            <div />
          )}
        </div>

        {/* ARCHIVED REPORTS */}
        <Card>
          <CardHeader
            eyebrow="Private vault"
            title="Archived reports"
            subtitle="Generated report PDFs saved for your barangay"
          />
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label
                htmlFor="archive-kind-filter"
                className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
              >
                Report type
              </label>
              <select
                id="archive-kind-filter"
                value={archiveFilters.reportKind}
                onChange={(event) =>
                  setArchiveFilters((prev) => ({
                    ...prev,
                    reportKind: event.target.value,
                  }))
                }
                className="mt-1 rounded-xl border border-border bg-white px-3 py-2 text-xs font-semibold text-primary-foreground"
              >
                <option value="">All types</option>
                <option value="liquidation">Liquidation Report</option>
                <option value="financial-summary">Financial Summary</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="archive-start-filter"
                className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
              >
                Period start
              </label>
              <input
                id="archive-start-filter"
                type="date"
                value={archiveFilters.periodStart}
                onChange={(event) =>
                  setArchiveFilters((prev) => ({
                    ...prev,
                    periodStart: event.target.value,
                  }))
                }
                className="mt-1 rounded-xl border border-border bg-white px-3 py-2 text-xs font-semibold text-primary-foreground"
              />
            </div>
            <div>
              <label
                htmlFor="archive-end-filter"
                className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
              >
                Period end
              </label>
              <input
                id="archive-end-filter"
                type="date"
                value={archiveFilters.periodEnd}
                onChange={(event) =>
                  setArchiveFilters((prev) => ({
                    ...prev,
                    periodEnd: event.target.value,
                  }))
                }
                className="mt-1 rounded-xl border border-border bg-white px-3 py-2 text-xs font-semibold text-primary-foreground"
              />
            </div>
            <button
              type="button"
              onClick={() =>
                setArchiveFilters({ reportKind: "", periodStart: "", periodEnd: "" })
              }
              className="rounded-xl border border-border px-3 py-2 text-xs font-bold text-secondary-foreground hover:bg-secondary"
            >
              Clear filters
            </button>
          </div>

          <div className="mt-4 space-y-2">
            {isLoadingArchived ? (
              <p className="flex items-center gap-2 py-4 text-xs text-secondary-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Loading archived reports…
              </p>
            ) : archiveError ? (
              <p className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs font-medium text-danger">
                {archiveError}
              </p>
            ) : archivedReports.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-3 text-xs text-secondary-foreground">
                No archived reports match these filters.
              </p>
            ) : (
              archivedReports.map((archive) => (
                <div
                  key={archive.id}
                  className="flex flex-col gap-2 rounded-xl border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-primary-foreground">
                      {REPORT_KIND_LABELS[archive.reportKind] ?? archive.reportKind}
                    </p>
                    <p className="text-[11px] text-secondary-foreground">
                      Period {archive.periodStart} to {archive.periodEnd} · Recorded{" "}
                      {new Date(archive.recordedAt).toLocaleString("en-PH")}
                    </p>
                    <p className="truncate text-[11px] text-secondary-foreground">
                      {archive.document?.fileName ?? "Report file"}
                      {archive.document
                        ? ` · SHA-256 ${archive.document.sha256.slice(0, 12)}…`
                        : ""}
                    </p>
                    {archive.links.projectIds.length > 0 ||
                    archive.links.expenseIds.length > 0 ? (
                      <p className="text-[10px] text-secondary-foreground">
                        Linked projects: {archive.links.projectIds.join(", ") || "none"} · Linked expenses: {archive.links.expenseIds.length}
                      </p>
                    ) : null}
                  </div>
                  <a
                    href={archive.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 rounded-lg border border-primary/20 bg-primary/5 px-3 py-1.5 text-center text-[10px] font-bold uppercase tracking-wider text-primary transition-colors hover:bg-primary/10"
                  >
                    View PDF
                  </a>
                </div>
              ))
            )}
          </div>
        </Card>
      </main>
    </div>
  );
}
