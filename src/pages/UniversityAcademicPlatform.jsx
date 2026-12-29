import VerifiedLecturerBadge from "../components/account/VerifiedLecturerBadge.jsx";
import { formerMemberFields, formerMemberAuthorFields } from "../lib/formerMemberPresentation";
import FormerMemberAvatar from "../components/FormerMemberAvatar";
// src/pages/UniversityAcademicPlatform.jsx
/*import { useEffect, useMemo, useRef, useState, memo, forwardRef } from "react";*/
import { useEffect, useMemo, useRef, useState, memo, forwardRef, Fragment } from "react";
import { Link, useNavigate } from "react-router-dom";
import GoogleSidebarAd from "../components/GoogleSidebarAd.jsx";
import AcademicArchiveFeed from "../components/AcademicArchiveFeed.jsx";
import AttachmentUploader from "../components/upload/AttachmentUploader.jsx";
import { reportContent } from "../lib/moderationApi.js"; // adjust path
import { uploadFileToS3 } from "../lib/uploadLambda"; // adjust path if different
import { ScholarsAuthSession } from "../lib/scholarsAuthSession";
import {
  fetchPosts,
  fetchPostsPage,
  fetchThread,
  fetchCommentsPage,
  fetchRepliesPage,
  createPost as createPostOnServer,
  deletePost as deletePostOnServer,
  postCommentToServer,
  postReplyToServer,
  savePost,
  unsavePost,
  fetchSavedPosts,
} from "../lib/postsApi.js";



async function addPastedImagesToUploadAtts(cb, setAskUploadAtts) {
  const items = cb?.items ? Array.from(cb.items) : [];
  const imageItems = items.filter((it) => it?.type && it.type.startsWith("image/"));
  if (imageItems.length === 0) return false;

  for (const it of imageItems) {
    const file = it.getAsFile();
    if (!file) continue;

    if (file.size > 8 * 1024 * 1024) {
      alert("Screenshot is too large. Please use an image under 8MB.");
      continue;
    }

    const uploaded = await uploadFileToS3(file);

    const att = {
      url: uploaded.url,
      key: uploaded.key,
      fileName: file.name || "screenshot.png",
      size: file.size,
      mime: file.type || "image/png",
      type: "image",
    };

    setAskUploadAtts((prev) => [...(Array.isArray(prev) ? prev : []), att]);
  }

  return true;
}





/* ============ Utils & Storage ============ */
function safeParse(json) {
  try {
    return JSON.parse(json || "");
  } catch {
    return null;
  }
}
const ID_KEYS = ["authUserId", "activeUserId", "currentUserId", "loggedInUserId"];
function loadActiveUser() {
  for (const src of [sessionStorage, localStorage]) {
    for (const key of ID_KEYS) {
      const id = src.getItem(key);
      if (id) {
        const byId = safeParse(localStorage.getItem("usersById")) || {};
        if (byId[id]) return byId[id];
        const arr = safeParse(localStorage.getItem("users")) || [];
        const found = arr.find((u) => u.id === id || u.uid === id || u.userId === id);
        if (found) return found;
      }
    }
  }
  return (
    safeParse(sessionStorage.getItem("currentUser")) ||
    safeParse(localStorage.getItem("currentUser"))
  );
}
const timeAgo = (ts) => {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  return `${d}d`;
};
const uid = () => `id_${Date.now()}_${Math.random().toString(36).slice(2)}`;

/* Presence (very lightweight) */
const PRESENCE_KEY = "presence__byUserId";
function touchPresence(userId) {
  if (!userId) return;
  const m = safeParse(localStorage.getItem(PRESENCE_KEY)) || {};
  m[userId] = Date.now();
  localStorage.setItem(PRESENCE_KEY, JSON.stringify(m));
}
function isOnline(userId) {
  if (!userId) return false;
  const m = safeParse(localStorage.getItem(PRESENCE_KEY)) || {};
  return Date.now() - (m[userId] || 0) < 5 * 60 * 1000;
}

/* Notifications (per user) */
const NOTIF_KEY = (uidx) => `notif__${uidx}`;
function pushNotif(toUserId, notif) {
  if (!toUserId) return;
  const arr = safeParse(localStorage.getItem(NOTIF_KEY(toUserId))) || [];
  arr.unshift({ ...notif, _id: uid(), read: false, createdAt: Date.now() });
  localStorage.setItem(NOTIF_KEY(toUserId), JSON.stringify(arr));
}
function markNotifRead(toUserId, notifId) {
  const arr = safeParse(localStorage.getItem(NOTIF_KEY(toUserId))) || [];
  const upd = arr.map((n) => (n._id === notifId ? { ...n, read: true } : n));
  localStorage.setItem(NOTIF_KEY(toUserId), JSON.stringify(upd));
  return upd;
}
function clearNotifs(toUserId) {
  localStorage.setItem(NOTIF_KEY(toUserId), JSON.stringify([]));
  return [];
}

/* ============ Role helpers (IMPORTANT) ============ */
function normalizeRole(rawRole, rawTitle) {
  const r = String(rawRole ?? "").toLowerCase().trim();
  if (r.includes("lecturer")) return "lecturer";
  if (r.includes("student")) return "student";

  // Heuristic: if title looks academic, treat as lecturer (prevents "reply becomes student" after refresh)
  const t = String(rawTitle ?? "").toLowerCase().trim();
  if (t.includes("prof") || t.includes("dr") || t.includes("phd") || t.includes("ass") || t.includes("lect")) {
    return "lecturer";
  }
  return ""; // unknown
}

function normParentId(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s || s === "null" || s === "undefined") return null;
  return s;
}

function dedupeAttachments(list = []) {
  const seen = new Set();
  const out = [];
  for (const a of Array.isArray(list) ? list : []) {
    if (!a) continue;
    const url = String(a.dataUrl || a.url || "").trim();
    const name = String(a.name || "").trim();
    const type = String(a.type || a.mime || "").trim();
    // url is the strongest identity for your current design
    const key = `${url}__${name}__${type}`;
    if (!url) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(a);
  }
  return out;
}

/**
 * Normalize a flat comments array so:
 * - replies ALWAYS stay attached to their parent by parentId
 * - orphan replies don't "jump" to top-level on refresh
 */
function normalizeThreadComments(rawComments) {
  const input = Array.isArray(rawComments) ? rawComments : [];
  const byId = new Map();

  const stripHtml = (s = "") =>
    String(s).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

  // ✅ NEW: flatten nested replies from server (replies/children)
  const flat = [];
  const pushOne = (c, forcedParentId = null) => {
    if (!c) return;

    // shallow copy so we can safely override parent linkage
    const base = { ...c };

    if (forcedParentId != null && base.parentId == null && base.parentCommentId == null) {
      base.parentId = forcedParentId;
      base.parentCommentId = forcedParentId;
      base.replyTo = forcedParentId;
    }

    flat.push(base);

    const kids =
      (Array.isArray(base.replies) && base.replies) ||
      (Array.isArray(base.children) && base.children) ||
      [];

    const parentId = String(base.id || base._id || "");
    for (const r of kids) pushOne(r, parentId || forcedParentId);
  };

  for (const c of input) pushOne(c, null);

  // pass 1: normalize each comment (now working on flattened list)
  const normalized = flat
    .filter(Boolean)
    .map((c) => {
      const parentRaw =
        c.parentId ??
        c.parentID ??
        c.parent_id ??
        c.parentCommentId ??
        c.parent_comment_id ??
        c.replyTo ??
        c.reply_to ??
        c.parent ??
        null;

      const titleVal = c.authorTitle ?? c.title ?? c.author_title ?? "";
      const roleVal = c.authorRole ?? c.role ?? c.author_role ?? c.postRole ?? "";
      const role = normalizeRole(roleVal, titleVal) || String(roleVal || "").trim() || "";

      const createdAt = Number(c.createdAt || Date.now());

      // if server provides only text, build html
      const rawText = String(c.text || "").trim();
      const rawHtml = String(c.html || "").trim();
      const html = rawHtml || (rawText ? rawText.replace(/\n/g, "<br/>") : "");

      /*const out = {
        ...c,
        id: String(c.id || c._id || uid()),
        parentId: normParentId(parentRaw),

        authorId: c.authorId ?? c.userId ?? "",
        author: c.author ?? c.authorName ?? c.name ?? "User",
        authorTitle: titleVal,
        authorRole: role || "",
        authorProgram: c.authorProgram ?? c.program ?? "Program",
        authorPhoto: c.authorPhoto ?? c.authorAvatarUrl ?? c.photoUrl ?? "",
        ...formerMemberFields(c),

        html,
        text: rawText,
        createdAt,

        attachments: Array.isArray(c.attachments) ? c.attachments : [],
        images: Array.isArray(c.images) ? c.images : [],
        files: Array.isArray(c.files) ? c.files : [],
      };*/

      const imagesArr = Array.isArray(c.images) ? c.images : [];
const filesArr = Array.isArray(c.files) ? c.files : [];
const attsArr = Array.isArray(c.attachments) ? c.attachments : [];

// ✅ unify server images/files into attachments so they don't disappear after server refresh
/*const mergedAtts = [
  ...attsArr,
  ...imagesArr.map((x) => ({
    id: String(x?.id || uid()),
    name: x?.name || "image",
    type: x?.mime || x?.type || "image/*",
    dataUrl: x?.dataUrl || x?.url || "",
    size: x?.size,
  })),
  ...filesArr.map((x) => ({
    id: String(x?.id || uid()),
    name: x?.name || "file",
    type: x?.mime || x?.type || "application/octet-stream",
    dataUrl: x?.dataUrl || x?.url || "",
    size: x?.size,
  })),
].filter((a) => a && a.dataUrl);*/

const mergedAtts = dedupeAttachments([
  ...attsArr,
  ...imagesArr.map((x) => ({
    id: String(x?.id || uid()),
    name: x?.name || "image",
    type: x?.mime || x?.type || "image/*",
    dataUrl: x?.dataUrl || x?.url || "",
    size: x?.size,
  })),
  ...filesArr.map((x) => ({
    id: String(x?.id || uid()),
    name: x?.name || "file",
    type: x?.mime || x?.type || "application/octet-stream",
    dataUrl: x?.dataUrl || x?.url || "",
    size: x?.size,
  })),
]).filter((a) => a && a.dataUrl);




const out = {
  ...c,
  id: String(c.id || c._id || uid()),
  parentId: normParentId(parentRaw),

  authorId: c.authorId ?? c.userId ?? "",
  author: c.author ?? c.authorName ?? c.name ?? "User",
  authorTitle: titleVal,
  authorRole: role || "",
  authorProgram: c.authorProgram ?? c.program ?? "Program",
  authorPhoto: c.authorPhoto ?? c.authorAvatarUrl ?? c.photoUrl ?? "",
        ...formerMemberFields(c),

  html,
  text: rawText,
  createdAt,

  attachments: mergedAtts, // ✅ always populated after server-truth merge
  images: imagesArr,
  files: filesArr,
};






      byId.set(out.id, out);
      return out;
    });

  // pass 2: orphan replies become top-level
  const fixedParents = normalized.map((c) => {
    if (c.parentId && !byId.has(c.parentId)) return { ...c, parentId: null };
    return c;
  });

  // pass 3: drop empty + de-dupe optimistic vs server copy
  const bestBySig = new Map();

  for (const c of fixedParents) {
    const plain = (c.text && String(c.text).trim()) || stripHtml(c.html || "");

    const hasAnyAtt =
      (Array.isArray(c.attachments) && c.attachments.length > 0) ||
      (Array.isArray(c.images) && c.images.length > 0) ||
      (Array.isArray(c.files) && c.files.length > 0);

    if (!plain && !hasAnyAtt) continue;

    const sig = `${c.parentId || "ROOT"}__${c.authorId || ""}__${plain}`;
    const prev = bestBySig.get(sig);

    if (!prev) {
      bestBySig.set(sig, { ...c, text: plain });
      continue;
    }

    const prevHasAtt =
      (prev.attachments?.length || 0) + (prev.images?.length || 0) + (prev.files?.length || 0) > 0;
    const nextHasAtt = hasAnyAtt;

    const prevLen = (prev.html || "").length + (prev.text || "").length;
    const nextLen = (c.html || "").length + plain.length;

    const prevTs = prev.createdAt || 0;
    const nextTs = c.createdAt || 0;

    const nextIsBetter =
      (nextHasAtt && !prevHasAtt) ||
      (nextHasAtt === prevHasAtt && nextLen > prevLen) ||
      (nextHasAtt === prevHasAtt && nextLen === prevLen && nextTs > prevTs);

    if (nextIsBetter) bestBySig.set(sig, { ...c, text: plain });
  }

  return Array.from(bestBySig.values());
}

/* ============ UI bits ============ */
const Card = forwardRef(function Card(
  { className = "", children, square = false, ...rest },
  ref
) {
  return (
    <div
      ref={ref}
      className={`${
        square ? "rounded-none" : "rounded-none sm:rounded-lg"
      } border border-slate-200 bg-white ${square ? "shadow-[0_2px_8px_rgba(15,23,42,0.06)]" : "shadow-sm"} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
});
function HeaderBar({ title, square = false }) {
  return (
    <div
      className={`${
        square ? "rounded-none" : "rounded-t-2xl"
      } px-3 py-2 bg-[#dff4f1] border-b border-[#c2e6e0] text-[#174c58] text-[13px] leading-5 font-semibold tracking-[0.01em] text-center`}
    >
      {title}
    </div>
  );
}
function Avatar({ url, name, size = "md", online = false, formerMemberRecord }) {
  if (formerMemberRecord?.authorAnonymized === true) {
    return <FormerMemberAvatar record={formerMemberRecord} size={size} compact={true} />;
  }

  const sz =
    size === "lg" ? "h-12 w-12" : size === "sm" ? "h-7 w-7" : "h-9 w-9";
  const initials =
    (name || "User")
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "U";
  return (
    <div
      className={`relative ${sz} rounded-full bg-slate-300 overflow-hidden flex items-center justify-center shrink-0`}
    >
      {url ? (
        <img src={url} alt={name} className="h-full w-full object-cover" />
      ) : (
        <span className="text-white text-xs bg-gradient-to-tr from-blue-500 to-indigo-500 h-full w-full flex items-center justify-center">
          {initials}
        </span>
      )}
      <span
        className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ring-white ${
          online ? "bg-green-500" : "bg-slate-300"
        }`}
      />
    </div>
  );
}

function formatDisplayName(name, title) {
  const n = (name || "User").trim();
  const t = (title || "").trim();
  return t ? `${t} ${n}`.trim() : n;
}

function RolePill({ role, title }) {
  const normalized = normalizeRole(role, title);
  const isLect = normalized === "lecturer";
  const isStud = normalized === "student";
  //const label = isLect ? "Lecturer" : isStud ? "Student" : "User";
  const label = isLect ? "Lecturer" : "Student"; // treat unknown/"user" as Student

  return (
    <span
      className={`ml-1.5 inline-flex items-center rounded-full px-1.5 py-[1px] text-[10px] font-semibold border ${
        isLect
          ? "border-amber-300 bg-amber-50 text-amber-700"
          : isStud
          ? "border-violet-300 bg-violet-50 text-violet-700"
          : "border-slate-300 bg-slate-50 text-slate-700"
      }`}
    >
      {label}
    </span>
  );
}

/* ReadMore (works without line-clamp plugin) */
function HTMLReadMore({ html = "", lines = 3 }) {
  const [open, setOpen] = useState(false);
  const [needs, setNeeds] = useState(false);
  const shellRef = useRef(null);

  useEffect(() => {
    const el = shellRef.current;
    if (!el) return;
    el.style.maxHeight = "none";
    el.style.overflow = "visible";
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight || "20");
    const maxH = lineHeight * lines;
    el.style.maxHeight = `${maxH}px`;
    el.style.overflow = "hidden";
    requestAnimationFrame(() => {
      const over = el.scrollHeight > el.clientHeight + 1;
      setNeeds(over);
      if (open) {
        el.style.maxHeight = "none";
        el.style.overflow = "visible";
      }
    });
  }, [html, lines, open]);

  if (!html) return null;

  return (
    /*<div className="text-sm text-slate-800">*/
    <div className="text-sm text-slate-800 max-w-full overflow-hidden break-words">
      <div
        ref={shellRef}
        /*className="prose prose-sm max-w-none [&_*]:!my-0 [&_ul]:list-disc [&_ol]:list-decimal"*/
        /*className="prose prose-sm max-w-full overflow-hidden break-words [&_*]:!my-0 [&_ul]:list-disc [&_ol]:list-decimal [&_a]:break-all"*/
        className="prose prose-sm max-w-full overflow-hidden break-words [&_p]:my-3 [&_ul]:my-3 [&_ol]:my-3 [&_ul]:list-disc [&_ol]:list-decimal [&_a]:break-all"
        style={open ? { maxHeight: "none", overflow: "visible" } : undefined}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {needs && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="text-blue-600 text-xs mt-1 underline"
        >
          {open ? "Read less" : "Read more"}
        </button>
      )}
    </div>
  );
}

/* ============ Attachments ============ */
function readFiles(files) {
  const arr = Array.from(files || []);
  return Promise.all(
    arr.map(async (f) => {
      const dataUrl = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(r.result);
        r.onerror = rej;
        r.readAsDataURL(f);
      });
      return { id: uid(), name: f.name, type: f.type, size: f.size, dataUrl };
    })
  );
}

// ✅ ADD THESE HELPERS HERE (between readFiles and AttachmentStrip)
function isImageAtt(a) {
  const type = String(a?.type || a?.mime || "").toLowerCase();
  const name = String(a?.name || "").toLowerCase();
  const url = String(a?.dataUrl || a?.url || "").toLowerCase();

  if (type.startsWith("image/")) return true;
  if (url.startsWith("data:image/")) return true;
  return /\.(png|jpe?g|gif|webp|bmp|svg)$/.test(name);
}

function fmtBytes(n) {
  const v = Number(n || 0);
  if (!v) return "";
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${Math.round(v / 1024)} KB`;
  return `${(v / (1024 * 1024)).toFixed(1)} MB`;
}

function fileMeta(a) {
  const name = String(a?.name || "file");
  const lower = name.toLowerCase();
  const type = String(a?.type || a?.mime || "").toLowerCase();

  const ext =
    (lower.includes(".") ? lower.split(".").pop() : "") ||
    (type.includes("/") ? type.split("/").pop() : "");

  const kind =
    ext === "pdf" ? "PDF" :
    ["doc", "docx"].includes(ext) ? "WORD" :
    ["ppt", "pptx"].includes(ext) ? "PPT" :
    ["xls", "xlsx", "csv"].includes(ext) ? "XLS" :
    ["zip", "rar", "7z"].includes(ext) ? "ZIP" :
    ["mp4", "mov", "avi", "mkv"].includes(ext) ? "VIDEO" :
    ["mp3", "wav", "m4a"].includes(ext) ? "AUDIO" :
    ext ? ext.toUpperCase() : "FILE";

  const icon =
    kind === "PDF" ? "📕" :
    kind === "WORD" ? "📘" :
    kind === "PPT" ? "📙" :
    kind === "XLS" ? "📗" :
    kind === "ZIP" ? "🗜️" :
    kind === "VIDEO" ? "🎞️" :
    kind === "AUDIO" ? "🎵" :
    "📄";

  return { kind, icon };
}


function bytesFromDataUrl(dataUrl = "") {
  const s = String(dataUrl || "");
  const i = s.indexOf("base64,");
  if (i === -1) return 0;
  const b64 = s.slice(i + 7).trim();
  // base64 bytes ≈ 3/4 length minus padding
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

function attachmentSize(att) {
  const n = Number(att?.size);
  if (Number.isFinite(n) && n > 0) return n;
  return bytesFromDataUrl(att?.dataUrl);
}

function formatBytes(bytes = 0) {
  const b = Number(bytes || 0);
  if (b <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let n = b;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

// Small inline “like your screenshot” icons (no extra label text)
function fileIconDataUrl(filename = "") {
  const ext = String(filename).toLowerCase().split(".").pop();

  const svg = (bg, letter) => `
<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56" viewBox="0 0 56 56">
  <rect x="6" y="6" width="44" height="44" rx="8" fill="${bg}"/>
  <text x="28" y="36" text-anchor="middle" font-family="Arial, sans-serif" font-size="16" font-weight="800" fill="#fff">${letter}</text>
</svg>`.trim();

  let bg = "#64748b"; // slate default
  let letter = "F";

  if (ext === "pdf") { bg = "#dc2626"; letter = "PDF"; }
  else if (ext === "doc" || ext === "docx") { bg = "#2563eb"; letter = "W"; }
  else if (ext === "ppt" || ext === "pptx") { bg = "#ea580c"; letter = "P"; }
  else if (ext === "xls" || ext === "xlsx") { bg = "#16a34a"; letter = "X"; }
  else if (ext === "zip" || ext === "rar") { bg = "#0f172a"; letter = "ZIP"; }

  // Encode safely
  const encoded = encodeURIComponent(svg(bg, letter)).replace(/'/g, "%27").replace(/"/g, "%22");
  return `data:image/svg+xml;charset=utf-8,${encoded}`;
}


function dedupeAtts(list = []) {
  const seen = new Set();
  const out = [];
  for (const a of list) {
    if (!a) continue;
    // Prefer stable id; fallback to a composite key
    const key =
      a.id ||
      `${a.name || ""}__${a.size || ""}__${a.type || ""}__${a.dataUrl || a.url || ""}`;

    if (seen.has(key)) continue;
    seen.add(key);
    out.push(a);
  }
  return out;
}


function AttachmentStrip({ atts = [], onPreview }) {
  const uniqAtts = dedupeAtts(atts);
  if (!uniqAtts.length) return null;

  const images = uniqAtts.filter((a) => isImageAtt(a));
  const files  = uniqAtts.filter((a) => !isImageAtt(a));

  return (
    <div className="mt-2 space-y-2">
      {images.length > 0 && (
        /*<div className="grid grid-cols-2 sm:grid-cols-3 gap-2">*/
        /*<div className="grid grid-cols-1 sm:grid-cols-3 gap-0 sm:gap-2 w-full">*/
          <div
  className={
    images.length === 1
      ? "grid grid-cols-1 gap-0 w-full"
      : "grid grid-cols-1 sm:grid-cols-3 gap-0 sm:gap-2 w-full"
  }
>
          {images.map((img) => (
            <button
              key={img.id || `${img.name}-${img.dataUrl}`}   // ✅ fallback key
              type="button"
              onClick={() => onPreview && onPreview(img)}
              /*className="relative group"*/
              className="relative group w-full block"
              title="Click to enlarge"
            >
              <img
                src={img.dataUrl}
                alt={img.name}
                /*className="w-full h-40 object-cover rounded transition-transform group-active:scale-95"*/
                /*className="w-full max-w-none h-auto sm:h-40 object-cover sm:rounded transition-transform group-active:scale-95"*/
                /*className="block w-full min-w-full max-w-none h-auto sm:h-40 object-cover sm:rounded transition-transform group-active:scale-95"*/
                className={
  images.length === 1
    ? "block w-full max-w-none h-auto max-h-[75vh] object-contain sm:rounded transition-transform group-active:scale-95"
    : "block w-full min-w-full max-w-none h-auto sm:h-40 object-cover sm:rounded transition-transform group-active:scale-95"
}
              />
              <span className="absolute bottom-1 right-1 text-[10px] bg-black/50 text-white rounded px-1">
                Zoom
              </span>
            </button>
          ))}
        </div>
      )}
      {files.length > 0 && (
        <div className="space-y-2">
          {files.map((f) => (
            <div key={f.id || `${f.name}-${f.dataUrl}`} className="flex items-center gap-3">
              <img src={fileIconDataUrl(f.name)} alt="" className="h-15 w-6 shrink-0" />
              <div className="min-w-0 flex items-center gap-2">
                <a
                  href={f.dataUrl}
                  download={f.name}
                  className="text-sm text-blue-700 underline truncate max-w-[520px]"
                  title={f.name}
                >
                  {f.name}
                </a>
                <span className="text-xs text-slate-500 whitespace-nowrap">
                  ({formatBytes(attachmentSize(f))})
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}






















/*function AttachmentStripEditable({ atts = [], onRemove, onPreview }) {
  if (!atts.length) return null;
  const images = atts.filter((a) => (a.type || "").startsWith("image/"));
  const files = atts.filter((a) => !(a.type || "").startsWith("image/"));
  return (
    <div className="mt-2 space-y-2">
      {images.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {images.map((img) => (
            <div key={img.id} className="relative">
              <button
                type="button"
                onClick={() => onPreview && onPreview(img)}
                title="Click to enlarge"
                className="w-full"
              >
                <img src={img.dataUrl} alt={img.name} className="w-full h-40 object-cover rounded" />
              </button>
              <button
                type="button"
                onClick={() => onRemove(img.id)}
                className="absolute top-1 right-1 rounded-full bg-white/90 border border-slate-300 text-xs px-2 py-0.5 hover:bg-white"
                title="Remove image"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
      {files.length > 0 && (
        <ul className="text-sm pl-0">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-2 border border-slate-200 rounded px-2 py-1">
              <a href={f.dataUrl} download={f.name} className="text-blue-600 underline truncate">
                {f.name}
              </a>
              <span className="text-slate-400 text-xs">({Math.round((f.size || 0) / 1024)} KB)</span>
              <button
                type="button"
                onClick={() => onRemove(f.id)}
                className="ml-auto text-xs border border-slate-300 rounded px-2 py-0.5 hover:bg-slate-50"
                title="Remove file"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}*/

function AttachmentStripEditable({ atts = [], onRemove, onPreview }) {
  if (!atts.length) return null;

  const images = atts.filter((a) => isImageAtt(a));
  const files = atts.filter((a) => !isImageAtt(a));

  return (
    /*<div className="mt-2 space-y-2">*/
      <div className="mt-2 space-y-2 w-full">
      {images.length > 0 && (
        /*<div className="grid grid-cols-2 sm:grid-cols-3 gap-2">*/
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-0 sm:gap-2">
          {images.map((img) => (
            <div key={img.id} className="relative">
              <button
                type="button"
                onClick={() => onPreview && onPreview(img)}
                title="Click to enlarge"
                className="w-full"
              >
                {/*<img src={img.dataUrl} alt={img.name} className="w-full h-40 object-cover rounded" />*/}
                <img src={img.dataUrl} alt={img.name} className="w-[160px] sm:w-full max-w-[70vw] h-auto sm:h-40 object-cover rounded"/>
              </button>
              <button
                type="button"
                onClick={() => onRemove(img.id)}
                className="absolute top-1 right-1 rounded-full bg-white/90 border border-slate-300 text-xs px-2 py-0.5 hover:bg-white"
                title="Remove image"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

     {files.length > 0 && (
        <div className="mt-2 space-y-2">
          {files.map((f) => (
            <div key={f.id} className="flex items-center gap-3">
              <img
                src={fileIconDataUrl(f.name)}
                alt=""
                className="h-6 w-6 shrink-0"
              />

              <div className="min-w-0 flex items-center gap-2">
                <a
                  href={f.dataUrl}
                  download={f.name}
                  className="text-sm text-blue-700 underline truncate max-w-[520px]"
                  title={f.name}
                >
                  {/*{f.name}*/}
                  {f.name?.length > 45 ? `${f.name.slice(0, 45)}...` : f.name}
                </a>

                <span className="text-xs text-slate-500 whitespace-nowrap">
                  ({formatBytes(attachmentSize(f))})
                </span>
              </div>

              <button
                type="button"
                onClick={() => onRemove(f.id)}
                className="ml-auto text-xs border border-slate-300 rounded px-2 py-0.5 hover:bg-slate-50"
                title="Remove file"
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* Lightbox for image preview */
function Lightbox({ img, onClose }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (!img) return null;
  return (
    /*<div className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-4" onClick={onClose}>*/
      <div
  className="fixed left-0 right-0 bottom-0 top-[165px] z-[9999] bg-black/80 flex items-center justify-center p-4"
  onClick={onClose}
>
      {/*<img src={img.dataUrl} alt={img.name} className="max-h-full max-w-full rounded shadow-lg" />*/}
      <img
  src={img.dataUrl}
  alt={img.name}
  className="max-h-[calc(100vh-140px)] max-w-full rounded shadow-lg object-contain"
/>

    </div>
  );
}

/* ============ Categories & Topics ============ */
const TOPIC_MAP = {
   "Artificial Intelligence": [
  "AI Advantages and Disadvantages",
  "Artificial Intelligence Fundamentals",
  "Machine Learning",
  "Deep Learning",
  "Generative AI",
  "Large Language Models",
  "AI Governance, Policy & Regulation",
  "AI in Education",
  "AI and Labor Market",
  "AI and mental Health",
  "AI Dominance",
  "AI and Human Cognitive Abilities",
  "AI in Medicine and Healthcare",
  "AI in Finance & Economics",
  "AI in Business & Management",
  "AI in Agriculture",
  "AI in Engineering",
  "AI in Cybersecurity",
  "AI in Scientific Research",
  "AI in Social Sciences",
  "AI & Creativity",
  "AI in Warfare",
  "Artificial General Intelligence",
  "Emerging AI Research",
  "Natural Language Processing",
  "Computer Vision",
  "Speech Recognition & Processing",
  "Reinforcement Learning",
  "Neural Networks",
  "Robotics & Autonomous Systems",
  "Intelligent Agents & Multi-Agent Systems",
  "Knowledge Representation & Reasoning",
  "Expert Systems",
  "Search, Planning & Optimization",
  "Evolutionary Computation & Genetic Algorithms",
  "Fuzzy Logic & Fuzzy Systems",
  "Explainable AI",
  "Responsible AI & AI Ethics",
  "AI Safety & Alignment",
  "Human-AI Interaction",
  "AI Agents & Agentic AI",
  "Multimodal AI",
  "AI Engineering & MLOps",
  "Edge AI & TinyML",
  "AI Hardware & Accelerators",
  "AI Security & Adversarial Machine Learning",
  "Federated Learning",
  "Synthetic Data",
  "AI Evaluation & Benchmarking",
 
],
  Law: [
    "Admiralty (Maritime) Law",
    "Administrative Law",
    "Antitrust and Competition Law",
    "Banking Law",
    "Bankruptcy and Insolvency Law",
    "Business Law",
    "Child Protection Law",
    "Civil Law",
    "Civil Procedure",
    "Commercial Law",
    "Constitutional Law",
    "Construction Law",
    "Consumer Protection Law",
    "Contract Law",
    "Corporate Law",
    "Criminal Law",
    "Criminal Procedure",
    "Cybersecurity Law",
    "Data Protection and Privacy Law",
    "Education Law",
    "Employment Law",
    "Energy Law",
    "Environmental Law",
    "Family Law",
    "Financial Law",
    "Health Law",
    "Human Rights Law",
    "Immigration Law",
    "Insurance Law",
    "Intellectual Property Law",
    "International Criminal Law",
    "International Economic Law",
    "International Humanitarian Law",
    "International Law",
    "International Trade Law",
    "Internet and Technology Law",
    "Labor Law",
    "Land Law",
    "Law and Economics",
    "Marriage Law",
    "Media and Communications Law",
    "Medical Law",
    "Military Law",
    "Natural Resources Law",
    "Property Law",
    "Public International Law",
    "Real Estate Law",
    "Securities Law",
    "Sports Law",
    "Tax Law",
    "Tort Law",
    "Transportation Law",
    "Trusts and Estates Law",
    "Wills and Succession Law"
  ],
  Engineering: [
    "Aeronautical Engineering",
    "Agricultural Engineering",
    "Architectural Engineering",
    "Architecture",
    "Aviation Engineering",
    "Biomedical Engineering",
    "Chemical Engineering",
    "Civil Engineering",
    "Computer and IT Engineering",
    "Electrical Engineering",
    "Electronic Engineering",
    "Environmental Engineering",
    "General Engineering",
    "Geological Engineering",
    "Industrial Engineering",
    "Manufacturing Engineering",
    "Marine Engineering",
    "Mechanical Engineering",
    "Metallurgical Engineering",
    "Mining Engineering",
    "Textiles Engineering",
  ],

  Research_Topics: [
    "To add contents"
  ],

  "Natural sciences": ["Biochemistry", "Biology", "Chemistry", "Mathematics / Statistics", "Microbiology", "Physics", "Botany", "Zoology"],
  Sports: [
    "Physical Education",
    "Sport Science",
    "English Premier League",
    "Spanish La Liga",
    "German Bundesliga",
    "Italian Serie A",
    "French Ligue 1",
    "Cricket",
    "Field hockey",
    "Tennis",
    "Volleyball",
    "Table tennis",
    "Baseball",
    "Golf",
    "Basketball",
    "American football",
    "Athletics sports",
    "NBA",
  ],
  "Business Studies": [
    "Accounting",
    "Finance",
    "Marketing",
    "Management",
    "Human Resources",
    "Business Analytics",
    "Entrepreneurship",
    "Supply Chain Management",
    "Information Systems",
    "Project Management",
    "Tourism / Hospitality",
    "Crypto Currency",
    "Banking",
    "Insurance",
    "Mortgages",
    "Credit Cards",
    "Tax Studies",
    "Personal loans",
    "Autoloans",
  ],
   "Political Science":[
    "Political Theory", "Comparative Politics", "International Relations", "Public Policy", "Political Economy", "Political Sociology", "Public Administration", "Political Behavior", "Political Institutions", "Constitutional Studies", "Governance", "Elections and Voting Behavior", "Political Communication", "Geopolitics", "Security Studies", "Human Rights", "Political Philosophy", "Legislative Studies", "Judicial Politics", "Political Parties", "American Politics", "Development Politics", "Governance and Corruption", "International Political Economy", "Immigration and Citizenship", "Environmental Politics", "Foreign Policy", "Diplomacy", "International Organizations", "Conflict and Peace Studies", "Democratization", "Authoritarianism", "Federalism", "Civil Society", "Nationalism", "Political Ideologies", "Race and Politics", "Gender and Politics", "Religion and Politics", "Urban Politics", "Local Government", "Globalization", "Comparative Public Policy", "Political Development", "Public Opinion", "Interest Groups and Lobbying", "Civil-Military Relations", "Peace and Conflict Studies", "International Law and Politics", "Political Methodology", "Political Psychology",],
    "Anthropology":[
    "Cultural Anthropology", "Biological Anthropology", "Archaeology", "Linguistic Anthropology", "Social Anthropology", "Medical Anthropology", "Environmental Anthropology", "Forensic Anthropology", "Economic Anthropology", "Political Anthropology", "Anthropology of Religion", "Anthropology of Development", "Anthropology of Gender", "Urban Anthropology",],
    "Archaeology":[
    "Prehistoric Archaeology", "Classical Archaeology", "Historical Archaeology", "Biblical Archaeology", "Environmental Archaeology", "Zooarchaeology", "Archaeobotany", "Geoarchaeology", "Underwater Archaeology", "Experimental Archaeology", "Ethnoarchaeology", "Forensic Archaeology","Bioarchaeology & Zooarchaeology", "Landscape Archaeology", "Material Culture Studies", "Archaeological Theory", "Archaeological Methodology", "Cultural Resource Management (CRM)",],
  "Philosophy":[ "Metaphysics", "Epistemology", "Ethics", "Logic", "Aesthetics", "Political Philosophy", "Philosophy of Mind", "Philosophy of Language", "Philosophy of Science", "Philosophy of Religion", "Phenomenology", "Existentialism", "Analytic Philosophy", "Continental Philosophy", "Philosophy of Law", "Philosophy of History", "Environmental Philosophy", "Feminist Philosophy", "Social Philosophy", "Moral Philosophy", "Applied Ethics", "Bioethics", "Philosophy of Education", "Philosophy of Technology", "Philosophy of Mathematics", "Philosophy of Biology", "Philosophy of Physics", "Philosophy of Economics", "Philosophy of Social Science", "Philosophy of Art", "Philosophy of Culture", "Philosophy of Action", "Philosophy of Perception", "Philosophy of Emotion", "Philosophy of AI", "Philosophy of Information", "Philosophy of Medicine", "Philosophy of Psychology", "Philosophy of Race", "Philosophy of Gender", "Philosophy of Disability", "Philosophy of War and Peace", "Philosophy of Human Rights", "Philosophy of Nature", "Philosophy of Time", "Philosophy of Space", "Philosophy of Mathematics", "Philosophical Anthropology", "Philosophical Methodology", "Ancient Philosophy", "Medieval Philosophy", "Modern Philosophy", "Contemporary Philosophy", "Eastern Philosophy", "African Philosophy", "Chinese Philosophy", "Indian Philosophy", "Islamic Philosophy", "Pragmatism", "Stoicism", "Rationalism", "Empiricism", "Idealism", "Materialism", "Utilitarianism", "Deontology", "Virtue Ethics", "Critical Theory", "Hermeneutics", "Post-Structuralism", "Postmodern Philosophy",],
  "Social Sciences": [
    "Anthropology",
    "Archaeology",
    "Criminology",
    "Geography",
    "History",
    "International relations",
    "Political Science",
    "Psychology",
    "Public Administration",
    "Social Policy",
    "Social work",
    "Sociology",
  ],
  Agriculture: [
    "Agribusiness and Agricultural Economics",
    "Agricultural engineering",
    "Agriculture",
    "Agronomy",
    "Animal Science",
    "Aquaculture Science",
    "Crop Science",
    "Environmental Sciences and Management",
    "Food science & Technology",
    "Forestry",
    "Horticulture",
    "Human Nutrition",
    "Irrigation and Water Resources Engineering",
    "Marine Science",
    "Natural resource management.",
    "Textiles and Fibre Science",
    "Veterinary Science & Medicine",
  ],
  Economics: [
    "Behavioral Economics",
    "Crypto Currency",
    "Development Economics",
    "Economic Sanctions",
    "Financial Economics",
    "Health Economics",
    "International Trade Agreement",
    "International Economics",
    "Labor Economics",
    "Macroeconomics",
    "National Income Accounting", "Economic Growth", "Business Cycles", 
    "Unemployment", "Inflation", "Aggregate Demand and Aggregate Supply", 
    "Fiscal Policy", "Monetary Policy", "Central Banking", "Interest Rates", 
    "Money and Banking", "Exchange Rates", "Balance of Payments", "International Trade", 
    "Macroeconomic Stabilization Policies", "Public Debt and Deficits", "Productivity and Investment", 
    "Macroeconomic Models (Keynesian, Classical, etc.)",
    "Microeconomics",
    "Supply and Demand",
"Consumer Behavior",
"Production and Costs",
"Market Structures",
"Elasticity",
"Game Theory",
"Labor Markets",
"Market Failures",
"Welfare Economics",
"Pricing Strategies",
"Risk and Uncertainty",
"Behavioral Economics",
    "Public Economics",
    "Real Estate",
    "Stock Markets",
    "Treasure Bonds",
    "Digital Economy",
    "Inequality and Poverty",
  ],
  "Arts & Humanities": ["Applied Arts", "Classics", "Design", "Education", "Fine Arts", "History", "Literature", "Museum Studies", "Performing Arts", "Philosophy", "Religion and Theology", "Visual Arts"],
  "Current & Trending Topics": [
    "Artificial Intelligence (AI)",
    "Climate Change",
    "Divorce",
    "Economic Inequality:",
    "Gender Equality",
    "Girl-Boy friends Relationship",
    "Healthcare Access",
    "Marriage Relationship",
    "Mental Health",
    "Pre-Marital Sexual relationship",
    "Privacy",
    "Racial and Ethnic Inequality",
    "Social Media Fatigue",
    "Trending fashions & Styles",
    "University Life",
    "University Students Relationship",
  ],
  "Medicine & Health": [
    "Anaesthesia",
    "Anatomy",
    "Biomedical Science",
    "Dentistry",
    "Dermatology",
    "Medicine / Surgery",
    "Natural / Alternative Medicine",
    "Nursing",
    "Obstetrics / Gynaecology",
    "Optometry / Ophthalmology",
    "Orthopaedics",
    "Otorhinolaryngology",
    "Pathology",
    "Pediatrics",
    "Podiatry",
    "Psychiatry",
    "Radiography",
    "Speech / Rehabilitation / Physio",
  ],
};
/* ✅ PASTE THIS WHOLE BLOCK RIGHT HERE (between TOPIC_MAP and CATEGORIES) */
const TOPIC_ICON_MAP = {
  Law: "⚖️",
  Engineering: "🛠️",
  Research_Topics: "🔬",
  "Natural sciences": "🧪",
  Sports: "🏅",
  "Business Studies": "💼 ",
  "Social Sciences": "🌍",
  Agriculture: "🌾",
  Economics: "📈",
  "Arts & Humanities": "🎭",
  "Current & Trending Topics": "🔥",
  "Medicine & Health": "🩺",
   "Political Science": "🏛️",
  Psychology: "🧠",
  Anthropology: "🗿",
  Archaeology: "🏺",
  Philosophy: "💭",
  "Artificial Intelligence": "🤖",
};
const TOPIC_IMAGE_MAP = {
   "Artificial Intelligence":"/images/topics/AI.webp",
    Philosophy: "/images/topics/Philosophy.webp",
   Archaeology: "/images/topics/Archeology.webp",
   "Political Science":"/images/topics/Political Science.webp",
  Economics: "/images/topics/economics.png",
  Law: "/images/topics/law.png",
  Engineering: "/images/topics/engineering.png",
  "Natural sciences": "/images/topics/natural-sciences.png",
  Sports: "/images/topics/sports.png",
  "Business Studies": "/images/topics/business.png",
  "Social Sciences": "/images/topics/social-sciences.png",
  Agriculture: "/images/topics/agriculture.png",
  "Arts & Humanities": "/images/topics/arts-humanities.png",
  "Current & Trending Topics": "/images/topics/trending.png",
  "Medicine & Health": "/images/topics/medicine-health.png",
};

function getTopicIcon(category) {
  return TOPIC_ICON_MAP[String(category || "").trim()] || "📚";
}
/* ✅ END PASTE BLOCK */

/* ✅ ADD TopicChip RIGHT HERE (directly under getTopicIcon) */
function TopicChip({ category, onClick }) {
  if (!category) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 text-xs text-blue-700 hover:underline"
      title={`Filter by ${category}`}
    >
      <span aria-hidden="true">{getTopicIcon(category)}</span>
      <span>{category}</span>
    </button>
  );
}
/* ✅ END TopicChip */

const CATEGORIES = ["All", ...Object.keys(TOPIC_MAP)];








/* ============ Simple textarea-based HTML editor ============ */
function ToolbarButton({ onAction, children, title }) {
  return (
    <button
      type="button"
      title={title}
      onMouseDown={(e) => {
        e.preventDefault();
        onAction && onAction();
      }}
      onClick={(e) => e.preventDefault()}
      className="border border-slate-200 rounded px-2 py-1 text-xs hover:bg-slate-50"
    >
      {children}
    </button>
  );
}



const SimpleHTMLEditor = memo(
  function SimpleHTMLEditor({ html, onChange, placeholder = "Write here…" }) {
    const ref = useRef(null);

    useEffect(() => {
      if (ref.current && !ref.current.innerHTML && html) {
        ref.current.innerHTML = html;
      }
    }, []);

    const runCommand = (command, value = null) => {
      ref.current?.focus();
      document.execCommand(command, false, value);
      onChange(ref.current?.innerHTML || "");
    };

    const createLink = () => {
      const url = prompt("Enter URL:");
      if (!url) return;
      runCommand("createLink", url);
    };

    const clearFormatting = () => {
      if (!ref.current) return;
      ref.current.innerHTML = ref.current.innerText || "";
      onChange(ref.current.innerHTML);
      ref.current.focus();
    };

    return (
      <div className="w-[calc(100%+6px)] sm:w-full max-w-none overflow-x-hidden border border-slate-200 rounded-xl">
        <div className="flex flex-wrap gap-1 p-1 border-b border-slate-200 bg-slate-50">
          <ToolbarButton onAction={() => runCommand("bold")} title="Bold">
            B
          </ToolbarButton>

          <ToolbarButton onAction={() => runCommand("italic")} title="Italic">
            <span className="italic">I</span>
          </ToolbarButton>

          <ToolbarButton onAction={() => runCommand("underline")} title="Underline">
            <span className="underline">U</span>
          </ToolbarButton>

          <ToolbarButton onAction={() => runCommand("insertUnorderedList")} title="Bulleted list">
            • List
          </ToolbarButton>

          <ToolbarButton onAction={() => runCommand("insertOrderedList")} title="Numbered list">
            1. List
          </ToolbarButton>

          <ToolbarButton onAction={createLink} title="Insert link">
            Link
          </ToolbarButton>

          <select
  onChange={(e) => {
    if (e.target.value) {
      runCommand("foreColor", e.target.value);
      e.target.selectedIndex = 0;
    }
  }}
  className="border border-slate-200 rounded px-2 py-1 text-xs bg-white"
  title="Text Color"
>
  <option value="">Color</option>
  <option value="black">Black</option>
  <option value="blue">Blue</option>
  <option value="red">Red</option>
  <option value="green">Green</option>
  <option value="orange">Orange</option>
  <option value="purple">Purple</option>
</select>

<select
  onChange={(e) => {
    if (e.target.value) {
      runCommand("fontSize", e.target.value);
      e.target.selectedIndex = 0;
    }
  }}
  className="border border-slate-200 rounded px-2 py-1 text-xs bg-white"
  title="Font Size"
>
  <option value="">Size</option>
  <option value="2">12px</option>
  <option value="3">14px</option>
  <option value="4">16px</option>
  <option value="5">18px</option>
  <option value="6">24px</option>
  <option value="7">32px</option>
</select>

          <ToolbarButton onAction={clearFormatting} title="Clear formatting">
            Clear
          </ToolbarButton>
        </div>

        <div
          ref={ref}
          contentEditable
          suppressContentEditableWarning
          className="min-h-[190px] sm:min-h-[96px] max-h-[45vh] w-full max-w-full overflow-x-hidden overflow-y-auto px-3 py-3 text-sm outline-none break-words [&_a]:break-all [&_a]:max-w-full"
          dir="ltr"
          spellCheck
          onPaste={(e) => {
            const items = Array.from(e.clipboardData?.items || []);
            const hasImage = items.some((item) => item.type?.startsWith("image/"));
            if (hasImage) e.preventDefault();
          }}
          onInput={(e) => onChange(e.currentTarget.innerHTML)}
          style={{
            direction: "ltr",
            unicodeBidi: "plaintext",
            textAlign: "left",
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
            wordBreak: "break-word",
            writingMode: "horizontal-tb",
          }}
        />
      </div>
    );
  },
  (p, n) => p.html === n.html && p.onChange === n.onChange
);


/* Notifications tray (isolated so it doesn't re-render the whole page) */
function NotificationTray({ userId, onOpenPost }) {
  const [notifs, setNotifs] = useState(() => safeParse(localStorage.getItem(NOTIF_KEY(userId))) || []);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const key = NOTIF_KEY(userId);
    const sync = () => setNotifs(safeParse(localStorage.getItem(key)) || []);
    const i = setInterval(sync, 1500);
    return () => clearInterval(i);
  }, [userId]);

  return (
    <div className="fixed bottom-4 right-4 z-40">
      <div className="relative">
        <button
          onClick={() => setOpen((o) => !o)}
          className="rounded-full shadow border border-slate-200 bg-white px-4 py-2 text-sm hover:bg-slate-50 flex items-center gap-2"
          title="Notifications"
        >
          🔔
          {notifs.filter((n) => !n.read).length > 0 && (
            <span className="inline-flex items-center justify-center min-w-5 h-5 text-xs rounded-full bg-red-500 text-white px-1">
              {notifs.filter((n) => !n.read).length}
            </span>
          )}
        </button>

        {open && (
          <div className="absolute right-0 bottom-10 w-[320px] max-h-[50vh] overflow-auto bg-white border border-slate-200 rounded-xl shadow">
            <div className="px-3 py-2 border-b border-slate-200 flex items-center">
              <div className="font-semibold text-sm">Notifications</div>
              <button
                onClick={() => {
                  setNotifs(clearNotifs(userId));
                }}
                className="ml-auto text-xs border border-slate-200 rounded px-2 py-0.5 hover:bg-slate-50"
              >
                Clear all
              </button>
            </div>
            <div className="p-2 space-y-2">
              {notifs.length === 0 && <div className="text-sm text-slate-500 px-2 py-3">No notifications yet.</div>}
              {notifs.map((n) => (
                <div
                  key={n._id}
                  className={`p-2 rounded border ${
                    n.read ? "border-slate-100 bg-slate-50" : "border-blue-200 bg-blue-50"
                  }`}
                >
                  <div className="text-sm font-medium">{n.title}</div>
                  <div className="text-xs text-slate-600">
                    by {n.by} • {timeAgo(n.createdAt)} ago
                  </div>
                  <div className="mt-2 flex flex-col sm:flex-row sm:items-center gap-2">
                    <button
                      className="text-xs border border-slate-200 rounded px-2 py-0.5 hover:bg-slate-100"
                      onClick={() => {
                        setNotifs(markNotifRead(userId, n._id));
                        onOpenPost?.(n.postId);
                      }}
                    >
                      Open
                    </button>
                    {!n.read && (
                      <button
                        className="text-xs border border-slate-200 rounded px-2 py-0.5 hover:bg-slate-100"
                        onClick={() => {
                          setNotifs(markNotifRead(userId, n._id));
                        }}
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ============ Page ============ */
export default function UniversityAcademicPlatform() {
  const [archiveOpen, setArchiveOpen] = useState(false);
  const navigate = useNavigate();
  const [user] = useState(() => loadActiveUser());
  // Resolve the authenticated account for ownership and Saved Posts only.
  const [authenticatedUserId, setAuthenticatedUserId] = useState("");
  useEffect(() => {
    let active = true;
    const resolveAuthenticatedUser = async () => {
      try {
        const exists = await ScholarsAuthSession.doesSessionExist();
        const id = exists ? await ScholarsAuthSession.getUserId() : "";
        if (active) setAuthenticatedUserId(String(id || "").trim());
      } catch {
        if (active) setAuthenticatedUserId("");
      }
    };
    resolveAuthenticatedUser();
    return () => { active = false; };
  }, []);
  const uni = user?.university || "";
  const STORE_KEY = `quora_uni_posts__${uni}`;
  const FOL_KEY = `quora_uni_follows__${user?.id || "anon"}__${uni}`;
  const isLecturer = typeof user?.role === "string" && /lecturer/i.test(user.role || "");
  const PLATFORM_SCOPE = "uni-academic-platform";

  useEffect(() => {
    if (!user) navigate("/login?role=student", { replace: true });
    touchPresence(user?.id);
    const interval = setInterval(() => touchPresence(user?.id), 60_000);
    return () => clearInterval(interval);
  }, [user, navigate]);

  useEffect(() => {
  let alive = true;

  async function loadSavedPosts() {
    if (!authenticatedUserId) return;

    try {
      const res = await fetchSavedPosts({
        userId: authenticatedUserId,
        scope: PLATFORM_SCOPE,
      });

      const ids = new Set(
        [
          ...(Array.isArray(res?.savedPostIds) ? res.savedPostIds : []),
          ...(Array.isArray(res?.saved) ? res.saved.map((x) => x?.postId || x?.id) : []),
          ...(Array.isArray(res?.posts) ? res.posts.map((x) => x?.postId || x?.id || x?.post?.id) : []),
          ...(Array.isArray(res?.savedPosts) ? res.savedPosts.map((x) => x?.postId || x?.id || x?.post?.id) : []),
          ...(Array.isArray(res?.items) ? res.items.map((x) => x?.postId || x?.id || x?.post?.id) : []),
        ]
          .filter(Boolean)
          .map(String)
      );

      if (!alive) return;

      setSavedPostIds(ids);

      setPosts((prev) =>
        prev.map((p) => ({
          ...p,
          saved: ids.has(String(p.id)),
        }))
      );
    } catch (err) {
      console.error("Failed to load saved posts", err);
    }
  }

  loadSavedPosts();

  return () => {
    alive = false;
  };
}, [authenticatedUserId, PLATFORM_SCOPE]);

  /*const seeded = useMemo(() => {
    const now = Date.now();
    return [
      {
        id: uid(),
        title: "Welcome! Ask or share thoughts about your courses here.",
        bodyHtml:
          "Click the prompt above to open the editor. Attach images/files when helpful. Be respectful and cite sources.",
        category: "Arts & Humanities",
        topic: "Education",
        views: 12,
        likes: 2,
        saved: false,
        author: {
          id: user?.id,
          name: user?.name || "Student",
          program: user?.program || "Program",
          title: user?.title || "",
          photoUrl: user?.photoUrl || "",
        },
        university: uni,
        createdAt: now - 3600_000,
        attachments: [],
        comments: [],
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uni]);

  const [posts, setPosts] = useState(() => seeded);*/
  
  // ✅ Seeded posts DISABLED for UniversityAcademicPlatform
const seeded = useMemo(() => [], [uni]);

// ✅ Start empty (not seeded)
const [posts, setPosts] = useState(() => []);
const [nextCursor, setNextCursor] = useState(null);
const [loadingMore, setLoadingMore] = useState(false);
const loadMoreSentinelRef = useRef(null);

  const postsRef = useRef([]);
  useEffect(() => {
    postsRef.current = posts;
  }, [posts]);

  const [follows, setFollows] = useState(() => safeParse(localStorage.getItem(FOL_KEY)) || {});
  const [toast, setToast] = useState("");

  /*const PLATFORM_SCOPE = "uni-academic-platform";*/

  function uploaderAttToUiAtt(a) {
  if (!a) return null;
  const url = String(a.url || "").trim();
  if (!url) return null;

  return {
    id: String(a.key || uid()),
    key: a.key,
    name: a.fileName || "file",
    type: a.mime || "application/octet-stream",
    mime: a.mime || "application/octet-stream",
    size: Number(a.size || 0),
    dataUrl: url,  // ✅ keep your UI compatible (it uses dataUrl)
    url,           // ✅ also keep url for dedupeAttachments()
  };
}









  function mergePostsKeepThreads(localList, remoteList) {
    const local = Array.isArray(localList) ? localList : [];
    const remote = Array.isArray(remoteList) ? remoteList : [];

    const byId = new Map();

    const asId = (v) => (v == null ? "" : String(v));
    const ts = (p) => Number(p?.updatedAt || p?.createdAt || 0);

    // 1) Start with remote (server truth)
    for (const rp of remote) {
      if (!rp?.id) continue;
      byId.set(asId(rp.id), rp);
    }

    // 2) Merge/choose local when it has richer thread or is newer
    for (const lp of local) {
      if (!lp?.id) continue;

      const id = asId(lp.id);
      const rp = byId.get(id);

      if (!rp) {
        byId.set(id, lp);
        continue;
      }

      const rpTs = ts(rp);
      const lpTs = ts(lp);

      const rpComments = Array.isArray(rp.comments) ? rp.comments : [];
      const lpComments = Array.isArray(lp.comments) ? lp.comments : [];

      const rpReplies = rpComments.filter((c) => c && c.parentId != null).length;
      const lpReplies = lpComments.filter((c) => c && c.parentId != null).length;

      const localHasMoreThread = lpReplies > rpReplies;

      // Merge comments by id, preserving parentId if either side has it
      const cMap = new Map();
      for (const c of rpComments) {
        const cid = asId(c?.id);
        if (cid) cMap.set(cid, c);
      }
      for (const c of lpComments) {
        const cid = asId(c?.id);
        if (!cid) continue;
        const existing = cMap.get(cid);
        if (!existing) {
          cMap.set(cid, c);
        } else {
          cMap.set(cid, {
            ...existing,
            ...c,
            parentId: (c.parentId ?? existing.parentId) ?? null,
          });
        }
      }

      /*const mergedComments = Array.from(cMap.values());
      const preferLocal = localHasMoreThread || mergedComments.length > rpComments.length || lpTs > rpTs;

      byId.set(id, preferLocal ? { ...lp, comments: mergedComments } : { ...rp, comments: mergedComments });*/

      const mergedCommentsRaw = Array.from(cMap.values());

// ✅ IMPORTANT: re-normalize merged comments to collapse optimistic + server duplicates
const mergedComments = normalizeThreadComments(mergedCommentsRaw);

const preferLocal =
  localHasMoreThread ||
  mergedComments.length > rpComments.length ||
  lpTs > rpTs;

byId.set(
  id,
  preferLocal
    ? { ...lp, comments: mergedComments }
    : { ...rp, comments: mergedComments }
);
    }

    /*return Array.from(byId.values());*/

    const out = Array.from(byId.values());

// ✅ stable ordering prevents UI jumps
out.sort((a, b) => Number(b?.createdAt || 0) - Number(a?.createdAt || 0));

return out;





  }

  /* ✅ ADD THIS RIGHT HERE (inside UniversityAcademicPlatform) */
function postsSig(arr) {
  return (arr || [])
    .map((p) => {
      const pid = String(p?.id || "");
      const pTs = Number(p?.updatedAt || p?.createdAt || 0);

      const cs = Array.isArray(p?.comments) ? p.comments : [];
      const cSig = cs
        .map((c) => {
          const cid = String(c?.id || "");
          const cTs = Number(c?.createdAt || 0);
          const parent = c?.parentId == null ? "ROOT" : String(c.parentId);
          return `${cid}:${parent}:${cTs}`;
        })
        .join(",");

      return `${pid}:${pTs}:${cs.length}:${cSig}`;
    })
    .join("|");
}

function setPostsIfChanged(makeNext) {
  setPosts((prev) => {
    const next = makeNext(prev);
    return postsSig(next) === postsSig(prev) ? prev : next;
  });
}
/* ✅ END ADD */





  /* ================= NORMALIZER ================= */
  function normalizeServerPost(p) {
    if (!p) return null;

    const bodyHtml = p.bodyHtml ?? p.html ?? p.text ?? "";

    const authorObj = p.author && typeof p.author === "object" ? p.author : null;

    const author = {
      id: authorObj?.id ?? p.authorId ?? "",
      name: authorObj?.name ?? p.authorName ?? p.author ?? "User",
      program: authorObj?.program ?? p.authorProgram ?? p.program ?? "Program",
      title: authorObj?.title ?? p.authorTitle ?? "",
      photoUrl: authorObj?.photoUrl ?? p.authorAvatarUrl ?? p.authorPhoto ?? "",
      ...formerMemberAuthorFields(p),
      country: authorObj?.country ?? p.authorCountry ?? "",
      countryFlag: authorObj?.countryFlag ?? p.authorCountryFlag ?? "",
    };

    const postRole = normalizeRole(p.role ?? p.authorRole ?? authorObj?.role ?? "", author.title);

    const normalizedComments = normalizeThreadComments(p.comments);

    return {
      ...p,
      id: String(p.id),
      scope: p.scope || PLATFORM_SCOPE,
      university: p.university || "",
      role: postRole || String(p.role ?? p.authorRole ?? authorObj?.role ?? "").trim() || "",
      title: p.title ?? "(No title)",
      bodyHtml,
      author,
      createdAt: Number(p.createdAt || Date.now()),
      updatedAt: Number(p.updatedAt || p.createdAt || Date.now()),
      //attachments: Array.isArray(p.attachments) ? p.attachments : [],
    /*attachments: normalizeThreadComments([
     {
    id: "tmp",
    html: "",
    text: "",
    createdAt: Date.now(),
    attachments: Array.isArray(p.attachments) ? p.attachments : [],
    images: Array.isArray(p.images) ? p.images : [],
    files: Array.isArray(p.files) ? p.files : [],
  },
])[0]?.attachments || [],*/

attachments: dedupeAttachments([
  ...(Array.isArray(p.attachments) ? p.attachments : []),
  ...(Array.isArray(p.images) ? p.images : []),
  ...(Array.isArray(p.files) ? p.files : []),
].map((x) => ({
  id: String(x?.id || uid()),
  name: x?.name || "file",
  type: x?.mime || x?.type || "application/octet-stream",
  dataUrl: x?.dataUrl || x?.url || "",
  size: x?.size,
}))).filter((a) => a && a.dataUrl),


      
      comments: normalizedComments,

commentCount: Number(
  p?.commentCount ??
  p?.commentsCount ??
  normalizedComments.filter((c) => c.parentId == null).length ??
  0
),

replyCount: Number(p?.replyCount ?? 0),

threadItemCount: Number(
  p?.threadItemCount ??
  normalizedComments.length ??
  0
),
    };
  }
  /* ========================================================= */

/* ==================REMOVING DUPLICATE COMMENT OR REPLY HELHER======================================= */
  function applyServerTruth(prevPosts, normalizedRemotePosts) {
  const prev = Array.isArray(prevPosts) ? prevPosts : [];
  const remote = Array.isArray(normalizedRemotePosts) ? normalizedRemotePosts : [];

  const byId = new Map(remote.map((p) => [String(p.id || ""), p]));

  return prev.map((lp) => {
    const rp = byId.get(String(lp?.id || ""));
    if (!rp) return lp;

    // ✅ server wins for thread/comments (prevents optimistic + server duplicates)
    // keep a couple of UI-only local flags if you want
    return {
      ...rp,
      _liked: lp?._liked ?? rp?._liked,
      saved: lp?.saved ?? rp?.saved,
    };
  });
}





  /*useEffect(() => {
    let cancelled = false;

    async function loadFromServer() {
      try {
        const remote = await fetchPosts({ scope: PLATFORM_SCOPE });

        const remoteUni = Array.isArray(remote)
          ? remote.filter((p) => (p?.university || "") === uni)
          : [];

        if (cancelled) return;

        const normalized = remoteUni.map(normalizeServerPost).filter(Boolean);

        setPostsIfChanged((prev) => {
  const base = prev?.length ? prev : seeded;
  return mergePostsKeepThreads(base, normalized);
});


      } catch (e) {
        console.warn("[UniversityAcademicPlatform] fetchPosts failed:", e);
      }
    }

    loadFromServer();
    const id = setInterval(loadFromServer, 30000);

    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [uni, seeded]);*/
  useEffect(() => {
  let cancelled = false;

  async function loadFromServer() {
    try {
      const { posts: remote, cursor } = await fetchPostsPage({
        scope: PLATFORM_SCOPE,
        limit: 20,
        withThread: false,
      });

      const remoteUni = Array.isArray(remote)
        ? remote.filter((p) => (p?.university || "") === uni)
        : [];

      if (cancelled) return;

      setNextCursor(cursor || null);

      const normalized = remoteUni.map(normalizeServerPost).filter(Boolean);

      setPostsIfChanged((prev) => {
        const base = prev?.length ? prev : seeded;
        return mergePostsKeepThreads(base, normalized);
      });
    } catch (e) {
      console.warn("[UniversityAcademicPlatform] fetchPostsPage failed:", e);
    }
  }

  loadFromServer();

  return () => {
    cancelled = true;
  };
}, [PLATFORM_SCOPE, uni, seeded]);

async function loadMorePosts() {
  if (!nextCursor || loadingMore) return;

  setLoadingMore(true);

  try {
    const { posts: morePosts, cursor } = await fetchPostsPage({
      scope: PLATFORM_SCOPE,
      limit: 10,
      cursor: nextCursor,
      withThread: false,
    });

    const remoteUni = Array.isArray(morePosts)
      ? morePosts.filter((p) => (p?.university || "") === uni)
      : [];

    const normalized = remoteUni.map(normalizeServerPost).filter(Boolean);

    setPostsIfChanged((prev) => {
      return mergePostsKeepThreads(prev, normalized);
    });

    setNextCursor(cursor || null);
  } catch (err) {
    console.error("[UniversityAcademicPlatform] loadMorePosts failed:", err);
    setToast("Failed to load more posts. Please try again.");
    setTimeout(() => setToast(""), 4000);
  } finally {
    setLoadingMore(false);
  }
}

useEffect(() => {
  const sentinel = loadMoreSentinelRef.current;

  if (archiveOpen || !sentinel || !nextCursor) return;

  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries[0];

      if (entry?.isIntersecting && nextCursor && !loadingMore) {
        loadMorePosts();
      }
    },
    {
      root: null,
      rootMargin: "300px 0px",
      threshold: 0,
    }
  );

  observer.observe(sentinel);

  return () => observer.disconnect();
}, [nextCursor, loadingMore, archiveOpen]);



  useEffect(() => {
    localStorage.setItem(FOL_KEY, JSON.stringify(follows));
  }, [follows, FOL_KEY]);

  const postRefs = useRef({});

  /* Filters & UI state */
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [selectedTopic, setSelectedTopic] = useState("All");
  const [activeTrendingTopic, setActiveTrendingTopic] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("Top");
  const [myOnly, setMyOnly] = useState(false);

  useEffect(() => {
    if (!myOnly) return;
    const mine = posts.filter((p) => p.university === uni && Boolean(authenticatedUserId) && String(p.authorId || "").trim() === authenticatedUserId);
    if (mine.length) {
      const latest = mine.reduce((a, b) => ((a.createdAt || 0) > (b.createdAt || 0) ? a : b));
      setTimeout(() => scrollToPost(latest.id), 120);
    }
  }, [myOnly, posts, authenticatedUserId, uni]);

  /* Composer (collapsed by default) */
  const [editorOpen, setEditorOpen] = useState(false);
  const [askTitle, setAskTitle] = useState("");
  const [askBodyHtml, setAskBodyHtml] = useState("");
  /*const [askAtts, setAskAtts] = useState([]);*/
  const [askUploadAtts, setAskUploadAtts] = useState([]); // AttachmentUploader shape
  const askAtts = useMemo(
  () => (askUploadAtts || []).map(uploaderAttToUiAtt).filter(Boolean),
  [askUploadAtts]
    );
  const [preview, setPreview] = useState(null);
  const [savedPostIds, setSavedPostIds] = useState(() => new Set());
  const [showSavedOnly, setShowSavedOnly] = useState(false);

  /*const onPickAskFiles = async (e) => {
    const chosen = await readFiles(e.target.files);
    setAskAtts((prev) => [...prev, ...chosen]);
    e.target.value = "";
  };*/
  /*const removeAskAttachment = (id) => setAskAtts((prev) => prev.filter((a) => a.id !== id));*/
  const removeAskAttachment = (id) =>
  setAskUploadAtts((prev) => (prev || []).filter((a) => String(a.key || "") !== String(id)));

  // ✅ Add onReport HERE (inside the component)
/*async function onReport({ itemType, itemId, postId, commentId = "", replyId = "" }) {
  const reason = prompt(
    "Report reason? (harassment, spam, sexual, hate, misinformation, copyright, other)",
    "spam"
  );
  if (!reason) return;

  const details = prompt("Optional details (what happened?)", "") || "";

  const me = user || currentUser || {};
  const reportedByEmail = String(me.email || "").trim().toLowerCase();

  try {
    await reportContent({
      itemType,
      itemId,
      postId,
      commentId,
      replyId,
      scope: PLATFORM_SCOPE, // ✅ use this page’s scope
      reportedByUserId: me.id || "",
      reportedByEmail,
      reportedByRole: me.role || "",
      reason,
      details,
    });
    alert("Report submitted. Thank you.");
  } catch (e) {
    console.error("report failed", e);
    alert(`Report failed: ${e.message}`);
  }
}*/

async function onReport({ itemType, itemId, postId, commentId = "", replyId = "" }) {
  const reason = prompt(
    "ScholarsKnowledge is committed to keeping our community safe and supportive by protecting users from misuse of the platform.\n\n" +
    "Report reason? (Scam,harassment,Extremism,Racism,sexual, hate, misinformation, copyright, other)",
    "spam"
  );
  if (!reason) return;

  const details = prompt("Optional details (what happened?)", "") || "";

  const me = user || currentUser || {}; // use whatever variable your page uses
  const reportedByEmail = String(me.email || "").trim().toLowerCase();

  try {
    await reportContent({
      itemType,
      itemId,
      postId,
      commentId,
      replyId,
      scope: "student-dashboard", // or your page scope variable
      reportedByUserId: me.id || "",
      reportedByEmail,
      reportedByRole: me.role || "",
      reason,
      details,
    });
    alert("Report submitted. Thank you.");
  } catch (e) {
    console.error("report failed", e);
    alert(`Report failed: ${e.message}`);
  }
}







  const postQuestion = async (e) => {
    e.preventDefault();

    const plain = (askBodyHtml || "").replace(/<[^>]+>/g, "").trim();
    if (!askTitle.trim() && !plain && askAtts.length === 0) return;

    const images = (askAtts || [])
      .filter((a) => (a.type || "").startsWith("image/"))
      .map((a) => ({ id: a.id, name: a.name, mime: a.type, dataUrl: a.dataUrl || "" }));

    const files = (askAtts || [])
      .filter((a) => !(a.type || "").startsWith("image/"))
      .map((a) => ({ id: a.id, name: a.name, mime: a.type, dataUrl: a.dataUrl || "" }));

    const payload = {
      scope: PLATFORM_SCOPE,
      role: isLecturer ? "lecturer" : "student",
      type: "UniversityAcademicPlatform",

      title: askTitle.trim() || "(No title)",
      text: plain,
      html: (askBodyHtml || "").replace(/\n/g, "<br/>"),

      category: selectedCategory === "All" ? "Current & Trending Topics" : selectedCategory,
      topic: selectedTopic === "All" ? "General" : selectedTopic,

      university: uni,

      authorId: user?.id || "",
      authorName: user?.name || "Student",
      authorProgram: user?.program || "Program",
      authorTitle: user?.title || "",
      authorAvatarUrl: user?.photoUrl || "",

      /*attachments: askAtts,   // ✅ include BOTH images + files in one unified array
      images,
      files,*/

      attachments: askAtts,
images: [],
files: [],
    };

    try {
      await createPostOnServer(payload);

      const remote = await fetchPosts({ scope: PLATFORM_SCOPE });
      const remoteUni = Array.isArray(remote)
        ? remote.filter((p) => (p?.university || "") === uni)
        : [];
      const normalized = remoteUni.map(normalizeServerPost).filter(Boolean);

      /*setPosts((prev) => {
        const base = prev?.length ? prev : seeded;
        return mergePostsKeepThreads(base, normalized);
      });*/

      setPostsIfChanged((prev) => {
  const base = prev?.length ? prev : seeded;
  return mergePostsKeepThreads(base, normalized);
});





      setAskTitle("");
      setAskBodyHtml("");
      /*setAskAtts([]);*/
      setAskUploadAtts([]);
      setEditorOpen(false);
    } catch (err) {
      console.error("[UniversityAcademicPlatform] createPost failed:", err);
      setToast("Failed to save post to server.");
      setTimeout(() => setToast(""), 4000);
    }
  };

  /* Post interactions */
  const toggleLike = (id) =>
    setPosts((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, likes: p._liked ? p.likes - 1 : p.likes + 1, _liked: !p._liked } : p
      )
    );
  /*const toggleSave = (id) =>
    setPosts((prev) => prev.map((p) => (p.id === id ? { ...p, saved: !p.saved } : p)));*/
  const toggleSavePost = async (postId) => {
  if (!authenticatedUserId || !postId) return;

  const id = String(postId);
  const alreadySaved = savedPostIds.has(id);

  setSavedPostIds((prev) => {
    const next = new Set(prev);
    alreadySaved ? next.delete(id) : next.add(id);
    return next;
  });

  setPosts((prev) =>
    prev.map((p) =>
      String(p.id) === id ? { ...p, saved: !alreadySaved } : p
    )
  );

  try {
    if (alreadySaved) {
      await unsavePost({
        userId: authenticatedUserId,
        postId: id,
        scope: PLATFORM_SCOPE,
      });
    } else {
      await savePost({
        userId: authenticatedUserId,
        postId: id,
        scope: PLATFORM_SCOPE,
      });
    }
  } catch (err) {
    console.error("Save/unsave failed", err);

    setSavedPostIds((prev) => {
      const next = new Set(prev);
      alreadySaved ? next.add(id) : next.delete(id);
      return next;
    });

    setPosts((prev) =>
      prev.map((p) =>
        String(p.id) === id ? { ...p, saved: alreadySaved } : p
      )
    );

    setToast("Saved Posts update failed. Please try again.");
    setTimeout(() => setToast(""), 4000);
  }
};

  const deletePost = async (id) => {
    setPosts((prev) => prev.filter((p) => p.id !== id));
    try {
      await deletePostOnServer(id);
    } catch (e) {
      console.warn("[UniversityAcademicPlatform] deletePost failed:", e);
    }
  };

  /**
   * IMPORTANT FIX:
   * Replies must stay replies across refresh:
   * - send parentCommentId in addition to parentId/replyTo/etc.
   * - never default authorRole to "student" if missing (server may drop it)
   */
  function toServerUpsertPayloadFromUiPost(uiPost, { scope, university }) {
    const p = uiPost || {};
    const author = p.author || {};

    const attachments = Array.isArray(p.attachments) ? p.attachments : [];

    const images = attachments
      .filter((a) => (a.type || "").startsWith("image/"))
      .map((a) => ({ id: a.id, name: a.name, mime: a.type, dataUrl: a.dataUrl || "" }));

    const files = attachments
      .filter((a) => !(a.type || "").startsWith("image/"))
      .map((a) => ({ id: a.id, name: a.name, mime: a.type, dataUrl: a.dataUrl || "" }));

    const comments = (Array.isArray(p.comments) ? p.comments : []).map((c) => {
      const pid = c.parentId == null ? null : String(c.parentId);

      const titleVal = String(c.authorTitle ?? c.title ?? "");
      const roleVal = String(c.authorRole ?? c.role ?? "");

      return {
        id: String(c.id || c._id || uid()),

        // ✅ parent linkage (send multiple keys to match any backend parser)
        parentId: pid,
        parentCommentId: pid,
        replyTo: pid,
        parent: pid,
        parent_id: pid,
        parentID: pid,

        html: c.html || "",
        text: (c.html || "").replace(/<[^>]+>/g, "").trim(),

        authorId: c.authorId ?? "",
        author: c.author ?? "User",
        authorProgram: c.authorProgram ?? "Program",
        authorPhoto: c.authorPhoto ?? "",

        // ✅ send BOTH styles (backend-safe + UI-safe)
        authorTitle: titleVal,
        authorRole: roleVal,

        // insurance for refresh
        title: titleVal,
        role: roleVal,

        createdAt: Number(c.createdAt || Date.now()),
        attachments: Array.isArray(c.attachments) ? c.attachments : [],
      };
    });

    return {
      id: String(p.id),
      scope,
      university,

      role: String(p.role || ""),
      type: "UniversityAcademicPlatform",

      title: p.title || "(No title)",
      html: p.bodyHtml || "",
      text: (p.bodyHtml || "").replace(/<[^>]+>/g, "").trim(),

      category: p.category || "Current & Trending Topics",
      topic: p.topic || "General",

      authorId: author.id ?? "",
      authorName: author.name ?? "User",
      authorProgram: author.program ?? "Program",
      authorTitle: author.title ?? "",
      authorAvatarUrl: author.photoUrl ?? "",

      images,
      files,

      comments,
      updatedAt: Date.now(),
    };
  }

  // ✅ DROP-IN: addAnswer persists via /posts/comment (postCommentToServer)
  const addAnswer = async (postId, textHtml, atts = []) => {
    const plain = (textHtml || "").replace(/<[^>]+>/g, "").trim();
    if (!plain && atts.length === 0) return;

    const now = Date.now();
    const role = isLecturer ? "lecturer" : "student";

    // optimistic UI (keep your current behavior)
    const ans = {
      id: uid(),
      parentId: null,
      html: (textHtml || "").replace(/\n/g, "<br/>"),
      authorId: user?.id,
      author: user?.name,
      authorProgram: user?.program,
      authorTitle: user?.title || "",
      authorRole: role,
      title: user?.title || "",
      role,
      authorPhoto: user?.photoUrl,
      createdAt: now,
      attachments: atts,
    };

    setPosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId) return p;

        if (p.author?.id && p.author.id !== user?.id) {
          pushNotif(p.author.id, {
            type: "comment",
            postId: p.id,
            title: `New comment on: ${p.title}`,
            by: user?.name || "Student",
          });
        }

        /*return {
          ...p,
          comments: normalizeThreadComments([...(p.comments || []), ans]),
          updatedAt: Date.now(),
        };*/
        return {
  ...p,
  comments: normalizeThreadComments([...(p.comments || []), ans]),
  commentCount: Number(p.commentCount || 0) + 1,
  threadItemCount: Number(p.threadItemCount || 0) + 1,
  updatedAt: Date.now(),
};
      })
    );

    try {
      const images = (atts || [])
        .filter((a) => (a.type || "").startsWith("image/"))
        .map((a) => ({
          id: a.id,
          name: a.name,
          mime: a.type,
          dataUrl: a.dataUrl || "",
        }));

      const files = (atts || [])
        .filter((a) => !(a.type || "").startsWith("image/"))
        .map((a) => ({
          id: a.id,
          name: a.name,
          mime: a.type || "application/octet-stream",
          dataUrl: a.dataUrl || "",
        }));

      await postCommentToServer({
        postId,
        id: ans.id,          // ✅ send client comment id so server stores same id
        text: plain,
        html: ans.html,

        authorId: user?.id || "",
        authorName: user?.name || "User",
        authorProgram: user?.program || "Program",
        authorPhoto: user?.photoUrl || "",
        authorRole: role,
        authorTitle: user?.title || "",

        images,
        files,
      });

      // Pull server truth so refresh/browser/device stays stable
      const remote = await fetchPosts({ scope: PLATFORM_SCOPE });
      const remoteUni = Array.isArray(remote)
        ? remote.filter((p) => (p?.university || "") === uni)
        : [];
      const normalized = remoteUni.map(normalizeServerPost).filter(Boolean);

      /*setPosts((prev) => {
        const base = prev?.length ? prev : seeded;
        return mergePostsKeepThreads(base, normalized);
      });*/

      /*setPostsIfChanged((prev) => {
  const base = prev?.length ? prev : seeded;
  return mergePostsKeepThreads(base, normalized);
});*/

setPostsIfChanged((prev) => {
  const base = prev?.length ? prev : seeded;
  return applyServerTruth(base, normalized);
});





    } catch (e) {
      console.error("[UniversityAcademicPlatform] persist comment failed:", e);
      setToast("Failed to save comment to server.");
      setTimeout(() => setToast(""), 4000);
    }
  };

  // ✅ DROP-IN: addReply persists via /posts/reply (postReplyToServer)
  const addReply = async (postId, parentId, textHtml, atts = []) => {
    const plain = (textHtml || "").replace(/<[^>]+>/g, "").trim();
    if (!plain && atts.length === 0) return;

    const now = Date.now();
    const role = isLecturer ? "lecturer" : "student";

    const r = {
      id: uid(),
      parentId: String(parentId),
      html: (textHtml || "").replace(/\n/g, "<br/>"),
      authorId: user?.id,
      author: user?.name,
      authorProgram: user?.program,
      authorTitle: user?.title || "",
      authorRole: role,
      title: user?.title || "",
      role,
      authorPhoto: user?.photoUrl,
      createdAt: now,
      attachments: atts,
    };

    setPosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId) return p;

        if (p.author?.id && p.author.id !== user?.id) {
          pushNotif(p.author.id, {
            type: "reply",
            postId: p.id,
            title: `New reply on: ${p.title}`,
            by: user?.name || "Student",
          });
        }

        /*return {
          ...p,
          comments: normalizeThreadComments([...(p.comments || []), r]),
          updatedAt: Date.now(),
        };*/
        return {
  ...p,
  comments: normalizeThreadComments([...(p.comments || []), r]),
  replyCount: Number(p.replyCount || 0) + 1,
  threadItemCount: Number(p.threadItemCount || 0) + 1,
  updatedAt: Date.now(),
};
      })
    );

    try {
      const images = (atts || [])
        .filter((a) => (a.type || "").startsWith("image/"))
        .map((a) => ({
          id: a.id,
          name: a.name,
          mime: a.type,
          dataUrl: a.dataUrl || "",
        }));

      const files = (atts || [])
        .filter((a) => !(a.type || "").startsWith("image/"))
        .map((a) => ({
          id: a.id,
          name: a.name,
          mime: a.type || "application/octet-stream",
          dataUrl: a.dataUrl || "",
        }));

      await postReplyToServer({
        postId,
        id: r.id,                 // ✅ send client reply id so server stores same id
        commentId: String(parentId),
        text: plain,
        html: r.html,

        authorId: user?.id || "",
        authorName: user?.name || "User",
        authorProgram: user?.program || "Program",
        authorPhoto: user?.photoUrl || "",
        authorRole: role,
        authorTitle: user?.title || "",

        images,
        files,
      });

      const remote = await fetchPosts({ scope: PLATFORM_SCOPE });
      const remoteUni = Array.isArray(remote)
        ? remote.filter((p) => (p?.university || "") === uni)
        : [];
      const normalized = remoteUni.map(normalizeServerPost).filter(Boolean);

      /*setPosts((prev) => {
        const base = prev?.length ? prev : seeded;
        return mergePostsKeepThreads(base, normalized);
      });*/

      /*setPostsIfChanged((prev) => {
  const base = prev?.length ? prev : seeded;
  return mergePostsKeepThreads(base, normalized);
});*/

setPostsIfChanged((prev) => {
  const base = prev?.length ? prev : seeded;
  return applyServerTruth(base, normalized);
});




    } catch (e) {
      console.error("[UniversityAcademicPlatform] persist reply failed:", e);
      setToast("Failed to save reply to server.");
      setTimeout(() => setToast(""), 4000);
    }
  };

  const followKey = (cat, topic) => `${cat}::${topic}`;
  const isFollowed = (cat, topic) => !!follows[followKey(cat, topic)];
  const toggleFollow = (cat, topic) =>
    setFollows((prev) => ({ ...prev, [followKey(cat, topic)]: !prev[followKey(cat, topic)] }));

  /* Derived lists */
  /*const visibleBase = posts.filter((p) => p.university === uni);*/
  /*const visibleBase = posts
  .filter((p) => p.university === uni)
  .filter((p) =>
    showSavedOnly ? savedPostIds.has(String(p.id)) || p.saved : true
  );

  const visible = visibleBase
    .filter((p) => (myOnly ? Boolean(authenticatedUserId) && String(p.authorId || "").trim() === authenticatedUserId : true))
    .filter((p) => (!myOnly && selectedCategory !== "All" ? p.category === selectedCategory : true))
    .filter((p) => (!myOnly && selectedTopic !== "All" ? p.topic === selectedTopic : true))*/

    const universityPosts = posts.filter((p) => p.university === uni);

const visibleBase = universityPosts.filter((p) =>
  showSavedOnly ? savedPostIds.has(String(p.id)) || p.saved : true
);

const visible = visibleBase
  .filter((p) => (myOnly ? Boolean(authenticatedUserId) && String(p.authorId || "").trim() === authenticatedUserId : true))
  .filter((p) =>
    activeTrendingTopic ? p.topic === activeTrendingTopic : true
  )
  .filter((p) =>
    !myOnly && !activeTrendingTopic && selectedCategory !== "All"
      ? p.category === selectedCategory
      : true
  )
  .filter((p) =>
    !myOnly && !activeTrendingTopic && selectedTopic !== "All"
      ? p.topic === selectedTopic
      : true
  )
    .filter((p) =>
      q
        ? (p.title || "").toLowerCase().includes(q.toLowerCase()) ||
          (p.bodyHtml || "").toLowerCase().includes(q.toLowerCase())
        : true
    );

  const withCounts = visible.map((p) => {
    const answers = (p.comments || []).filter((c) => c.parentId == null).length;
    return { ...p, _answers: answers };
  });

  let sorted = [...withCounts];
  if (sort === "Top") sorted.sort((a, b) => (b.likes || 0) - (a.likes || 0));
  if (sort === "Newest") sorted.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  if (sort === "Answered")
    sorted.sort((a, b) => b._answers - a._answers || (b.createdAt || 0) - (a.createdAt || 0));
  const activeTopicBarLabel =
  selectedTopic !== "All"
    ? selectedTopic
    : selectedCategory !== "All"
    ? selectedCategory
    : "";

    const getPostCommentTotal = (p) =>
  Number(
    p?.threadItemCount ??
      p?.commentCount ??
      p?.commentsCount ??
      (Array.isArray(p?.comments) ? p.comments.length : 0)
  );

const topicStats = useMemo(() => {
  const byCategory = {};
  const byTopic = {};

  for (const p of universityPosts) {
    const cat = p.category || "Current & Trending Topics";
    const topic = p.topic || "General";
    const comments = getPostCommentTotal(p);

    byCategory[cat] ||= { posts: 0, comments: 0 };
    byCategory[cat].posts += 1;
    byCategory[cat].comments += comments;

    byTopic[topic] ||= { posts: 0, comments: 0, category: cat };
    byTopic[topic].posts += 1;
    byTopic[topic].comments += comments;
  }

  return { byCategory, byTopic };
}, [universityPosts]);

const trendingTopics = Object.entries(topicStats.byTopic)
  .map(([name, s]) => ({ name, ...s }))
  .filter((t) => t.posts >= 100 || t.comments >= 100)
  .sort((a, b) => b.posts + b.comments - (a.posts + a.comments));

  /* Collapsible inline composer for comments/replies (controlled) */
function InlineComposer({ placeholder = "Write a comment…", onSubmit, isOpen, setIsOpen }) {
  const [openInternal, setOpenInternal] = useState(false);
  const open = typeof isOpen === "boolean" ? isOpen : openInternal;
  const setOpen = setIsOpen || setOpenInternal;

  const [html, setHtml] = useState("");

  // ✅ CloudFront/S3 uploader attachments (AttachmentUploader shape)
  const [uploadAtts, setUploadAtts] = useState([]);

  // ✅ Convert uploader shape -> your UI shape (dataUrl=url)
  const atts = useMemo(
    () => (uploadAtts || []).map(uploaderAttToUiAtt).filter(Boolean),
    [uploadAtts]
  );

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full text-left border border-slate-200 rounded-full px-3 py-1.5 text-sm bg-white hover:bg-slate-50"
      >
        {placeholder}
      </button>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(html, atts);
        setHtml("");
        setUploadAtts([]);
        setOpen(false);
      }}
      className="mt-2"
    >
      {/* Optional preview of selected files */}
      <AttachmentStripEditable
        atts={atts}
        onRemove={(id) =>
          setUploadAtts((prev) => (prev || []).filter((a) => String(a.key || "") !== String(id)))
        }
        onPreview={setPreview}
      />


      {/*<div className="mt-2">
        <SimpleHTMLEditor html={html} onChange={setHtml} placeholder={placeholder} />
      </div>*/}

      <div
  /*className="mt-2"*/
  className="mt-2 -ml-9 sm:ml-0"
  onPasteCapture={async (e) => {
    const cb = e.clipboardData || window.clipboardData;

    // Screenshot/image paste → upload + persist via AttachmentUploader state (uploadAtts)
    const handled = await addPastedImagesToUploadAtts(cb, setUploadAtts);
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  }}
>
  <SimpleHTMLEditor html={html} onChange={setHtml} placeholder={placeholder} />
</div>



      {/* ✅ Use uploader (CloudFront URLs) instead of <input type="file"> */}
     

<div className="mt-2 max-w-[520px] sm:block hidden">
  {/*<AttachmentUploader
    value={uploadAtts}
    onChange={setUploadAtts}
    folder={`uni/${uni || "unknown"}/comments`}
    maxFiles={5}
    role={isLecturer ? "lecturer" : "student"}
  />*/}
  <AttachmentUploader
  value={uploadAtts}
  onChange={setUploadAtts}
  folder={`uni/${uni || "unknown"}/comments`}
  maxFiles={5}
  role={isLecturer ? "lecturer" : "student"}
  showList={false}
/>


</div>

{/* Mobile only: attachment + Cancel + Post in one row */}
{/*</form><div className="mt-2 flex sm:hidden items-center gap-2">
  <div className="shrink-0 rounded-full bg-slate-100 border border-slate-200 px-2 py-1">
    <AttachmentUploader
      value={uploadAtts}
      onChange={setUploadAtts}
      folder={`uni/${uni || "unknown"}/comments`}
      maxFiles={5}
      role={isLecturer ? "lecturer" : "student"}
    />*/}
    <div className="mt-2 flex sm:hidden items-center gap-2">
  <div className="shrink-0 rounded-full bg-slate-100 border border-slate-200 px-2 py-1">
    <AttachmentUploader
      value={uploadAtts}
      onChange={setUploadAtts}
      folder={`uni/${uni || "unknown"}/comments`}
      maxFiles={5}
      role={isLecturer ? "lecturer" : "student"}
      showList={false}
    />
  </div>

  <button
    type="button"
    onClick={() => {
      setOpen(false);
      setHtml("");
      setUploadAtts([]);
    }}
    className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-amber-700 hover:bg-amber-100"
  >
    Cancel
  </button>

  <button className="rounded-full bg-blue-600 text-white px-3 py-1 hover:bg-blue-700">
    Post
  </button>
</div>

{/* Desktop only: keep original right-side button position */}
<div className="hidden sm:flex items-center gap-2 mt-2 sm:-mt-7">
  <div className="w-full sm:w-auto sm:ml-auto flex items-center gap-2">
    <button
      type="button"
      onClick={() => {
        setOpen(false);
        setHtml("");
        setUploadAtts([]);
      }}
      className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-amber-700 hover:bg-amber-100"
    >
      Cancel
    </button>

    <button className="rounded-full bg-blue-600 text-white px-3 py-1 hover:bg-blue-700">
      Post
    </button>
  </div>
</div>


    </form>
  );
}
  function AnswerThread({ post }) {
  const COMMENTS_PAGE_SIZE = 10;
  const REPLIES_PAGE_SIZE = 5;

  const [open, setOpen] = useState(false);
  const [threadLoaded, setThreadLoaded] = useState(false);
  const [threadLoading, setThreadLoading] = useState(false);
  const [threadComments, setThreadComments] = useState(null);

  const [commentsCursor, setCommentsCursor] = useState(null);
  const [commentsHasMore, setCommentsHasMore] = useState(false);
  const [commentsLoadingMore, setCommentsLoadingMore] = useState(false);

  const [commentOpen, setCommentOpen] = useState(false);
  const [replyOpenById, setReplyOpenById] = useState({});

  const [repliesVisibleById, setRepliesVisibleById] = useState({});
  const [repliesByCommentId, setRepliesByCommentId] = useState({});
  const [repliesCursorByCommentId, setRepliesCursorByCommentId] = useState({});
  const [repliesHasMoreByCommentId, setRepliesHasMoreByCommentId] = useState({});
  const [repliesLoadingByCommentId, setRepliesLoadingByCommentId] = useState({});
// ✅ Load comments only when user clicks Comments
const allComments = normalizeThreadComments(
  Array.isArray(threadComments) ? threadComments : post.comments
);


const answers = allComments.filter(
  (c) => c.parentId == null
);

const byParent = allComments.reduce((acc, c) => {
      if (c.parentId != null) (acc[c.parentId] ||= []).push(c);
      return acc;
    }, {});

    for (const k of Object.keys(byParent)) {
      byParent[k].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    }

    const setReplyOpen = (id, val) => setReplyOpenById((s) => ({ ...s, [id]: val }));

    return (
      /*<div className="mt-3">*/
        <div className="contents">
        {/*<button onClick={() => setOpen((o) => !o)} className="text-sm text-blue-700 underline">
          Comments ({answers.length}) {open ? "▾" : "▸"}
        </button>*/}
        <button
  type="button"
  onClick={async () => {
    if (open) {
      setOpen(false);
      return;
    }

    setOpen(true);

    if (!threadLoaded && !threadLoading) {
      try {
        setThreadLoading(true);

        /*const res = await fetchThread({ postId: post.id });

        const comments = normalizeThreadComments(
          Array.isArray(res?.comments) ? res.comments : []
        );

        setThreadComments(comments);
        setThreadLoaded(true);
        setOpen(true);*/

const res = await fetchCommentsPage({
  postId: post.id,
  limit: COMMENTS_PAGE_SIZE,
});

const comments = normalizeThreadComments(
  Array.isArray(res?.comments)
    ? res.comments
    : Array.isArray(res?.items)
    ? res.items
    : []
);

setThreadComments(comments);

setCommentsCursor(res?.cursor || null);
setCommentsHasMore(Boolean(res?.cursor));

setThreadLoaded(true);
setOpen(true);

      } catch (err) {
        console.error("Failed to load comments", err);
      } finally {
        setThreadLoading(false);
      }
    }
  }}
  
className="inline-flex items-center gap-2 text-[#65676b] hover:text-blue-700 transition-colors"
  title={open ? "Hide comments" : "View comments"}
  aria-label={open ? "Hide comments" : "View comments"}
  aria-expanded={open}
>
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="19"
    height="19"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8
      8.5 8.5 0 0 1-7.6 4.7
      8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7
      a8.38 8.38 0 0 1-.9-3.8
      8.5 8.5 0 0 1 4.7-7.6
      8.38 8.38 0 0 1 3.8-.9h.5
      a8.48 8.48 0 0 1 8 8v.5z"
    />
  </svg>

  <span className="text-sm font-medium">
    {threadLoading
      ? "..."
      : threadLoaded
        ? answers.length
        : Number(post.commentCount || answers.length || 0)}
  </span>
</button>
        {open && (
          /*<div className="mt-2">*/
            <div className="basis-full w-full mt-2">
            {answers.map((a) => (
              <div key={a.id} className="mt-3">
  <div className="flex items-start gap-2">
    <Avatar formerMemberRecord={a} url={a.authorPhoto} name={a.author} size="sm" online={isOnline(a.authorId)} />

    <div className="min-w-0 flex-1">
      {/* ✅ meta next to avatar */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-semibold text-slate-900 text-sm">
          {formatDisplayName(a.author, a.authorTitle)}
        </span>
        <VerifiedLecturerBadge record={a} /><RolePill role={a.authorRole} title={a.authorTitle} />
        <span className="text-slate-300">•</span>
        <span className="text-xs text-slate-600">{a.authorProgram || "Program"}</span>
        <span className="text-slate-300">•</span>
        <span className="text-xs text-slate-600">{timeAgo(a.createdAt)} ago</span>
      </div>

      {/* bubble is now ONLY the content */}
      <div className="mt-1 bg-slate-50 rounded-2xl px-3 py-2">
        <HTMLReadMore html={a.html} lines={3} />
        <AttachmentStrip atts={a.attachments} onPreview={setPreview} />
      </div>


      {/* View replies */}
{Number(a.replyCount || 0) > 0 && !repliesVisibleById[a.id] && (
  <div className="mt-2 flex justify-center">
    <button
      type="button"
      disabled={repliesLoadingByCommentId[a.id]}
      onClick={async () => {
        if (repliesLoadingByCommentId[a.id]) return;

        try {
          setRepliesLoadingByCommentId((prev) => ({
            ...prev,
            [a.id]: true,
          }));

          const res = await fetchRepliesPage({
            postId: post.id,
            commentId: a.id,
            limit: REPLIES_PAGE_SIZE,
          });

          const replies = Array.isArray(res?.replies)
            ? res.replies
            : Array.isArray(res?.items)
            ? res.items
            : [];

          const normalizedReplies =
            normalizeThreadComments(replies);

          setRepliesByCommentId((prev) => ({
            ...prev,
            [a.id]: normalizedReplies,
          }));

          setRepliesCursorByCommentId((prev) => ({
            ...prev,
            [a.id]: res?.cursor || null,
          }));

          setRepliesHasMoreByCommentId((prev) => ({
            ...prev,
            [a.id]: Boolean(res?.cursor),
          }));

          setRepliesVisibleById((prev) => ({
            ...prev,
            [a.id]: true,
          }));
        } catch (err) {
          console.error("Failed to load replies", err);

          setToast("Failed to load replies. Please try again.");
          setTimeout(() => setToast(""), 4000);
        } finally {
          setRepliesLoadingByCommentId((prev) => ({
            ...prev,
            [a.id]: false,
          }));
        }
      }}
      className="text-xs font-medium text-blue-700 hover:underline disabled:opacity-50"
    >
      {repliesLoadingByCommentId[a.id]
        ? "Loading..."
        : `View replies (${Number(a.replyCount || 0)})`}
    </button>
  </div>
)}

      {/* Replies — hidden until View replies is clicked */}
{repliesVisibleById[a.id] &&
  (repliesByCommentId[a.id] || []).map((r) => (

        <div key={r.id} className="mt-3 pl-0 sm:pl-4 sm:border-l sm:border-slate-200">
          <div className="flex items-start gap-2">
            <Avatar formerMemberRecord={r} url={r.authorPhoto} name={r.author} size="sm" online={isOnline(r.authorId)} />

            <div className="min-w-0 flex-1">
              {/* ✅ meta next to avatar */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold text-slate-900 text-sm">
                  {formatDisplayName(r.author, r.authorTitle)}
                </span>
                <VerifiedLecturerBadge record={r} /><RolePill role={r.authorRole} title={r.authorTitle} />
                <span className="text-slate-300">•</span>
                <span className="text-xs text-slate-600">{r.authorProgram || "Program"}</span>
                <span className="text-slate-300">•</span>
                <span className="text-xs text-slate-600">{timeAgo(r.createdAt)} ago</span>
              </div>

              {/* bubble content only */}
              {/*<div className="mt-1 bg-white rounded-2xl px-3 py-2 border border-slate-100">*/}
                {/*<div className="mt-1 bg-white rounded-2xl px-0 sm:px-3 py-2 border border-transparent sm:border-slate-100 -ml-10 sm:ml-0">*/}
                <div className="mt-1 bg-white rounded-2xl px-0 sm:px-3 py-2 border border-transparent sm:border-slate-100 -ml-10">
                <HTMLReadMore html={r.html} lines={3} />
                <AttachmentStrip atts={r.attachments} onPreview={setPreview} />
              </div>
            </div>
          </div>
        </div>
      ))}

      {repliesVisibleById[a.id] &&
  repliesHasMoreByCommentId[a.id] && (
    <div className="mt-2 flex justify-center">
      <button
        type="button"
        disabled={repliesLoadingByCommentId[a.id]}
        onClick={async () => {
          const cursor = repliesCursorByCommentId[a.id];

          if (
            repliesLoadingByCommentId[a.id] ||
            !cursor
          ) {
            return;
          }

          try {
            setRepliesLoadingByCommentId((prev) => ({
              ...prev,
              [a.id]: true,
            }));

            const res = await fetchRepliesPage({
              postId: post.id,
              commentId: a.id,
              limit: REPLIES_PAGE_SIZE,
              cursor,
            });

            const moreReplies = Array.isArray(res?.replies)
              ? res.replies
              : Array.isArray(res?.items)
              ? res.items
              : [];

            const normalizedMoreReplies =
              normalizeThreadComments(moreReplies);

            setRepliesByCommentId((prev) => {
              const existing = Array.isArray(prev[a.id])
                ? prev[a.id]
                : [];

              const combined = [
                ...existing,
                ...normalizedMoreReplies,
              ];

              const seen = new Set();

              return {
                ...prev,

                [a.id]: combined.filter((reply) => {
                  const key = String(
                    reply?.id || reply?._id || ""
                  );

                  if (!key || seen.has(key)) {
                    return false;
                  }

                  seen.add(key);
                  return true;
                }),
              };
            });

            setRepliesCursorByCommentId((prev) => ({
              ...prev,
              [a.id]: res?.cursor || null,
            }));

            setRepliesHasMoreByCommentId((prev) => ({
              ...prev,
              [a.id]: Boolean(res?.cursor),
            }));
          } catch (err) {
            console.error(
              "Failed to load more replies",
              err
            );

            setToast(
              "Failed to load more replies. Please try again."
            );

            setTimeout(() => setToast(""), 4000);
          } finally {
            setRepliesLoadingByCommentId((prev) => ({
              ...prev,
              [a.id]: false,
            }));
          }
        }}
        className="text-xs font-medium text-blue-700 hover:underline disabled:opacity-50"
      >
        {repliesLoadingByCommentId[a.id]
          ? "Loading..."
          : "View more replies"}
      </button>
    </div>
  )}

      {/* Reply composer */}
      {/*<div className="mt-2 pl-8 flex items-start gap-2">*/}
        <div className="mt-2 pl-0 sm:pl-2 flex items-start gap-2">
        <Avatar url={user?.photoUrl} name={user?.name} size="sm" online />
        {/*<div className="flex-1">*/}
        <div className="flex-1 -ml-5 sm:ml-0">
          <InlineComposer
            placeholder="Reply…"
            onSubmit={(v, ra) => addReply(post.id, a.id, v, ra)}
            isOpen={!!replyOpenById[a.id]}
            setIsOpen={(v) => setReplyOpen(a.id, v)}
          />
        </div>
      </div>
    </div>
  </div>
</div>
            ))}


            {commentsHasMore && (
  <div className="mt-3 flex justify-center">
    <button
      type="button"
      disabled={commentsLoadingMore}
      onClick={async () => {
  if (commentsLoadingMore || !commentsCursor) return;

  try {
    setCommentsLoadingMore(true);

          const res = await fetchCommentsPage({
            postId: post.id,
            limit: COMMENTS_PAGE_SIZE,
            cursor: commentsCursor,
          });

          const moreComments = normalizeThreadComments(
            Array.isArray(res?.comments)
              ? res.comments
              : Array.isArray(res?.items)
              ? res.items
              : []
          );

          setThreadComments((prev) => {
            const existing = Array.isArray(prev) ? prev : [];
            const combined = [...existing, ...moreComments];

            const seen = new Set();

            return combined.filter((comment) => {
              const key = String(comment?.id || comment?._id || "");

              if (!key || seen.has(key)) return false;

              seen.add(key);
              return true;
            });
          });

          setCommentsCursor(res?.cursor || null);
          setCommentsHasMore(Boolean(res?.cursor));

  
        } catch (err) {
          console.error("Failed to load more comments", err);

          setToast("Failed to load more comments. Please try again.");
          setTimeout(() => setToast(""), 4000);
        } finally {
          setCommentsLoadingMore(false);
        }
      }}
      className="text-sm font-medium text-blue-700 hover:underline disabled:opacity-50"
    >
      {commentsLoadingMore ? "Loading..." : "Load more comments"}
    </button>
  </div>
)}

            {/* New top-level comment */}
            <div className="mt-3 flex items-start gap-2">
              <Avatar url={user?.photoUrl} name={user?.name} size="sm" online />
              <div className="flex-1">
                <InlineComposer
                  placeholder="Write a comment…"
                  onSubmit={(v, atts) => addAnswer(post.id, v, atts)}
                  isOpen={commentOpen}
                  setIsOpen={setCommentOpen}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  const scrollToPost = (postId) => {
    const el = postRefs.current[postId];
    if (el?.scrollIntoView) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      el.classList.add("ring-2", "ring-yellow-300");
      setTimeout(() => el.classList.remove("ring-2", "ring-yellow-300"), 1500);
    }
  };

  return (
    <div className="min-h-screen bg-[#f3f6fb]">
      {/* Top-left back arrow for lecturers */}
      <div className="relative max-w-[1300px] mx-auto">
        {isLecturer && (
          <>
            <button
              type="button"
              onClick={() => navigate("/lecturer/dashboard")}
              title="Back to Lecturer Dashboard"
              className="hidden lg:flex items-center justify-center absolute -left-6 top-6 h-9 w-9 rounded-full border border-slate-200 bg-white shadow hover:bg-slate-50"
              aria-label="Back to Lecturer Dashboard"
            >
              ←
            </button>
            <div className="lg:hidden px-3 pt-4">
              <button
                type="button"
                onClick={() => navigate("/lecturer/dashboard")}
                className="inline-flex items-center gap-1 text-sm text-blue-700 underline"
              >
                ← Back to Lecturer Dashboard
              </button>
            </div>
          </>
        )}
      </div>

      {/* University Academic Platform announcement strip */}
<div
  className="w-full h-[28px] bg-[#1E3A5F]"
  aria-label="ScholarsKnowledge university announcements"
/>

{/* Main platform layout */}
<main className="max-w-[1360px] mx-auto px-0 sm:px-3 lg:px-5 pt-[115px] pb-3 sm:pt-1 lg:pt-2 lg:pb-6 grid grid-cols-1 lg:grid-cols-[260px_minmax(780px,1fr)_260px] gap-3 lg:gap-5">
      {/*<main className="max-w-[1360px] mx-auto px-0 sm:px-3 lg:px-5 pt-[115px] pb-3 sm:pt-3 lg:py-6 grid grid-cols-1 lg:grid-cols-[260px_minmax(780px,1fr)_260px] gap-3 lg:gap-5">*/}
      
      {/* LEFT rail */}
        <aside className="hidden lg:block space-y-2 pb-24">
          <Card square>
            <HeaderBar title="University Academic Platform" square />
            <div className="p-3 sm:p-4">
              <p className="text-xs text-slate-700 text-center">Only for {uni || "your university"}.</p>
            </div>
          </Card>

          <button
            type="button"
            onClick={() => setMyOnly((v) => !v)}
            aria-pressed={myOnly}
            className={`w-full rounded-full border px-3 py-2 text-center text-sm font-medium transition-colors ${
              myOnly
                ? "border-blue-300 bg-blue-600 text-white hover:bg-blue-700"
                : "border-blue-200 bg-blue-100 text-slate-800 hover:bg-blue-200"
            }`}
          >
            My Posts: {myOnly ? "On" : "Off"}
          </button>

          <Card square>
  <HeaderBar title="Topics / Fields" square />

  <div className="p-3 space-y-2">
    <button
      type="button"
      onClick={() => {
        setSelectedCategory("All");
        setSelectedTopic("All");
        setActiveTrendingTopic("");
      }}
      className={`w-full rounded-xl border px-3 py-2 text-left text-sm font-semibold ${
        selectedCategory === "All" && selectedTopic === "All" && !activeTrendingTopic
          ? "border-blue-500 bg-blue-50 text-blue-700"
          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
      }`}
    >
      📚 All Topics / Fields
      <span className="ml-1 text-xs font-normal text-slate-500">
        ({universityPosts.length} posts)
      </span>
    </button>

    <div className="max-h-[52vh] overflow-auto pr-1 space-y-2">
      {Object.keys(TOPIC_MAP).map((cat) => {
        const stat = topicStats.byCategory[cat] || { posts: 0, comments: 0 };
        const activeCat = selectedCategory === cat && selectedTopic === "All" && !activeTrendingTopic;

        return (
          <div key={cat} className="rounded-xl border border-slate-100 bg-white">
            <button
              type="button"
              onClick={() => {
                setSelectedCategory(cat);
                setSelectedTopic("All");
                setActiveTrendingTopic("");
              }}
              className={`w-full rounded-t-xl px-3 py-2 text-left text-sm font-semibold ${
                activeCat ? "bg-blue-50 text-blue-700" : "hover:bg-slate-50 text-slate-800"
              }`}
            >
              <span>{getTopicIcon(cat)} {cat}</span>
              <span className="ml-1 text-[11px] font-normal text-slate-500">
                ({stat.posts} posts, {stat.comments} comments)
              </span>
            </button>

            {selectedCategory === cat && (
              <div className="border-t border-slate-100 p-2 space-y-1">
                {(TOPIC_MAP[cat] || []).map((topicVal) => {
                  const tStat = topicStats.byTopic[topicVal] || { posts: 0, comments: 0 };
                  const active = selectedTopic === topicVal && !activeTrendingTopic;
                  const f = isFollowed(cat, topicVal);

                  return (
                    <div key={topicVal} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCategory(cat);
                          setSelectedTopic(topicVal);
                          setActiveTrendingTopic("");
                        }}
                        className={`min-w-0 flex-1 rounded-lg px-2 py-1 text-left text-xs ${
                          active
                            ? "bg-blue-600 text-white"
                            : "text-slate-700 hover:bg-slate-50"
                        }`}
                        title={topicVal}
                      >
                        <span className="block truncate">{topicVal}</span>
                        <span className={`text-[10px] ${active ? "text-blue-100" : "text-slate-400"}`}>
                          {tStat.posts} posts • {tStat.comments} comments
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleFollow(cat, topicVal)}
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] ${
                          f ? "border-blue-600 text-blue-600" : "border-slate-300 text-slate-600"
                        }`}
                      >
                        {f ? "Following" : "Follow"}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  </div>
</Card>



           {/* Normal Google Ad card */}
           {/*<GoogleSidebarAd />*/}
           <GoogleSidebarAd keepPlaceholder={false} />
           
           {/* Sticky Google Ad card */}
           <div
             className="sticky top-[160px] pt-2 overflow-hidden"
             style={{ maxHeight: "calc(100vh - 160px - 24px)" }} // 24px bottom gap
           >
             {/*<GoogleSidebarAd />*/}
             <GoogleSidebarAd keepPlaceholder={false} />
           </div>
        </aside>

        {/* CENTER */}
        <section className="min-w-0 space-y-3 lg:space-y-1">
          <Card>
            <div className="p-4">
              {!editorOpen ? (
                <div className="flex items-center gap-2 sm:gap-3">
                  <Avatar url={user?.photoUrl} name={user?.name} size="md" online={true} />
                  <button
                    onClick={() => setEditorOpen(true)}
                    className="flex-1 min-w-0 text-left border border-slate-200 rounded-full px-3 sm:px-4 py-2.5 sm:py-3 bg-white hover:bg-slate-50 text-slate-600 text-sm sm:text-base"
                  >
                    What do you want to post, ask or share?
                  </button>
                </div>
              ) : (
                <form onSubmit={postQuestion}>
                  <div className="flex items-start gap-3">
                    <Avatar url={user?.photoUrl} name={user?.name} size="md" online={true} />
                    {/*</div><div className="flex-1 min-w-0">*/}
                      <div className="flex-1 min-w-0 -ml-1 sm:ml-0">
                      <input
                        value={askTitle}
                        onChange={(e) => setAskTitle(e.target.value)}
                        placeholder="Add a title"
                        className="w-full border border-slate-200 rounded px-3 py-2 text-sm"
                      />
                     
<div
  /*className="mt-2"*/
  /*className="mt-2 sm:-ml-[52px] sm:w-[calc(100%+52px)]"*/
  className="mt-2 -ml-[40px] w-[calc(100%+40px)] sm:-ml-[52px] sm:w-[calc(100%+52px)]"
  onPasteCapture={async (e) => {
    const cb = e.clipboardData || window.clipboardData;

    // Screenshot/image paste → upload + persist via AttachmentUploader flow
    const handled = await addPastedImagesToUploadAtts(cb, setAskUploadAtts);
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  }}
>
  <SimpleHTMLEditor
    html={askBodyHtml}
    onChange={setAskBodyHtml}
    placeholder="Write your post…"
  />
</div>
<div className="mt-3 grid grid-cols-2 gap-2 -ml-[40px] w-[calc(100%+40px)] sm:-ml-[52px] sm:w-[calc(100%+52px)] sm:flex sm:items-center sm:justify-end sm:gap-2">
  <select
    value={selectedCategory}
    onChange={(e) => {
      const c = e.target.value;
      setSelectedCategory(c);
      setSelectedTopic("All");
    }}
    className="order-1 sm:order-none min-w-0 w-full rounded-xl border border-slate-200 px-2 py-2 text-xs bg-white"
  >
    {CATEGORIES.map((c) => (
      <option key={c} value={c}>
        {c}
      </option>
    ))}
  </select>

  <select
    value={selectedTopic}
    onChange={(e) => setSelectedTopic(e.target.value)}
    className="order-2 sm:order-none min-w-0 w-full rounded-xl border border-slate-200 px-2 py-2 text-xs bg-white"
  >
    {["All", ...(selectedCategory === "All" ? [] : TOPIC_MAP[selectedCategory] || [])].map(
      (t) => (
        <option key={t} value={t}>
          {t}
        </option>
      )
    )}
  </select>

  <div className="order-3 sm:order-none col-span-2 flex items-center gap-3 sm:contents">
    {/*<div className="shrink-0 w-[74px] sm:w-auto overflow-hidden">*/}
      <div className="shrink-0 w-[74px] sm:w-auto overflow-hidden rounded-full bg-slate-100 border border-slate-200 px-2 py-1">
      {/*<AttachmentUploader
        value={askUploadAtts}
        onChange={setAskUploadAtts}
        folder={`uni/${uni || "unknown"}/posts`}
        maxFiles={5}
        role={isLecturer ? "lecturer" : "student"}
      />*/}
      <AttachmentUploader
  value={askUploadAtts}
  onChange={setAskUploadAtts}
  folder={`uni/${uni || "unknown"}/posts`}
  maxFiles={5}
  role={isLecturer ? "lecturer" : "student"}
  showList={false}
/>


    </div>

    <button className="shrink-0 h-9 w-[92px] sm:w-auto rounded-full bg-blue-600 text-white px-2 sm:px-5 text-xs sm:text-sm font-semibold shadow-sm">
      Post
    </button>

    <button
      type="button"
      onClick={() => {
        setEditorOpen(false);
        setAskTitle("");
        setAskBodyHtml("");
        setAskUploadAtts([]);
      }}
      /*className="shrink-0 h-9 w-[96px] sm:w-auto rounded-full border border-slate-200 bg-white px-2 sm:px-5 text-xs sm:text-sm text-slate-700"*/
      className="shrink-0 h-9 w-[96px] sm:w-auto rounded-full border border-amber-200 bg-amber-50 px-2 sm:px-5 text-xs sm:text-sm text-amber-700"
    >
      Cancel
    </button>
  </div>
</div>
{/*<div className="mt-4 pt-4 border-t border-slate-200">
  <AttachmentStripEditable
    atts={askAtts}
    onRemove={removeAskAttachment}
    onPreview={setPreview}
  />
</div>*/}
<div className="mt-3 pt-3 border-t border-slate-200 sm:mt-4 sm:pt-4">
  <div className="max-w-[170px] sm:max-w-none">
    <AttachmentStripEditable
      atts={askAtts}
      onRemove={removeAskAttachment}
      onPreview={setPreview}
    />
  </div>
</div>



                    </div>
                  </div>
                </form>
              )}
            </div>
          </Card>

          {/* Sort + Search */}
          <Card>
            <div className="p-3 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
              
              <div className="flex flex-wrap items-center gap-1">
                {/*{["Top", "Newest", "Answered"].map((s) => (*/}
                {["Top", "Answered", "Saved Posts", "Archive"].map((s) => (
                  <button
                    key={s}
                    /*onClick={() => setSort(s)}*/
                    onClick={() => {
  if (s === "Archive") {
    setArchiveOpen(true);
    setShowSavedOnly(false);
    setSelectedCategory("All");
    setSelectedTopic("All");
    setMyOnly(false);
    setQ("");
    setActiveTrendingTopic("");
    return;
  }
  setArchiveOpen(false);
  if (s === "Saved Posts") {
    setShowSavedOnly((v) => !v);
    setMyOnly(false);
  } else {
    setShowSavedOnly(false);
    setSort(s);
  }
}}
                    /*className={`text-xs rounded-full px-3 py-1 border ${
                      sort === s ? "bg-blue-600 text-white border-blue-600" : "border-slate-200 hover:bg-slate-50"
                    }`}*/
                    className={`rounded-full px-3 py-1.5 text-xs border ${
  (s === "Archive" && archiveOpen) ||
  (!archiveOpen && ((s === "Saved Posts" && showSavedOnly) ||
  (s !== "Saved Posts" && sort === s)))
    ? s === "Saved Posts"
      ? "bg-amber-500 text-white border-amber-500"
      : "bg-blue-600 text-white border-blue-600"
    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
}`}
                  >
                    {s === "Top" ? "Current posts" : s}
                  </button>
                ))}
              </div>
              {selectedCategory !== "All" &&
  TOPIC_IMAGE_MAP[selectedCategory] && (
    <div
      className="hidden lg:flex h-9 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white"
      title={selectedCategory}
    >
      <img
        src={TOPIC_IMAGE_MAP[selectedCategory]}
        alt={selectedCategory}
        className="h-full w-full object-contain"
        loading="lazy"
      />
    </div>
)}






              {/* ================= MOBILE QUICK PILLS ================= */}
<div className="lg:hidden mt-3 mb-3">
  <div className="grid grid-cols-3 gap-2">
    {/* My Posts */}
    <button
      type="button"
      onClick={() => setMyOnly((v) => !v)}
      className={`rounded-full px-3 py-2 text-xs font-semibold border transition ${
        myOnly
          ? "bg-blue-600 text-white border-blue-600"
          : "bg-white text-slate-700 border-slate-200"
      }`}
    >
      My Posts
    </button>

    {/* Platforms */}
    <details className="relative">
      <summary className="list-none cursor-pointer rounded-full px-3 py-2 text-xs font-semibold border border-slate-200 bg-white text-slate-700 text-center">
        Platforms
      </summary>

      <div className="absolute left-0 z-30 mt-2 w-56 rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
        <Link
  to="/platform/global"
  className="block w-full text-left px-4 py-3 text-sm hover:bg-slate-50 border-b border-slate-100"
>
  🌍 Global Academic Platform
</Link>
<Link
  to="/platform/country"
  className="block w-full text-left px-4 py-3 text-sm hover:bg-slate-50 border-b border-slate-100"
>
  Country Academic Platform
</Link>

        <button
          type="button"
          onClick={() => navigate("/student-marketplace")}
          className="w-full text-left px-4 py-3 text-sm hover:bg-slate-50 border-b border-slate-100"
        >
          🛒 Student Market Place
        </button>

        <button
          type="button"
          onClick={() => navigate("/profile")}
          className="w-full text-left px-4 py-3 text-sm hover:bg-slate-50"
        >
          👤 View My Dashboard
        </button>
      </div>
    </details>

    {/* Topics */}
    <details className="relative">
      <summary className="list-none cursor-pointer rounded-full px-3 py-2 text-xs font-semibold border border-slate-200 bg-white text-slate-700 text-center">
        Topics
      </summary>

      <div className="absolute right-0 z-30 mt-2 w-64 rounded-2xl border border-slate-200 bg-white shadow-xl p-3 space-y-3">
        <select
          value={selectedCategory}
          onChange={(e) => {
            const c = e.target.value;
            setSelectedCategory(c);
            setSelectedTopic("All");
          }}
          className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          value={selectedTopic}
          onChange={(e) => setSelectedTopic(e.target.value)}
          className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
        >
          {[
            "All",
            ...(selectedCategory === "All"
              ? []
              : TOPIC_MAP[selectedCategory] || []),
          ].map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>
    </details>
  </div>
</div>


              <div className="w-full sm:w-auto sm:ml-auto lg:ml-2 lg:flex-1 lg:min-w-[12rem]">
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search posts…"
                  className="w-full sm:w-72 sm:max-w-[60vw] lg:w-full lg:max-w-none border border-slate-200 rounded px-3 py-2 sm:py-1.5 text-sm"
                />
              </div>
            </div>
          </Card>

          

{archiveOpen ? (
  <AcademicArchiveFeed
    key={PLATFORM_SCOPE + ":" + uni}
    scope={PLATFORM_SCOPE}
    university={uni}
    category={selectedCategory}
    topic={selectedTopic}
    query={q}
    trendingTopic={activeTrendingTopic}
    myOnly={myOnly}
    userId={authenticatedUserId}
    ui={{
      Card, Avatar, RolePill, HTMLReadMore,
      AttachmentStrip, onPreview: setPreview,
      getTopicIcon,
      onFilterTopic: (category, topic) => {
        setMyOnly(false);
        setActiveTrendingTopic("");
        setSelectedCategory(category || "All");
        setSelectedTopic(topic || "All");
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    }}
  />
) : (
  <>
<div className="-mt-4 mb-1 rounded-none sm:rounded-lg border border-blue-100 bg-blue-50 px-4 py-1.5 shadow-sm">
  {/*<div className="flex items-center justify-between text-sm sm:text-base font-bold text-blue-700">*/}
    <div className="flex items-center justify-between text-[15px] font-semibold text-slate-600">

    <div>
      Posts ({visible.length})
    </div>

    {/*<div className="inline-flex items-center justify-center gap-2">*/}
    <div className="inline-flex items-center justify-center gap-2 text-blue-700 font-bold">
      <span aria-hidden="true">
        {activeTopicBarLabel ? getTopicIcon(selectedCategory) : "📚"}
      </span>

      <span>
        {activeTopicBarLabel || "All Topics/Fields"}
      </span>
    </div>
    
    <div
  className="inline-flex items-center gap-1"
  title="Total comments"
>
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="text-[#65676b]"
    aria-hidden="true"
  >
    <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8
      8.5 8.5 0 0 1-7.6 4.7
      8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7
      a8.38 8.38 0 0 1-.9-3.8
      8.5 8.5 0 0 1 4.7-7.6
      8.38 8.38 0 0 1 3.8-.9h.5
      a8.48 8.48 0 0 1 8 8v.5z"
    />
  </svg>

  <span className="sr-only">Total comments: </span>

  <span>
    {visible.reduce(
      (sum, p) =>
        sum +
        Number(
          p?.threadItemCount ??
          p?.commentCount ??
          p?.commentsCount ??
          (Array.isArray(p?.comments) ? p.comments.length : 0)
        ),
      0
    )}
  </span>
</div>

  </div>
</div>

          {sorted.map((post, idx) => (
  <Fragment key={post.id}>
    <Card
      className="p-0"

              ref={(el) => {
                if (el) postRefs.current[post.id] = el;
              }}
            >
              <div className="p-3 sm:p-4">
                <div className="flex items-start gap-2 sm:gap-3">
  <Avatar formerMemberRecord={post}
    url={post.author?.photoUrl}
    name={post.author?.name}
    online={isOnline(post.author?.id)}
  />

  {/* ✅ Header info sits next to avatar */}
  <div className="min-w-0 flex-1">
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-semibold text-slate-900 text-sm">
        {formatDisplayName(post.author?.name, post.author?.title)}
      </span>

      <VerifiedLecturerBadge record={post} /><RolePill role={post.role} title={post.author?.title} />

      <span className="text-slate-300">•</span>

      
      

<span className="text-xs text-slate-600">
  {timeAgo(post.createdAt)} ago
</span>

<span className="text-slate-300">•</span>

<TopicChip
  category={post.category}
  onClick={() => {
    setSelectedCategory(post.category || "All");
    setSelectedTopic("All");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }}
/>
  </div>

   
    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
  <span>{post.author?.program || "Program"}</span>
</div>


  </div>

  {/* Delete stays on the right */}
  {(
    Boolean(authenticatedUserId) &&
    String(post.authorId || "").trim() === authenticatedUserId
  ) && (
    <button
      onClick={() => {
        if (confirm("Delete this post?")) deletePost(post.id);
      }}
      className="ml-auto text-xs border border-red-200 text-red-600 rounded px-2 py-1 hover:bg-red-50"
      title="Delete post"
    >
      Delete
    </button>
  )}
</div>

                

                <div className="mt-2">
  
  <div className="px-3 sm:px-0">

    <div className="mb-2 flex justify-center">
    <div className="flex flex-wrap items-center justify-center gap-2">

      {post.category && (
        <button
          type="button"
          onClick={() => {
            setSelectedCategory(post.category);
            setSelectedTopic("All");
            setActiveTrendingTopic("");
          }}
          className="inline-flex items-center gap-1 rounded-full bg-purple-50 px-3 py-1 text-xs font-semibold text-purple-700 hover:bg-purple-100"
        >
          <span>{getTopicIcon(post.category)}</span>
          <span>{post.category}</span>
        </button>
      )}

      {post.topic && (
        <button
          type="button"
          onClick={() => {
            setSelectedCategory(post.category || "All");
            setSelectedTopic(post.topic);
            setActiveTrendingTopic("");
          }}
          className="inline-flex items-center gap-1 rounded-full bg-purple-50 px-3 py-1 text-xs font-semibold text-purple-700 hover:bg-purple-100"
        >
          <span>{post.topic}</span>
        </button>
      )}

    </div>
  </div>


  <div className="text-lg font-semibold text-slate-900">{post.title}</div>

  {post.bodyHtml && (
    <div className="text-[15px] leading-6">
      <HTMLReadMore html={post.bodyHtml} lines={3} />
    </div>
  )}
</div>

  <div className="-mx-3 sm:mx-0 mt-2 overflow-hidden sm:rounded-xl">
    <AttachmentStrip
      atts={post.attachments}
      onPreview={setPreview}
    />
  </div>
</div>

                

                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-slate-600">

  <AnswerThread key={`answers-${post.id}`} post={post} />

  <span className="hidden sm:inline text-slate-400">•</span>

  {/*<button
    onClick={() => toggleLike(post.id)}
    className="rounded px-2 py-1 hover:bg-slate-50"
  >
    👍Like{" "}
    {post.likes > 0 && (
      <span className="text-slate-500">({post.likes})</span>
    )}
  </button>

  <span className="text-slate-400">•</span>

  <span className="text-slate-700">
    {post.views || 0} Views
  </span>*/}

  <button
    type="button"
    onClick={() =>
      onReport({
        itemType: "post",
        itemId: post.id,
        postId: post.id,
      })
    }
    className="flex items-center gap-2 rounded px-2 py-1 hover:bg-slate-50"
    title="Report"
  >
    🚩 Report
  </button>

  <button
    onClick={() => toggleSavePost(post.id)}
    className="sm:ml-auto rounded px-2 py-1 hover:bg-slate-50"
  >
    <div>{savedPostIds.has(String(post.id)) ? "★" : "☆"}</div>
    <div>{savedPostIds.has(String(post.id)) ? "Saved" : "Save"}</div>
  </button>

</div>
              </div>
            </Card>
             {(idx + 1) % 5 === 0 ? (
      <GoogleSidebarAd
        className="w-full"
        keepPlaceholder={false}
      />
    ) : null}
  </Fragment>
          ))}


          {nextCursor && (
  <div
    ref={loadMoreSentinelRef}
    className="flex justify-center py-4"
  >
    {loadingMore && (
      <span className="text-sm text-slate-500">
        Loading more posts...
      </span>
    )}
  </div>
)}





  </>
)}

        </section>

        {/* RIGHT rail */}
        <aside className="hidden lg:block space-y-2 pb-24">
          <Card square>
            <HeaderBar title="Your Topics" square />
            <div className="p-3 space-y-1 text-sm max-h-[180px] overflow-auto">
              {Object.entries(follows)
                .filter(([_, v]) => v)
                .map(([k]) => {
                  const [cat, topic] = k.split("::");
                  return (
                    <button
                      key={k}
                      onClick={() => {
                        setSelectedCategory(cat);
                        setSelectedTopic(topic);
                      }}
                      className="w-full text-left rounded px-2 py-1 hover:bg-slate-50"
                      title={`${cat} • ${topic}`}
                    >
                      {topic} <span className="text-slate-400">• {cat}</span>
                    </button>
                  );
                })}
              {Object.values(follows).filter(Boolean).length === 0 && (
                <div className="text-slate-500">Follow topics from the left panel.</div>
              )}
            </div>
          </Card>

          {/*<Card square>
            <HeaderBar title="Community rules" square />
            <div className="p-4 text-sm text-slate-700">
              Be respectful. No harassment, plagiarism, or sharing of exam content. Cite sources when possible.
            </div>
          </Card>*/}
          <Card square>
  <HeaderBar title="Trending Topics" square />

  <div className="p-3 space-y-2">
    {trendingTopics.length === 0 ? (
      <div className="text-xs text-slate-500">
        No trending topics yet.
      </div>
    ) : (
      trendingTopics.map((t) => (
        <button
          key={t.name}
          type="button"
          onClick={() => {
            setActiveTrendingTopic(t.name);
            setSelectedCategory("All");
            setSelectedTopic("All");
            setShowSavedOnly(false);
            setMyOnly(false);
          }}
          className={`w-full rounded-xl border px-3 py-2 text-left text-sm ${
            activeTrendingTopic === t.name
              ? "border-orange-500 bg-orange-50 text-orange-700"
              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          <div className="font-semibold">🔥 {t.name}</div>
          <div className="text-[11px] text-slate-500">
            {t.posts} posts • {t.comments} comments
          </div>
        </button>
      ))
    )}
  </div>
</Card>

          <Card square>
            <HeaderBar title="Academic Platforms' links" square />
            <div className="p-3 text-sm space-y-2 text-center">
              <Link
                to="/platform/global"
                className="inline-flex items-center justify-center w-full rounded px-3 py-2 border border-slate-200 hover:bg-slate-50"
              >
                Global Academic Platform
              </Link>

              <Link
  to="/platform/country"
  className="inline-flex items-center justify-center w-full rounded px-3 py-2 border border-slate-200 hover:bg-slate-50"
>
  Country Academic Platform
</Link>

              {!isLecturer && (
                <>
                  <Link
                    to="/marketplace"
                    className="inline-flex items-center justify-center w-full rounded px-3 py-2 border border-slate-200 hover:bg-slate-50"
                  >
                    Student Market Place
                  </Link>
                  <Link
                    to="/student-dashboard?tab=profile"
                    className="inline-flex items-center justify-center w-full rounded px-3 py-2 border border-slate-200 hover:bg-slate-50"
                  >
                    Back to dashboard
                  </Link>
                </>
              )}
            </div>
          </Card>

         {/* Normal Google Ad card */}
         {/*<GoogleSidebarAd />*/}
         <GoogleSidebarAd keepPlaceholder={false} />
         
         {/* Sticky Google Ad card */}
         <div
           className="sticky top-[160px] pt-2 overflow-hidden"
           style={{ maxHeight: "calc(100vh - 160px - 24px)" }} // 24px bottom gap
         >
           {/*<GoogleSidebarAd />*/}
           <GoogleSidebarAd keepPlaceholder={false} />
         </div>
        </aside>
      </main>

      <NotificationTray userId={user?.id} onOpenPost={scrollToPost} />

      <Lightbox img={preview} onClose={() => setPreview(null)} />
      {toast && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] bg-black/80 text-white text-sm px-4 py-2 rounded-full">
          {toast}
        </div>
      )}
    </div>
  );
}