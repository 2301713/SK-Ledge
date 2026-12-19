'use client';

import LogoLoader from '@/components/LogoLoader';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Plus,
  FolderKanban,
  Tag,
  PhilippinePeso,
  Calendar,
  Wallet,
  CheckCircle2,
  Gavel,
  ExternalLink,
  ChevronRight,
  AlertTriangle,
  ShieldCheck,
  XCircle,
  BookOpen,
} from 'lucide-react';

import SideBar from '@/components/dashboard/SideBar';
import { supabase } from '@/lib/supabase';
import { UserAccount } from '@/lib/useAuthStore';
import {
  DEFAULT_PROJECT_CATEGORIES,
  fetchCategories,
} from '@/lib/categories';
import PageHeader from '@/components/dashboard/ui/PageHeader';
import { Card, CardHeader } from '@/components/dashboard/ui/Card';
import TablePager from '@/components/dashboard/ui/TablePager';
import StatCard from '@/components/dashboard/ui/StatCard';
import StatusBadge from '@/components/dashboard/ui/StatusBadge';
import { canonicalizeBarangay } from '@/lib/batangasBarangays';
import {
  isAcceptingBids,
  projectDisplayStatus,
  PROJECT_STATUS,
} from '@/lib/projectApproval';
import ProjectApprovalModal from '@/components/projects/ProjectApprovalModal';
import ProjectPlanLinkModal from '@/components/projects/ProjectPlanLinkModal';
import ProcurementMethodModal from '@/components/projects/ProcurementMethodModal';
import Select from '@/components/ui/Select';
import AmountPreview from '@/components/AmountPreview';
import { parsePesoInput } from '@/lib/money';
import {
  planDisplayLabel,
  type AbyipPpa,
  type CbydpObjective,
} from '@/lib/projectPlan';

interface Project {
  id: number;
  name: string;
  category: string;
  budget: number;
  status: string;
  location?: string;
  barangay?: string;
  is_open_for_bidding: boolean;
  bid_deadline?: string | null;
  winning_bid_id?: number | null;
  winning_bidder_name?: string | null;
  award_tx_hash?: string | null;
  approval_date?: string | null;
  approval_remarks?: string | null;
  rejection_date?: string | null;
  rejection_reason?: string | null;
  approval_document_id?: string | null;
  status_updated_at?: string | null;
  fiscal_year?: number | null;
  abyip_ppa_id?: string | null;
  approver?: { full_name?: string | null } | null;
}

const PAGE_SIZE = 5;

const inputClass =
  'w-full rounded-xl border border-border bg-white py-3 pl-10 pr-3 text-sm font-bold text-primary-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20';

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(
    amount,
  );

const formatDate = (value: string | null | undefined) =>
  value
    ? new Date(value).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '—';

export default function ProjectsPage() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [projects, setProjects] = useState<Project[]>([]);
  const [page, setPage] = useState(1);
  const [formData, setFormData] = useState({
    name: '',
    category: '',
    budget: '',
    fiscal_year: String(new Date().getFullYear()),
    abyip_ppa_id: '',
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [reviewProject, setReviewProject] = useState<Project | null>(null);
  const [linkProject, setLinkProject] = useState<Project | null>(null);
  const [methodProject, setMethodProject] = useState<Project | null>(null);
  const [ppas, setPpas] = useState<AbyipPpa[]>([]);
  const [objectives, setObjectives] = useState<CbydpObjective[]>([]);
  const [categories, setCategories] = useState<string[]>([
    ...DEFAULT_PROJECT_CATEGORIES,
  ]);

  useEffect(() => {
    let active = true;
    void fetchCategories('project').then((names) => {
      if (active) setCategories(names);
    });
    return () => {
      active = false;
    };
  }, []);

  const fetchProjects = async (assignedBarangay: string | null) => {
    // Projects are public for bidding, but this dashboard is barangay-scoped:
    // officials must only manage their own barangay's proposals.
    if (!assignedBarangay) {
      setProjects([]);
      return;
    }

    const { data, error } = await supabase
      .from('projects')
      .select('*, approver:profiles!projects_approved_by_fkey(full_name)')
      .eq('barangay', assignedBarangay)
      .order('id', { ascending: false });

    if (!error && data) {
      setProjects(data as Project[]);
      setPage(1);
    }
  };

  const fetchPlans = async () => {
    try {
      const response = await fetch('/api/plans', { method: 'GET' });
      if (!response.ok) return;
      const body = (await response.json()) as {
        data?: {
          cbydp_objectives?: CbydpObjective[];
          abyip_ppas?: AbyipPpa[];
        };
      };
      setObjectives(body.data?.cbydp_objectives ?? []);
      setPpas(body.data?.abyip_ppas ?? []);
    } catch (err) {
      console.error('Failed to load plan references:', err);
    }
  };

  useEffect(() => {
    const fetchUserProfile = async () => {
      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          console.error('No active user session found.');
          router.push('/login');
          return;
        }

        const { data: profileData, error: profileError } = await supabase
          .from('profiles')
          .select(
            'id, username, full_name, role_type, barangay, email, approval_status',
          )
          .eq('id', user.id)
          .single();

        if (profileError) {
          console.error('Error fetching profile:', profileError.message);
          return;
        }

        if (profileData) {
          // Project proposals, details, and bidding openness are owned by the
          // SK Chairperson. Financial controls belong to the SK Treasurer.
          if (profileData.role_type !== 'SK_Chairperson') {
            console.warn(
              'Unauthorized access: only the SK Chairperson can manage projects.',
            );
            router.push('/unauthorized');
            return;
          }

          setCurrentUser({
            id: profileData.id,
            username: profileData.username,
            full_name: profileData.full_name || profileData.username,
            role_type: profileData.role_type,
            barangay: profileData.barangay || 'No Barangay Assigned',
            email: profileData.email,
            approval_status: profileData.approval_status,
          });

          await fetchProjects(canonicalizeBarangay(profileData.barangay ?? ''));
          await fetchPlans();
        }
      } catch (err) {
        console.error('Unexpected error loading profile:', err);
      } finally {
        setIsLoading(false);
      }
    };

    fetchUserProfile();
  }, [router]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const barangay = canonicalizeBarangay(currentUser?.barangay ?? '');
    if (!barangay) {
      setFormError(
        'Your profile must have a valid canonical barangay before creating a project.',
      );
      return;
    }

    // The category select is a custom listbox, so the browser form validation
    // that a native <select required> provided is enforced here instead.
    if (!formData.category) {
      setFormError('Select a project category.');
      return;
    }

    const budgetYear = Number(formData.fiscal_year);
    if (!Number.isInteger(budgetYear) || budgetYear < 2000 || budgetYear > 2100) {
      setFormError('Budget Year must be a whole year from 2000 to 2100.');
      return;
    }

    const parsedBudget = parsePesoInput(formData.budget);
    if (!parsedBudget.ok) {
      setFormError(parsedBudget.error);
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formData.name,
          category: formData.category,
          budget: parsedBudget.centavos / 100,
          fiscal_year: budgetYear,
          abyip_ppa_id: formData.abyip_ppa_id || null,
        }),
      });

      let body: { error?: string } = {};
      try {
        body = (await response.json()) as { error?: string };
      } catch {
        // Keep the fallback message when the response is not JSON.
      }

      if (!response.ok) {
        setFormError(body.error || 'Failed to submit the project proposal.');
        return;
      }

      setFormData({
        name: '',
        category: '',
        budget: '',
        fiscal_year: String(new Date().getFullYear()),
        abyip_ppa_id: '',
      });
      await Promise.all([fetchProjects(barangay), fetchPlans()]);
    } catch (error) {
      console.error('Failed to create project:', error);
      setFormError('Failed to submit proposal: network request failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedPpa = formData.abyip_ppa_id
    ? ppas.find((ppa) => ppa.id === formData.abyip_ppa_id) ?? null
    : null;
  const selectedObjective =
    selectedPpa?.cbydp_objective_id != null
      ? objectives.find(
          (objective) => objective.id === selectedPpa.cbydp_objective_id,
        ) ?? null
      : null;
  const ppaById = new Map(ppas.map((ppa) => [ppa.id, ppa]));
  const objectiveById = new Map(
    objectives.map((objective) => [objective.id, objective]),
  );

  const totalBudget = projects.reduce((s, p) => s + Number(p.budget || 0), 0);
  const openForBidding = projects.filter(isAcceptingBids).length;
  const awardedCount = projects.filter((p) => p.status === 'Awarded').length;
  const totalPages = Math.max(1, Math.ceil(projects.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visibleProjects = projects.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  if (isLoading) return <LogoLoader />;

  if (!currentUser) return null;

  return (
    <div className="flex min-h-screen flex-col lg:flex-row gap-4 dashboard-canvas p-4 selection:bg-tertiary selection:text-primary">
      <SideBar
        userName={currentUser.full_name}
        roleType={currentUser.role_type}
        barangay={currentUser.barangay}
      />

      <main className="min-w-0 flex-1 space-y-6 py-2 animate-fadein">

        <PageHeader
          eyebrow="SK Officials"
          title="Projects Management"
          subtitle="Manage and propose SK projects across your barangay."
        />

        {/* STAT ROW */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 xl:gap-6">
          <StatCard
            label="Total Proposed Budget"
            value={formatCurrency(totalBudget)}
            icon={Wallet}
            variant="brand"
            trend={`${projects.length} total proposals`}
          />
          <StatCard
            label="Open for Bidding"
            value={openForBidding}
            icon={Gavel}
            accent="information"
            trend="Projects accepting vendor bids"
          />
          <StatCard
            label="Awarded Projects"
            value={awardedCount}
            icon={CheckCircle2}
            accent="success"
            trend={awardedCount > 0 ? 'On-chain award recorded' : 'No awards yet'}
          />
        </div>

        {/* CREATE PROJECT FORM */}
        <Card>
          <CardHeader
            eyebrow="New"
            title="Propose a New Project"
            subtitle="Submit a project proposal for your barangay."
          />

          <form onSubmit={handleCreateProject} className="space-y-6">
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <div className="space-y-2 md:col-span-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                  Project Name
                </label>
                <div className="relative">
                  <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                    <FolderKanban className="h-5 w-5 text-secondary-foreground" />
                  </div>
                  <input
                    type="text"
                    placeholder="e.g. Livelihood Training Program"
                    className={inputClass}
                    value={formData.name}
                    onChange={(e) =>
                      setFormData({ ...formData, name: e.target.value })
                    }
                    required
                  />
                </div>
                <p className="text-[11px] text-secondary-foreground">
                  Use the title shown on the proposal and official records.
                </p>
              </div>

              <div className="space-y-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                  Category
                </label>
                <div className="relative">
                  <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                    <Tag className="h-5 w-5 text-secondary-foreground" />
                  </div>
                  <Select
                    leading
                    value={formData.category}
                    onChange={(category) =>
                      setFormData({ ...formData, category })
                    }
                    required
                  >
                    <option value="" disabled>
                      Select category...
                    </option>
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="project-budget-year"
                  className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                >
                  Budget Year
                </label>
                <div className="relative">
                  <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                    <Calendar className="h-5 w-5 text-secondary-foreground" />
                  </div>
                  <input
                    id="project-budget-year"
                    type="number"
                    required
                    min={2000}
                    max={2100}
                    disabled={selectedPpa !== null}
                    value={formData.fiscal_year}
                    onChange={(e) =>
                      setFormData({ ...formData, fiscal_year: e.target.value })
                    }
                    className={`${inputClass} disabled:bg-secondary/60`}
                  />
                </div>
                {selectedPpa && (
                  <p className="text-[11px] text-secondary-foreground">
                    Set from the selected ABYIP PPA year (
                    {selectedPpa.budget_year}).
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="project-budget"
                  className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
                >
                  Budget (PHP)
                </label>
                <div className="relative">
                  <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                    <PhilippinePeso className="h-5 w-5 text-secondary-foreground" />
                  </div>
                  <input
                    id="project-budget"
                    type="text"
                    inputMode="decimal"
                    placeholder="0.00"
                    className={inputClass}
                    value={formData.budget}
                    onChange={(e) =>
                      setFormData({ ...formData, budget: e.target.value })
                    }
                    required
                  />
                </div>
                <AmountPreview
                  value={formData.budget}
                  offChain
                  storageUnit="pesos"
                />
              </div>

              <div className="space-y-2 md:col-span-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                  ABYIP PPA Reference (optional)
                </label>
                <div className="relative">
                  <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                    <BookOpen className="h-5 w-5 text-secondary-foreground" />
                  </div>
                  <Select
                    leading
                    value={formData.abyip_ppa_id}
                    onChange={(ppaId) => {
                      const ppa = ppaId
                        ? ppas.find((item) => item.id === ppaId) ?? null
                        : null;
                      setFormData({
                        ...formData,
                        abyip_ppa_id: ppaId,
                        fiscal_year: ppa
                          ? String(ppa.budget_year)
                          : formData.fiscal_year,
                      });
                    }}
                  >
                    <option value="">No plan link</option>
                    {ppas.map((ppa) => (
                      <option key={ppa.id} value={ppa.id}>
                        {planDisplayLabel(ppa)}
                      </option>
                    ))}
                  </Select>
                </div>
                {selectedPpa ? (
                  <p className="text-[11px] leading-relaxed text-secondary-foreground">
                    {selectedPpa.reference_code} — {selectedPpa.title} (
                    {selectedPpa.budget_year}). Budget Year must match this PPA.
                    {selectedObjective && (
                      <>
                        {" "}
                        CBYDP objective: {selectedObjective.objective} (
                        {selectedObjective.target_start_year}–
                        {selectedObjective.target_end_year}).
                      </>
                    )}
                  </p>
                ) : (
                  <p className="text-[11px] leading-relaxed text-secondary-foreground">
                    Optional. Leave unlinked for legacy records or when no
                    matching plan entry exists. New plan references can be
                    added in the{' '}
                    <Link
                      href="/sk_dashboard/plans"
                      className="font-bold text-primary hover:underline"
                    >
                      Plan Register
                    </Link>
                    .
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-2xl border border-border bg-secondary/40 px-4 py-3">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <p className="text-xs leading-relaxed text-secondary-foreground">
                New proposals start as <strong>Proposed</strong>. The SK
                Chairperson records the SK Council&apos;s decision after the
                Secretary prepares the minutes and resolution and the
                Chairperson approves those documents. Bidding stays disabled
                until the recorded outcome is Approved. SK-Ledge does not
                verify the vote or meeting.
              </p>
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

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-bold tracking-wide text-white shadow-[0_6px_16px_-6px_rgba(1,56,168,0.5)] transition-all hover:bg-primary/90 hover:shadow-lg hover:shadow-primary/20 active:scale-95 disabled:opacity-50 md:w-auto"
            >
              <Plus className="h-4 w-4" />
              {submitting ? 'Submitting...' : 'Submit Proposal'}
            </button>
          </form>
        </Card>

        {/* PROJECTS LIST */}
        <Card className="overflow-hidden p-0">
          <div className="border-b border-border px-6 py-5">
            <CardHeader
              eyebrow="Portfolio"
              title="Projects"
              subtitle="Review project records, recorded SK Council decisions, and next actions."
              className="mb-0"
            />
          </div>
          <div className="divide-y divide-border">
          {visibleProjects.map((project) => {
            const linkedPpa = project.abyip_ppa_id
              ? ppaById.get(project.abyip_ppa_id) ?? null
              : null;
            const linkedObjective = linkedPpa?.cbydp_objective_id
              ? objectiveById.get(linkedPpa.cbydp_objective_id) ?? null
              : null;
            return (
            <article
              key={project.id}
              className="px-5 py-3.5 transition-colors hover:bg-secondary/20 sm:px-6"
            >
              <div className="flex flex-col gap-2.5">
                <div className="min-w-0">
                  <h3 className="break-words text-sm font-bold tracking-tight text-primary-foreground">
                    {project.name}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-secondary-foreground">
                    <span>{project.category}</span>
                    <span aria-hidden="true">•</span>
                    <span>{formatCurrency(project.budget || 0)}</span>
                    {project.fiscal_year != null && (
                      <>
                        <span aria-hidden="true">•</span>
                        <span>Budget Year {project.fiscal_year}</span>
                      </>
                    )}
                    {project.location && (
                      <>
                        <span aria-hidden="true">•</span>
                        <span className="break-words">{project.location}</span>
                      </>
                    )}
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <StatusBadge
                      status={projectDisplayStatus(project)}
                      showDot
                    />
                    {isAcceptingBids(project) && project.bid_deadline && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-pending/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-pending">
                        <Calendar className="h-3 w-3" />
                        Deadline: {formatDate(project.bid_deadline)}
                      </span>
                    )}
                  </div>

                  {linkedPpa ? (
                    <div className="mt-2 rounded-lg border border-border bg-secondary/40 px-3 py-1.5 text-[11px] leading-relaxed">
                      <p className="flex items-start gap-1.5 font-bold text-primary-foreground">
                        <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                        <span>
                          ABYIP: {linkedPpa.reference_code} — {linkedPpa.title} (
                          {linkedPpa.budget_year})
                        </span>
                      </p>
                      {linkedObjective && (
                        <p className="mt-1 text-secondary-foreground">
                          CBYDP: {linkedObjective.youth_development_concern} —{' '}
                          {linkedObjective.objective} (
                          {linkedObjective.target_start_year}–
                          {linkedObjective.target_end_year})
                        </p>
                      )}
                    </div>
                  ) : project.abyip_ppa_id ? (
                    <p className="mt-3 text-[11px] leading-relaxed text-secondary-foreground">
                      ABYIP plan link recorded, but the plan entry could not be
                      loaded.
                    </p>
                  ) : null}

                  {project.status === PROJECT_STATUS.approved && (
                    <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-secondary-foreground">
                      <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                      <span>
                        Recorded SK Council decision: Approved on{' '}
                        {formatDate(project.approval_date)}. Recorded by{' '}
                        {project.approver?.full_name || 'SK Chairperson'}.
                        {project.approval_remarks
                          ? ` ${project.approval_remarks}`
                          : ''}
                      </span>
                    </p>
                  )}

                  {project.status === PROJECT_STATUS.rejected && (
                    <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-danger">
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>
                        Recorded SK Council decision: Rejected on{' '}
                        {formatDate(project.rejection_date)}:{' '}
                        {project.rejection_reason || 'No reason recorded.'}
                      </span>
                    </p>
                  )}

                  {project.status === PROJECT_STATUS.proposed && (
                    <p className="mt-3 text-[11px] leading-relaxed text-secondary-foreground">
                      Awaiting the recorded SK Council decision. Bidding stays
                      disabled until the decision is recorded as Approved.
                    </p>
                  )}
                </div>

                {project.award_tx_hash && (
                  <div className="w-full rounded-xl border border-success/30 bg-success/10 px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-success">
                          Awarded On-Chain
                        </p>
                        <p className="mt-0.5 break-words text-sm font-bold text-primary-foreground">
                          {project.winning_bidder_name || 'N/A'}
                        </p>
                      </div>
                      <a
                        href={`https://sepolia.basescan.org/tx/${project.award_tx_hash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-primary hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" />
                        View transaction
                      </a>
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-3 flex flex-col gap-1.5 border-t border-border pt-3 sm:flex-row sm:flex-wrap sm:justify-end">
                {currentUser?.role_type === 'SK_Chairperson' &&
                  project.status !== PROJECT_STATUS.awarded &&
                  project.status !== PROJECT_STATUS.completed && (
                    <>
                      <button
                        type="button"
                        onClick={() => setLinkProject(project)}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-center text-xs font-bold text-primary-foreground transition-all hover:bg-secondary sm:w-auto"
                      >
                        <BookOpen className="h-4 w-4" />
                        Edit Plan Link
                      </button>
                      <button
                        type="button"
                        onClick={() => setReviewProject(project)}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-center text-xs font-bold text-primary-foreground transition-all hover:bg-secondary sm:w-auto"
                      >
                        <ShieldCheck className="h-4 w-4" />
                        {project.status === PROJECT_STATUS.proposed
                          ? 'Record SK Council Decision'
                          : 'Decision Details'}
                      </button>
                                      </>
                )}

                <button
                  type="button"
                  onClick={() => setMethodProject(project)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-center text-xs font-bold text-primary-foreground transition-all hover:bg-secondary sm:w-auto"
                >
                  <BookOpen className="h-4 w-4" />
                  Procurement Activities
                </button>

                {(project.status === PROJECT_STATUS.approved ||
                  project.award_tx_hash) && (
                  <Link
                    href={`/sk_dashboard/bids/${project.id}`}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-primary/20 bg-primary/5 px-3 py-1.5 text-center text-xs font-bold text-primary transition-all hover:bg-primary hover:text-white sm:w-auto"
                  >
                    <Gavel className="h-4 w-4" />
                    View Bids
                    <ChevronRight className="h-4 w-4" />
                  </Link>
                )}
              </div>
            </article>
            );
          })}
          </div>

          {projects.length > 0 && (
            <div className="px-5 pb-1 sm:px-6">
              <TablePager
                page={currentPage}
                totalPages={totalPages}
                totalItems={projects.length}
                pageSize={PAGE_SIZE}
                onChange={setPage}
                label="projects"
              />
            </div>
          )}

          {projects.length === 0 && (
            <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-secondary">
                <FolderKanban className="h-7 w-7 text-secondary-foreground" />
              </div>
              <p className="text-sm font-bold text-primary-foreground">
                No projects found
              </p>
              <p className="max-w-sm text-sm text-secondary-foreground">
                Propose your first project using the form above to get started.
              </p>
            </div>
          )}
        </Card>

        {reviewProject && (
          <ProjectApprovalModal
            project={reviewProject}
            roleType={currentUser.role_type}
            approvalStatus={currentUser.approval_status}
            onClose={() => setReviewProject(null)}
            onUpdated={() =>
              fetchProjects(
                canonicalizeBarangay(currentUser.barangay ?? '') || null,
              )
            }
          />
        )}

        {methodProject && (
          <ProcurementMethodModal
            project={methodProject}
            roleType={currentUser.role_type}
            approvalStatus={currentUser.approval_status}
            onClose={() => setMethodProject(null)}
          />
        )}

        {linkProject && (
          <ProjectPlanLinkModal
            project={linkProject}
            ppas={ppas}
            objectives={objectives}
            onClose={() => setLinkProject(null)}
            onUpdated={() => {
              setLinkProject(null);
              void fetchProjects(
                canonicalizeBarangay(currentUser.barangay ?? '') || null,
              );
              void fetchPlans();
            }}
          />
        )}
      </main>
    </div>
  );
}