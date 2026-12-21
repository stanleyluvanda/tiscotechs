import { beginAccountDeletionCompletion } from "./AccountDeletionCompletion.jsx";
import { useRef, useState } from "react";

import {
  previewAccountDeletion,
  requestAccountDeletion
} from "../../lib/accountDeletionApi";

const ENABLED =
  import.meta.env.VITE_ACCOUNT_DELETION_UI_ENABLED === "true";

const CONFIRMATION = "DELETE MY ACCOUNT";

export default function AccountDeletionControl({ user, stored }) {
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [session, setSession] = useState(null);
  const [account, setAccount] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(null);
  const [attempted, setAttempted] = useState(false);

  const running = useRef(false);

  if (!ENABLED) return null;

  async function openDialog() {
    setOpen(true);

    if (submitted || attempted) return;

    setError("");
    setConfirmation("");
    setSession(null);

    setBusy(true);

    try {
      const displayed = user?.email ? user : stored;

      if (
        user?.email &&
        stored?.email &&
        String(user.email).toLowerCase() !==
          String(stored.email).toLowerCase()
      ) {
        throw new Error(
          "Your dashboard and active account do not match. Please sign in again."
        );
      }

      const verified = await previewAccountDeletion(displayed);

      setAccount(verified.account);
      setSession(verified.session);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();

    if (
      running.current ||
      attempted ||
      submitted ||
      !session ||
      confirmation !== CONFIRMATION
    ) return;

    running.current = true;
    setBusy(true);
    setError("");
    setAttempted(true);

    try {
      const result = await requestAccountDeletion(account, session);
      setSubmitted(result.requestId);
      setConfirmation("");

      if (beginAccountDeletionCompletion(
        account, session, result
      )) {
        setOpen(false);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="mt-5 border-t border-slate-200 pt-4">
      <button
        type="button"
        onClick={openDialog}
        className="w-full rounded-xl border border-red-300 px-3 py-2
                   text-sm font-medium text-red-700 hover:bg-red-50"
      >
        Delete account
      </button>

      {open && (
        <div className="fixed inset-0 z-[130] flex items-center
                        justify-center bg-black/50 p-4">

          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="account-deletion-title"
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto
                       rounded-2xl bg-white p-6 shadow-xl"
          >
            <h4
              id="account-deletion-title"
              className="text-lg font-semibold text-red-700"
            >
              Delete your account
            </h4>

            {submitted ? (
              <div className="mt-4 space-y-3">
                <p className="font-medium text-green-700">
                  Deletion request received.
                </p>

                <p className="text-sm text-slate-600">
                  Your request will be processed. Your account has
                  not yet been confirmed as permanently deleted.
                  Some requests may require additional review.
                  You may sign out now.
                </p>

                <p className="break-all text-xs text-slate-500">
                  Request reference: {submitted}
                </p>
              </div>
            ) : (
              <form onSubmit={submit} className="mt-4 space-y-4">
                {account?.email && (
                  <p className="break-all text-sm font-medium text-slate-700">
                    Account: {account.email}
                  </p>
                )}

                <p className="text-sm text-slate-700">
                  This requests permanent deletion of your
                  ScholarsKnowledge account.
                </p>

                <ul className="list-disc space-y-2 pl-5
                               text-sm text-slate-600">
                  <li>Your member profile and sign-in identity will be removed.</li>
                  <li>Academic and dashboard posts, comments and replies will remain attributed to Former Member.</li>
                  <li>Existing dashboard discussions are not deleted.</li>
                  <li>Profile media may require additional review.</li>
                  <li>Your Google or Gmail account will not be deleted.</li>
                </ul>

                <p className="text-sm font-medium text-red-700">
                  Completed account deletion cannot be undone.
                </p>

                {error && (
                  <p role="alert" className="text-sm text-red-700">
                    {error}
                  </p>
                )}

                {!attempted && session && (
                  <label className="block text-sm text-slate-700">
                    Type DELETE MY ACCOUNT to confirm.

                    <input
                      type="text"
                      autoComplete="off"
                      value={confirmation}
                      onChange={e => setConfirmation(e.target.value)}
                      disabled={busy}
                      className="mt-2 w-full rounded-xl border
                                 border-slate-300 px-3 py-2"
                    />
                  </label>
                )}

                {!attempted && (
                  <button
                    type="submit"
                    disabled={
                      busy ||
                      !session ||
                      confirmation !== CONFIRMATION
                    }
                    className="w-full rounded-xl bg-red-700 px-4 py-2
                               text-sm font-medium text-white
                               disabled:opacity-50"
                  >
                    {busy ? "Please wait…" : "Request permanent deletion"}
                  </button>
                )}
              </form>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => setOpen(false)}
              className="mt-4 w-full rounded-xl border border-slate-300
                         px-4 py-2 text-sm text-slate-700"
            >
              {submitted || attempted ? "Close" : "Cancel"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
