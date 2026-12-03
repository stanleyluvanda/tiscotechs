// src/components/RequireAdminSession.jsx

import { useEffect, useState } from "react";
import {
  Navigate,
  Outlet,
  useLocation,
} from "react-router-dom";

import { AdminAuthSession } from "../lib/adminAuthSession.js";

export default function RequireAdminSession() {
  const location = useLocation();

  const route = location.pathname + location.search;

  const [verification, setVerification] = useState({
    status: "checking",
    route: null,
  });

  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    let active = true;
    let expirationTimer;

    async function verify() {
      setVerification({
        status: "checking",
        route,
      });

      try {
        const session = await AdminAuthSession.verifySession({
          signal: controller.signal,
        });

        if (!active || controller.signal.aborted) return;

        if (!session?.authenticated) {
          setVerification({
            status: "unauthorized",
            route,
          });
          return;
        }

        setVerification({
          status: "authenticated",
          route,
        });

        expirationTimer = window.setTimeout(() => {
          setRetry((value) => value + 1);
        }, Math.max(0, session.expiresAt - Date.now()));

      } catch (error) {
        if (!active || error.name === "AbortError") return;

        setVerification({
          status: "unavailable",
          route,
        });
      }
    }

    function handleSessionChange() {
      if (!AdminAuthSession.getAccessToken()) {
        controller.abort();

        setVerification({
          status: "unauthorized",
          route,
        });
      } else {
        setRetry((value) => value + 1);
      }
    }

    function handleFocus() {
      setRetry((value) => value + 1);
    }

    window.addEventListener(
      AdminAuthSession.SESSION_EVENT,
      handleSessionChange
    );

    window.addEventListener("focus", handleFocus);

    verify();

    return () => {
      active = false;

      controller.abort();

      window.clearTimeout(expirationTimer);

      window.removeEventListener(
        AdminAuthSession.SESSION_EVENT,
        handleSessionChange
      );

      window.removeEventListener("focus", handleFocus);
    };
  }, [route, retry]);

  if (
    verification.route !== route ||
    verification.status === "checking"
  ) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-10 text-slate-600">
        Verifying Admin session...
      </div>
    );
  }

  if (verification.status === "unauthorized") {
    return (
      <Navigate
        to="/admin/login"
        replace
        state={{
          from: route,
          requiredRole: "admin",
        }}
      />
    );
  }

  if (verification.status === "unavailable") {
    return (
      <div className="max-w-xl mx-auto px-4 py-12">
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-lg font-semibold text-slate-900">
            Unable to verify Admin session
          </h2>

          <p className="mt-2 text-sm text-slate-600">
            The authentication service is temporarily
            unavailable. Please try again.
          </p>

          <button
            type="button"
            onClick={() => setRetry((value) => value + 1)}
            className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-white"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (verification.status !== "authenticated") {
    return null;
  }

  return <Outlet />;
}