export default function CommunityVerificationCell({member,serverBacked,disabled,onReview}) {
  if (member.role!=="lecturer" || !serverBacked) return <span className="text-slate-400">—</span>;
  const record=member.communityVerification;
  if (!record || record.status==="unavailable" || !Number.isInteger(record.count)) {
    return <span className="text-xs text-slate-500">Unavailable</span>;
  }
  const verified=record.status==="verified";
  const revoked=record.status==="revoked";
  return (
    <div className="flex items-center gap-2 whitespace-nowrap">
      <span className="font-medium tabular-nums text-sm text-slate-700">{record.count}/{record.threshold}</span>
      {verified && <span className="rounded-full bg-green-50 px-2 py-1 text-xs font-semibold text-green-700">✓ Verified</span>}
      {revoked && <span className="text-xs text-amber-700">Revoked</span>}
      {verified && <button type="button" disabled={disabled} onClick={()=>onReview(member,"revoke-community")}
        className="text-xs font-medium text-slate-700 hover:underline disabled:opacity-40">Revoke</button>}
      {revoked && <button type="button" disabled={disabled} onClick={()=>onReview(member,"restore-community")}
        className="text-xs font-medium text-green-700 hover:underline disabled:opacity-40">Restore</button>}
    </div>
  );
}
