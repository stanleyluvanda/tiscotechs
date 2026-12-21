// src/lib/adminAuthSession.js
import { STORAGE } from "./authState.js";

// ======================================================
// EXISTING ADMIN AUTHENTICATION CONFIGURATION
// ======================================================

const TEST_API =
  "https://dc5mx6b98b.execute-api.us-east-1.amazonaws.com";

const ADMIN_API = String(
  import.meta.env.DEV
    ? TEST_API
    : import.meta.env.VITE_ADMIN_AUTH_API_BASE || ""
).replace(/\/+$/, "");

// ======================================================
// NEW ADMIN SCHOLARSHIPS API CONFIGURATION
// ======================================================

const ADMIN_SCHOLARSHIPS_TEST_API =
  "https://4sapm06f8j.execute-api.us-east-1.amazonaws.com";

const ADMIN_SCHOLARSHIPS_PROD_API =
  "https://i0iqoh4ur0.execute-api.us-east-1.amazonaws.com/prod";

const SESSION_KEY = "scholarsAdminSession";
const SESSION_EVENT = "admin-session:changed";

function notifySessionChange() {
  window.dispatchEvent(new Event(SESSION_EVENT));
}

function authError(message, status = 0, code = "") {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

// ======================================================
// EXISTING SESSION MANAGEMENT
// ======================================================

function getStoredSession() {
  try {
    const session = JSON.parse(
      sessionStorage.getItem(SESSION_KEY) || "null"
    );

    if (
      !session ||
      session.apiBase !== ADMIN_API ||
      typeof session.accessToken !== "string" ||
      !session.accessToken ||
      !Number.isFinite(session.expiresAt) ||
      session.expiresAt <= Date.now()
    ) {
      return null;
    }

    return session;
  } catch {
    return null;
  }
}

function getAccessToken() {
  return getStoredSession()?.accessToken || null;
}

function clearSession(expectedToken) {
  let current = null;
  let sharedAdmin = null;

  try {
    current = JSON.parse(
      sessionStorage.getItem(SESSION_KEY) || "null"
    );
  } catch {
    current = null;
  }

  // Prevent an older request from clearing a newer session
  // within the same browser tab.
  if (
    expectedToken !== undefined &&
    current?.accessToken !== expectedToken
  ) {
    return;
  }

  try {
    sharedAdmin = JSON.parse(
      localStorage.getItem("adminAuth") || "null"
    );
  } catch {
    sharedAdmin = null;
  }

  const ownerId = current?.profileOwnerId;

  // Shared profile cleanup requires matching session ownership.
  const ownsSharedProfile = Boolean(
    ownerId &&
    sharedAdmin?.profileOwnerId === ownerId
  );

  sessionStorage.removeItem(SESSION_KEY);

  if (ownsSharedProfile) {
    localStorage.removeItem("adminAuth");
    localStorage.removeItem("supportAdminAuth");
  }

  const storages = ownsSharedProfile
    ? [sessionStorage, localStorage]
    : [sessionStorage];

  for (const storage of storages) {
    let user = null;

    try {
      user = JSON.parse(
        storage.getItem(STORAGE.CURRENT_USER) || "null"
      );
    } catch {
      continue;
    }

    // Preserve Student, Lecturer and Partner profiles.
    if (String(user?.role || "").toLowerCase() !== "admin") {
      continue;
    }

    // Never remove another session's shared user profile.
    if (
      storage === localStorage &&
      user.profileOwnerId !== ownerId
    ) {
      continue;
    }

    const adminId = String(
      user.id || user.uid || user.email || ""
    );

    storage.removeItem(STORAGE.CURRENT_USER);

    if (adminId) {
      for (const key of [
        STORAGE.CURRENT_USER_ID,
        STORAGE.ACTIVE_USER_ID,
        STORAGE.AUTH_USER_ID,
        STORAGE.LOGGED_IN_USER_ID,
      ]) {
        if (storage.getItem(key) === adminId) {
          storage.removeItem(key);
        }
      }
    }
  }

  notifySessionChange();

  window.dispatchEvent(new Event("auth:changed"));
  window.dispatchEvent(new Event("user:updated"));
}

// ======================================================
// EXISTING ADMIN AUTHENTICATION REQUEST
// ======================================================

async function request(
  route,
  { body = {}, token = null, signal } = {}
) {
  if (!ADMIN_API) {
    throw authError(
      "Admin authentication API is not configured."
    );
  }

  const headers = {
    "Content-Type": "application/json",
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(
    `${ADMIN_API}/admin/auth/${route}`,
    {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal,
    }
  );

  let data;

  try {
    data = await response.json();
  } catch {
    throw authError(
      "Invalid authentication service response.",
      response.status
    );
  }

  if (!response.ok || data?.ok !== true) {
    const code = data?.error || "AUTH_FAILED";

    const messages = {
      INVALID_CREDENTIALS:
        "Invalid email or password.",
      TOO_MANY_ATTEMPTS:
        "Too many login attempts. Please try again in 15 minutes.",
      UNAUTHORIZED:
        "Your Admin session is no longer valid. Please log in again.",
      AUTH_STATE_CHANGED_RETRY:
        "Authentication state changed. Please try again.",
      AUTH_UNAVAILABLE:
        "Authentication service is temporarily unavailable.",
      ORIGIN_NOT_ALLOWED:
        "This website is not authorized to use the Admin authentication API.",
      INVALID_REQUEST:
        "Please enter a valid email and password.",
    };

    throw authError(
      messages[code] || "Admin authentication failed.",
      response.status,
      code
    );
  }

  return data;
}

// ======================================================
// EXISTING ADMIN LOGIN
// ======================================================

async function login(email, password, { signal } = {}) {
  const data = await request("login", {
    body: {
      email: String(email || "").trim().toLowerCase(),
      password,
    },
    signal,
  });

  if (
    data.user?.role !== "admin" ||
    typeof data.accessToken !== "string" ||
    !data.accessToken ||
    !Number.isFinite(data.expiresAt) ||
    data.expiresAt <= Date.now()
  ) {
    throw authError("Invalid Admin login response.");
  }

  if (signal?.aborted) {
    throw new DOMException("Login cancelled", "AbortError");
  }

  const session = {
    accessToken: data.accessToken,
    expiresAt: data.expiresAt,
    apiBase: ADMIN_API,
    profileOwnerId: crypto.randomUUID(),
  };

  sessionStorage.setItem(
    SESSION_KEY,
    JSON.stringify(session)
  );

  // Keep profile information separate from the signed token.
  const profile = {
    email: data.user.email,
    role: "admin",
    name: data.user.profile?.name || data.user.email,
    profile: data.user.profile || {},
    loggedInAt: Date.now(),
    profileOwnerId: session.profileOwnerId,
  };

  localStorage.setItem(
    "adminAuth",
    JSON.stringify(profile)
  );

  notifySessionChange();

  return {
    user: data.user,
    expiresAt: data.expiresAt,
  };
}

// ======================================================
// EXISTING ADMIN SESSION VERIFICATION
// ======================================================

async function verifySession({ signal } = {}) {
  const token = getAccessToken();

  if (!token) {
    clearSession();
    return null;
  }

  try {
    const data = await request("session", {
      token,
      signal,
    });

    // Discard responses belonging to a replaced session.
    if (getAccessToken() !== token) {
      return null;
    }

    if (
      data.authenticated !== true ||
      data.user?.role !== "admin" ||
      !Number.isFinite(data.expiresAt) ||
      data.expiresAt <= Date.now()
    ) {
      clearSession(token);
      return null;
    }

    return {
      authenticated: true,
      user: data.user,
      expiresAt: data.expiresAt,
    };
  } catch (error) {
    if (error.name === "AbortError") {
      throw error;
    }

    if (error.status === 401 || error.status === 403) {
      clearSession(token);
      return null;
    }

    // A network failure must not grant access.
    throw error;
  }
}

// ======================================================
// EXISTING ADMIN LOGOUT
// ======================================================

async function logout() {
  const token = getAccessToken();

  if (!token) {
    clearSession();
    return { revoked: false };
  }

  try {
    await request("logout", { token });
    return { revoked: true };
  } catch (error) {
    if (error.status === 401) {
      return { revoked: true };
    }

    throw error;
  } finally {
    clearSession(token);
  }
}

// ======================================================
// NEW: ADMIN SCHOLARSHIPS API DESTINATION
// ======================================================

function getAdminScholarshipsApiBase() {
  if (import.meta.env.DEV) {
    if (
      window.location.origin !== "http://localhost:5176"
    ) {
      throw authError(
        "This local origin is not authorized for Admin listing requests.",
        403,
        "INVALID_LOCAL_ORIGIN"
      );
    }

    return ADMIN_SCHOLARSHIPS_TEST_API;
  }

  const configuredBase = String(
    import.meta.env.VITE_ADMIN_SCHOLARSHIPS_API_BASE || ""
  ).trim().replace(/\/+$/, "");

  // Production listing integration remains disabled until
  // explicitly configured after successful local testing.
  if (!configuredBase) {
    throw authError(
      "Admin listing API is not configured.",
      0,
      "ADMIN_LISTING_API_NOT_CONFIGURED"
    );
  }

  // Never send Admin tokens to an arbitrary API destination.
  if (configuredBase !== ADMIN_SCHOLARSHIPS_PROD_API) {
    throw authError(
      "Invalid Admin listing API destination.",
      403,
      "INVALID_API_DESTINATION"
    );
  }

  return configuredBase;
}

// ======================================================
// NEW: ADMIN ENDPOINT AND METHOD VALIDATION
// ======================================================

function isAllowedAdminListingRequest(pathname, method) {
  if (
    pathname === "/api/scholarships/admin/list" &&
    method === "GET"
  ) {
    return true;
  }

  if (
    /^\/api\/scholarships\/[a-zA-Z0-9_-]+\/admin-revision$/.test(
      pathname
    ) &&
    ["GET", "PUT"].includes(method)
  ) {
    return true;
  }

  if (
    /^\/api\/scholarships\/[a-zA-Z0-9_-]+\/status$/.test(
      pathname
    ) &&
    method === "PATCH"
  ) {
    return true;
  }

  if (
    /^\/api\/scholarships\/[a-zA-Z0-9_-]+$/.test(
      pathname
    ) &&
    ["PUT", "DELETE"].includes(method)
  ) {
    const listingId = pathname.split("/").pop();

    if (
      ["admin", "partner", "list", "sitemap"].includes(
        listingId.toLowerCase()
      )
    ) {
      return false;
    }

    return true;
  }

  return false;
}

// ======================================================
// NEW: ADMIN LISTING ERROR MESSAGES
// ======================================================

function adminListingErrorMessage(code, status) {
  const messages = {
    UNAUTHORIZED:
      "Your Admin session has expired. Please log in again.",

    FORBIDDEN:
      "You do not have permission to perform this action.",

    SESSION_REQUIRED:
      "Please log in as an Admin.",

    LISTING_NOT_FOUND:
      "The requested listing could not be found.",

    INVALID_LIST_FILTER:
      "Invalid listing search or filter.",

    NO_PENDING_REVISION:
      "This listing no longer has a pending revision.",

    REVISION_CHANGED:
      "This revision has changed. Reload the listing before continuing.",

    LISTING_CHANGED:
      "The listing has changed. Reload it before continuing.",

    INVALID_PENDING_REVISION:
      "The pending revision is invalid and cannot be approved.",

    INVALID_REVIEW_REQUEST:
      "The revision review request is invalid.",

    ADMIN_LISTINGS_UNAVAILABLE:
      "Admin listings are temporarily unavailable.",

    ADMIN_REVIEW_UNAVAILABLE:
      "Revision review is temporarily unavailable.",

    LISTING_DELETION_UNAVAILABLE:
      "Listing deletion is temporarily unavailable.",

    AUTH_UNAVAILABLE:
      "Authentication is temporarily unavailable.",

    ORIGIN_NOT_ALLOWED:
      "This website is not authorized to use the Admin API.",

    METHOD_NOT_ALLOWED:
      "This operation is not permitted.",

    AUTH_STATE_CHANGED_RETRY:
      "Your Admin session has changed. Please try again.",
  };

  if (messages[code]) {
    return messages[code];
  }

  if (status === 401) {
    return "Your Admin session has expired. Please log in again.";
  }

  if (status === 403) {
    return "You do not have permission to perform this action.";
  }

  if (status === 409) {
    return "The listing has changed or cannot be updated. Please reload.";
  }

  if (status === 429) {
    return "Too many requests. Please try again shortly.";
  }

  if (status >= 500) {
    return "The Admin listing service is temporarily unavailable.";
  }

  return `Admin listing request failed (HTTP ${status}).`;
}

// ======================================================
// NEW: AUTHENTICATED ADMIN LISTING REQUEST
// ======================================================

async function authenticatedFetch(path, options = {}) {
  const requestPath = String(path || "").trim();

  const method = String(
    options.method || "GET"
  ).trim().toUpperCase();

  // Only allow relative Scholarships API paths.
  if (
    !requestPath.startsWith("/api/scholarships/") ||
    requestPath.includes("\\") ||
    requestPath.includes("#") ||
    /[\u0000-\u0020\u007f]/.test(requestPath)
  ) {
    throw authError(
      "Invalid Admin API path.",
      400,
      "INVALID_API_PATH"
    );
  }

  const pathname = requestPath.split("?")[0];

  if (!isAllowedAdminListingRequest(pathname, method)) {
    throw authError(
      "This Admin API operation is not permitted.",
      403,
      "INVALID_API_OPERATION"
    );
  }

  // Query parameters are only required for listing discovery.
  if (
    requestPath.includes("?") &&
    pathname !== "/api/scholarships/admin/list"
  ) {
    throw authError(
      "Unexpected Admin API query parameters.",
      400,
      "INVALID_API_PATH"
    );
  }

  const apiBase = getAdminScholarshipsApiBase();
  const baseUrl = new URL(apiBase);
  const url = new URL(`${apiBase}${requestPath}`);

  const expectedPathname =
    baseUrl.pathname.replace(/\/+$/, "") + pathname;

  if (
    url.protocol !== "https:" ||
    url.origin !== baseUrl.origin ||
    url.pathname !== expectedPathname ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw authError(
      "Invalid Admin API destination.",
      403,
      "INVALID_API_DESTINATION"
    );
  }

  // Reuse the existing Admin session.
  const session = getStoredSession();
  const token = session?.accessToken;

  if (!token) {
    throw authError(
      "Your Admin session has expired. Please log in again.",
      401,
      "SESSION_REQUIRED"
    );
  }

  const ownerId = session.profileOwnerId;

  function isSameSession() {
    const current = getStoredSession();

    return Boolean(
      current &&
      current.accessToken === token &&
      current.profileOwnerId === ownerId
    );
  }

  function assertSameSession() {
    if (!isSameSession()) {
      throw authError(
        "Your Admin session has changed. Please try again.",
        409,
        "AUTH_STATE_CHANGED_RETRY"
      );
    }
  }

  if (options.signal?.aborted) {
    throw new DOMException(
      "Request cancelled",
      "AbortError"
    );
  }

  const headers = new Headers(options.headers || {});

  // Always replace any caller-supplied Authorization header.
  headers.set("Authorization", `Bearer ${token}`);
  headers.set("Accept", "application/json");

  if (
    options.body != null &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  assertSameSession();

  let response;

  try {
    response = await fetch(url.toString(), {
      method,
      headers,
      body: options.body,
      signal: options.signal,
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      mode: "cors",
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw error;
    }

    assertSameSession();

    throw authError(
      "Unable to connect to the Admin listing service. Please try again.",
      0,
      "NETWORK_ERROR"
    );
  }

  // Do not process responses belonging to an older session.
  assertSameSession();

  if (response.status === 401) {
    // Existing clearSession protection prevents an old request
    // from clearing a newer Admin session.
    clearSession(token);

    throw authError(
      "Your Admin session has expired. Please log in again.",
      401,
      "UNAUTHORIZED"
    );
  }

  if (!response.ok) {
    let data = null;

    try {
      data = await response.json();
    } catch {
      data = null;
    }

    assertSameSession();

    const code =
      typeof data?.error === "string"
        ? data.error
        : "ADMIN_API_REQUEST_FAILED";

    // A 403 does not necessarily mean the session has expired.
    // Preserve the session when an individual action is forbidden.
    throw authError(
      adminListingErrorMessage(code, response.status),
      response.status,
      code
    );
  }

  // Validate the response before returning it to the caller.
  let data;

  try {
    data = await response.clone().json();
  } catch (error) {
    if (error?.name === "AbortError") {
      throw error;
    }

    assertSameSession();

    throw authError(
      "Invalid Admin listing service response.",
      502,
      "INVALID_API_RESPONSE"
    );
  }

  assertSameSession();

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    data.ok === false
  ) {
    const code =
      typeof data?.error === "string"
        ? data.error
        : "INVALID_API_RESPONSE";

    throw authError(
      adminListingErrorMessage(code, 502),
      502,
      code
    );
  }

  // Preserve the same Response-based interface used by
  // partnerAuthenticatedFetch.
  return response;
}

// ======================================================
// EXPORT: EXISTING FUNCTIONS + NEW AUTHENTICATED FETCH
// ======================================================

async function memberDeletionRequest(input, { signal } = {}) {
  if (!["PREVIEW", "REQUEST", "STATUS"].includes(input?.action)) {
    throw authError("Invalid deletion action.", 400);
  }

  const session = getStoredSession();
  const token = session?.accessToken;

  if (!token) {
    throw authError(
      "Please sign in as administrator again.",
      401,
      "UNAUTHORIZED"
    );
  }

  const data = await request("member-deletion", {
    body: input,
    token,
    signal,
  });

  const current = getStoredSession();

  if (
    current?.accessToken !== token ||
    current?.profileOwnerId !== session.profileOwnerId
  ) {
    throw authError(
      "Administrator session changed.",
      401,
      "UNAUTHORIZED"
    );
  }

  return data;
}

export const AdminAuthSession = {
  memberDeletionRequest,
  login,
  verifySession,
  logout,
  getAccessToken,
  getStoredSession,
  clearSession,
  authenticatedFetch,
  SESSION_EVENT,
};