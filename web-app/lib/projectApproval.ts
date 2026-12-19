export const PROJECT_STATUS = {
  proposed: "Proposed",
  approved: "Approved",
  rejected: "Rejected",
  openForBidding: "Open for Bidding",
  closed: "Closed",
  awarded: "Awarded",
  completed: "Completed",
} as const;

export const PROJECT_APPROVER_ROLE = "SK_Chairperson";

export const BIDDING_NOT_APPROVED_MESSAGE =
  "This project does not have a recorded Approved SK Council decision for bidding.";

export interface ProjectBiddingFields {
  status?: string | null;
  is_open_for_bidding?: boolean | null;
  bid_deadline?: string | null;
}

const normalize = (value: string | null | undefined) =>
  (value ?? "").trim().toLowerCase();

export const isProjectApproved = (project: ProjectBiddingFields) =>
  normalize(project.status) === "approved";

export const canRecordProjectDecision = (
  roleType: string | null | undefined,
  approvalStatus: string | null | undefined,
) =>
  roleType === PROJECT_APPROVER_ROLE &&
  normalize(approvalStatus) === "approved";

export const canPublishForBidding = (project: ProjectBiddingFields) =>
  isProjectApproved(project);

/**
 * Approved-only bidding gate shared by the SK projects UI, the public board,
 * and /api/bids. A project needs a recorded Approved SK Council decision, an
 * open flag, and a future deadline. COA review is not part of this gate.
 */
export function biddingAvailability(
  project: ProjectBiddingFields,
  now: number = Date.now(),
): { allowed: boolean; reason: string | null } {
  if (!isProjectApproved(project)) {
    return { allowed: false, reason: BIDDING_NOT_APPROVED_MESSAGE };
  }

  if (project.is_open_for_bidding !== true) {
    return {
      allowed: false,
      reason:
        "Bidding is available only after a recorded Approved SK Council decision and after the project is opened for bidding.",
    };
  }

  if (!project.bid_deadline) {
    return {
      allowed: false,
      reason: "This project does not have a valid bidding deadline.",
    };
  }

  const deadline = Date.parse(project.bid_deadline);
  if (Number.isNaN(deadline)) {
    return {
      allowed: false,
      reason: "This project does not have a valid bidding deadline.",
    };
  }

  if (deadline <= now) {
    return {
      allowed: false,
      reason: "The bidding deadline for this project has passed.",
    };
  }

  return { allowed: true, reason: null };
}

export const isAcceptingBids = (
  project: ProjectBiddingFields,
  now: number = Date.now(),
) => biddingAvailability(project, now).allowed;

const hasPassedDeadline = (
  project: ProjectBiddingFields,
  now: number = Date.now(),
) => {
  if (!project.bid_deadline) return false;
  const deadline = Date.parse(project.bid_deadline);
  return !Number.isNaN(deadline) && deadline <= now;
};

/**
 * Lifecycle label for badges. Approval is stored as Approved; publication adds
 * the Open for Bidding label without changing the recorded approval. Once the
 * bidding deadline passes the board closes on its own, so the label becomes
 * Closed without a background job rewriting the project row.
 */
export const projectDisplayStatus = (
  project: ProjectBiddingFields,
  now: number = Date.now(),
) => {
  if (isProjectApproved(project) && project.is_open_for_bidding === true) {
    return hasPassedDeadline(project, now)
      ? PROJECT_STATUS.closed
      : PROJECT_STATUS.openForBidding;
  }
  return project.status?.trim() || PROJECT_STATUS.proposed;
};
