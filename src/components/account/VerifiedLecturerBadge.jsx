import { useCallback, useSyncExternalStore } from "react";
import {
  hasVerifiedLecturerBadge, hasCommunityVerifiedLecturerBadge,
  lecturerBadgeSubject, subscribeLecturerBadge
} from "../../lib/lecturerBadgeStore.js";

export default function VerifiedLecturerBadge({record, hidden = false}) {
  const subject = hidden ? "" : lecturerBadgeSubject(record);
  const subscribe = useCallback(listener => subscribeLecturerBadge(subject, listener), [subject]);
  const snapshot = useCallback(() => hidden ? 0 :
    (hasVerifiedLecturerBadge(record) ? 1 : 0) +
    (hasCommunityVerifiedLecturerBadge(record) ? 2 : 0), [record,hidden]);
  const flags = useSyncExternalStore(subscribe,snapshot,()=>0);
  if (!flags) return null;
  return (
    <>
      {!!(flags & 1) && (
        <span role="img" aria-label="Administrator verified lecturer" title="Administrator verified lecturer"
          className="ml-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-blue-600 align-middle text-[10px] font-bold leading-none text-white">
          ✓
        </span>
      )}
      {!!(flags & 2) && (
        <span role="img" aria-label="Community verified lecturer" title="Community verified lecturer — 10 student confirmations"
          className="ml-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-green-600 align-middle text-[10px] font-bold leading-none text-white">
          ✓
        </span>
      )}
    </>
  );
}
