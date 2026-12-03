// src/lib/partnerAuthenticatedApi.js

import { ScholarsAuthSession } from "./scholarsAuthSession";

const PARTNER_API_BASE =
  "https://i0iqoh4ur0.execute-api.us-east-1.amazonaws.com/prod";

const PARTNER_EDIT_TEST_API_BASE =
  "https://4sapm06f8j.execute-api.us-east-1.amazonaws.com";

export class PartnerApiError extends Error {
  constructor(
    message,
    status = 0,
    code = "PARTNER_API_ERROR"
  ) {
    super(message);
    this.name = "PartnerApiError";
    this.status = status;
    this.code = code;
  }
}

function isLocalDevelopment() {
  return import.meta.env.DEV;
}

function isIsolatedTestRequest(pathname, method) {
  // Protected Partner listing retrieval.
  if (
    pathname === "/api/scholarships/partner/list" &&
    method === "GET"
  ) {
    return true;
  }

  // Retrieve and submit Partner listing edits.
  if (
    /^\/api\/scholarships\/[a-zA-Z0-9_-]+\/partner-edit$/.test(
      pathname
    ) &&
    (method === "GET" || method === "PUT")
  ) {
    return true;
  }

  // Partner listing status management.
  if (
    /^\/api\/scholarships\/[a-zA-Z0-9_-]+\/status$/.test(
      pathname
    ) &&
    method === "PATCH"
  ) {
    return true;
  }

  // Partner listing deletion.
  if (
    /^\/api\/scholarships\/[a-zA-Z0-9_-]+$/.test(
      pathname
    ) &&
    method === "DELETE"
  ) {
    return true;
  }

  return false;
}

async function getSessionSnapshot() {
  const sessionExists =
    await ScholarsAuthSession.doesSessionExist();

  if (!sessionExists) {
    throw new PartnerApiError(
      "Your session has expired. Please log in again.",
      401,
      "SESSION_REQUIRED"
    );
  }

  const userId =
    await ScholarsAuthSession.getUserId();

  const accessToken =
    await ScholarsAuthSession.getAccessToken();

  if (!userId || !accessToken) {
    throw new PartnerApiError(
      "Your session has expired. Please log in again.",
      401,
      "ACCESS_TOKEN_UNAVAILABLE"
    );
  }

  return {
    userId,
    accessToken
  };
}

async function assertSameSession(snapshot) {
  const current = await getSessionSnapshot();

  if (
    current.userId !== snapshot.userId ||
    current.accessToken !== snapshot.accessToken
  ) {
    throw new PartnerApiError(
      "Your active session has changed. Please retry the request.",
      409,
      "SESSION_CHANGED"
    );
  }
}

export async function partnerAuthenticatedFetch(
  path,
  options = {}
) {
  const requestPath = String(path || "").trim();

  // Reject malformed or potentially unsafe paths.
  if (
    !requestPath ||
    /[\s\\#\u0000-\u001F\u007F]/.test(requestPath) ||
    !(
      requestPath === "/api/scholarships" ||
      requestPath.startsWith("/api/scholarships/") ||
      requestPath.startsWith("/api/scholarships?")
    )
  ) {
    throw new PartnerApiError(
      "Invalid Partner API path.",
      400,
      "INVALID_API_PATH"
    );
  }

  const method = String(
    options.method || "GET"
  ).toUpperCase();

  if (
    !["GET", "POST", "PUT", "PATCH", "DELETE"].includes(
      method
    )
  ) {
    throw new PartnerApiError(
      "Unsupported Partner API method.",
      400,
      "INVALID_API_METHOD"
    );
  }

  // Parse pathname separately from query parameters.
  const parsedPath = new URL(
    requestPath,
    PARTNER_EDIT_TEST_API_BASE
  );

  const pathname = parsedPath.pathname;
  const originalPathname = requestPath.split("?")[0];

  if (
    parsedPath.origin !==
      new URL(PARTNER_EDIT_TEST_API_BASE).origin ||
    pathname !== originalPathname
  ) {
    throw new PartnerApiError(
      "Invalid Partner API destination.",
      400,
      "INVALID_API_DESTINATION"
    );
  }

  const localDevelopment = isLocalDevelopment();

  const supportedTestRequest =
    isIsolatedTestRequest(pathname, method);

  const useTestApi =
    localDevelopment &&
    supportedTestRequest;

  // Never send unsupported local mutations to production.
  if (
    localDevelopment &&
    method !== "GET" &&
    !supportedTestRequest
  ) {
    throw new PartnerApiError(
      "This operation is not available in the isolated test API.",
      403,
      "TEST_OPERATION_NOT_AVAILABLE"
    );
  }

  // The protected listing endpoint is currently test-only.
  if (
    !localDevelopment &&
    pathname === "/api/scholarships/partner/list"
  ) {
    throw new PartnerApiError(
      "The protected Partner listing API has not been enabled for production.",
      503,
      "PRODUCTION_ROUTE_NOT_ENABLED"
    );
  }

  const apiBase = useTestApi
    ? PARTNER_EDIT_TEST_API_BASE
    : PARTNER_API_BASE;

  const url = new URL(apiBase + requestPath);
  const allowedBase = new URL(apiBase);

  const expectedPathname = useTestApi
    ? pathname
    : "/prod" + pathname;

  if (
    url.origin !== allowedBase.origin ||
    url.pathname !== expectedPathname ||
    url.search !== parsedPath.search
  ) {
    throw new PartnerApiError(
      "Invalid Partner API destination.",
      400,
      "INVALID_API_DESTINATION"
    );
  }

  const sessionSnapshot =
    await getSessionSnapshot();

  const headers = new Headers(
    options.headers || {}
  );

  headers.set(
    "Authorization",
    `Bearer ${sessionSnapshot.accessToken}`
  );

  await assertSameSession(sessionSnapshot);

  let response;

  try {
    response = await fetch(url.toString(), {
      ...options,
      method,
      headers,

      ...(useTestApi
        ? { credentials: "omit" }
        : {}),

      cache: "no-store",
      redirect: "error"
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw error;
    }

    throw new PartnerApiError(
      "Unable to connect to the server. Please try again.",
      0,
      "NETWORK_ERROR"
    );
  }

  // Reject responses associated with an earlier session.
  await assertSameSession(sessionSnapshot);

  if (!response.ok) {
    let data = {};

    try {
      data = await response.json();
    } catch (error) {
      if (error?.name === "AbortError") {
        throw error;
      }
    }

    await assertSameSession(sessionSnapshot);

    if (response.status === 401) {
      throw new PartnerApiError(
        data.message ||
          "Your session has expired. Please log in again.",
        401,
        data.error || "UNAUTHORIZED"
      );
    }

    if (response.status === 403) {
      throw new PartnerApiError(
        data.message ||
          "You do not have permission to perform this action.",
        403,
        data.error || "FORBIDDEN"
      );
    }

    if (response.status === 409) {
      throw new PartnerApiError(
        data.message ||
          "The listing or session has changed. Please refresh and try again.",
        409,
        data.error || "CONFLICT"
      );
    }

    throw new PartnerApiError(
      data.message ||
        data.error ||
        `Request failed with HTTP ${response.status}.`,
      response.status,
      data.error || "API_REQUEST_FAILED"
    );
  }

  return response;
}