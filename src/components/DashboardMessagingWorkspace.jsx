import {useLayoutEffect, useRef} from "react";
import {useLocation, useNavigate} from "react-router-dom";
import useNoIndex from "../lib/useNoIndex";

// Same authenticated dashboard remains mounted on both URL variants.
// Only its main visual content is replaced; no second messaging session.
export function useMessagingWorkspace(role) {
  const location = useLocation();
  const navigate = useNavigate();
  const dashboardPath = "/" + role + "/dashboard";
  const workspacePath = dashboardPath + "/messages";
  const active = location.pathname.replace(/\/+$/, "").toLowerCase() === workspacePath;
  const savedScroll = useRef(null);
  const wasActive = useRef(active);

  function open() {
    if (active) return;
    savedScroll.current = {x: window.scrollX, y: window.scrollY};
    // New history entry, not a refresh. Keep dashboard query parameters
    // (including tab/profile state); retain the previous entry and its hash.
    navigate({pathname: workspacePath, search: location.search}, {
      state: {
        ...(location.state && typeof location.state === "object" ? location.state : {}),
        skMessagingFrom: dashboardPath
      }
    });
  }

  function close() {
    if (!active) return;
    if (location.state?.skMessagingFrom === dashboardPath) {
      navigate(-1);
    } else {
      // Direct link/reload without a known dashboard history entry.
      navigate({pathname: dashboardPath, search: location.search}, {replace: true});
    }
  }

  useLayoutEffect(() => {
    const previous = wasActive.current;
    wasActive.current = active;
    if (previous === active) return;
    if (active) {
      window.scrollTo({left: 0, top: 0, behavior: "instant"});
      return;
    }
    const saved = savedScroll.current;
    if (!saved) return;
    let second = 0;
    const first = window.requestAnimationFrame(() => {
      second = window.requestAnimationFrame(() => {
        window.scrollTo({left: saved.x, top: saved.y, behavior: "instant"});
      });
    });
    return () => {
      window.cancelAnimationFrame(first);
      if (second) window.cancelAnimationFrame(second);
    };
  }, [active]);

  return {active, open, close};
}

export function MessagingWorkspaceHeader({onBack}) {
  useNoIndex();
  return (
    <header className="mx-auto w-full max-w-[1040px] px-3 pt-5 sm:px-5">
      <button type="button" onClick={onBack}
        className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">
        ← Back to Dashboard
      </button>
    </header>
  );
}
