// Scoped display-ad component for the academic and public content pages.
// Uses the existing global AdSense script; never injects a second script.
import { useEffect, useRef, useState } from "react";

const CLIENT = "ca-pub-2132263917593964";
const DEFAULT_SLOT = "8562818627";
const LIVE_HOSTS = new Set(["www.scholarsknowledge.com", "scholarsknowledge.com"]);
const PREVIEW_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

// Live advertising for these scoped pages is deliberately OFF until the AdSense review
// succeeds. Ads on unrelated pages and the existing global script are left unchanged.
// Video Tips has a separate content-eligibility gate.
const LIVE_PLATFORM_ADS_ENABLED = false;
const VIDEO_TIPS_CONTENT_ELIGIBLE = false;

export function platformAdsLayoutEnabled(video = false) {
  if (typeof window === "undefined") return false;
  if (/^\/(student|lecturer)\/dashboard\/messages\/*$/i.test(window.location.pathname)) return false;
  const host = window.location.hostname;
  if (PREVIEW_HOSTS.has(host)) return true;
  return LIVE_PLATFORM_ADS_ENABLED && LIVE_HOSTS.has(host) &&
    (!video || VIDEO_TIPS_CONTENT_ELIGIBLE);
}


function visibleWidth(element, minimum = 120) {
  if (!element || document.hidden) return false;
  const rect = element.getBoundingClientRect();
  const style = window.getComputedStyle(element);
  return rect.width >= minimum && rect.bottom >= 0 &&
    rect.top < window.innerHeight && rect.right > 0 &&
    rect.left < window.innerWidth &&
    style.display !== "none" && style.visibility !== "hidden";
}

// One sticky position only: an appropriately sized right-sidebar ad on desktop.
// The same ad remains in normal flow on short windows and non-desktop screens.
function useDesktopSticky(enabled) {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    if (!enabled || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(
      "(min-width: 1280px) and (min-height: 500px) and (hover: hover) and (pointer: fine)"
    );
    const sync = () => setMatches(media.matches);
    sync();
    if (media.addEventListener) media.addEventListener("change", sync);
    else media.addListener(sync);
    return () => {
      if (media.removeEventListener) media.removeEventListener("change", sync);
      else media.removeListener(sync);
    };
  }, [enabled]);
  return enabled && matches;
}

function DisplaySlot({
  placement, slot, format, layoutKey, className, keepPlaceholder, minHeight, sticky, stickyActive, tall, railSlot, as: Tag,
}) {
  const hostRef = useRef(null);
  const adRef = useRef(null);
  const requestedRef = useRef(false);
  const [activated, setActivated] = useState(false);
  const [status, setStatus] = useState("waiting");
  const [creativeFits, setCreativeFits] = useState(false);

  // Responsive creatives must fit completely below the fixed Navbar
  // before the tall right-rail unit can be sticky.
  useEffect(() => {
    if (!tall || !sticky || status !== "filled") return;
    const host = hostRef.current;
    if (!host) return;
    const sync = () => {
      const rect = host.getBoundingClientRect();
      setCreativeFits(rect.height > 0 && rect.height + 104 <= window.innerHeight &&
        rect.width <= 300);
    };
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    observer?.observe(host);
    window.addEventListener("resize", sync, { passive: true });
    sync();
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, [tall, sticky, status]);

  // Request only once the slot actually enters the viewport at usable width.
  useEffect(() => {
    if (activated) return;
    const host = hostRef.current;
    if (!host) return;
    const check = () => {
      if (visibleWidth(host, railSlot ? 160 : sticky && !tall ? 200 : 120)) setActivated(true);
    };

    const intersection = typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(entries => {
          if (entries.some(entry => entry.isIntersecting)) check();
        }, { threshold: 0 }) : null;
    const resize = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(check) : null;

    intersection?.observe(host);
    resize?.observe(host);
    if (!intersection) window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check, { passive: true });
    document.addEventListener("visibilitychange", check);
    check();

    return () => {
      intersection?.disconnect();
      resize?.disconnect();
      if (!intersection) window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [activated, sticky, tall, railSlot]);

  useEffect(() => {
    if (!activated) return;
    const ad = adRef.current;
    if (!ad) return;

    let cancelled = false;
    const readStatus = () => {
      if (cancelled) return;
      const value = ad.getAttribute("data-ad-status");
      if (value === "filled" || value === "unfilled") setStatus(value);
    };

    const observer = new MutationObserver(readStatus);
    observer.observe(ad, { attributes: true, attributeFilter: ["data-ad-status"] });
    const script = document.querySelector('script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]');
    const onScriptError = () => { if (!cancelled) setStatus("failed"); };
    script?.addEventListener("error", onScriptError, {once: true});
    const removeRequestListeners = () => {
      window.removeEventListener("scroll", request);
      window.removeEventListener("resize", request);
      document.removeEventListener("visibilitychange", request);
    };
    const request = () => {
      if (cancelled || requestedRef.current || !visibleWidth(ad, railSlot ? 160 : sticky && !tall ? 200 : 120)) return;
      if (ad.getAttribute("data-adsbygoogle-status")) {
        requestedRef.current = true;
        removeRequestListeners();
        readStatus();
        return;
      }

      // Standard AdSense queue tolerates the asynchronous global script.
      // No refresh, retry, second loader, or duplicate push is performed.
      if (!document.querySelector('script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]')) {
        return;
      }
      requestedRef.current = true;
      removeRequestListeners();
      try {
        window.adsbygoogle = window.adsbygoogle || [];
        window.adsbygoogle.push({});
      } catch (error) {
        setStatus("failed");
        console.warn("Platform display ad could not initialize:", error);
      }
    };

    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", request, { passive: true });
    document.addEventListener("visibilitychange", request);
    const resize = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(request) : null;
    resize?.observe(ad);
    readStatus();
    request();

    return () => {
      cancelled = true;
      observer.disconnect();
      script?.removeEventListener("error", onScriptError);
      resize?.disconnect();
      removeRequestListeners();
    };
  }, [activated, sticky, tall, railSlot]);

  const empty = status === "unfilled" || status === "failed";
  const stickNow = stickyActive && (!tall || (status === "filled" && creativeFits));
  const isBanner = placement === "banner";
  const layout = placement === "sidebar" ? "hidden lg:block mt-4" : isBanner ? "hidden md:flex items-center justify-center bg-[#f3f8fc] border-b border-black/5" : "my-6";
  return (
    <Tag
      ref={hostRef}
      className={`w-full min-w-0 ${layout} ${className}`}
      style={{
        display: empty ? "none" : undefined,
        position: stickNow ? "sticky" : undefined,
        top: stickNow ? 72 : undefined,
        maxWidth: tall ? 300 : sticky ? 250 : undefined,
        marginInline: (tall || sticky) ? "auto" : undefined,
        minHeight: empty ? 0 : isBanner ? 96 : keepPlaceholder ? Math.max(minHeight, 1) : 1,
      }}
    >
      {activated && (
        <>
          {status === "filled" && !isBanner && (
            <div className="mb-1 text-center text-[10px] text-slate-500">
              Advertisements
            </div>
          )}
          <ins
            ref={adRef}
            className="adsbygoogle"
            style={railSlot
              ? { display: "block", width: "100%", minWidth: 160, maxWidth: 300, height: 600, margin: "0 auto" }
              : sticky && !tall
              ? { display: "block", width: "100%", maxWidth: 250, height: 250, margin: "0 auto" }
              : isBanner ? { display: "block", width: "96%", maxWidth: 970, height: 90, margin: "0 auto" } : { display: "block", width: "100%" }}
            data-ad-client={CLIENT}
            data-ad-slot={slot}
            {...(railSlot || (sticky && !tall) ? {} : { "data-ad-format": tall ? "vertical" : format, ...(format === "fluid" ? {} : {"data-full-width-responsive": tall ? "false" : "true"}) })}
            {...(placement === "article" ? {"data-ad-layout": "in-article"} : {})}
            {...(layoutKey ? {"data-ad-layout-key": layoutKey} : {})}
          />
        </>
      )}
    </Tag>
  );
}

export default function PlatformGoogleAd({
  placement = "sidebar",
  slot = DEFAULT_SLOT,
  format = "auto",
  layoutKey,
  as: Tag = "div",
  className = "",
  minHeight = 250,
  enabled = true,
  keepPlaceholder = false,
  sticky = false,
  tall = false,
  railSlot = false,
  video = false,
}) {
  const allowed = enabled && platformAdsLayoutEnabled(video);
  const stickySidebar = sticky && placement === "sidebar";
  const tallSidebar = tall && placement === "sidebar";
  const boundedRailSlot = railSlot && tallSidebar && !stickySidebar;
  const stickyActive = useDesktopSticky(stickySidebar && allowed);
  if (!allowed) return null;
  const hostname = window.location.hostname;

  // Visual checks on localhost must not generate any live ad requests.
  if (PREVIEW_HOSTS.has(hostname)) {
    const isBanner = placement === "banner";
    const layout = placement === "sidebar" ? "hidden lg:flex mt-4" : isBanner ? "hidden md:flex" : "flex my-6";
    return (
      <Tag
        className={`w-full min-w-0 items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 text-center text-xs text-slate-500 ${layout} ${className}`}
        style={{
          minHeight: isBanner ? 96 : tallSidebar ? (stickySidebar ? "clamp(250px, calc(100vh - 112px), 600px)" : 600) : stickySidebar ? 250 : placement === "sidebar" ? 150 : 100,
          position: stickyActive ? "sticky" : undefined,
          top: stickyActive ? 72 : undefined,
          maxWidth: tallSidebar ? 300 : stickySidebar ? 250 : undefined,
          marginInline: (tallSidebar || stickySidebar) ? "auto" : undefined,
        }}
      >
        {isBanner ? "Horizontal advertisement preview — 96px" : "Advertisement preview — no live request"}
      </Tag>
    );
  }

  if (!LIVE_HOSTS.has(hostname)) return null;

  return (
    <DisplaySlot
      key={`${slot}:${placement}:${format}:${stickySidebar}:${tallSidebar}:${boundedRailSlot}`}
      placement={placement}
      slot={slot}
      format={format}
      layoutKey={layoutKey}
      as={Tag}
      className={className}
      keepPlaceholder={keepPlaceholder}
      minHeight={minHeight}
      sticky={stickySidebar}
      tall={tallSidebar}
      railSlot={boundedRailSlot}
      stickyActive={stickyActive}
    />
  );
}

// Keep all existing class names when no scoped advertising is enabled.
// When enabled, replace conflicting same-breakpoint grid/overflow utilities.
export function publicAdClass(base, additional, enabled = true) {
  if (!enabled || !platformAdsLayoutEnabled()) return base;
  const extra = additional.trim().split(/\s+/);
  const groups = token => {
    const match = token.match(/^(?:(\w+):)?(grid-cols-|overflow-)/);
    return match ? (match[1] || "") + ":" + match[2] : null;
  };
  const overridden = new Set(extra.map(groups).filter(Boolean));
  return [...base.split(/\s+/).filter(token => !overridden.has(groups(token))), ...extra].join(" ");
}

// Additional left rail only on wide desktops. Also used for the two news/tips
// pages that did not already have a right sidebar.
export function PublicLeftAd({enabled = true, sticky = false, tall = false, contentCount}) {
  if (!enabled || !platformAdsLayoutEnabled()) return null;
  return (
    <aside className="hidden 2xl:block min-w-0">
      {sticky
        ? <PlatformGoogleAd placement="sidebar" sticky tall={tall} />
        : <AcademicLeftAdRail enabled={enabled} tall={tall} contentCount={contentCount} />}
    </aside>
  );
}


// Academic left rail: the first unit stays exactly where it was.
// Extra units occupy only existing space alongside the content. An
// out-of-flow zero-height anchor prevents them from extending the page,
// but is in document flow itself, so the units scroll with the page.
const ACADEMIC_RAIL_FIRST_OFFSET = 64;
const ACADEMIC_RAIL_MIN_STRIDE = 1400;
const ACADEMIC_RAIL_SLOT_BUDGET = 660;
const ACADEMIC_RAIL_END_CLEARANCE = 64;
const ACADEMIC_RAIL_MAX_EXTRA = 10;

function planAdaptiveLeftOffsets(available, contentBudget) {
  const start = ACADEMIC_RAIL_FIRST_OFFSET;
  const end = Math.floor(available - ACADEMIC_RAIL_SLOT_BUDGET);
  if (!Number.isFinite(end) || end < start || contentBudget < 1) return [];
  const possible = 1 + Math.floor((end - start) / ACADEMIC_RAIL_MIN_STRIDE);
  const count = Math.min(ACADEMIC_RAIL_MAX_EXTRA, possible, Math.floor(contentBudget));
  if (count === 1) return [Math.round((start + end) / 2)];
  return Array.from({ length: count }, (_, i) =>
    Math.round(start + (end - start) * i / (count - 1))
  );
}

function academicRailContentBudget(center, contentCount) {
  // Actual list length where a page supplies it. For static guides and
  // articles use visible substantive text rather than empty column height.
  // A separate geometry check also limits available placements.
  if (Number.isFinite(contentCount)) {
    return Math.floor(Math.max(0, contentCount) / 5);
  }
  const text = String(center.innerText || "")
    .replace(/Horizontal advertisement preview[^\n]*|Advertisement preview[^\n]*|\bAdvertisements\b/gi, "")
    .replace(/\s+/g, " ").trim();
  return Math.floor(text.length / 1800);
}

function academicRailGeometry(anchor) {
  if (!anchor || window.innerWidth < 1024) return null;
  const anchorRect = anchor.getBoundingClientRect();
  if (anchorRect.width < 160 || getComputedStyle(anchor).display === "none") return null;
  let clippedBottom = Infinity;
  const ancestors = [];
  for (let item = anchor.parentElement; item && item.parentElement && item !== document.body; item = item.parentElement) {
    ancestors.push(item);
    const style = getComputedStyle(item);
    // Never add ads inside a sticky/fixed card or a clipped rail.
    if (style.position === "sticky" || style.position === "fixed") return null;
    if (/^(hidden|clip|scroll|auto)$/.test(style.overflowY)) {
      clippedBottom = Math.min(clippedBottom, item.getBoundingClientRect().bottom);
    }
    const parent = item.parentElement;
    const parentStyle = getComputedStyle(parent);
    if (!/(grid|flex)/.test(parentStyle.display)) continue;
    const center = item.nextElementSibling;
    const right = center?.nextElementSibling;
    if (!center || !right) continue;
    const leftRect = item.getBoundingClientRect();
    const centerRect = center.getBoundingClientRect();
    const rightRect = right.getBoundingClientRect();
    // Confirm a real three-column desktop row, not a nested card grid.
    if (centerRect.width < Math.max(300, leftRect.width * 1.15) ||
        rightRect.width < 120 ||
        leftRect.right > centerRect.left + 2 ||
        rightRect.left < centerRect.right - 2 ||
        Math.abs(leftRect.top - centerRect.top) > 120) continue;
    // Respect any clipping grid boundary too.
    if (/^(hidden|clip|scroll|auto)$/.test(parentStyle.overflowY)) {
      clippedBottom = Math.min(clippedBottom, parent.getBoundingClientRect().bottom);
    }
    return {
      center, parent, ancestors,
      available: Math.min(centerRect.bottom, clippedBottom) -
        anchorRect.top - ACADEMIC_RAIL_END_CLEARANCE
    };
  }
  return null;
}

export function AcademicLeftAdRail({ enabled = true, video = false, tall = false, contentCount, ...props }) {
  const anchorRef = useRef(null);
  const [offsets, setOffsets] = useState([]);
  const allowed = enabled && platformAdsLayoutEnabled(video);

  useEffect(() => {
    if (!allowed) { setOffsets(old => old.length ? [] : old); return; }
    const anchor = anchorRef.current;
    if (!anchor) return;
    let frame = 0;
    let stopped = false;
    const observed = new Set();
    const resize = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(schedule) : null;
    function observe(node) {
      if (node && !observed.has(node)) {
        observed.add(node);
        resize?.observe(node);
      }
    }
    function sync() {
      frame = 0;
      if (stopped) return;
      const layout = academicRailGeometry(anchor);
      let nextOffsets = [];
      if (layout) {
        observe(layout.center);
        observe(layout.parent);
        for (const node of layout.ancestors) observe(node);
        // Sidebar card changes and the initial ad filling/collapsing may
        // move the anchor without changing the outer grid's dimensions.
        for (const child of anchor.parentElement.children) {
          if (child !== anchor) observe(child);
        }
        const budget = academicRailContentBudget(layout.center, contentCount);
        nextOffsets = planAdaptiveLeftOffsets(layout.available, budget);
      }
      // Keep React identities stable when real content growth/resizing
      // re-spaces the placements; do not re-request ads on ordinary scroll.
      setOffsets(old => old.length === nextOffsets.length &&
        old.every((value, i) => value === nextOffsets[i]) ? old : nextOffsets);
    }
    function schedule() {
      if (!stopped && !frame) frame = window.requestAnimationFrame(sync);
    }
    observe(anchor);
    observe(anchor.parentElement);
    observe(anchor.previousElementSibling);
    window.addEventListener("resize", schedule, { passive: true });
    schedule();
    return () => {
      stopped = true;
      resize?.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedule);
    };
  }, [allowed, tall, contentCount]);

  if (!allowed) return null;
  return (
    <>
      <PlatformGoogleAd {...props} placement="sidebar" sticky={false}
        enabled={enabled} video={video} tall={tall} />
      <div ref={anchorRef} className="relative hidden lg:block h-0 w-full min-w-0"
        data-academic-left-ad-anchor="true">
        {offsets.map((top, index) => (
          <div key={index}
            className="absolute left-0 right-0 min-w-0"
            style={{ top }}
            data-academic-left-ad-extra={index + 1}>
            <PlatformGoogleAd {...props} placement="sidebar" sticky={false}
              enabled={enabled} video={video} tall railSlot keepPlaceholder={false} />
          </div>
        ))}
      </div>
    </>
  );
}
