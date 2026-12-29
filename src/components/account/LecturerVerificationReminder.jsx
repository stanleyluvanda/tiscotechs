import { useEffect, useRef, useState } from "react";
import { canonicalLinkedInProfile, requestLecturerVerification } from "../../lib/lecturerVerificationApi.js";

const DISMISS_MS = 24 * 60 * 60 * 1000;
const storageKey = id => "scholars:lecturer-verification-reminder:" + id;

function snoozed(id) {
  try { return Number(localStorage.getItem(storageKey(id)) || 0) > Date.now(); }
  catch { return false; }
}

function snooze(id) {
  try { localStorage.setItem(storageKey(id), String(Date.now() + DISMISS_MS)); }
  catch {}
}

export default function LecturerVerificationReminder({ accountEmail }) {
  const [prompt, setPrompt] = useState(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submission = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    setPrompt(null);
    setUrl("");
    setBusy(false);
    setError("");
    if (accountEmail) {
      requestLecturerVerification("status", {signal:controller.signal})
        .then(({subjectId, status}) => {
          if (controller.signal.aborted || !status.eligible || snoozed(subjectId)) return;
          if (!["unverified", "rejected", "revoked"].includes(status.status)) return;
          setPrompt({subjectId, status:status.status, accountEmail});
          setUrl(status.linkedinUrl || "");
        })
        .catch(() => {
          // Verification is optional to access the dashboard. An API outage,
          // expired session, or not-yet-deployed endpoint must never block it.
        });
    }
    return () => {
      controller.abort();
      submission.current?.abort();
      submission.current = null;
    };
  }, [accountEmail]);

  function dismiss() {
    if (busy) return;
    if (prompt?.status !== "pending") snooze(prompt.subjectId);
    setPrompt(null);
  }

  async function submit(event) {
    event.preventDefault();
    if (!prompt || prompt.accountEmail !== accountEmail || submission.current) return;
    const linkedinUrl = canonicalLinkedInProfile(url);
    if (!linkedinUrl) {
      setError("Enter your LinkedIn personal profile URL, beginning with https://www.linkedin.com/in/.");
      return;
    }
    const controller = new AbortController();
    submission.current = controller;
    setBusy(true);
    setError("");
    try {
      const result = await requestLecturerVerification("submit", {
        linkedinUrl, subjectId:prompt.subjectId, signal:controller.signal,
      });
      if (controller.signal.aborted) return;
      if (result.status.status !== "pending") throw new Error("Verification was not submitted. Please reopen your dashboard.");
      setPrompt(previous => previous ? {...previous, status:"pending"} : null);
      try { localStorage.removeItem(storageKey(prompt.subjectId)); } catch {}
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message || "Please try again later.");
    } finally {
      if (submission.current === controller) {
        submission.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }

  if (!prompt || prompt.accountEmail !== accountEmail) return null;
  const pending = prompt.status === "pending";
  return (
    <section role="dialog" aria-modal="false" aria-labelledby="lecturer-verification-title"
      className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[70] w-[calc(100%-2rem)] max-w-md rounded-2xl border border-blue-100 bg-white p-5 shadow-2xl max-h-[90dvh] overflow-y-auto">
      <div className="relative">
        <h2 id="lecturer-verification-title" className="w-full px-6 text-center text-lg font-semibold text-slate-900">
          {pending ? "Verification submitted" : (
    <>
      <span className="block text-xs sm:text-[13px] sm:whitespace-nowrap font-semibold text-blue-800">
        Help us keep ScholarsKnowledge safe and trusted
      </span>
      <span className="block mt-2">
        Verify your lecturer profile
      </span>
    </>
  )}
        </h2>
        <button type="button" disabled={busy} onClick={dismiss}
          aria-label="Close lecturer verification"
          className="absolute right-0 top-0 rounded-full px-2 text-xl leading-none text-slate-500 hover:bg-slate-100 disabled:opacity-50">×</button>
      </div>
      {pending ? (
        <>
          <p className="mt-3 text-sm text-slate-700">
            Your LinkedIn profile is pending administrator review. You can continue using ScholarsKnowledge as usual.
          </p>
          <button type="button" onClick={dismiss} className="mt-4 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white">Done</button>
        </>
      ) : (
        <form onSubmit={submit} className="mt-3 space-y-3">
          <p className="text-sm text-slate-700">
            {prompt.status === "rejected" || prompt.status === "revoked"
              ? "Your lecturer status could not be confirmed. You may submit an updated LinkedIn profile for review."
              : "Share your public LinkedIn profile so an administrator can confirm your academic affiliation and teaching role and verify your ScholarsKnowledge lecturer account."}
          </p>
          <p className="text-xs text-slate-500">Your link will only be shared with authorized administrators and used solely for verification purposes. Verification does not interrupt your access to the platform.</p>
          <label htmlFor="lecturer-linkedin-url" className="block text-sm font-medium text-slate-700">LinkedIn profile link</label>
          <input id="lecturer-linkedin-url" type="url" required maxLength={500} value={url}
            onChange={event => setUrl(event.target.value)} disabled={busy}
            placeholder="https://www.linkedin.com/in/your-name/"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100" />
          <p className="text-xs text-slate-500">Open your LinkedIn profile and copy its address from your browser.</p>
          {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button type="button" disabled={busy} onClick={dismiss} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700 disabled:opacity-50">Not now</button>
            <button type="submit" disabled={busy || !url.trim()} className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
              {busy ? "Submitting…" : "Submit for verification"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
