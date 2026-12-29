const verified = new Set();
const communityVerified = new Set();
const bindings = new Map();
const listeners = new Map();
const LIMIT = 10000;

function validId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value) ? value : "";
}
function isFormer(item) {
  if (!item || item.authorAnonymized === true) return true;
  const author = typeof item.author === "object" && item.author ? item.author : null;
  return [item.authorName, item.authorDisplayName, typeof item.author === "string" ? item.author : "", author?.name]
    .some(name => typeof name === "string" && name.trim().toLowerCase() === "former member");
}

function contentId(item) {
  const id = item?.id || item?.replyId || item?.commentId || item?.postId;
  return typeof id === "string" || typeof id === "number" ? String(id) : "";
}

function lecturerRole(item) {
  const role = item?.authorRole || item?.role || item?.authorType || item?.author?.role;
  return String(role || "").trim().toLowerCase() === "lecturer";
}

export function lecturerBadgeSubject(item) {
  if (isFormer(item)) return "";
  return validId(item.authorId || item.authorUserId || item.author?.id);
}

export function hasVerifiedLecturerBadge(item) {
  const subject = lecturerBadgeSubject(item);
  if (!subject) return false;
  // Require a record/author binding observed in a successful server response.
  // A browser-stored verification flag or nested author profile cannot confer a badge.
  return verified.has(subject) && bindings.get(contentId(item)) === subject;
}

export function hasCommunityVerifiedLecturerBadge(item) {
  const subject = lecturerBadgeSubject(item);
  return !!subject && communityVerified.has(subject) && bindings.get(contentId(item)) === subject;
}

export function subscribeLecturerBadge(subject, listener) {
  if (!subject) return () => {};
  let set = listeners.get(subject);
  if (!set) listeners.set(subject, set = new Set());
  set.add(listener);
  return () => {
    set.delete(listener);
    if (!set.size) listeners.delete(subject);
  };
}

// Called only from the existing successful GET posts/thread response paths.
// No polling, requests, DynamoDB reads, or data mutations originate here.
export function observeLecturerBadges(data) {
  if (data?.ok !== true) return;
  const queue = [];
  for (const key of ["posts","comments","replies"]) {
    if (Array.isArray(data[key])) queue.push(...data[key]);
  }
  const changed = new Set();
  const seen = new Set();
  for (let index = 0; index < queue.length; index++) {
    const item = queue[index];
    if (!item || typeof item !== "object" || seen.has(item)) continue;
    seen.add(item);
    for (const key of ["comments","replies"]) {
      if (Array.isArray(item[key])) queue.push(...item[key]);
    }
    const id = contentId(item);
    if (!id) continue;
    const previous = bindings.get(id);
    if (isFormer(item)) {
      if (previous) {
        bindings.delete(id);
        changed.add(previous);
      }
      continue;
    }
    if (typeof item.authorVerifiedLecturer !== "boolean") continue;
    // Server top-level author IDs are verified by the protected posting path.
    const subject = validId(item.authorId || item.authorUserId);
    if (!subject || !lecturerRole(item)) {
      if (previous) {
        bindings.delete(id);
        changed.add(previous);
      }
      continue;
    }
    if (previous && previous !== subject) changed.add(previous);
    bindings.delete(id);
    bindings.set(id, subject);
    if (previous !== subject) changed.add(subject);
    const wasVerified = verified.has(subject);
    if (item.authorVerifiedLecturer) verified.add(subject);
    else verified.delete(subject);
    if (wasVerified !== verified.has(subject)) changed.add(subject);
    // Old CloudFront entries lack the green field; do not erase a newer observation.
    if (typeof item.authorCommunityVerifiedLecturer === "boolean") {
      const wasCommunity = communityVerified.has(subject);
      if (item.authorCommunityVerifiedLecturer) communityVerified.add(subject);
      else communityVerified.delete(subject);
      if (wasCommunity !== communityVerified.has(subject)) changed.add(subject);
    }
  }
  // Bound the memory-only presentation cache for long dashboard sessions.
  while (bindings.size > LIMIT) {
    const oldest = bindings.keys().next().value;
    changed.add(bindings.get(oldest));
    bindings.delete(oldest);
  }
  while (verified.size > LIMIT) {
    const oldest = verified.values().next().value;
    verified.delete(oldest);
    changed.add(oldest);
  }
  while (communityVerified.size > LIMIT) {
    const oldest = communityVerified.values().next().value;
    communityVerified.delete(oldest);
    changed.add(oldest);
  }
  for (const subject of changed) {
    for (const listener of [...(listeners.get(subject) || [])]) listener();
  }
}
