import { useEffect, useRef, useState } from "react";
import { AdminAuthSession } from "../../lib/adminAuthSession.js";

const CONFIRMATION = "DELETE MEMBER ACCOUNT";

function errorMessage(error) {
  const messages = {
    UNAUTHORIZED: "Your administrator session has expired. Please sign in again.",
    MEMBER_NOT_FOUND: "This member account no longer exists.",
    UNSUPPORTED_ACCOUNT: "This account cannot be deleted using this option.",
    MEMBER_IDENTITY_REVIEW_REQUIRED: "This membership requires identity review.",
    GOOGLE_SUBJECT_UNVERIFIED: "The Google identity requires additional review.",
    ACCOUNT_ALREADY_LOCKED: "This account is already locked or being changed.",
    DELETION_ALREADY_REQUESTED: "A deletion request already exists for this member.",
    ACCOUNT_OR_SESSION_CHANGED: "The account or administrator session changed. Please refresh and verify it again.",
    CONFIRMATION_OR_IDENTITY_MISMATCH: "The member identity or confirmation no longer matches.",
    REQUEST_NOT_FOUND: "The deletion request could not be found.",
  };

  return messages[error?.code] ||
    error?.message ||
    "The request could not be verified. Please try again.";
}

export default function AdminMemberDeletionDialog({
  member,
  initialReceipt,
  onAccepted,
  onCompleted,
  onClose,
}) {
  const [account, setAccount] = useState(null);
  const [receipt, setReceipt] = useState(initialReceipt || null);

  const [status, setStatus] = useState(
    initialReceipt ? "PROCESSING" : "LOADING"
  );

  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submitting = useRef(false);

  // Read-only verification of the exact target account.
  useEffect(() => {
    if (initialReceipt || !member) return;

    const controller = new AbortController();

    async function preview() {
      try {
        const data = await AdminAuthSession.memberDeletionRequest({
          action: "PREVIEW",
          email: member.email,
          role: member.role,
        }, {
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;

        const verified = data.account;

        if (
          !verified ||
          verified.email !== member.email ||
          verified.role !== member.role ||
          !verified.registeredId ||
          (
            member.expectedRegisteredId &&
            verified.registeredId !== member.expectedRegisteredId
          )
        ) {
          throw new Error(
            "The account has changed. Refresh the member list before proceeding."
          );
        }

        setAccount(verified);
        setStatus("READY");
      } catch (err) {
        if (controller.signal.aborted) return;

        setError(errorMessage(err));
        setStatus("ERROR");
      }
    }

    preview();

    return () => controller.abort();
  }, [member, initialReceipt]);

  // Poll only while the dialog is open.
  useEffect(() => {
    if (!receipt) return;

    const controller = new AbortController();
    let timer;

    async function checkStatus() {
      let delay = 4000;

      try {
        const data = await AdminAuthSession.memberDeletionRequest({
          action: "STATUS",
          registeredId: receipt.registeredId,
          requestId: receipt.requestId,
        }, {
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;

        if (!["PROCESSING", "COMPLETED", "REVIEW_REQUIRED"].includes(data.status)) {
          throw new Error("Deletion status is temporarily unavailable.");
        }

        setStatus(data.status);
        setError("");

        if (data.status === "COMPLETED") return;

        if (data.status === "REVIEW_REQUIRED") {
          delay = 30000;
        }

      } catch (err) {
        if (controller.signal.aborted) return;

        setError(errorMessage(err));

        if (err?.status === 401) return;

        delay = 10000;
      }

      if (!controller.signal.aborted) {
        timer = window.setTimeout(checkStatus, delay);
      }
    }

    checkStatus();

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [receipt]);

  async function submit() {
    if (
      submitting.current ||
      status !== "READY" ||
      confirmation !== CONFIRMATION ||
      !account
    ) {
      return;
    }

    submitting.current = true;
    setBusy(true);
    setError("");

    try {
      const data = await AdminAuthSession.memberDeletionRequest({
        action: "REQUEST",
        email: account.email,
        role: account.role,
        registeredId: account.registeredId,
        confirmation: CONFIRMATION,
      });

      if (
        data.accepted !== true ||
        data.registeredId !== account.registeredId ||
        !data.requestId
      ) {
        throw new Error(
          "The deletion request could not be confirmed. Refresh before attempting again."
        );
      }

      const nextReceipt = {
        email: account.email,
        role: account.role,
        registeredId: account.registeredId,
        requestId: data.requestId,
      };

      setReceipt(nextReceipt);
      setStatus("PROCESSING");
      onAccepted(nextReceipt);

    } catch (err) {
      setError(errorMessage(err));

      // Require a fresh account preview before another attempt.
      setStatus("ERROR");

    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const completed = status === "COMPLETED";

  const headingColor = completed
    ? "bg-[#6ea841]"
    : receipt
      ? "bg-[#153b6c]"
      : "bg-red-700";

  return (
    <div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-member-deletion-title"
        className="bg-white rounded-2xl shadow-xl w-full max-w-xl overflow-hidden max-h-[90vh] overflow-y-auto"
      >
        <h2
          id="admin-member-deletion-title"
          className={headingColor + " text-white text-xl font-semibold text-center px-6 py-5"}
        >
          Delete member account
        </h2>

        <div className="p-6 space-y-4">
          <div className="text-sm text-slate-700">
            <p><strong>Account:</strong> {account?.email || receipt?.email || member?.email}</p>
            <p className="capitalize">
              <strong>Role:</strong> {account?.role || receipt?.role || member?.role}
            </p>
          </div>

          {status === "LOADING" && (
            <p aria-live="polite">
              Verifying the member account...
            </p>
          )}

          {status === "READY" && (
            <>
              <p>
                The member's profile and sign-in identity will be permanently removed.
              </p>

              <p>
                Academic posts, comments and replies will remain attributed to Former Member.
              </p>

              <p className="text-red-700 font-medium">
                Completed account deletion cannot be undone.
              </p>

              <label htmlFor="admin-delete-confirm" className="block text-sm font-medium">
                Type DELETE MEMBER ACCOUNT to confirm.
              </label>

              <input
                id="admin-delete-confirm"
                autoComplete="off"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                disabled={busy}
                className="w-full border border-slate-300 rounded-lg px-3 py-3"
              />

              <button
                type="button"
                disabled={busy || confirmation !== CONFIRMATION}
                onClick={submit}
                className="w-full rounded-lg bg-red-700 text-white px-4 py-3 font-medium hover:bg-red-800 disabled:opacity-40"
              >
                {busy ? "Submitting request..." : "Request permanent deletion"}
              </button>
            </>
          )}

          {status === "PROCESSING" && (
            <div aria-live="polite" className="space-y-3">
              <p className="font-semibold text-lg">
                The member's account deletion is being processed.
              </p>
              <p className="text-slate-600">
                You may close this window and continue your administrative work.
                Check the request status again from this page.
              </p>
            </div>
          )}

          {status === "REVIEW_REQUIRED" && (
            <div aria-live="polite" className="space-y-2">
              <p className="font-semibold text-lg">
                This account deletion requires additional review.
              </p>
              <p className="text-slate-600">
                Permanent deletion has not yet been confirmed.
              </p>
            </div>
          )}

          {completed && (
            <div aria-live="polite" className="space-y-3">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-green-600 bg-green-50 text-green-700 text-3xl">
                ✓
              </div>
              <p className="text-center text-lg font-semibold text-green-700">
                The member's account has been successfully deleted.
              </p>
              <p className="text-slate-600">
                The retained academic discussions are attributed to Former Member.
              </p>
            </div>
          )}

          {receipt && !completed && (
            <p className="text-xs text-slate-500 break-all">
              Request reference: {receipt.requestId}
            </p>
          )}

          {error && (
            <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-lg p-3">
              {error}
            </p>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => completed ? onCompleted(receipt) : onClose()}
            className={
              completed
                ? "w-full bg-[#6ea841] text-white rounded-lg px-4 py-3 font-medium"
                : "w-full border border-slate-300 rounded-lg px-4 py-3 hover:bg-slate-50 disabled:opacity-40"
            }
          >
            {completed ? "OK" : receipt ? "Close" : "Cancel"}
          </button>
        </div>
      </section>
    </div>
  );
}
