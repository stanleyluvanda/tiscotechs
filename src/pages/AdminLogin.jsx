// src/pages/AdminLogin.jsx
import { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import useNoIndex from "../lib/useNoIndex";
import { markActiveUser } from "../lib/authState.js";
import { AdminAuthSession } from "../lib/adminAuthSession.js";

// Legacy Support Inbox compatibility only. Never use this as Admin authentication.
const SUPPORT_ADMIN_TOKEN = String(import.meta.env.VITE_SUPPORT_ADMIN_TOKEN || "").trim();

function activateProfile(user) {
  const email = String(user.email || "").trim().toLowerCase();

  if (!email || user.role !== "admin") {
    throw new Error("Invalid Admin profile.");
  }

  // Associate the profile with the current Admin session.
  const session = AdminAuthSession.getStoredSession();
  const profileOwnerId = session?.profileOwnerId;

  if (!session || !profileOwnerId) {
    throw new Error("Invalid Admin session ownership.");
  }

  const profile =
    user.profile && typeof user.profile === "object"
      ? user.profile
      : {};

  const payload = {
    email,
    role: "admin",
    name: profile.name || "Site Administrator",
    profile,
    loggedInAt: new Date().toISOString(),
    profileOwnerId,
  };

  localStorage.setItem(
    "adminAuth",
    JSON.stringify(payload)
  );

  markActiveUser({
    ...payload,
    id: email,
    uid: email,
  });

  // Preserve existing Support Inbox compatibility.
  // Do not initialize production Support access in local testing.
  if (!import.meta.env.DEV && SUPPORT_ADMIN_TOKEN) {
    localStorage.setItem(
      "supportAdminAuth",
      JSON.stringify({
        token: SUPPORT_ADMIN_TOKEN,
        profileOwnerId,
      })
    );

    localStorage.setItem(
      "adminAuth",
      JSON.stringify({
        ...payload,
        supportToken: SUPPORT_ADMIN_TOKEN,
      })
    );
  } else {
    localStorage.removeItem("supportAdminAuth");
  }
}

function safeRedirect(from) {
  const target = typeof from === "string" ? from :
    (from?.pathname || "") + (from?.search || "");
  if (!/^\/admin\/(?!login(?:[/?#]|$))[^\\]*$/.test(target)) return "/admin/dashboard";
  const url = new URL(target, window.location.origin);
  return url.origin === window.location.origin && url.pathname.startsWith("/admin/") && url.pathname !== "/admin/login"
    ? url.pathname + url.search : "/admin/dashboard";
}

export default function AdminLogin() {
  useNoIndex();
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);
  const submitting = useRef(false);
  const loginController = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = safeRedirect(location.state?.from);

  useEffect(() => {
    const controller = new AbortController();
    async function verify() {
      setChecking(true);
      try {
        const session = await AdminAuthSession.verifySession({ signal: controller.signal });
        if (controller.signal.aborted) return;
        if (session?.authenticated) {
          activateProfile(session.user);
          navigate(redirectTo, { replace: true });
        }
      } catch (err) {
        if (!controller.signal.aborted) setError("Could not verify Admin session. Please sign in again.");
      } finally {
        if (!controller.signal.aborted) setChecking(false);
      }
    }
    verify();
    return () => {
      controller.abort();
      loginController.current?.abort();
    };
  }, [navigate, redirectTo]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (checking || submitting.current) return;
    submitting.current = true;
    const controller = new AbortController();
    loginController.current = controller;
    setError("");
    setLoading(true);
    try {
      const { user } = await AdminAuthSession.login(email, pass, { signal: controller.signal });
      if (controller.signal.aborted) return;
      activateProfile(user);
      setPass("");
      navigate(redirectTo, { replace: true });
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err.status ? err.message : "Could not complete Admin sign in. Please try again.");
      }
    } finally {
      submitting.current = false;
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <div className="mb-4">
          <h1 className="text-2xl font-bold text-slate-900">Admin Login</h1>
          <p className="text-slate-600 mt-1">
            Sign in to access the admin console.
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm p-3">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Email
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full border border-slate-300 rounded-lg px-3 py-2"
              placeholder="admin@scholarsknowledge.com"
              autoFocus
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Password
            </label>
            <div className="flex items-center gap-2">
              <input
                type={showPass ? "text" : "password"}
                value={pass}
                onChange={(e) => setPass(e.target.value)}
                required
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowPass((s) => !s)}
                className="text-sm text-slate-600 hover:underline"
              >
                {showPass ? "Hide" : "Show"}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || checking}
            className="w-full rounded-full bg-slate-900 text-white px-5 py-2.5 font-semibold hover:opacity-90 disabled:opacity-60"
          >
            {checking ? "Verifying session…" : loading ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <div className="mt-6 text-center">
          <Link to="/" className="text-sm text-blue-600 hover:underline">
            ← Back to Home
          </Link>
        </div>
      </div>
    </div>
  );
}