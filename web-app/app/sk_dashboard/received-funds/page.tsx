"use client";

import LogoLoader from "@/components/LogoLoader";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import SideBar from "@/components/dashboard/SideBar";
import PageHeader from "@/components/dashboard/ui/PageHeader";
import { Card, CardHeader } from "@/components/dashboard/ui/Card";
import { supabase } from "@/lib/supabase";
import { UserAccount } from "@/lib/useAuthStore";
import { useToast } from "@/lib/useToast";
import { canonicalizeBarangay } from "@/lib/batangasBarangays";
import { formatCentavosAsPeso } from "@/lib/money";
import { validateReceiptFile } from "@/lib/receipts";
import Select from "@/components/ui/Select";
import AmountPreview from "@/components/AmountPreview";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  FileText,
  Loader2,
  PhilippinePeso,
  Save,
  Upload,
  X,
} from "lucide-react";

interface ReceivedFundDocument {
  id: string;
  file_name: string;
  mime_type?: string | null;
  size_bytes?: number | null;
  sha256?: string | null;
  created_at?: string | null;
}

interface ReceivedFundEntry {
  id: string;
  barangay: string;
  received_date: string;
  source: string;
  amount_centavos: number;
  project_id: number | null;
  abyip_ppa_id: string | null;
  recorded_by: string;
  recorded_at: string;
  documents: ReceivedFundDocument[];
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

const EMPTY_OPTIONS: LinkOptions = { projects: [], abyip_ppas: [] };

const todayInManila = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

const inputClass =
  "w-full rounded-xl border border-border bg-white py-3 pl-10 pr-3 text-sm font-bold text-primary-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20";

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

export default function ReceivedFundsPage() {
  const router = useRouter();
  const toast = useToast();
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [entries, setEntries] = useState<ReceivedFundEntry[]>([]);
  const [totalCentavos, setTotalCentavos] = useState(0);
  const [options, setOptions] = useState<LinkOptions>(EMPTY_OPTIONS);
  const [isLoadingEntries, setIsLoadingEntries] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [receivedDate, setReceivedDate] = useState(todayInManila());
  const [source, setSource] = useState("");
  const [amount, setAmount] = useState("");
  const [projectId, setProjectId] = useState("");
  const [ppaId, setPpaId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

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
          profileData.role_type !== "SK_Treasurer" ||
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
        setIsLoadingEntries(true);
      })
      .then(() =>
        fetch("/api/received-funds", {
          cache: "no-store",
          credentials: "same-origin",
        }),
      )
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as {
          data?: ReceivedFundEntry[];
          meta?: { total_recorded_centavos?: number };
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
          throw new Error(body?.error || "Failed to load received-fund records.");
        }

        return body;
      })
      .then((body) => {
        if (!body) return;
        const loadedEntries = Array.isArray(body.data) ? body.data : [];
        setEntries(loadedEntries);
        setTotalCentavos(
          Number.isFinite(Number(body.meta?.total_recorded_centavos))
            ? Number(body.meta?.total_recorded_centavos)
            : 0,
        );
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
            : "Failed to load received-fund records.";
        setLoadError(message);
      })
      .finally(() => {
        setIsLoadingEntries(false);
      });
  }, [router]);

  useEffect(() => {
    if (currentUser) {
      void loadData();
    }
  }, [currentUser, loadData]);

  const handleFileChange = (selected: File | null) => {
    setFormError(null);
    if (!selected) {
      setFile(null);
      return;
    }

    const error = validateReceiptFile(selected);
    if (error) {
      setFile(null);
      setFormError(error);
      setFileInputKey((key) => key + 1);
      return;
    }

    setFile(selected);
  };

  const resetForm = () => {
    setReceivedDate(todayInManila());
    setSource("");
    setAmount("");
    setProjectId("");
    setPpaId("");
    setFile(null);
    setFileInputKey((key) => key + 1);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (!file) {
      setFormError(
        "Attach an official receipt or other supporting document before saving.",
      );
      return;
    }

    const fileError = validateReceiptFile(file);
    if (fileError) {
      setFormError(fileError);
      return;
    }

    setIsSaving(true);
    try {
      const body = new FormData();
      body.append("received_date", receivedDate);
      body.append("source", source);
      body.append("amount", amount);
      if (projectId) body.append("project_id", projectId);
      if (ppaId) body.append("abyip_ppa_id", ppaId);
      body.append("file", file);

      const response = await fetch("/api/received-funds", {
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
        throw new Error(payload?.error || "Failed to save the received funds.");
      }

      toast.success("Received funds recorded with a supporting document.");
      resetForm();
      await loadData();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to save the received funds.";
      setFormError(message);
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  };

  const linkLabel = (entry: ReceivedFundEntry) => {
    const parts: string[] = [];

    if (entry.project_id != null) {
      const project = options.projects.find(
        (item) => String(item.id) === String(entry.project_id),
      );
      parts.push(
        project
          ? `Project: ${project.name} (${project.fiscal_year ?? "—"})`
          : `Project #${entry.project_id}`,
      );
    }

    if (entry.abyip_ppa_id) {
      const ppa = options.abyip_ppas.find(
        (item) => item.id === entry.abyip_ppa_id,
      );
      parts.push(
        ppa
          ? `ABYIP: ${ppa.reference_code} — ${ppa.title} (${ppa.budget_year})`
          : "ABYIP PPA",
      );
    }

    return parts.length > 0 ? parts.join(" • ") : "Not linked";
  };

  if (isLoading) return <LogoLoader />;

  return (
    <div className="flex min-h-screen flex-col lg:flex-row gap-4 dashboard-canvas p-4 selection:bg-tertiary selection:text-primary">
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
          title="Funds Received"
          subtitle="Record funds actually received by the SK with a private official receipt or supporting document."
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

        <Card>
          <CardHeader
            eyebrow="Record"
            title="Record Received Funds"
            subtitle="Entries are separate from fund allocations and expense receipts. This app does not move money or connect to a bank."
          />

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div className="space-y-2">
                <label
                  htmlFor="received-date"
                  className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                >
                  Received Date
                </label>
                <div className="relative">
                  <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                    <Calendar className="h-5 w-5 text-secondary-foreground" />
                  </div>
                  <input
                    id="received-date"
                    type="date"
                    value={receivedDate}
                    max={todayInManila()}
                    onChange={(event) => setReceivedDate(event.target.value)}
                    className={inputClass}
                    required
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="received-amount"
                  className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                >
                  Amount Received (PHP)
                </label>
                <div className="relative">
                  <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                    <PhilippinePeso className="h-5 w-5 text-secondary-foreground" />
                  </div>
                  <input
                    id="received-amount"
                    type="text"
                    inputMode="decimal"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    className={inputClass}
                    placeholder="0.00"
                    required
                  />
                </div>
                <AmountPreview value={amount} offChain />
              </div>

              <div className="space-y-2 md:col-span-2">
                <label
                  htmlFor="received-source"
                  className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                >
                  Source of Funds
                </label>
                <textarea
                  id="received-source"
                  value={source}
                  onChange={(event) => setSource(event.target.value)}
                  rows={2}
                  maxLength={500}
                  className="w-full resize-none rounded-xl border border-border bg-white px-3 py-3 text-sm font-medium text-primary-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                  placeholder="Example: Barangay council fund release, donor or LGU source"
                  required
                />
              </div>

              <div className="space-y-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                  Related Project (optional)
                </label>
                <Select value={projectId} onChange={setProjectId}>
                  <option value="">Not linked to a project</option>
                  {options.projects.map((project) => (
                    <option key={project.id} value={String(project.id)}>
                      {project.name}
                      {project.fiscal_year ? ` (${project.fiscal_year})` : ""}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                  Related ABYIP PPA (optional)
                </label>
                <Select value={ppaId} onChange={setPpaId}>
                  <option value="">Not linked to an ABYIP PPA</option>
                  {options.abyip_ppas.map((ppa) => (
                    <option key={ppa.id} value={ppa.id}>
                      {ppa.reference_code} — {ppa.title} ({ppa.budget_year})
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-2 md:col-span-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                  Official Receipt or Supporting Document
                </label>
                <div className="flex flex-col gap-3 rounded-xl border border-dashed border-border bg-secondary/30 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="shrink-0 rounded-lg bg-white p-2 text-secondary-foreground shadow-sm">
                      {file ? (
                        <FileText className="h-5 w-5" />
                      ) : (
                        <Upload className="h-5 w-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="break-all text-sm font-bold text-primary-foreground">
                        {file ? file.name : "No supporting document selected"}
                      </p>
                      <p className="text-xs text-secondary-foreground">
                        PDF, JPEG, PNG, or WebP up to 10 MB. Stored privately.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {file && (
                      <button
                        type="button"
                        onClick={() => {
                          setFile(null);
                          setFileInputKey((key) => key + 1);
                        }}
                        className="rounded-lg border border-border bg-white p-2 text-secondary-foreground transition hover:text-danger"
                        aria-label="Remove selected file"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                    <label className="cursor-pointer rounded-xl border border-primary px-4 py-2 text-xs font-bold text-primary transition hover:bg-primary hover:text-white">
                      Choose file
                      <input
                        key={fileInputKey}
                        type="file"
                        accept="application/pdf,image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(event) =>
                          handleFileChange(event.target.files?.[0] ?? null)
                        }
                      />
                    </label>
                  </div>
                </div>
              </div>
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
                    Save Received Funds
                  </>
                )}
              </button>
            </div>
          </form>
        </Card>

        <Card>
          <CardHeader
            eyebrow="Recorded total"
            title="Recorded Funds Received"
            subtitle="Calculated only from saved received-fund entries for this barangay. This is not a bank balance, cash on hand, or an official balance."
            action={
              <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
                {formatCentavosAsPeso(totalCentavos)}
              </span>
            }
          />

          {isLoadingEntries && entries.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-12 text-center">
              <Loader2 className="mb-3 h-8 w-8 animate-spin text-tertiary" />
              <p className="text-sm font-bold text-secondary-foreground">
                Loading received-fund records...
              </p>
            </div>
          ) : entries.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-12 text-center">
              <CheckCircle2 className="mb-3 h-10 w-10 text-secondary-foreground/30" />
              <p className="text-sm font-bold text-secondary-foreground">
                No funds received recorded yet
              </p>
              <p className="mt-1 text-xs text-secondary-foreground">
                Saved entries appear here with their supporting document.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                  <tr>
                    <th className="px-4 py-2.5">Received Date</th>
                    <th className="px-4 py-2.5">Source</th>
                    <th className="px-4 py-2.5">Amount</th>
                    <th className="px-4 py-2.5">Related Record</th>
                    <th className="px-4 py-2.5">Supporting Document</th>
                    <th className="px-4 py-2.5">Recorded At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {entries.map((entry) => (
                    <tr
                      key={entry.id}
                      className="transition-colors hover:bg-secondary/50"
                    >
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs font-semibold text-secondary-foreground">
                        {entry.received_date}
                      </td>
                      <td className="max-w-xs px-4 py-2.5">
                        <p className="whitespace-pre-wrap break-words font-bold text-primary-foreground">
                          {entry.source}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-black text-primary">
                        {formatCentavosAsPeso(Number(entry.amount_centavos))}
                      </td>
                      <td className="max-w-xs px-4 py-2.5 text-xs text-secondary-foreground">
                        {linkLabel(entry)}
                      </td>
                      <td className="px-4 py-2.5">
                        {entry.documents.length > 0 ? (
                          <div className="space-y-1">
                            {entry.documents.map((document) => (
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
                          <span className="text-xs font-medium text-danger">
                            No document linked
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs text-secondary-foreground">
                        {formatDateTime(entry.recorded_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </main>
    </div>
  );
}
