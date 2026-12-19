import { Info } from "lucide-react";

export default function CoaReviewNotice() {
  return (
    <section
      aria-label="COA review recordkeeping note"
      className="rounded-2xl border border-primary/15 bg-primary/[0.04] p-4 text-xs leading-relaxed text-secondary-foreground"
    >
      <div className="flex items-start gap-3">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <div className="space-y-2">
          <p>
            <strong className="text-primary-foreground">
              Recordkeeping only.
            </strong>{" "}
            SK-Ledge records the review notes and documents that an authorized
            COA user enters. It does not conduct the COA review, issue official
            COA findings, approve the project, or release funds.
          </p>
          <p>
            Bidding does not wait for a COA review. COA review records are
            separate from the recorded SK Council decision and the bidding
            workflow.
          </p>
          <p>
            The Chairperson reports that COA checks project papers before funds
            are released. This is interview-reported local practice, not a
            universal or legally verified requirement.
          </p>
          <p>
            The Chairperson also mentioned an annual review of expenses for
            &ldquo;Priority SKs&rdquo;. Its meaning, scope, and responsible
            reviewer are unconfirmed. SK-Ledge does not create a workflow for it.
          </p>
        </div>
      </div>
    </section>
  );
}
