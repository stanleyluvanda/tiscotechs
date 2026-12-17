// src/pages/PartnerWelcome.jsx
import { useEffect, useMemo, useRef, useState } from "react";
/*import { Link, useNavigate } from "react-router-dom";*/
import { Link, useNavigate, Navigate } from "react-router-dom";
import Footer from "../components/Footer";
import { isVerified } from "../lib/verifyGate";
import VerifyGate from "../components/VerifyGate";
import { ScholarsAuthSession } from "../lib/scholarsAuthSession";
import { partnerAuthenticatedFetch } from "../lib/partnerAuthenticatedApi";

import { getScholarshipGeoStats, aggregateGeoStatsByContinent, aggregateGeoStatsByCountry, clearScholarshipGeoCache } from "../utils/scholarshipsApi";

async function apiUpdatePartnerProfile(payload) {
  const res = await fetch(`${AUTH_BASE}/api/auth/partner/update-profile`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || "UPDATE_FAILED");
  }
  return data.user;
}

/* Are we running in "serverless/local only" mode? */
const SERVERLESS =
  String(import.meta.env.VITE_SERVERLESS_MODE ?? "false").toLowerCase() === "true";

/* ---------- Auth API base ---------- */
const AUTH_BASE = (
  import.meta.env.VITE_PARTNER_API_BASE ||
  import.meta.env.VITE_API_BASE ||
  import.meta.env.VITE_API_URL ||
  "http://localhost:5001"
).replace(/\/+$/, "");
const USE_SUPERTOKENS_PROD = true;

const USE_SUPERTOKENS_TEST =
  window.location.hostname === "localhost" ||
  window.location.hostname === "127.0.0.1" ||
  USE_SUPERTOKENS_PROD;
const IS_LOCALHOST =
  window.location.hostname === "localhost" ||
  window.location.hostname === "127.0.0.1";

const SUPERTOKENS_TEST_API =
  /*"https://287gaj3pt3.execute-api.us-east-1.amazonaws.com/default/api/auth-st";*/
  "https://287gaj3pt3.execute-api.us-east-1.amazonaws.com/default/api/auth-st-prod";


/* ---------- Content types ---------- */
const CT_SCH = "SCHOLARSHIP";
const CT_FEL = "FELLOWSHIP";
const CT_FGA = "FUNDED_GRAD_ADMISSION";

/* ---------- Helpers ---------- */
function safeParse(json) {
  try {
    return JSON.parse(json || "");
  } catch {
    return null;
  }
}

function getPartner() {
  try {
    return JSON.parse(localStorage.getItem("partnerAuth") || "null");
  } catch {
    return null;
  }
}

/*function setPartner(p) {
  localStorage.setItem("partnerAuth", JSON.stringify(p));
  window.dispatchEvent(new Event("storage"));
}*/
const profileHydrationEvents = new WeakSet();

function setPartner(p, profileHydration = false) {
  const sameOwner = profileHydration && listingOwnerKey(p) === listingOwnerKey(getPartner());
  localStorage.setItem("partnerAuth", JSON.stringify(p));

  localStorage.setItem("currentUser", JSON.stringify(p));
  sessionStorage.setItem("currentUser", JSON.stringify(p));

  for (const type of ["storage", "auth:changed"]) {
    const event = new Event(type);
    if (sameOwner) profileHydrationEvents.add(event);
    window.dispatchEvent(event);
  }
}

async function sha256Hex(str) {
  const enc = new TextEncoder().encode(str);
  const buf = await crypto.subtle.digest("SHA-256", enc);
  return [...new Uint8Array(buf)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function apiChangePartnerEmail(oldEmail, newEmail, currentPassword) {
  const body = {
    email: oldEmail,
    newEmail,
    currentPassword,
    role: "partner",
  };

  /*const res = await fetch(`${AUTH_BASE}/api/auth/change-email`, {*/
    const res = await fetch(
  USE_SUPERTOKENS_TEST
    ? `${SUPERTOKENS_TEST_API}/change-email`
    : `${AUTH_BASE}/api/auth/change-email`,
  {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    const code = data.error || "UNKNOWN";
    if (code === "BAD_PASSWORD") {
      throw new Error("Current password is incorrect.");
    }
    if (code === "EMAIL_EXISTS") {
      throw new Error("That new email is already in use.");
    }
    throw new Error("Could not update email. Please try again.");
  }
  return data;
}

async function partnerGetProfile(email) {
  const res = await fetch(`${AUTH_BASE}/api/auth/partner/get-profile`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    const msg = data?.error || `HTTP_${res.status}`;
    throw new Error(msg);
  }
  return data.user || {};
}

async function partnerUpdateProfile(payload) {
  const res = await fetch(`${AUTH_BASE}/api/auth/partner/update-profile`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    const msg = data?.error || `HTTP_${res.status}`;
    throw new Error(msg);
  }
  return data.user || {};
}

function syncLocalPartnerRecords(updatedUser, originalEmail) {
  if (!updatedUser) return;

  const idKey = String(updatedUser.id || "").trim();
  const newEmail = (updatedUser.email || "").trim().toLowerCase();
  const oldEmail = (originalEmail || "").trim().toLowerCase();

  const partners = safeParse(localStorage.getItem("partners")) || [];
  const idx = partners.findIndex((p) => {
    const pid = String(p.id || "").trim();
    const pEmail = (p.email || "").trim().toLowerCase();
    return (
      (idKey && pid && pid === idKey) ||
      (oldEmail && pEmail === oldEmail) ||
      (newEmail && pEmail === newEmail)
    );
  });

  if (idx >= 0) {
    partners[idx] = { ...partners[idx], ...updatedUser };
    try {
      localStorage.setItem("partners", JSON.stringify(partners));
    } catch {
      // ignore
    }
  }

  const map = safeParse(localStorage.getItem("partnersById")) || {};
  if (idKey && map[idKey]) {
    map[idKey] = { ...map[idKey], ...updatedUser };
    try {
      localStorage.setItem("partnersById", JSON.stringify(map));
    } catch {
      // ignore
    }
  }
}

function stripHtml(html = "") {
  const el = document.createElement("div");
  el.innerHTML = html;
  return (el.textContent || el.innerText || "").trim();
}

function truncate(s = "", n = 180) {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

function normalizeScholarship(s = {}) {
  const contentType = String(s.contentType || CT_SCH).toUpperCase();

  return {
    id: s.id || s.scholarshipId || `sch_${Math.random().toString(36).slice(2)}`,
    title: s.title || s.name || "Untitled Listing",
    deadline: s.deadline || s.closeDate || s.dueDate || "",
    createdAt: s.createdAt || s.postedAt || s.created || s.timestamp || Date.now(),
    status: (s.status || "Open").toString(),
    partnerId: s.partnerId || s.ownerId || s.postedById || "",
    partnerEmail: (s.partnerEmail || s.postedByEmail || s.email || "").toLowerCase(),
    postedByEmail: (s.postedByEmail || s.email || "").toLowerCase(),
    orgName: s.orgName || s.organization || s.university || s.provider || "",
    description: s.description || s.summary || "",
    amount: s.amount || s.value || "",
    link: s.link || s.applyLink || s.url || "",
    contentType,
    views: Number(s.views || 0),
    applyClicks: Number(s.applyClicks || 0),
    websiteClicks: Number(s.websiteClicks || 0),
  };
}

function getPartnerAvatar(user) {
  if (!user) return "";
  return user.photo || user.logo || user.logoUrl || user.avatar || user.avatarUrl || "";
}

function listingTypeLabel(item) {
  const ct = String(item?.contentType || CT_SCH).toUpperCase();
  if (ct === CT_FEL) return "Fellowship";
  if (ct === CT_FGA) return "Funded Admission";
  return "Scholarship";
}

function listingPublicPath(item) {
  const ct = String(item?.contentType || CT_SCH).toUpperCase();
  if (ct === CT_FEL) return `/fellowship/${item.id}`;
  if (ct === CT_FGA) return `/funded-graduate-admission/${item.id}`;
  return `/scholarship/${item.id}`;
}

function listingOwnerKey(partner) {
  const email = String(partner?.email || partner?.userEmail || partner?.username || "").trim().toLowerCase();
  const id = String(partner?.id || partner?.userId || "").trim();
  return email ? JSON.stringify([email, id]) : "";
}

async function loadAllScholarshipsForPartner(partner, signal) {
  const email = String(partner?.email || partner?.userEmail || partner?.username || "").trim().toLowerCase();
  const ownerKey = listingOwnerKey(partner);
  const userId = await ScholarsAuthSession.getUserId();
  if (!email || !userId || !await ScholarsAuthSession.doesSessionExist()) {
    throw new Error("Please log in again.");
  }
  const assertOwner = async () => {
    if (signal.aborted || listingOwnerKey(getPartner()) !== ownerKey ||
        !await ScholarsAuthSession.doesSessionExist() ||
        await ScholarsAuthSession.getUserId() !== userId || signal.aborted) {
      throw new Error("Your session has changed. Please log in again.");
    }
  };
  const items = new Map();
  const pageSize = 100;
  const allowedTypes = new Set([CT_SCH, CT_FEL, CT_FGA]);
  let expectedTotal;
  for (let page = 1; ; page++) {
    await assertOwner();
    const params = new URLSearchParams({ partnerEmail: email, contentType: "ALL", view: "compact", status: "all", page: String(page), pageSize: String(pageSize) });
    const res = await partnerAuthenticatedFetch(`/api/scholarships/partner/list?${params}`, { method: "GET", signal });
    if (!res.ok) throw new Error(`Unable to load listings (HTTP ${res.status}).`);
    const data = await res.json();
    await assertOwner();
    if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total) || data.total < 0 ||
        (expectedTotal !== undefined && expectedTotal !== data.total) ||
        data.items.length !== Math.min(pageSize, Math.max(0, data.total - (page - 1) * pageSize))) {
      throw new Error("Listings changed during retrieval. Refresh the page and try again.");
    }
    expectedTotal = data.total;
    for (const item of data.items) {
      const id = String(item?.id || "");
      if (!id || items.has(id) ||
          String(item.partnerEmail || "").trim().toLowerCase() !== email ||
          (item.partnerId && String(item.partnerId) !== userId) ||
          !allowedTypes.has(String(item.contentType || "").toUpperCase())) {
        throw new Error("Unexpected listing ownership or response. Refresh and try again.");
      }
      items.set(id, normalizeScholarship(item));
    }
    if (items.size === expectedTotal) break;
  }
  await assertOwner();
  return [...items.values()];
}

// Independent geographical popup; existing listing details remain unchanged.
function PartnerGeoModal({ item, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [metric, setMetric] = useState("views");
  const [group, setGroup] = useState("continent");
  const [continent, setContinent] = useState("all");
  const [refresh, setRefresh] = useState(0);
  const closeRef = useRef(null);
  const dialogRef = useRef(null);
  const metrics = [["views", "Views"], ["applyClicks", "Apply clicks"], ["websiteClicks", "Website visits"]];

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError("");
    setData(null);
    getScholarshipGeoStats(item.id, { signal: controller.signal, forceRefresh: refresh > 0 })
      .then(result => { if (active && !controller.signal.aborted) setData(result); })
      .catch(err => {
        if (!active || controller.signal.aborted) return;
        setError(err?.status === 403 ? "Geographical statistics are unavailable for this listing or your account does not have access."
          : err?.status === 401 ? "Your session has changed or expired. Please log in again."
          : err?.status === 404 ? "This listing is no longer available."
          : "Unable to load geographical statistics. Please try again.");
      })
      .finally(() => { if (active && !controller.signal.aborted) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [item.id, refresh]);

  useEffect(() => {
    const previous = document.activeElement;
    closeRef.current?.focus();
    const keydown = e => {
      if (e.key === "Escape") { e.preventDefault(); onClose(); }
      if (e.key === "Tab") {
        const controls = [...(dialogRef.current?.querySelectorAll('button:not([disabled]), select:not([disabled])') || [])];
        const first = controls[0], last = controls[controls.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener("keydown", keydown);
    return () => { window.removeEventListener("keydown", keydown); if (previous?.isConnected) previous.focus(); };
  }, [onClose]);

  const continents = aggregateGeoStatsByContinent(data, metric);
  const rows = (group === "continent" ? continents : aggregateGeoStatsByCountry(data, metric, continent)).filter(row => row.value > 0);
  const format = value => Number(value || 0).toLocaleString();
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center px-3 pt-[160px] pb-4 sm:px-6" onClick={onClose}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="partner-geo-title" onClick={e => e.stopPropagation()} className="w-full max-w-3xl max-h-[calc(100dvh-176px)] overflow-y-auto rounded-lg bg-white shadow-xl border border-slate-200">
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 p-4 sm:p-5">
          <div className="min-w-0">
            <h2 id="partner-geo-title" className="text-lg font-semibold text-slate-900">Geographical Statistics</h2>
            <p className="mt-1 text-sm text-slate-700 break-words">{item.title}</p>
            <p className="text-xs text-slate-500">{listingTypeLabel(item)}</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close geographical statistics" className="rounded-md border border-slate-200 px-3 py-1 text-sm hover:bg-slate-50">Close</button>
        </header>
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>{data?.retrievedAt ? `Retrieved ${new Date(data.retrievedAt).toLocaleString()}` : "Recorded geographical engagement"}</span>
            <button type="button" disabled={loading} onClick={() => setRefresh(n => n + 1)} className="rounded-md border border-indigo-200 px-3 py-1.5 font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50">Refresh</button>
          </div>
          {loading ? <p role="status" className="py-12 text-center text-sm text-slate-500">Loading geographical statistics…</p> : error ? <p role="alert" className="rounded-lg bg-slate-50 p-4 text-sm text-slate-700">{error}</p> : data && (
            <>
              <div className="grid grid-cols-3 gap-2">
                {metrics.map(([key, label]) => <button key={key} type="button" aria-pressed={metric === key} onClick={() => setMetric(key)} className={`flex items-center justify-between gap-1 sm:gap-2 rounded-md border px-2 py-2 sm:px-3 text-left ${metric === key ? "border-indigo-500 bg-indigo-50" : "border-slate-200 bg-white"}`}><span className="min-w-0 text-xs text-slate-600">{label}</span><span className="shrink-0 text-base sm:text-xl font-bold text-slate-900 tabular-nums">{format(data.totals?.[key])}</span></button>)}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-2">
                  {[["continent", "Continents"], ["country", "Countries"]].map(([key,label]) => <button key={key} type="button" aria-pressed={group === key} onClick={() => setGroup(key)} className={`rounded-md border px-3 py-1.5 text-sm ${group === key ? "bg-indigo-600 text-white border-indigo-600" : "border-slate-200 text-slate-700"}`}>{label}</button>)}
                </div>
                {group === "country" && <label className="text-xs text-slate-600">Continent <select value={continent} onChange={e => setContinent(e.target.value)} className="ml-2 rounded-md border border-slate-300 p-1.5 text-sm"><option value="all">All continents</option>{continents.map(row => <option key={row.key} value={row.key}>{row.name}</option>)}</select></label>}
              </div>
              {rows.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">No geographical activity recorded for this selection.</p> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-xs text-slate-500 border-b border-slate-200"><tr><th scope="col" className="text-left py-2">{group === "continent" ? "Continent" : "Country"}</th><th scope="col" className="text-right py-2">{metrics.find(([key]) => key === metric)?.[1]}</th><th scope="col" className="text-right py-2 pl-3">Share</th></tr></thead><tbody>{rows.map(row => <tr key={row.key} className="border-b border-slate-100"><td className="py-2 pr-3"><div>{row.name}</div><div className="mt-1 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-indigo-600" style={{ width: `${Math.min(100, Math.max(0, row.percentage))}%` }} /></div></td><td className="text-right tabular-nums">{format(row.value)}</td><td className="text-right tabular-nums pl-3">{row.percentage.toFixed(1)}%</td></tr>)}</tbody></table></div>}
              <p className="text-xs text-slate-500">Geographical statistics show where your recorded listing engagement originates. Percentages reflect the selected metric and region. Apply and website clicks represent referrals from ScholarsKnowledge.</p>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

export default function PartnerWelcome() {
  const nav = useNavigate();
  const [user, setUser] = useState(() => getPartner());
  const [originalEmail] = useState(() => user?.email || "");

  const emailForGate = (user?.email || user?.userEmail || user?.username || "").toLowerCase();
  const [verified, setVerified] = useState(() => (emailForGate ? isVerified(emailForGate) : false));

  useEffect(() => {
    if (!emailForGate) {
      setVerified(false);
      return;
    }
    setVerified((prev) => (prev ? true : isVerified(emailForGate)));
  }, [emailForGate]);

  const [editOpen, setEditOpen] = useState(false);
  const [msg, setMsg] = useState("");

  const [statsOpen, setStatsOpen] = useState(false);
  const [statsItem, setStatsItem] = useState(null);

  const [geoItem, setGeoItem] = useState(null);
  const closeGeoModal = useMemo(() => () => setGeoItem(null), []);
  useEffect(() => {
    const invalidate = () => { clearScholarshipGeoCache(); closeGeoModal(); };
    window.addEventListener("auth:changed", invalidate);
    window.addEventListener("user:updated", invalidate);
    window.addEventListener("storage", invalidate);
    window.addEventListener("pagehide", invalidate);
    return () => {
      window.removeEventListener("auth:changed", invalidate);
      window.removeEventListener("user:updated", invalidate);
      window.removeEventListener("storage", invalidate);
      window.removeEventListener("pagehide", invalidate);
    };
  }, [closeGeoModal]);
  useEffect(() => { closeGeoModal(); }, [user?.id, user?.email, closeGeoModal]);

  function openStatsModal(sch) {
    setStatsItem(sch || null);
    setStatsOpen(true);
  }

  function closeStatsModal() {
    setStatsOpen(false);
    setStatsItem(null);
  }

  function num(x) {
    const n = Number(x);
    return Number.isFinite(n) ? n : 0;
  }

  const initialAvatar = getPartnerAvatar(user);

  const [form, setForm] = useState(() => ({
    orgName: user?.orgName || "",
    contactName: user?.contactName || "",
    email: user?.email || "",
    phone: user?.phone || "",
    website: user?.website || "",
    photo: initialAvatar || "",
  }));

  const [profileLoadedFor, setProfileLoadedFor] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function loadProfile() {
      try {
        /*if (SERVERLESS) return;*/
        if (SERVERLESS || IS_LOCALHOST) return;
        const email = (user?.email || "").trim().toLowerCase();
        if (!email) return;

        if (profileLoadedFor === email) return;

        const profileOwner = listingOwnerKey(getPartner());
        if (profileOwner !== listingOwnerKey(user)) return;
        const profileSession = await ScholarsAuthSession.getUserId();
        const u = await partnerGetProfile(email);
        if (cancelled || !profileSession ||
            !await ScholarsAuthSession.doesSessionExist() ||
            await ScholarsAuthSession.getUserId() !== profileSession ||
            cancelled || listingOwnerKey(getPartner()) !== profileOwner) return;

        /*const next = {
          ...user,
          orgName: u.orgName ?? u.organization ?? user?.orgName ?? "",
          contactName: u.contactName ?? user?.contactName ?? "",
          phone: u.phone ?? user?.phone ?? "",
          website: u.website ?? user?.website ?? "",
          logoUrl: u.logoUrl ?? user?.logoUrl ?? "",
          bannerUrl: u.bannerUrl ?? user?.bannerUrl ?? "",
          photo: u.logoUrl ?? user?.photo ?? user?.logoUrl ?? "",
          email: (u.email || email).toLowerCase(),
        };*/
        const next = {
  ...(user || {}),
  ...u,

  orgName:
    u.orgName ||
    u.organization ||
    user?.orgName ||
    user?.organization ||
    "",

  organization:
    u.organization ||
    u.orgName ||
    user?.organization ||
    user?.orgName ||
    "",

  contactName:
    u.contactName ||
    user?.contactName ||
    "",

  phone:
    u.phone ||
    user?.phone ||
    "",

  website:
    u.website ||
    user?.website ||
    "",

  logoUrl:
    u.logoUrl ||
    u.photo ||
    u.photoUrl ||
    user?.logoUrl ||
    user?.photo ||
    user?.photoUrl ||
    "",

  photo:
    u.photo ||
    u.logoUrl ||
    u.photoUrl ||
    user?.photo ||
    user?.logoUrl ||
    user?.photoUrl ||
    "",

  photoUrl:
    u.photoUrl ||
    u.photo ||
    u.logoUrl ||
    user?.photoUrl ||
    user?.photo ||
    user?.logoUrl ||
    "",

  bannerUrl:
    u.bannerUrl ||
    u.banner ||
    user?.bannerUrl ||
    user?.banner ||
    "",

  banner:
    u.banner ||
    u.bannerUrl ||
    user?.banner ||
    user?.bannerUrl ||
    "",

  email:
    String(u.email || user?.email || email)
      .trim()
      .toLowerCase(),
};

        setPartner(next, true);
        setUser(next);

        setForm((f) => ({
          ...f,
          orgName: next.orgName || "",
          contactName: next.contactName || "",
          email: next.email || f.email || "",
          phone: next.phone || "",
          website: next.website || "",
          photo: (next.photo || next.logoUrl || "").trim(),
        }));

        setProfileLoadedFor(email);
      } catch (e) {
        console.warn("[PartnerWelcome] get-profile failed:", e);
        setProfileLoadedFor((user?.email || "").trim().toLowerCase() || "");
      }
    }

    if (user?.email) loadProfile();

    return () => {
      cancelled = true;
    };
  }, [user?.email, profileLoadedFor]);

  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwErr, setPwErr] = useState("");
  const [saving, setSaving] = useState(false);

  const [listingSnapshot, setListingSnapshot] = useState({ owner: "", items: [] });
  const partnerKey = listingOwnerKey(user);
  const [listingRefresh, setListingRefresh] = useState(0);
  const [loadingScholarships, setLoadingScholarships] = useState(true);
  const [schErr, setSchErr] = useState("");
  const listingRequest = useRef(null);

  useEffect(() => {
    const invalidate = (event) => {
      // Only ignore this module’s own same-owner profile hydration events.
      if (profileHydrationEvents.has(event)) return;
      if (event.type === "storage" && event.key && !/auth|session|token|user/i.test(event.key)) return;
      listingRequest.current?.abort();
      setListingSnapshot({ owner: "", items: [] });
      setStatsOpen(false);
      setStatsItem(null);
      setGeoItem(null);
      setLoadingScholarships(true);
      setSchErr("");
      const next = getPartner();
      setUser(previous => listingOwnerKey(previous) === listingOwnerKey(next) ? previous : next);
      setListingRefresh(value => value + 1);
    };
    const events = ["storage", "auth:changed", "user:updated"];
    events.forEach(event => window.addEventListener(event, invalidate));
    return () => events.forEach(event => window.removeEventListener(event, invalidate));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    listingRequest.current = controller;
    setListingSnapshot({ owner: "", items: [] });
    setSchErr("");
    setLoadingScholarships(Boolean(partnerKey));
    if (partnerKey) {
      loadAllScholarshipsForPartner(user, controller.signal)
        .then(items => {
          if (!controller.signal.aborted) setListingSnapshot({ owner: partnerKey, items });
        })
        .catch(error => {
          if (!controller.signal.aborted) {
            setSchErr(error?.message || "Failed to load listings");
            setLoadingScholarships(false);
            controller.abort(); // Cancel listing retrieval on failure.
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoadingScholarships(false);
        });
    }
    return () => controller.abort();
  }, [partnerKey, listingRefresh]);

  const myScholarships = useMemo(() => {
    if (!partnerKey || listingSnapshot.owner !== partnerKey) return [];
    return [...listingSnapshot.items].sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
  }, [listingSnapshot, partnerKey]);

  // Center-feed pagination only; keep the full listing array for statistics.
  const PAGE_SIZE = 25;
  const [listingPage, setListingPage] = useState(1);
  const listingFeedRef = useRef(null);
  const totalPages = Math.max(1, Math.ceil(myScholarships.length / PAGE_SIZE));
  const currentPage = Math.min(listingPage, totalPages);
  const pageStart = (currentPage - 1) * PAGE_SIZE;
  const visibleListings = myScholarships.slice(pageStart, pageStart + PAGE_SIZE);

  useEffect(() => {
    setListingPage(1);
  }, [partnerKey]);

  useEffect(() => {
    setListingPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  useEffect(() => {
    if (listingFeedRef.current) listingFeedRef.current.scrollTop = 0;
  }, [currentPage, partnerKey]);

  const pageNumbers = Array.from(new Set([
    1, currentPage - 1, currentPage, currentPage + 1, totalPages,
  ])).filter((page) => page >= 1 && page <= totalPages).sort((a, b) => a - b);

  const clickTotals = useMemo(() => {
    return myScholarships.reduce(
      (acc, s) => {
        acc.views += Number(s.views || 0);
        acc.apply += Number(s.applyClicks || 0);
        acc.website += Number(s.websiteClicks || 0);
        return acc;
      },
      { views: 0, apply: 0, website: 0 }
    );
  }, [myScholarships]);

  const listingStatsReady = Boolean(partnerKey && listingSnapshot.owner === partnerKey && !loadingScholarships && !schErr);
  const totalPosted = myScholarships.length;
  const pendingCount = myScholarships.filter((s) => {
    const st = String(s.status || "").toLowerCase();
    return st.includes("pending");
  }).length;
  const approvedCount = myScholarships.filter((s) => {
    const st = String(s.status || "").toLowerCase();
    return st.includes("approved");
  }).length;

  const { totalViews, totalApplyClicks, totalWebsiteClicks } = useMemo(() => {
    let v = 0,
      a = 0,
      w = 0;
    for (const s of myScholarships) {
      v += Number(s?.views || 0);
      a += Number(s?.applyClicks || 0);
      w += Number(s?.websiteClicks || 0);
    }
    return { totalViews: v, totalApplyClicks: a, totalWebsiteClicks: w };
  }, [myScholarships]);

  const onChange = (e) => {
    const { name, value } = e.target;
    setForm((f) => ({ ...f, [name]: value }));
  };

  const onAvatarFileChange = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      console.warn("Selected file is not an image.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      setForm((f) => ({ ...f, photo: dataUrl }));
    };
    reader.onerror = () => {
      console.error("Error reading avatar file");
    };
    reader.readAsDataURL(file);
  };

  const saveUpdates = async (e) => {
    e.preventDefault();
    setPwErr("");
    setMsg("");
    setSaving(true);

    try {
      const emailChanging = (form.email || "") !== (user?.email || "");
      const wantsPwChange =
        /*newPw.length > 0 || confirmPw.length > 0 || currentPw.length > 0;*/
        newPw.trim().length > 0 || confirmPw.trim().length > 0;

      const trimmedEmail = (form.email || "").trim().toLowerCase();
      const oldEmail = (originalEmail || user?.email || "").trim().toLowerCase();

      if (!trimmedEmail) {
        setPwErr("Email is required.");
        return;
      }

      if (wantsPwChange) {
        if (!newPw || newPw.length < 6) {
          setPwErr("New password must be at least 6 characters.");
          return;
        }
        if (newPw !== confirmPw) {
          setPwErr("New passwords do not match.");
          return;
        }
        if (!currentPw) {
          setPwErr("Please enter your current password.");
          return;
        }

        /*if (user?.passwordHash) {
          const enteredHash = await sha256Hex(currentPw);
          if (enteredHash !== user.passwordHash) {
            setPwErr("Current password is incorrect.");
            return;
          }
        } else if (user?.password) {
          if (currentPw !== user.password) {
            setPwErr("Current password is incorrect.");
            return;
          }
        }
      }*/
      if (!USE_SUPERTOKENS_TEST) {
  if (user?.passwordHash) {
    const enteredHash = await sha256Hex(currentPw);
    if (enteredHash !== user.passwordHash) {
      setPwErr("Current password is incorrect.");
      return;
    }
  } else if (user?.password) {
    if (currentPw !== user.password) {
      setPwErr("Current password is incorrect.");
      return;
    }
  }
}
}

      if (emailChanging) {
        if (!currentPw) {
          setPwErr("Please enter your current password to change email.");
          return;
        }
        await apiChangePartnerEmail(oldEmail, trimmedEmail, currentPw);
      }

      if (wantsPwChange) {
        try {
          /*const resp = await fetch(`${AUTH_BASE}/api/auth/change-password`, {*/
            const resp = await fetch(
  USE_SUPERTOKENS_TEST
    ? `${SUPERTOKENS_TEST_API}/change-password`
    : `${AUTH_BASE}/api/auth/change-password`,
  {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              email: trimmedEmail,
              currentPassword: currentPw,
              newPassword: newPw,
              role: "partner",
            }),
          });

          const data = await resp.json().catch(() => ({}));

          if (!resp.ok || !data.ok) {
            const code = data.error || "UNKNOWN";
            if (code === "BAD_PASSWORD") {
              throw new Error("Current password is incorrect.");
            }
            throw new Error("Could not update password. Please try again.");
          }
        } catch (err) {
          console.warn("[Partner password change] backend error:", err);
          throw err;
        }
      }

      /*if (!SERVERLESS) {*/
      if (!SERVERLESS && !USE_SUPERTOKENS_TEST) {
        const payload = {
          email: trimmedEmail,
          userId: user?.id || user?.userId || "",
          logoUrl: String(form.photo || "").trim(),
          bannerUrl: String(user?.bannerUrl || "").trim(),
          phone: String(form.phone || "").trim(),
          website: String(form.website || "").trim(),
          contactName: String(form.contactName || "").trim(),
          organization: String(form.orgName || "").trim(),
        };

        if (payload.userId) {
          const persisted = await partnerUpdateProfile(payload);

          /*const merged = {
            ...(user || {}),
            orgName: persisted.orgName ?? persisted.organization ?? payload.organization,
            contactName: persisted.contactName ?? payload.contactName,
            phone: persisted.phone ?? payload.phone,
            website: persisted.website ?? payload.website,
            email: (persisted.email || payload.email).toLowerCase(),
            logoUrl: persisted.logoUrl ?? payload.logoUrl,
            bannerUrl: persisted.bannerUrl ?? payload.bannerUrl,
            photo: (persisted.logoUrl ?? payload.logoUrl) || (user?.photo || ""),
          };*/

          const merged = {
  ...(user || {}),

  orgName:
    persisted.orgName ??
    persisted.organization ??
    payload.organization,

  organization:
    persisted.organization ??
    persisted.orgName ??
    payload.organization,

  contactName:
    persisted.contactName ??
    payload.contactName,

  phone:
    persisted.phone ??
    payload.phone,

  website:
    persisted.website ??
    payload.website,

  email:
    (persisted.email || payload.email).toLowerCase(),

  logoUrl:
    persisted.logoUrl ??
    payload.logoUrl,

  bannerUrl:
    persisted.bannerUrl ??
    payload.bannerUrl,

  photo:
    (persisted.logoUrl ?? payload.logoUrl) ||
    user?.photo ||
    "",
};



          setPartner(merged);
          setUser(merged);

          setForm((f) => ({
            ...f,
            orgName: merged.orgName || "",
            contactName: merged.contactName || "",
            email: merged.email || f.email || "",
            phone: merged.phone || "",
            website: merged.website || "",
            photo: merged.photo || merged.logoUrl || "",
          }));
        } else {
          console.warn("[PartnerWelcome] Missing userId; update-profile skipped.");
        }
      }

      /*const backendUser = await apiUpdatePartnerProfile({
        email: trimmedEmail,
        userId: user?.userId || user?.id,
        organization: form.orgName,
        contactName: form.contactName,
        phone: form.phone,
        website: form.website,
        logoUrl: form.photo || "",
      });*/
      const backendUser = USE_SUPERTOKENS_TEST
  ? {
      ...(user || {}),
      email: trimmedEmail,
      organization: form.orgName,
      contactName: form.contactName,
      phone: form.phone,
      website: form.website,
      logoUrl: form.photo || "",
    }
  : await apiUpdatePartnerProfile({
      email: trimmedEmail,
      userId: user?.userId || user?.id,
      organization: form.orgName,
      contactName: form.contactName,
      phone: form.phone,
      website: form.website,
      logoUrl: form.photo || "",
    });

      const updated = {
        ...(user || {}),
        ...backendUser,
        orgName: backendUser.organization,
        photo: backendUser.logoUrl,
      };

      if (wantsPwChange) {
        updated.passwordHash = await sha256Hex(newPw);
        delete updated.password;
      }

      setPartner(updated);
      setUser(updated);
      syncLocalPartnerRecords(updated, originalEmail);

      setEditOpen(false);
      setCurrentPw("");
      setNewPw("");
      setConfirmPw("");

      setMsg("Account information updated.");
      setTimeout(() => setMsg(""), 3000);
    } catch (err) {
      console.error("[Partner saveUpdates] error:", err);
      setPwErr(err.message || "Could not update account information.");
    } finally {
      setSaving(false);
    }
  };

/*const logout = () => {
  localStorage.removeItem("partnerAuth");
  nav("/partner/login", { replace: true });
};*/
const logout = async () => {
  try {
    await ScholarsAuthSession.signOut();
  } catch (error) {
    console.error("Partner SuperTokens sign-out failed:", error);
    window.alert("Unable to sign out. Please try again.");
    return;
  }

  [
    "partnerAuth",
    "partnerToken",
    "currentUser",
    "authUserId",
    "activeUserId",
    "currentUserId",
    "loggedInUserId",
  ].forEach((key) => {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  });

  window.dispatchEvent(new Event("auth:changed"));
  window.dispatchEvent(new Event("user:updated"));

  nav("/partner/login", { replace: true });
};
  

  {/*if (!user) {
    return (
      <div className="min-h-[calc(100vh-0px)] bg-gradient-to-br from-[#eef3ff] via-white to-[#f5f7fb]">*/}
if (!user) {
  return <Navigate to="/partner/login" replace />;
  return null;
}

  if (emailForGate && !verified) {
    return (
      <div className="min-h-screen flex flex-col bg-gradient-to-br from-[#eef3ff] via-white to-[#f5f7fb]">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-indigo-50/90 backdrop-blur">
          <div className="mx-auto max-w-7xl px-4 lg:px-8 h-14 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-indigo-600 text-white font-bold">
                SK
              </span>
              <h1 className="text-base sm:text-lg font-semibold text-slate-900">
                ScholarsKnowledge — Partner
              </h1>
            </div>
            <div className="text-sm text-slate-700">
              Welcome{user?.contactName ? `, ${user.contactName}` : ""}!
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-4">
          <div className="w-full max-w-md">
            <VerifyGate email={emailForGate} onVerified={() => setVerified(true)} />
          </div>
        </main>

        <Footer />
      </div>
    );
  }

  const initials =
    (user?.orgName || "P")[0]?.toUpperCase() +
    (user?.contactName || "K")[0]?.toUpperCase();
  const avatarUrl = getPartnerAvatar(user);
  const verificationLabel = verified ? "Verified partner" : "Email not verified";

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-[#eef3ff] via-white to-[#f5f7fb]">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-indigo-50/90 backdrop-blur">
        <div className="mx-auto max-w-7xl px-4 lg:px-8 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-indigo-600 text-white font-bold">
              SK
            </span>
            <h1 className="text-base sm:text-lg font-semibold text-slate-900">
              ScholarsKnowledge — Partner Dashboard
            </h1>
          </div>
          <div className="text-xs sm:text-sm text-slate-700">
            Welcome{user?.contactName ? `, ${user.contactName}` : ""}!
          </div>
        </div>
      </header>

      <div className="flex-1">
        <div className="mx-auto max-w-7xl px-2 lg:px-8 py-2 space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)_260px] gap-4 items-stretch">
            <div className="h-full w-full rounded-lg bg-white shadow-sm border border-slate-200 px-3 py-2.5 flex items-center gap-2.5">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={user?.orgName || "Organization logo"}
                  className="h-9 w-9 rounded-full object-cover border border-white shadow-sm"
                />
              ) : (
                <div className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-indigo-600/90 text-white text-sm font-semibold">
                  {initials}
                </div>
              )}

              <div className="min-w-0">
                <div className="text-[11px] text-slate-500 leading-tight">Organization</div>
                <div className="text-sm font-semibold text-slate-900 truncate leading-tight">
                  {user?.orgName || "Your organization"}
                </div>
                <div className="text-[11px] text-slate-500 truncate leading-tight">
                  {user?.email || "No email set"}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 h-full w-full">
              <div className="h-full w-full rounded-lg bg-white shadow-sm border border-slate-200 px-3.5 py-3 flex flex-col gap-2.5">
                <div className="flex justify-between gap-2 text-[11px] text-slate-500 leading-tight">
                  <span className="flex-1 whitespace-nowrap">Posted</span>
                  <span className="flex-1 text-center whitespace-nowrap">Pending</span>
                  <span className="flex-1 text-right whitespace-nowrap">Approved</span>
                </div>

                <div className="flex items-end justify-between gap-4">
                  <div className="flex-1">
                    <div className="mt-1 text-2xl font-bold text-slate-900 leading-none">
                      {listingStatsReady ? totalPosted : "—"}
                    </div>
                  </div>
                  <div className="flex-1 text-center">
                    <div className="mt-1 text-xl font-semibold text-slate-900 leading-none">
                      {listingStatsReady ? pendingCount : "—"}
                    </div>
                  </div>
                  <div className="flex-1 text-right">
                    <div className="mt-1 text-xl font-semibold text-slate-900 leading-none">
                      {listingStatsReady ? approvedCount : "—"}
                    </div>
                  </div>
                </div>
              </div>

              <div className="h-full w-full rounded-lg bg-white shadow-sm border border-slate-200 px-3.5 py-3 flex flex-col gap-2">
                <div className="text-[11px] text-slate-500 leading-tight text-center">
                  Listing clicks stats
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-1.5">
                    <div className="text-[11px] text-slate-500 leading-tight">Views</div>
                    <div className="text-xl font-bold text-slate-900 leading-none">
                      {listingStatsReady ? clickTotals.views : "—"}
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-1.5">
                    <div className="text-[11px] text-slate-500 leading-tight">Clicks on Apply</div>
                    <div className="text-xl font-bold text-slate-900 leading-none">
                      {listingStatsReady ? clickTotals.apply : "—"}
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-1.5">
                    <div className="text-[11px] text-slate-500 leading-tight">Website visits</div>
                    <div className="text-xl font-bold text-slate-900 leading-none">
                      {listingStatsReady ? clickTotals.website : "—"}
                    </div>
                  </div>
                </div>

                <div className="mt-0.5 text-[11px] text-slate-500 leading-tight text-center">
                  {listingStatsReady ? "Totals across all your listings." : loadingScholarships ? "Loading listing statistics…" : "Listing statistics unavailable."}
                </div>
              </div>
            </div>

            <div className="h-full w-full rounded-lg bg-white shadow-sm border border-slate-200 px-3 py-2.5 flex items-center justify-between gap-2.5">
              <div className="min-w-0">
                <div className="text-[11px] text-slate-500 leading-tight">Account status</div>
                <div className="text-sm font-semibold text-slate-900 leading-tight">
                  {verificationLabel}
                </div>
                <div className="text-[11px] text-slate-500 leading-tight">
                  Keep your info up to date for students.
                </div>
              </div>

              <button
                onClick={() => setEditOpen(true)}
                className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
              >
                Edit
              </button>
            </div>
          </div>

          <div className="grid gap-3 lg:gap-4 md:grid-cols-3 lg:grid-cols-[260px_minmax(0,1fr)_260px]">
            <aside className="col-span-12 md:col-span-1">
              <div className="space-y-4">
                <div className="rounded-lg bg-white shadow-sm border border-slate-200 p-4">
                  <div className="flex flex-col items-center gap-3">
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt={user?.orgName || "Organization logo"}
                        className="h-16 w-16 rounded-full object-cover border-2 border-white shadow-sm"
                      />
                    ) : (
                      <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-indigo-600/90 text-white text-xl font-semibold">
                        {initials}
                      </div>
                    )}
                    <div className="text-center">
                      <div className="text-sm font-semibold text-slate-900">
                        {user?.orgName || "Organization"}
                      </div>
                      <div className="text-xs text-slate-500">
                        {user?.contactName || "Contact person"}
                      </div>
                    </div>
                  </div>

                  <dl className="mt-4 space-y-2 text-xs sm:text-sm text-slate-700">
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500 min-w-[60px] text-left">Email</dt>
                      <dd className="font-medium text-right whitespace-nowrap overflow-hidden text-ellipsis">
                        {user?.email || "—"}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500 min-w-[60px] text-left">Phone</dt>
                      <dd className="font-medium text-right whitespace-nowrap overflow-hidden text-ellipsis">
                        {user?.phone || "—"}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500 min-w-[60px] text-left">Website</dt>
                      <dd className="font-medium text-right whitespace-nowrap overflow-hidden text-ellipsis">
                        {user?.website || "—"}
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-4 grid grid-cols-1 gap-2">
                    <button
                      onClick={() => setEditOpen(true)}
                      className="w-full rounded-md bg-indigo-600 text-white px-3 py-2 text-sm font-semibold hover:bg-indigo-700"
                    >
                      Update account info
                    </button>
                    <Link
                      to="/partner/dashboard"
                      className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 text-center"
                    >
                      Go to full dashboard
                    </Link>
                    <button
                      onClick={logout}
                      className="w-full rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-100"
                    >
                      Log out
                    </button>
                  </div>
                </div>

                <div className="rounded-lg bg-slate-50 border border-slate-200/40 shadow-none p-4">
                  <h3 className="text-sm font-semibold text-white text-center -mx-4 -mt-4 mb-4">
                    <span className="block w-full bg-[#0A4595] py-2 rounded-t-lg">
                      Scholarship / Fellowship Posting Quick Tips
                    </span>
                  </h3>

                  <ul className="mt-2 space-y-3 text-xs text-slate-700">
                    <li className="flex items-start gap-2">
                      <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-emerald-600 bg-emerald-50 text-[10px] font-bold text-emerald-700">
                        ✓
                      </span>
                      <span>
                        Add your organization’s official logo to clearly identify the provider and build credibility with applicants.
                      </span>
                    </li>

                    <li className="flex items-start gap-2">
                      <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-emerald-600 bg-emerald-50 text-[10px] font-bold text-emerald-700">
                        ✓
                      </span>
                      <span>
                        Include a strong banner image to visually highlight the opportunity and attract student attention.
                      </span>
                    </li>

                    <li className="flex items-start gap-2">
                      <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-emerald-600 bg-emerald-50 text-[10px] font-bold text-emerald-700">
                        ✓
                      </span>
                      <span>
                        Provide a direct link to the official opportunity page so applicants can access full details and apply easily.
                      </span>
                    </li>

                    <li className="flex items-start gap-2">
                      <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-emerald-600 bg-emerald-50 text-[10px] font-bold text-emerald-700">
                        ✓
                      </span>
                      <span>
                        Include a link to the organization’s official website to help applicants verify the provider.
                      </span>
                    </li>
                  </ul>
                </div>
              </div>
            </aside>

            <main className="col-span-12 md:col-span-1">
              {/*<div className="rounded-lg bg-white shadow-sm border border-slate-200 flex flex-col h-full">*/}
                <div
  className="rounded-lg bg-white shadow-sm border border-slate-200 flex flex-col h-full"
  style={{
    fontFamily: "Arial, Helvetica, sans-serif",
    letterSpacing: "normal",
    wordSpacing: "normal",
  }}
>
                <div className="px-4 lg:px-5 py-3 border-b border-slate-200 flex items-center justify-center">
                  {/*</div><div className="flex items-center gap-2 flex-wrap justify-center">*/}
                    <div className="flex items-center justify-center gap-2 whitespace-nowrap">
                    <Link
                      to="/partner/submit-scholarship"
                      /*className="inline-flex items-center rounded-full bg-green-600 px-4 py-1.5 text-xs sm:text-sm font-semibold text-white hover:bg-green-700"*/
                      className="inline-flex items-center rounded-lg bg-green-600 px-4 py-1.5 text-xs sm:text-sm font-semibold text-white hover:bg-green-700"
                    >
                      Post Scholarship
                    </Link>

                    <Link
                      to="/partner/submit-scholarship"
                      /*className="inline-flex items-center rounded-full bg-violet-600 px-4 py-1.5 text-xs sm:text-sm font-semibold text-white hover:bg-violet-700"*/
                      className="inline-flex items-center rounded-lg bg-violet-600 px-4 py-1.5 text-xs sm:text-sm font-semibold text-white hover:bg-violet-700"
                    >
                      Post Fellowship
                    </Link>

                    <Link
                      to="/partner/submit-funded-graduate-admission"
                      /*className="inline-flex items-center rounded-full bg-indigo-600 px-4 py-1.5 text-xs sm:text-sm font-semibold text-white hover:bg-indigo-700"*/
                      className="inline-flex items-center rounded-lg bg-indigo-600 px-4 py-1.5 text-xs sm:text-sm font-semibold text-white hover:bg-indigo-700"
                    >
                      Post Funded Admission
                    </Link>

                    <Link
                        to="/partner/submit-international-student-news"
                         /*className="inline-flex items-center rounded-full bg-blue-600 px-4 py-1.5 text-xs sm:text-sm font-semibold text-white hover:bg-blue-700"*/
                         className="inline-flex items-center rounded-lg bg-blue-600 px-4 py-1.5 text-xs sm:text-sm font-semibold text-white hover:bg-blue-700"
                         >
                          Post Student News
                      </Link>
                  </div>
                </div>

                <div ref={listingFeedRef} className="flex-1 h-[calc(100vh-3.5rem-160px)] overflow-y-auto">
                  {loadingScholarships ? (
                    <div className="h-[50vh] grid place-items-center text-sm text-slate-500">
                      Loading listings...
                    </div>
                  ) : schErr ? (
                    <div className="h-[50vh] grid place-items-center text-sm text-red-600">
                      {schErr}
                    </div>
                  ) : myScholarships.length === 0 ? (
                    <div className="h-[50vh] grid place-items-center text-sm text-slate-500">
                      No opportunity posted yet.
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {visibleListings.map((sch) => {
                        const postedDate = new Date(
                          Number(sch.createdAt) || Date.parse(sch.createdAt)
                        ).toLocaleDateString();

                        const rawStatus = String(sch.status || "").toLowerCase();

                        let statusLabel = sch.status || "pending";
                        if (rawStatus === "pending") statusLabel = "Pending for Approval";
                        else if (rawStatus === "approved") statusLabel = "Approved";

                        const dotClass =
                          rawStatus === "approved"
                            ? "bg-green-500"
                            : rawStatus === "pending"
                            ? "bg-amber-400"
                            : "bg-slate-300";

                        const pillClass =
                          rawStatus === "approved"
                            ? "bg-green-50 text-green-700 ring-green-200"
                            : rawStatus === "pending"
                            ? "bg-amber-50 text-amber-700 ring-amber-200"
                            : "bg-slate-100 text-slate-700 ring-slate-200";

                        const type = listingTypeLabel(sch);
                        const publicPath = listingPublicPath(sch);

                        return (
                          <li key={sch.id} className="group hover:bg-slate-50/80 transition">
                            <div className="px-4 lg:px-5 py-3 flex items-start gap-4">
                              <div
                                className={`mt-1 h-2.5 w-2.5 rounded-full ${dotClass}`}
                                title={statusLabel}
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-3">
                                  <h3 className="truncate text-[15px] font-semibold text-slate-900">
                                    {sch.title}
                                  </h3>
                                  <div className="shrink-0 flex items-center gap-3 text-xs text-slate-500">
                                    {sch.deadline && (
                                      <span className="whitespace-nowrap">
                                        Deadline: {sch.deadline}
                                      </span>
                                    )}
                                    <span className="whitespace-nowrap">{postedDate}</span>
                                  </div>
                                </div>

                                <div className="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                                  {sch.orgName && <span className="truncate">Org: {sch.orgName}</span>}
                                  {sch.amount && <span>Amount: {sch.amount}</span>}
                                  <span className="inline-flex items-center rounded-full px-2 py-0.5 ring-1 text-[11px] bg-violet-50 text-violet-700 ring-violet-200">
                                    {type}
                                  </span>
                                  <span
                                    className={`inline-flex items-center rounded-full px-2 py-0.5 ring-1 text-[11px] ${pillClass}`}
                                  >
                                    {statusLabel}
                                  </span>
                                </div>

                                {sch.description && (
                                  <p className="mt-1 text-[14px] font-normal leading-[1.6] text-[#1e293b] text-left line-clamp-2">
                                    {truncate(sch.description, 180)}
                                  </p>
                                )}

                                {(sch.link || publicPath) && (
                                  <div className="mt-1">
                                    {sch.link ? (
                                      <a
                                        href={sch.link}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-xs font-medium text-blue-700 hover:underline"
                                      >
                                        View / Apply
                                      </a>
                                    ) : (
                                      <Link
                                        to={publicPath}
                                        className="text-xs font-medium text-blue-700 hover:underline"
                                      >
                                        View details
                                      </Link>
                                    )}

                                    <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-slate-600">
                                      <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5">
                                        Views: {sch.views ?? 0}
                                      </span>
                                      <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5">
                                        Clicks on Apply: {sch.applyClicks ?? 0}
                                      </span>
                                      <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5">
                                        Website visits: {sch.websiteClicks ?? 0}
                                      </span>

                                      <button
                                        type="button"
                                        onClick={() => openStatsModal(sch)}
                                        className="rounded-full border border-slate-300 bg-white px-3 py-0.6 hover:bg-slate-50"
                                      >
                                        Details
                                      </button>
                                      <button type="button" onClick={() => setGeoItem(sch)} className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-0.5 font-semibold text-indigo-700 hover:bg-indigo-100">
                                        Geographical Statistics
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {!loadingScholarships && !schErr && myScholarships.length > 0 && (
                  <nav aria-label="Listing pagination" className="border-t border-slate-200 px-3 py-3 space-y-2">
                    <p className="text-center text-xs text-slate-500" aria-live="polite">
                      Showing {pageStart + 1}–{Math.min(pageStart + PAGE_SIZE, myScholarships.length)} of {myScholarships.length} listings
                    </p>
                    {totalPages > 1 && (
                      <div className="flex flex-wrap items-center justify-center gap-1.5">
                        <button type="button" disabled={currentPage === 1}
                          onClick={() => setListingPage(currentPage - 1)}
                          className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed">
                          Previous
                        </button>
                        {pageNumbers.map((page, index) => (
                          <span key={page} className="inline-flex items-center gap-1.5">
                            {index > 0 && page - pageNumbers[index - 1] > 1 && (
                              <span className="text-xs text-slate-500" aria-hidden="true">…</span>
                            )}
                            <button type="button" aria-label={`Page ${page}`}
                              aria-current={page === currentPage ? "page" : undefined}
                              onClick={() => setListingPage(page)}
                              className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold ${page === currentPage ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}>
                              {page}
                            </button>
                          </span>
                        ))}
                        <button type="button" disabled={currentPage === totalPages}
                          onClick={() => setListingPage(currentPage + 1)}
                          className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed">
                          Next
                        </button>
                      </div>
                    )}
                  </nav>
                )}

                <div className="border-t border-slate-200 px-4 lg:px-5 py-3 bg-slate-50/60 rounded-b-2xl">
                  <p className="text-xs text-slate-500 text-center">
                    Posting clear, trustworthy opportunities helps students trust your organization and our platform.
                  </p>
                </div>
              </div>
            </main>

            <aside className="col-span-12 md:col-span-1">
              <div className="space-y-4">
                <div className="rounded-lg bg-white shadow-sm border border-slate-200 p-4">
                  <h3 className="text-sm font-semibold text-slate-900">Partnership standards</h3>
                  <ul className="mt-2 space-y-1.5 text-xs sm:text-sm text-slate-700">
                    <li className="flex gap-2"><span>✅</span><span>Scholarships and Academic programs must be verified.</span></li>
                    <li className="flex gap-2"><span>✅</span><span>No application fees.</span></li>
                    <li className="flex gap-2">
                      <span>✅</span>
                      <span>
                        The opportunity URL must point directly to the provider’s official page and include enough
                        information to help students understand the application process and apply with ease.
                      </span>
                    </li>
                    <li className="flex gap-2">
                      <span>✅</span>
                      <span>
                        Universities and providers must share a contact email using their organization’s domain and ensure it remains reachable.
                      </span>
                    </li>
                    <li className="flex gap-2"><span>✅</span><span>No confidential data collection (bank details, IDs, SSNs, etc.).</span></li>
                  </ul>
                </div>

                <div className="rounded-lg bg-slate-50 border border-slate-200/40 shadow-none p-4">
                  <h3 className="text-sm font-semibold text-white text-center -mx-4 -mt-4 mb-4">
                    <span className="block w-full bg-[#0A4595] py-2 rounded-t-lg">
                      Funded Program Posting Quick Tips
                    </span>
                  </h3>

                  <ul className="mt-2 space-y-3 text-xs text-slate-700">
                    <li className="flex items-start gap-2">
                      <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-emerald-600 bg-emerald-50 text-[10px] font-bold text-emerald-700">
                        ✓
                      </span>
                      <span>
                        Add your University’s official logo to clearly identify the provider and build credibility with applicants.
                      </span>
                    </li>

                    <li className="flex items-start gap-2">
                      <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-emerald-600 bg-emerald-50 text-[10px] font-bold text-emerald-700">
                        ✓
                      </span>
                      <span>
                        Include a program banner image to visually highlight the opportunity and attract student attention.
                      </span>
                    </li>

                    <li className="flex items-start gap-2">
                      <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-emerald-600 bg-emerald-50 text-[10px] font-bold text-emerald-700">
                        ✓
                      </span>
                      <span>
                        Provide a direct link to the official program webpage so applicants can access full details and apply.
                      </span>
                    </li>

                    <li className="flex items-start gap-2">
                      <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-emerald-600 bg-emerald-50 text-[10px] font-bold text-emerald-700">
                        ✓
                      </span>
                      <span>
                        Include a link to the University’s official website to help applicants verify the institution.
                      </span>
                    </li>
                  </ul>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </div>

      {msg && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-5 z-40">
          <div className="rounded-lg bg-green-600 text-white px-4 py-2 text-sm shadow-lg">
            {msg}
          </div>
        </div>
      )}

      {geoItem && <PartnerGeoModal key={String(geoItem.id)} item={geoItem} onClose={closeGeoModal} />}

      {statsOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={closeStatsModal}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-slate-200">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 truncate">
                  {statsItem?.title || "Listing details"}
                </div>
                <div className="text-xs text-slate-500 truncate">
                  {statsItem?.orgName ? statsItem.orgName : ""}
                </div>
              </div>

              <button
                type="button"
                onClick={closeStatsModal}
                className="shrink-0 inline-flex items-center justify-center h-9 w-9 rounded-full border border-slate-200 hover:bg-slate-50 text-slate-700"
                aria-label="Close"
                title="Close"
              >
                ✕
              </button>
            </div>

            <div className="p-4">
              <div className="mb-3 text-xs text-slate-500">
                Type: <span className="font-medium text-slate-700">{listingTypeLabel(statsItem)}</span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Views</div>
                  <div className="text-xl font-bold text-slate-900">
                    {num(statsItem?.views)}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Clicks on Apply</div>
                  <div className="text-xl font-bold text-slate-900">
                    {num(statsItem?.applyClicks)}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Website visits</div>
                  <div className="text-xl font-bold text-slate-900">
                    {num(statsItem?.websiteClicks)}
                  </div>
                </div>
              </div>

              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={closeStatsModal}
                  className="text-sm rounded border border-slate-300 px-3 py-1.5 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {editOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 overflow-y-auto px-4 py-6">
          <div className="w-full max-w-xl mx-auto mt-32 rounded-2xl bg-white shadow-xl max-h-[calc(100vh-9rem)] flex flex-col">
            <div className="relative px-5 py-4 border-b border-slate-200">
              <h3 className="text-lg font-semibold text-slate-900 text-center">
                Update Account Information
              </h3>

              <button
                type="button"
                onClick={() => {
                  setEditOpen(false);
                  setPwErr("");
                  setCurrentPw("");
                  setNewPw("");
                  setConfirmPw("");
                }}
                className="absolute right-4 top-1/2 -translate-y-1/2 rounded-md px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100"
                aria-label="Close"
                title="Close"
              >
                ✕
              </button>
            </div>

            <form onSubmit={saveUpdates} className="px-5 py-4 overflow-y-auto">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="block">
                  <div className="text-sm font-medium text-slate-700">Organization</div>
                  <input
                    name="orgName"
                    value={form.orgName}
                    onChange={onChange}
                    className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
                  />
                </label>

                <label className="block">
                  <div className="text-sm font-medium text-slate-700">Contact Name</div>
                  <input
                    name="contactName"
                    value={form.contactName}
                    onChange={onChange}
                    className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
                  />
                </label>

                <label className="block">
                  <div className="text-sm font-medium text-slate-700">Email</div>
                  <input
                    type="email"
                    name="email"
                    value={form.email}
                    onChange={onChange}
                    className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
                  />
                </label>

                <label className="block">
                  <div className="text-sm font-medium text-slate-700">Phone</div>
                  <input
                    name="phone"
                    value={form.phone}
                    onChange={onChange}
                    className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
                  />
                </label>

                <label className="block md:col-span-2">
                  <div className="text-sm font-medium text-slate-700">Website</div>
                  <input
                    name="website"
                    value={form.website}
                    onChange={onChange}
                    placeholder="https://example.edu"
                    className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
                  />
                </label>

                <label className="block md:col-span-2">
                  <div className="text-sm font-medium text-slate-700">Logo / Avatar URL</div>
                  <input
                    name="photo"
                    value={form.photo}
                    onChange={onChange}
                    placeholder="https://example.edu/logo.png or data URL"
                    className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
                  />
                  <div className="mt-2 w-full border border-slate-300 rounded px-3 py-2 bg-slate-50 inline-flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-600 flex items-center gap-1">
                      <span aria-hidden="true">📁</span>
                      <span>Upload logo / avatar image (optional)</span>
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={onAvatarFileChange}
                      className="text-xs cursor-pointer"
                    />
                  </div>
                  {form.photo && (
                    <div className="mt-3 flex items-center gap-3">
                      <div className="h-12 w-12 rounded-full overflow-hidden border border-slate-300 bg-slate-100">
                        <img src={form.photo} alt="Logo preview" className="h-full w-full object-cover" />
                      </div>
                      <span className="text-xs text-slate-500">
                        Preview of your organization avatar.
                      </span>
                    </div>
                  )}
                </label>
              </div>

              <hr className="my-5 border-slate-200" />

              <div>
                <h4 className="text-sm font-semibold text-slate-800">Change Password</h4>
                <p className="text-xs text-slate-500 mt-1">
                  {user?.password
                    ? "Update your password below."
                    : "Set a password for quicker login next time."}
                </p>

                {pwErr && (
                  <div className="mt-3 rounded border border-red-200 bg-red-50 p-2 text-red-700 text-sm">
                    {pwErr}
                  </div>
                )}

                <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-4">
                  <label className="block">
                    <div className="text-sm font-medium text-slate-700">Current password</div>
                    <input
                      type="password"
                      value={currentPw}
                      onChange={(e) => setCurrentPw(e.target.value)}
                      placeholder={user?.password ? "Current password" : "Not set"}
                      className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
                    />
                  </label>

                  <label className="block">
                    <div className="text-sm font-medium text-slate-700">New password</div>
                    <input
                      type="password"
                      value={newPw}
                      onChange={(e) => setNewPw(e.target.value)}
                      placeholder="At least 6 characters"
                      className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
                    />
                  </label>

                  <label className="block">
                    <div className="text-sm font-medium text-slate-700">Confirm new password</div>
                    <input
                      type="password"
                      value={confirmPw}
                      onChange={(e) => setConfirmPw(e.target.value)}
                      placeholder="Repeat new password"
                      className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
                    />
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 mt-6">
                <button
                  type="button"
                  onClick={() => {
                    setEditOpen(false);
                    setPwErr("");
                    setCurrentPw("");
                    setNewPw("");
                    setConfirmPw("");
                  }}
                  className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-md bg-blue-600 text-white px-4 py-2 text-sm font-semibold hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {saving ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}