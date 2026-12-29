import { useCallback, useSyncExternalStore } from "react";
import { hasVerifiedLecturerBadge, lecturerBadgeSubject, subscribeLecturerBadge } from "../../lib/lecturerBadgeStore.js";

export default function VerifiedLecturerBadge({record, hidden = false}) {
  const subject = hidden ? "" : lecturerBadgeSubject(record);
  const subscribe = useCallback(listener => subscribeLecturerBadge(subject, listener), [subject]);
  const snapshot = useCallback(() => !hidden && hasVerifiedLecturerBadge(record), [record, hidden]);
  const isVerified = useSyncExternalStore(subscribe, snapshot, () => false);
  if (!isVerified) return null;
  return (
    <span role="img" aria-label="Verified lecturer" title="Verified lecturer"
      className="ml-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-blue-600 align-middle text-[10px] font-bold leading-none text-white">
      ✓
    </span>
  );
}
