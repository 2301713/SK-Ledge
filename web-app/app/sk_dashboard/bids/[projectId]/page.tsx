'use client';

import LogoLoader from '@/components/LogoLoader';
import { use, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAccount, useReadContract, useWriteContract, useWaitForTransactionReceipt } from 'wagmi';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Calendar,
  Clock,
  ExternalLink,
  FileText,
  Gavel,
  Info,
  Loader2,
  ShieldCheck,
  Trophy,
  Wallet,
} from 'lucide-react';

import SideBar from '@/components/dashboard/SideBar';
import { supabase } from '@/lib/supabase';
import { UserAccount } from '@/lib/useAuthStore';
import { SK_LEDGE_ABI, CONTRACT_ADDRESS } from '@/lib/contractConfig';
import { syncRecord } from '@/lib/syncRecord';
import { finalizeAward } from '@/lib/finalizeAward';
import { describeWalletError } from '@/lib/walletErrors';
import { canonicalizeBarangay } from '@/lib/batangasBarangays';
import PageHeader from '@/components/dashboard/ui/PageHeader';
import { Card } from '@/components/dashboard/ui/Card';
import StatCard from '@/components/dashboard/ui/StatCard';
import StatusBadge from '@/components/dashboard/ui/StatusBadge';
import ProposalPreviewModal from '@/components/bidding/ProposalPreviewModal';
import BacRecommendationModal, {
  type BacRecommendationFormInput,
} from '@/components/bidding/BacRecommendationModal';

interface BidRow {
  id: string;
  project_id: string;
  user_id?: string | null;
  vendor_id: string | null;
  vendor_name?: string | null;
  amount_php: number;
  timeline: string;
  notes?: string | null;
  proposal_url?: string | null;
  proposal_path?: string | null;
  status: 'pending' | 'recommended' | 'won' | 'lost';
  created_at: string;
}

interface Bid extends BidRow {
  vendor_name: string;
}

interface Project {
  id: number;
  name: string;
  location?: string;
  status: string;
  award_tx_hash?: string | null;
}

interface BacRecommendationDocument {
  id: string;
  file_name: string;
  mime_type?: string | null;
  size_bytes?: number | null;
  created_at?: string | null;
}

interface BacRecommendationRow {
  id: string;
  bid_id: string;
  bac_author_name: string;
  bac_author_role: string;
  recommendation_remarks?: string | null;
  document_id: string;
  recorded_by: string;
  recorded_at: string;
  document?: BacRecommendationDocument | null;
}

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(
    amount,
  );

const formatRecordedDate = (value?: string | null) => {
  if (!value) return 'Unknown date';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

const errorMessage = (error: unknown, fallback: string) => {
  if (typeof error === 'string' && error.trim()) return error;
  if (error instanceof Error && error.message) return error.message;
  if (
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof (error as { message?: unknown }).message === 'string'
  ) {
    return (error as { message: string }).message;
  }
  return fallback;
};

export default function BidsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params);
  const router = useRouter();
  const { address } = useAccount();

  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [project, setProject] = useState<Project | null>(null);
  const [bids, setBids] = useState<Bid[]>([]);
  const [userRole, setUserRole] = useState<string>('');
  const [selectedBidId, setSelectedBidId] = useState<string | null>(null);
  const [openingProposalId, setOpeningProposalId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [recommendations, setRecommendations] = useState<
    Record<string, BacRecommendationRow>
  >({});
  const [recordModalBid, setRecordModalBid] = useState<Bid | null>(null);
  const [recordModalOpen, setRecordModalOpen] = useState(false);
  const finalizedAwardTx = useRef<string | null>(null);

  // The ledger only accepts registered canonical barangay names.
  const projectBarangay = project?.location
    ? canonicalizeBarangay(project.location)
    : null;
  const [proposalPreview, setProposalPreview] = useState<{
    url: string;
    vendorName: string;
  } | null>(null);

  const { data: isAuthorizedOfficial } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: SK_LEDGE_ABI,
    functionName: 'isAuthorizedOfficial',
    args: address ? [address] : undefined,
    query: { enabled: !!address },
  });

  // addRecord requires both global authorization and authorization for the
  // record's barangay. Checking only the global flag told officials of other
  // barangays they could award, then the transaction reverted on-chain.
  const { data: isAuthorizedForBarangay } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: SK_LEDGE_ABI,
    functionName: 'isOfficialAuthorizedForBarangay',
    args:
      address && projectBarangay ? [address, projectBarangay] : undefined,
    query: { enabled: Boolean(address && projectBarangay) },
  });
  const isAuthorized =
    isAuthorizedOfficial === true && isAuthorizedForBarangay === true;

  const {
    data: txHash,
    writeContract,
    isPending,
    error: writeError,
    reset: resetWrite,
  } = useWriteContract();
  const {
    isSuccess: isTxConfirmed,
    error: receiptError,
  } = useWaitForTransactionReceipt({ hash: txHash });

  const txError =
    writeError || receiptError
      ? describeWalletError(receiptError ?? writeError)
      : null;
  const displayedError = actionError ?? txError;

  const loadBids = useCallback(async () => {
    const { data: projData } = await supabase
      .from('projects')
      .select('*')
      .eq('id', projectId)
      .single();
    if (projData) setProject(projData as Project);

    const { data: bidsData } = await supabase
      .from('bids')
      .select('*')
      .eq('project_id', projectId)
      .order('amount_php', { ascending: true });

    if (!bidsData) return;

    // The vendor name is snapshotted on the bid at submission, so this page
    // does not depend on reading vendor profiles (which are barangay-scoped
    // for SK_Chairperson/SK_Treasurer).
    const bidRows = bidsData as unknown as BidRow[];

    setBids(
      bidRows.map((bid) => ({
        ...bid,
        vendor_name: bid.vendor_name?.trim() || 'Unknown Vendor',
      })),
    );

    const { data: recommendationData, error: recommendationError } =
      await supabase
        .from('bid_bac_recommendations')
        .select('*')
        .eq('project_id', projectId);

    if (recommendationError) {
      console.error(
        'Error loading BAC recommendations:',
        recommendationError.message,
      );
      setRecommendations({});
      return;
    }

    const recommendationRows = (recommendationData ?? []).map((row) => ({
      ...(row as Omit<BacRecommendationRow, 'document'>),
    }));
    const documentIds = recommendationRows
      .map((row) => row.document_id)
      .filter((id): id is string => Boolean(id));
    const documentsById = new Map<string, BacRecommendationDocument>();

    if (documentIds.length > 0) {
      const { data: documentData, error: documentError } = await supabase
        .from('documents')
        .select('id, file_name, mime_type, size_bytes, created_at')
        .in('id', documentIds);

      if (documentError) {
        console.error(
          'Error loading BAC recommendation documents:',
          documentError.message,
        );
      } else {
        for (const document of (documentData ?? []) as BacRecommendationDocument[]) {
          documentsById.set(document.id, document);
        }
      }
    }

    setRecommendations(
      Object.fromEntries(
        recommendationRows.map((row) => [
          row.bid_id,
          {
            ...row,
            document: documentsById.get(row.document_id) ?? null,
          },
        ]),
      ),
    );
  }, [projectId]);

  useEffect(() => {
    const checkAuthAndLoad = async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return router.push('/login');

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

        if (
          !profileData ||
          !['SK_Chairperson', 'SK_Treasurer'].includes(profileData.role_type)
        ) {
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
        setUserRole(profileData.role_type);

        await loadBids();
      } catch (err) {
        console.error('Unexpected error loading profile:', err);
      } finally {
        setIsLoading(false);
      }
    };

    checkAuthAndLoad();
  }, [loadBids, router]);

  // Bids and awards are barangay-scoped. Projects are publicly readable for
  // bidding, so guard against managing another barangay's project by URL.
  useEffect(() => {
    if (!project || !currentUser) return;

    const officialBarangay = canonicalizeBarangay(currentUser.barangay);
    if (projectBarangay && officialBarangay && projectBarangay !== officialBarangay) {
      // Project management is Chairperson-only; Treasurers return to Overview.
      router.replace(
        currentUser.role_type === 'SK_Treasurer'
          ? '/sk_dashboard'
          : '/sk_dashboard/projects',
      );
    }
  }, [project, currentUser, projectBarangay, router]);

  const openRecordBacRecommendation = (bid: Bid) => {
    setActionError(null);
    setActionNotice(null);
    setRecordModalBid(bid);
    setRecordModalOpen(true);
  };

  const closeRecordBacRecommendation = () => {
    setRecordModalOpen(false);
    setRecordModalBid(null);
  };

  const handleRecordBacRecommendation = async (
    input: BacRecommendationFormInput,
  ) => {
    if (!recordModalBid) {
      throw new Error('Select a bid before recording a BAC recommendation.');
    }

    const targetBid = recordModalBid;
    const formData = new FormData();
    formData.append('bac_author_name', input.bacAuthorName);
    formData.append('bac_author_role', input.bacAuthorRole);
    formData.append('recommendation_remarks', input.recommendationRemarks);
    formData.append('file', input.file);

    const response = await fetch(
      `/api/bids/${encodeURIComponent(targetBid.id)}/bac-recommendation`,
      {
        method: 'POST',
        body: formData,
      },
    );

    const result = (await response.json().catch(() => ({}))) as {
      error?: string;
    };

    if (!response.ok) {
      throw new Error(
        result.error || 'Failed to record the BAC recommendation.',
      );
    }

    setActionError(null);
    setRecordModalOpen(false);
    setActionNotice(
      `BAC recommendation recorded for ${targetBid.vendor_name}.`,
    );
    await loadBids();
  };

  const initiateAward = async (bid: Bid) => {
    setActionError(null);

    if (!projectBarangay) {
      setActionError(
        'This project has no registered barangay on record, so the award cannot be written to the ledger. Set the project location to a canonical Batangas barangay first.',
      );
      return;
    }

    if (isAuthorizedOfficial !== true) {
      setActionError(
        'Your connected wallet is not authorized as an SK official on the contract. Ask the contract owner to authorize it.',
      );
      return;
    }

    if (isAuthorizedForBarangay !== true) {
      setActionError(
        `Your connected wallet is not authorized for ${projectBarangay} on the contract. Ask the contract owner to grant this wallet barangay access.`,
      );
      return;
    }

    resetWrite();
    setSelectedBidId(bid.id);

    writeContract({
      address: CONTRACT_ADDRESS,
      abi: SK_LEDGE_ABI,
      functionName: 'addRecord',
      args: [
        projectBarangay,
        BigInt(Math.round(Number(bid.amount_php) * 100)),
        `Award: ${project?.name} to ${bid.vendor_name}`,
        'Award',
      ],
    });
  };

  useEffect(() => {
    if (!isTxConfirmed || !txHash || !selectedBidId || !project) return;
    // React can run effects twice; never finalize the same award twice.
    if (finalizedAwardTx.current === txHash) return;
    finalizedAwardTx.current = txHash;

    const finalizeAwardInDb = async () => {
      const winningBid = bids.find((b) => b.id === selectedBidId);
      if (!winningBid || !project) return;

      setActionError(null);

      try {
        // The project and the winning bid are written together server-side so
        // the public board never sees a won bid without an awarded project.
        await finalizeAward({
          project_id: project.id,
          winning_bid_id: winningBid.id,
          award_tx_hash: txHash,
          official_address: address ?? '',
        });
      } catch (err) {
        finalizedAwardTx.current = null;
        setActionError(
          `The award transaction is on-chain, but finalizing the award failed: ${errorMessage(
            err,
            'the server rejected the request.',
          )}`,
        );
        return;
      }

      try {
        await syncRecord({
          type: 'award',
          blockchain_tx_hash: txHash,
          contract_address: CONTRACT_ADDRESS,
          official_address: address ?? '',
          barangay: projectBarangay ?? '',
          amount: Math.round(Number(winningBid.amount_php) * 100),
          purpose: `Award: ${project?.name} to ${winningBid.vendor_name}`,
          project_id: String(project.id),
        });
      } catch (err) {
        setActionError(
          `The project was marked as awarded, but the on-chain record could not be synced: ${errorMessage(
            err,
            'the server rejected the request.',
          )}`,
        );
      }

      setSelectedBidId(null);
      await loadBids();
    };

    finalizeAwardInDb();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bids, isTxConfirmed, loadBids, project, selectedBidId, txHash]);

  const resolveProposalPath = (bid: Bid) => {
    if (bid.proposal_path) return bid.proposal_path;
    if (!bid.proposal_url) return null;
    return bid.proposal_url.match(/\/proposals\/([^?]+)/)?.[1] ?? null;
  };

  const openProposal = async (bid: Bid) => {
    setActionError(null);

    const path = resolveProposalPath(bid);
    if (!path) {
      setActionError('No proposal document is attached to this bid.');
      return;
    }

    setOpeningProposalId(bid.id);
    try {
      // Proposals are private; officials receive a short-lived signed URL.
      const { data, error } = await supabase.storage
        .from('proposals')
        .createSignedUrl(path, 120);

      if (error || !data?.signedUrl) {
        throw error ?? new Error('Could not create a link to this proposal.');
      }

      const link = document.createElement('a');
      link.href = data.signedUrl;
      link.target = '_blank';
      link.rel = 'noreferrer';
      link.click();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Could not open the proposal document.',
      );
    } finally {
      setOpeningProposalId(null);
    }
  };

  const lowestBid = bids.length
    ? Math.min(...bids.map((b) => Number(b.amount_php)))
    : 0;
  const recommendedCount = bids.filter((b) => b.status === 'recommended').length;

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
          eyebrow="Bids & Awards"
          title={project ? `Bids for: ${project.name}` : 'Bids'}
          subtitle={
            project
              ? `Review vendor bids${project.location ? ` for ${project.location}` : ''} and manage the award process.`
              : 'Loading project details...'
          }
          actions={
            <Link
              href={
                userRole === 'SK_Treasurer'
                  ? '/sk_dashboard'
                  : '/sk_dashboard/projects'
              }
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-white px-4 py-2 text-sm font-bold text-primary-foreground transition hover:bg-secondary"
            >
              <ArrowLeft className="h-4 w-4" />
              {userRole === 'SK_Treasurer' ? 'Back to Overview' : 'Back to Projects'}
            </Link>
          }
        />

        {project ? (
          <>
            {/* WALLET AUTH STATUS */}
            {userRole === 'SK_Chairperson' && (
              <div
                className={`flex items-center gap-3 rounded-2xl border px-4 py-3 ${
                  isAuthorized
                    ? 'border-success/30 bg-success/10 text-success'
                    : 'border-danger/30 bg-danger/10 text-danger'
                }`}
              >
                {isAuthorized ? (
                  <>
                    <ShieldCheck className="h-5 w-5 shrink-0" />
                    <p className="text-sm font-bold">
                      Your connected wallet is authorized to award bids for{' '}
                      {projectBarangay} on-chain.
                    </p>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-5 w-5 shrink-0" />
                    <p className="text-sm font-bold">
                      Connect a wallet authorized for {projectBarangay ?? 'this barangay'} to award
                      bids on-chain.
                    </p>
                  </>
                )}
              </div>
            )}

            {userRole === 'SK_Treasurer' && (
              <div className="flex items-start gap-3 rounded-2xl border border-information/25 bg-information/5 px-4 py-3 text-secondary-foreground">
                <Info className="mt-0.5 h-5 w-5 shrink-0 text-information" />
                <p className="text-sm leading-relaxed">
                  Bid evaluation is handled by the BAC outside SK-Ledge. You
                  can view bids here, but you cannot recommend or decline them.
                </p>
              </div>
            )}

            {userRole === 'SK_Chairperson' && (
              <div className="flex items-start gap-3 rounded-2xl border border-information/25 bg-information/5 px-4 py-3 text-secondary-foreground">
                <Info className="mt-0.5 h-5 w-5 shrink-0 text-information" />
                <p className="text-sm leading-relaxed">
                  The BAC makes its recommendation outside SK-Ledge. Record the
                  BAC&apos;s signed recommendation for a bid, then make your
                  separate award decision. SK-Ledge stores the file and entered
                  attribution; it does not verify the BAC&apos;s actions,
                  signatures, or legal compliance.
                </p>
              </div>
            )}

            {displayedError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 p-4 text-xs font-medium text-danger"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="break-words">{displayedError}</span>
              </div>
            )}

            {actionNotice && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-success/30 bg-success/10 p-4 text-xs font-semibold text-success"
              >
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="break-words">{actionNotice}</span>
              </div>
            )}

            {/* STAT ROW */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 xl:gap-6">
              <StatCard
                label="Total Bids"
                value={bids.length}
                icon={Gavel}
                variant="brand"
                trend="Vendor submissions received"
              />
              <StatCard
                label="Lowest Bid"
                value={lowestBid ? formatCurrency(lowestBid) : '—'}
                icon={Wallet}
                accent="gold"
                trend="Most cost-efficient proposal"
              />
              <StatCard
                label="BAC Recommended"
                value={recommendedCount}
                icon={Trophy}
                accent="success"
                trend={
                  recommendedCount > 0
                    ? 'Awaiting chairperson award'
                    : 'No BAC recommendation recorded'
                }
              />
            </div>

            {/* BIDS LIST */}
            {bids.length > 0 ? (
              <div className="grid gap-4">
                {bids.map((bid) => (
                  <Card
                    key={bid.id}
                    className={`transition-all hover:shadow-[0_8px_30px_-12px_rgba(1,56,168,0.25)] ${
                      bid.status === 'won'
                        ? 'border-success/40'
                        : bid.status === 'lost'
                          ? 'opacity-60'
                          : ''
                    }`}
                  >
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-secondary">
                            <Building2 className="h-5 w-5 text-secondary-foreground" />
                          </div>
                          <h3 className="min-w-0 break-words text-base font-bold tracking-tight text-primary-foreground">
                            {bid.vendor_name}
                          </h3>
                          {bid.status === 'won' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-success">
                              <Trophy className="h-3 w-3" />
                              Winner
                            </span>
                          )}
                        </div>

                        <p className="mt-2 break-words text-xl font-bold tracking-tight text-primary-foreground tabular-nums sm:text-2xl">
                          {formatCurrency(Number(bid.amount_php))}
                        </p>

                        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-secondary-foreground">
                          {bid.timeline && (
                            <span className="inline-flex items-center gap-1.5">
                              <Clock className="h-4 w-4" />
                              Timeline: {bid.timeline}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1.5">
                            <Calendar className="h-4 w-4" />
                            Submitted{' '}
                            {new Date(bid.created_at).toLocaleDateString(
                              'en-US',
                              { month: 'short', day: 'numeric', year: 'numeric' },
                            )}
                          </span>
                        </div>

                        {bid.notes && (
                          <p className="mt-3 rounded-xl bg-secondary/40 px-3 py-2 text-sm italic text-secondary-foreground">
                            {bid.notes}
                          </p>
                        )}

                        {resolveProposalPath(bid) && (
                          <button
                            type="button"
                            onClick={() => openProposal(bid)}
                            disabled={openingProposalId === bid.id}
                            className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold text-primary hover:underline disabled:opacity-50"
                          >
                            {openingProposalId === bid.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <FileText className="h-4 w-4" />
                            )}
                            {openingProposalId === bid.id
                              ? 'Opening...'
                              : 'View Proposal Document'}
                          </button>
                        )}
                      </div>

                      <div className="shrink-0 sm:text-right">
                        <StatusBadge status={bid.status} showDot />
                      </div>
                    </div>

                    {recommendations[bid.id] && (
                      <div className="mt-4 rounded-2xl border border-information/25 bg-information/5 p-4">
                        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-information">
                          External BAC recommendation on record
                        </p>
                        <p className="mt-2 break-words text-sm font-semibold text-primary-foreground">
                          BAC attribution: {recommendations[bid.id].bac_author_name}
                          {recommendations[bid.id].bac_author_role
                            ? ` (${recommendations[bid.id].bac_author_role})`
                            : ''}
                        </p>
                        <p className="mt-1 text-xs text-secondary-foreground">
                          Entered/uploaded in SK-Ledge by the SK Chairperson
                          account
                          {recommendations[bid.id].recorded_by === currentUser?.id
                            ? ` (${currentUser?.full_name})`
                            : ''}{' '}
                          on {formatRecordedDate(recommendations[bid.id].recorded_at)}.
                        </p>
                        {recommendations[bid.id].recommendation_remarks && (
                          <p className="mt-2 break-words rounded-xl bg-white/70 px-3 py-2 text-sm text-secondary-foreground">
                            {recommendations[bid.id].recommendation_remarks}
                          </p>
                        )}
                        <div className="mt-3 flex flex-wrap items-center gap-3">
                          <a
                            href={`/api/documents/${encodeURIComponent(
                              recommendations[bid.id].document_id,
                            )}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-sm font-bold text-primary hover:underline"
                          >
                            <FileText className="h-4 w-4" />
                            Open signed BAC recommendation
                            {recommendations[bid.id].document?.file_name
                              ? ` (${recommendations[bid.id].document?.file_name})`
                              : ''}
                          </a>
                        </div>
                        <p className="mt-2 text-xs leading-relaxed text-secondary-foreground">
                          SK-Ledge stores the entered attribution and uploaded
                          file. It does not authenticate the BAC&apos;s actions,
                          signatures, or legal compliance.
                        </p>
                      </div>
                    )}

                    {/* ACTIONS */}
                    {project.status === 'Approved' &&
                      userRole === 'SK_Chairperson' &&
                      bid.status === 'pending' && (
                        <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                          <button
                            type="button"
                            onClick={() => openRecordBacRecommendation(bid)}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold tracking-wide text-white transition-all hover:bg-primary/90 active:scale-95 sm:w-auto"
                          >
                            <FileText className="h-4 w-4" />
                            Record BAC Recommendation
                          </button>
                          <p className="text-xs leading-relaxed text-secondary-foreground">
                            Record the recommendation the BAC already made
                            outside SK-Ledge. This action does not evaluate the
                            bid.
                          </p>
                        </div>
                      )}

                    {project.status === 'Approved' &&
                      userRole === 'SK_Chairperson' &&
                      bid.status === 'recommended' &&
                      !recommendations[bid.id] && (
                        <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                          <button
                            type="button"
                            onClick={() => openRecordBacRecommendation(bid)}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold tracking-wide text-white transition-all hover:bg-primary/90 active:scale-95 sm:w-auto"
                          >
                            <FileText className="h-4 w-4" />
                            Record BAC Recommendation
                          </button>
                          <p className="text-xs leading-relaxed text-secondary-foreground">
                            This bid is already marked recommended, but a signed
                            BAC recommendation is not recorded yet. Attach it
                            before awarding. SK-Ledge stores the document but
                            does not verify its legal sufficiency.
                          </p>
                        </div>
                      )}

                    {project.status === 'Approved' &&
                      userRole === 'SK_Chairperson' &&
                      bid.status === 'recommended' &&
                      recommendations[bid.id] && (
                        <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                          <button
                            onClick={() => initiateAward(bid)}
                            disabled={isPending}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-success px-4 py-2 text-xs font-bold tracking-wide text-white transition-all hover:bg-success/90 active:scale-95 disabled:opacity-50 sm:w-auto"
                          >
                            {isPending && selectedBidId === bid.id ? (
                              <>
                                <Loader2 className="h-4 w-4 animate-spin" />
                                Awaiting Signature...
                              </>
                            ) : (
                              <>
                                <Trophy className="h-4 w-4" />
                                Award Winner
                              </>
                            )}
                          </button>
                          <p className="text-xs leading-relaxed text-secondary-foreground">
                            Your separate award decision will record the award on
                            the Base Sepolia ledger before finalizing. A BAC
                            recommendation is recorded on file; SK-Ledge does not
                            verify its legal sufficiency.
                          </p>
                        </div>
                      )}

                    {bid.status === 'won' && project.award_tx_hash && (
                      <div className="mt-4 border-t border-border pt-4">
                        <a
                          href={`https://sepolia.basescan.org/tx/${project.award_tx_hash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-success/10 px-4 py-2 text-center text-xs font-bold text-success transition-all hover:bg-success/20 sm:w-auto"
                        >
                          <ExternalLink className="h-4 w-4" />
                          Award recorded on-chain — View transaction
                        </a>
                      </div>
                    )}
                  </Card>
                ))}
              </div>
            ) : (
              <Card className="flex flex-col items-center justify-center gap-3 py-16 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-secondary">
                  <Gavel className="h-7 w-7 text-secondary-foreground" />
                </div>
                <p className="text-sm font-bold text-primary-foreground">
                  No bids submitted yet
                </p>
                <p className="max-w-sm text-sm text-secondary-foreground">
                  Bids will appear here once vendors submit proposals for this
                  project.
                </p>
              </Card>
            )}
          </>
        ) : (
          <Card className="flex flex-col items-center justify-center gap-3 py-16 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-secondary">
              <FileText className="h-7 w-7 text-secondary-foreground" />
            </div>
            <p className="text-sm font-bold text-primary-foreground">
              Project not found
            </p>
            <Link
              href={
                userRole === 'SK_Treasurer'
                  ? '/sk_dashboard'
                  : '/sk_dashboard/projects'
              }
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-white transition-all hover:bg-primary/90"
            >
              <ArrowLeft className="h-4 w-4" />
              {userRole === 'SK_Treasurer' ? 'Back to Overview' : 'Back to Projects'}
            </Link>
          </Card>
        )}
      </main>

      {proposalPreview && (
        <ProposalPreviewModal
          proposalUrl={proposalPreview.url}
          vendorName={proposalPreview.vendorName}
          onClose={() => setProposalPreview(null)}
        />
      )}

      {recordModalBid && (
        <BacRecommendationModal
          open={recordModalOpen}
          bidId={recordModalBid.id}
          vendorName={recordModalBid.vendor_name}
          amountLabel={formatCurrency(Number(recordModalBid.amount_php))}
          onClose={closeRecordBacRecommendation}
          onSubmit={handleRecordBacRecommendation}
        />
      )}
    </div>
  );
}