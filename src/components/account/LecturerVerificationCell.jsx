import { canonicalLinkedInProfile } from "../../lib/lecturerVerificationApi.js";

const labels = {
  unverified: "Not submitted",
  pending: "Pending",
  verified: "Verified",
  rejected: "Rejected",
  revoked: "Revoked",
  "review-required": "Review required",
};

export default function LecturerVerificationCell({member, serverBacked, disabled, onReview}) {
  if (member.role !== "lecturer" || !serverBacked) return <span className="text-slate-400">—</span>;
  const record = member.lecturerVerification;
  if (!record || !labels[record.status]) return <span className="text-slate-400">—</span>;
  const link = canonicalLinkedInProfile(record.linkedinUrl);
  const actionable = !!link && typeof record.revision === "string" && !!record.revision &&
    typeof record.subjectId === "string" && !!record.subjectId;
  return (
    <div className="flex items-center gap-2 whitespace-nowrap">
      <span className={
        record.status === "verified" ? "rounded-full bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-700" :
        record.status === "pending" ? "rounded-full bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800" :
        "text-xs text-slate-500"
      }>{record.status === "verified" ? "✓ Verified" : labels[record.status]}</span>
      {link && <a href={link} target="_blank" rel="noopener noreferrer"
          className="text-sm font-medium text-blue-700 hover:underline" title="Open submitted LinkedIn profile">LinkedIn</a>}
      {actionable && record.status === "pending" && (
        <>
          <button type="button" disabled={disabled} onClick={() => onReview(member, "verify")}
            className="text-sm font-medium text-green-700 hover:underline disabled:opacity-40">Verify</button>
          <button type="button" disabled={disabled} onClick={() => onReview(member, "reject")}
            className="text-sm font-medium text-red-700 hover:underline disabled:opacity-40">Reject</button>
        </>
      )}
      {actionable && record.status === "verified" && (
        <button type="button" disabled={disabled} onClick={() => onReview(member, "revoke")}
          className="text-sm font-medium text-slate-700 hover:underline disabled:opacity-40">Revoke</button>
      )}
    </div>
  );
}
