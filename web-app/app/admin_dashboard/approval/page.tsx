import { redirect } from "next/navigation";

// Account approvals now live on the admin overview, so this route only keeps
// old links working.
export default function AdminApprovalPage() {
  redirect("/admin_dashboard");
}
