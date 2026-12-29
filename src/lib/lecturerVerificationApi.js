import { ScholarsAuthSession } from "./scholarsAuthSession.js";

// Existing production authentication API. No separate verification session.
const ENDPOINT = "https://287gaj3pt3.execute-api.us-east-1.amazonaws.com/default/api/auth-st-prod/lecturer/verification";
const STATES = new Set(["unverified", "pending", "verified", "rejected", "revoked"]);

export function canonicalLinkedInProfile(input) {
  if (typeof input !== "string" || input.length > 500) return null;
  try {
    const url = new URL(input.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (!/^(?:www\.|[a-z]{2,3}\.)?linkedin\.com$/i.test(url.hostname)) return null;
    const match = /^\/in\/([^/]+)\/?$/.exec(url.pathname);
    if (!match) return null;
    const slug = decodeURIComponent(match[1]);
    if (!/^[\p{L}\p{N}._-]{2,200}$/u.test(slug)) return null;
    return "https://www.linkedin.com/in/" + encodeURIComponent(slug) + "/";
  } catch { return null; }
}

function apiError(message, status = 0) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export async function requestLecturerVerification(action, {linkedinUrl, subjectId, signal} = {}) {
  if (!["status", "submit"].includes(action)) throw apiError("Invalid verification action.");
  if (!await ScholarsAuthSession.doesSessionExist()) throw apiError("Please sign in again.", 401);
  const currentId = await ScholarsAuthSession.getUserId();
  if (!currentId || (subjectId && currentId !== subjectId)) {
    throw apiError("Your session changed. Please reopen the dashboard.", 401);
  }
  const token = await ScholarsAuthSession.getAccessToken();
  if (!token || await ScholarsAuthSession.getUserId() !== currentId) {
    throw apiError("Your session changed. Please reopen the dashboard.", 401);
  }
  const body = {action};
  if (action === "submit") {
    const safeLink = canonicalLinkedInProfile(linkedinUrl);
    if (!safeLink) throw apiError("Enter a valid LinkedIn personal profile link.", 400);
    body.linkedinUrl = safeLink;
  }
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: "Bearer " + token,
    },
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    body: JSON.stringify(body),
    signal,
  });
  const result = await response.json().catch(() => null);
  if (await ScholarsAuthSession.getUserId() !== currentId) {
    throw apiError("Your session changed. Please reopen the dashboard.", 401);
  }
  if (!response.ok || result?.ok !== true || !STATES.has(result?.status)) {
    const messages = {
      INVALID_LINKEDIN_PROFILE_URL:"Enter a valid LinkedIn personal profile link.",
      VERIFICATION_NOT_DUE:"Verification is not due yet.",
      ACCOUNT_OPERATION_PENDING:"An account change is in progress. Please try again later.",
      VERIFICATION_CHANGED_RETRY:"Your verification status changed. Please reopen your dashboard.",
      ALREADY_VERIFIED:"Your lecturer status is already verified.",
    };
    const message = response.status === 401 ? "Please sign in again." :
      messages[result?.error] || "Verification is temporarily unavailable. Please try again later.";
    throw apiError(message, response.status);
  }
  return {subjectId: currentId, status: result};
}
