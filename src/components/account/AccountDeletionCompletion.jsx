import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ScholarsAuthSession } from "../../lib/scholarsAuthSession";

const ENABLED =
  import.meta.env.VITE_ACCOUNT_DELETION_UI_ENABLED === "true";

const STORAGE_KEY = "sk.accountDeletionCompletion";
const START_EVENT = "sk:account-deletion-started";

const API_BASE =
  "https://287gaj3pt3.execute-api.us-east-1.amazonaws.com/default";

const signOutHandlers = new Map();

function validReceipt(value) {
  return Boolean(
    value &&
    typeof value.registeredId === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(value.registeredId) &&
    typeof value.sessionUserId === "string" &&
    ["student", "lecturer"].includes(value.role) &&
    ["google", "emailpassword"].includes(value.provider) &&
    /^[a-f0-9-]{36}$/.test(value.requestId || "") &&
    /^[a-f0-9]{64}$/.test(value.statusToken || "")
  );
}

function readReceipt() {
  try {
    const value = JSON.parse(
      sessionStorage.getItem(STORAGE_KEY) || "null"
    );
    return validReceipt(value) ? value : null;
  } catch {
    return null;
  }
}

function saveReceipt(receipt) {
  try {
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(receipt)
    );
  } catch {}
}

function clearReceipt() {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {}
}

export function beginAccountDeletionCompletion(
  account, session, result
) {
  const receipt = {
    registeredId: account.registeredId,
    sessionUserId: session.userId,
    role: session.role,
    provider: session.provider,
    requestId: result.requestId,
    statusToken: result.statusToken
  };

  if (!ENABLED || !validReceipt(receipt)) {
    return false;
  }

  saveReceipt(receipt);

  window.dispatchEvent(
    new CustomEvent(START_EVENT, { detail: receipt })
  );

  return true;
}

// Register the existing dashboard sign-out function.
// Ordinary sign-out behavior is not changed.
export function useAccountDeletionSignOut(role, handler) {
  const latest = useRef(handler);
  latest.current = handler;

  useEffect(() => {
    if (!ENABLED) return;

    const logout = () => latest.current();

    signOutHandlers.set(role, logout);

    return () => {
      if (signOutHandlers.get(role) === logout) {
        signOutHandlers.delete(role);
      }
    };
  }, [role]);
}

async function checkStatus(receipt) {
  const path = receipt.provider === "google"
    ? "/api/auth-st-google-test/account-deletion"
    : "/api/auth-st-prod/account-deletion";

  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    20000
  );

  try {
    const response = await fetch(API_BASE + path, {
      method: "POST",
      credentials: "omit",
      cache: "no-store",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        confirmation: "CHECK_DELETION_STATUS",
        registeredId: receipt.registeredId,
        requestId: receipt.requestId,
        statusToken: receipt.statusToken
      })
    });

    const data = await response.json();

    if (
      response.status === 404 &&
      data.error === "DELETION_STATUS_NOT_AVAILABLE"
    ) {
      return "UNAVAILABLE";
    }

    if (
      response.status !== 200 ||
      data.ok !== true ||
      !["PROCESSING", "COMPLETED", "REVIEW_REQUIRED"]
        .includes(data.status)
    ) {
      throw new Error("Completion status unavailable");
    }

    return data.status;
  } finally {
    clearTimeout(timeout);
  }
}

async function signOutDeletedAccount(receipt, confirmed = false) {
  const allowedIds = new Set([
    receipt.registeredId,
    receipt.sessionUserId
  ]);

  let sessionId = null;
  let sessionAbsent = false;

  try {
    if (await ScholarsAuthSession.doesSessionExist()) {
      sessionId = await ScholarsAuthSession.getUserId();
    } else {
      sessionAbsent = true;
    }
  } catch {}

  // Never sign out a different account that has since signed in.
  if (sessionId && !allowedIds.has(sessionId)) {
    return "different";
  }

  const cachedIds = [];
  let cachedUser = false;

  for (const storage of [
    window.localStorage,
    window.sessionStorage
  ]) {
    try {
      const raw = storage.getItem("currentUser");

      if (raw) {
        cachedUser = true;
        const user = JSON.parse(raw);

        for (const id of [
          user.id, user.uid, user.supertokensUserId,
          user.registeredUserId, user.sessionUserId
        ]) {
          if (typeof id === "string" && id) {
            cachedIds.push(id);
          }
        }
      }

      for (const key of [
        "authUserId", "activeUserId",
        "currentUserId", "loggedInUserId"
      ]) {
        const id = storage.getItem(key);
        if (id) cachedIds.push(id);
      }
    } catch {}
  }

  if (
    cachedIds.length &&
    !cachedIds.some(id => allowedIds.has(id))
  ) {
    return "different";
  }

  const logout = signOutHandlers.get(receipt.role);

  if (logout) {
    await logout();
    return "signedOut";
  }

  if (sessionAbsent && !cachedUser && !cachedIds.length) {
    return "signedOut";
  }

  // The backend has confirmed permanent deletion and the
  // dashboard has already redirected to the login page.
  // Its sign-out callback may no longer be mounted.
  if (
    confirmed &&
    ["/login", "/login/"].includes(window.location.pathname)
  ) {
    // Clear any remaining SDK session for this exact identity.
    if (sessionId && allowedIds.has(sessionId)) {
      try {
        await ScholarsAuthSession.signOut();
      } catch {
        // The backend has already revoked the deleted identity.
      }
    }

    // Remove only browser identity records belonging to the
    // deleted account. Preserve unrelated accounts and data.
    const identityKeys = [
      "authUserId",
      "activeUserId",
      "currentUserId",
      "loggedInUserId"
    ];

    for (const storage of [
      window.localStorage,
      window.sessionStorage
    ]) {
      try {
        const oldIdentity = identityKeys.some(key =>
          allowedIds.has(storage.getItem(key))
        );

        const raw = storage.getItem("currentUser");

        if (raw) {
          const user = JSON.parse(raw);

          const ids = [
            user.id,
            user.uid,
            user.supertokensUserId,
            user.registeredUserId,
            user.sessionUserId
          ].filter(id => typeof id === "string" && id);

          if (
            ids.some(id => allowedIds.has(id)) ||
            (!ids.length && oldIdentity)
          ) {
            storage.removeItem("currentUser");
          }
        }

        for (const key of identityKeys) {
          if (allowedIds.has(storage.getItem(key))) {
            storage.removeItem(key);
          }
        }
      } catch {}
    }

    window.dispatchEvent(new Event("auth:changed"));
    window.dispatchEvent(new Event("user:updated"));

    return "signedOut";
  }

  throw new Error("Waiting for existing dashboard sign-out");
}

export default function AccountDeletionCompletion() {
  const [receipt, setReceipt] = useState(readReceipt);
  const [status, setStatus] = useState("PROCESSING");
  const [notice, setNotice] = useState(null);
  const [hidden, setHidden] = useState(false);
  const [message, setMessage] = useState("");

  const signingOut = useRef(null);

  async function runSignOut(current, confirmed = false) {
    if (signingOut.current) {
      return signingOut.current;
    }

    const operation = signOutDeletedAccount(current, confirmed);
    signingOut.current = operation;

    try {
      return await operation;
    } finally {
      signingOut.current = null;
    }
  }

  useEffect(() => {
    function onStarted(event) {
      if (!validReceipt(event.detail)) return;

      setReceipt(event.detail);
      setStatus("PROCESSING");
      setHidden(false);
      setMessage("");
      setNotice(null);
    }

    window.addEventListener(START_EVENT, onStarted);

    return () => {
      window.removeEventListener(START_EVENT, onStarted);
    };
  }, []);

  useEffect(() => {
    if (!ENABLED || !receipt) return;

    let stopped = false;
    let timer;

    async function poll() {
      let delay = 10000;

      try {
        const result = await checkStatus(receipt);

        if (stopped) return;

        setStatus(result);
        setMessage("");

        if (result === "COMPLETED") {
          setHidden(false);
          setMessage("Finishing sign-out…");

          const outcome = await runSignOut(receipt, true);

          if (stopped) return;

          clearReceipt();

          setNotice({
            role: receipt.role,
            differentAccount: outcome === "different"
          });

          setReceipt(null);
          setMessage("");
          return;
        }

        if (result === "UNAVAILABLE") {
          setHidden(false);
          return;
        }

        if (result === "REVIEW_REQUIRED") {
          delay = 60000;
        }
      } catch {
        if (stopped) return;

        setMessage(
          "Checking your deletion status. Please wait…"
        );

        delay = 15000;
      }

      if (!stopped) {
        timer = setTimeout(poll, delay);
      }
    }

    poll();

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [receipt]);

  async function leaveProcessing() {
    if (!receipt) return;

    try {
      await runSignOut(receipt);

      if (status === "UNAVAILABLE") {
        clearReceipt();
        setReceipt(null);
      } else {
        // Existing logout may clear session storage.
        // Restore only the receipt, not any deleted profile.
        saveReceipt(receipt);
      }

      setHidden(true);
    } catch {
      setMessage(
        "Automatic sign-out is unavailable. Please try again."
      );
    }
  }

  function acknowledge() {
    const current = notice;
    setNotice(null);

    if (current && !current.differentAccount) {
      window.location.replace(
        "/login?role=" + current.role
      );
    }
  }

  if (!ENABLED || (!notice && (!receipt || hidden))) {
    return null;
  }

  return createPortal(
    <div className="fixed inset-0 z-[2147483647] flex items-center justify-center bg-black/50 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="deletion-completion-title"
        className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <header className={
          notice
            ? "bg-[#6aab43] px-6 py-5 text-white"
            : "bg-[#153b70] px-6 py-5 text-white"
        }>
          <h2
            id="deletion-completion-title"
            className="text-center text-xl font-semibold"
          >
            Account deletion
          </h2>
        </header>

        <div className="space-y-5 p-6">
          {notice ? (
            <>
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border-2 border-green-600 bg-green-50 text-3xl font-bold text-green-700">
                ✓
              </div>

              <p className="text-center text-lg font-semibold text-green-700">
                You have successfully deleted your account.
              </p>

              <p className="text-slate-700">
                You can re-register at any time using the
                same email address or a different one.
              </p>

              <p className="text-slate-700">
                Thank you for being part of our intellectual community.
              </p>

              {notice.differentAccount && (
                <p className="text-sm text-slate-500">
                  Your current sign-in has been left unchanged.
                </p>
              )}

              <button
                type="button"
                autoFocus
                onClick={acknowledge}
                className="w-full rounded-xl bg-[#6aab43] px-4 py-3 font-medium text-white hover:bg-green-700"
              >
                OK
              </button>
            </>
          ) : (
            <>
              <div aria-live="polite" className="space-y-3">
                <p className="text-lg font-semibold text-slate-900">
                  {status === "REVIEW_REQUIRED"
                    ? "Your account deletion requires additional review."
                    : status === "UNAVAILABLE"
                      ? "Deletion status could not be confirmed."
                      : "Your account deletion is being processed."}
                </p>

                <p className="text-sm text-slate-600">
                  {status === "UNAVAILABLE"
                    ? "Please contact support using the request reference below."
                    : "You will receive confirmation when your account has been permanently deleted."}
                </p>

                {message && (
                  <p className="text-sm text-slate-600">
                    {message}
                  </p>
                )}
              </div>

              <p className="break-all text-xs text-slate-500">
                Request reference: {receipt.requestId}
              </p>

              <button
                type="button"
                onClick={leaveProcessing}
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm text-slate-700"
              >
                Sign out now
              </button>
            </>
          )}
        </div>
      </section>
    </div>,
    document.body
  );
}
