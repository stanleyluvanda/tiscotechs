import VerifiedLecturerBadge from "./account/VerifiedLecturerBadge.jsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchPostsPage, fetchCommentsPage, fetchRepliesPage } from "../lib/postsApi.js";

const VIEW = "academic-archive";
const linkClass = "text-xs font-medium text-blue-700 hover:underline disabled:opacity-50";

// Keep archive data independent of active posts, saved posts and all write paths.
function usePages(fetchPage, enabled = true) {
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const mounted = useRef(false);
  const busy = useRef(false);
  const started = useRef(false);
  const failedCursor = useRef(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const load = useCallback(async (pageCursor = null) => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setError(false);
    try {
      const result = await fetchPage(pageCursor);
      if (!mounted.current) return;
      setItems(previous => {
        const byId = new Map((pageCursor ? previous : []).map(item => [String(item.id), item]));
        for (const item of result.items || []) {
          if (item?.id) byId.set(String(item.id), item);
        }
        return Array.from(byId.values());
      });
      setCursor(result.cursor && result.cursor !== pageCursor ? result.cursor : null);
      setLoaded(true);
    } catch (err) {
      if (mounted.current) {
        failedCursor.current = pageCursor;
        setError(true);
      }
      console.error("Academic archive read failed", err);
    } finally {
      busy.current = false;
      if (mounted.current) setLoading(false);
    }
  }, [fetchPage]);

  useEffect(() => {
    if (enabled && !started.current) {
      started.current = true;
      load(null);
    }
  }, [enabled, load]);

  return { items, cursor, loading, loaded, error,
    more: () => load(cursor), retry: () => load(failedCursor.current) };
}

function PageControls({ page, label }) {
  return (
    <div className="py-2 text-center text-sm">
      {page.loading ? <span className="text-slate-500">Loading…</span> : page.error ? (
        <div role="alert" className="space-y-1">
          <p className="text-slate-600">Unable to load {label.toLowerCase()}.</p>
          <button type="button" className={linkClass} onClick={page.retry}>Try again</button>
        </div>
      ) : page.cursor ? (
        <button type="button" className="rounded-full border border-blue-200 bg-white px-4 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50" onClick={page.more}>
          Load more {label.toLowerCase()}
        </button>
      ) : null}
    </div>
  );
}

// The existing read-more renderer accepts HTML. Restrict archive markup to
// ordinary content elements; never pass stored scripts or event handlers to it.
const CONTENT_TAGS = new Set([
  "P", "DIV", "SPAN", "BR", "STRONG", "B", "EM", "I", "U", "S", "DEL",
  "SUB", "SUP", "UL", "OL", "LI", "BLOCKQUOTE", "PRE", "CODE",
  "H1", "H2", "H3", "H4", "H5", "H6", "HR", "A", "IMG",
  "TABLE", "THEAD", "TBODY", "TR", "TH", "TD"
]);
const DROP_TAGS = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "SVG", "TEMPLATE", "NOSCRIPT", "FORM"]);
function safeUrl(value, imageOnly = false) {
  const url = String(value || "").trim();
  if (/^https?:\/\//i.test(url)) return url;
  if (/^data:image\/(?:png|jpeg|jpg|gif|webp|bmp|avif);base64,/i.test(url)) return url;
  if (!imageOnly && /^data:(?:application\/(?:pdf|zip|octet-stream|msword|vnd\.[a-z0-9.+-]+)|text\/(?:plain|csv));base64,/i.test(url)) return url;
  return "";
}
function safeHtml(html, text) {
  const clean = document.createElement("div");
  if (!html) {
    clean.textContent = String(text || "");
    return clean.innerHTML.replace(/\r?\n/g, "<br>");
  }
  const parsed = new DOMParser().parseFromString(String(html), "text/html");
  function copy(node, parent) {
    if (node.nodeType === 3) {
      parent.appendChild(document.createTextNode(node.textContent || ""));
      return;
    }
    if (node.nodeType !== 1 || DROP_TAGS.has(node.tagName)) return;
    if (!CONTENT_TAGS.has(node.tagName)) {
      for (const child of node.childNodes) copy(child, parent);
      return;
    }
    const next = document.createElement(node.tagName.toLowerCase());
    if (node.tagName === "A") {
      const href = safeUrl(node.getAttribute("href"));
      if (href) {
        next.setAttribute("href", href);
        next.setAttribute("target", "_blank");
        next.setAttribute("rel", "noopener noreferrer");
      }
    } else if (node.tagName === "IMG") {
      const src = safeUrl(node.getAttribute("src"), true);
      if (!src) return;
      next.setAttribute("src", src);
      next.setAttribute("alt", node.getAttribute("alt") || "");
      next.setAttribute("loading", "lazy");
    }
    for (const child of node.childNodes) copy(child, next);
    parent.appendChild(next);
  }
  for (const node of parsed.body.childNodes) copy(node, clean);
  return clean.innerHTML;
}
function attachments(item) {
  const byUrl = new Map();
  for (const a of [...(Array.isArray(item.attachments) ? item.attachments : []),
    ...(Array.isArray(item.images) ? item.images : []),
    ...(Array.isArray(item.files) ? item.files : [])]) {
    if (!a) continue;
    const url = safeUrl(a.dataUrl || a.url || a.href || a.thumb);
    if (!url || byUrl.has(url)) continue;
    const mime = a.mime || (a.type === "image" ? "image/*" : a.type) || "application/octet-stream";
    byUrl.set(url, { ...a, id: a.id || a.key || url,
      name: a.fileName || a.name || "Attachment", type: mime, mime,
      dataUrl: url, url });
  }
  return Array.from(byUrl.values());
}
function Header({ item, ui }) {
  const { Avatar, RolePill } = ui;
  const former = item.authorAnonymized === true;
  const name = former ? "Former Member" : String(item.authorName || (typeof item.author === "string" ? item.author : "") || "Member");
  const title = former ? "" : item.authorTitle || "";
  const photo = former ? "" : safeUrl(item.authorPhoto || item.authorAvatarUrl, true);
  const created = new Date(item.createdAt);
  const displayName = title && !name.startsWith(title + " ") ? title + " " + name : name;
  return (
    <div className="flex items-start gap-2">
      <Avatar url={photo} name={displayName} anonymized={former} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold text-slate-900">{displayName}</span>
          <VerifiedLecturerBadge record={item} hidden={former} />
          {!former && <RolePill role={item.authorRole || item.role || item.authorType} title={title} />}
          <time className="text-xs text-slate-500">{Number.isFinite(created.getTime()) ? created.toLocaleDateString() : ""}</time>
        </div>
        {!former && <div className="mt-0.5 text-xs text-slate-600">{[item.authorProgram, item.authorUniversity].filter(Boolean).join(" • ")}</div>}
      </div>
    </div>
  );
}
function Content({ item, ui, lines = 3 }) {
  const { HTMLReadMore, AttachmentStrip, onPreview } = ui;
  const html = useMemo(() => safeHtml(item.bodyHtml || item.html, item.text), [item.bodyHtml, item.html, item.text]);
  const atts = useMemo(() => attachments(item), [item]);
  return (
    <div className="mt-2 min-w-0 break-words">
      <HTMLReadMore html={html} lines={lines} />
      <AttachmentStrip atts={atts} onPreview={onPreview} />
    </div>
  );
}
function ArchiveComment({ comment, postId, ui }) {
  const [open, setOpen] = useState(false);
  const fetchPage = useCallback(async cursor => {
    const r = await fetchRepliesPage({ postId, commentId: comment.id, cursor, limit: 5, view: VIEW });
    return { items: r.replies, cursor: r.cursor };
  }, [postId, comment.id]);
  const page = usePages(fetchPage, open);
  const replyCount = Math.max(0, Number(comment.replyCount) || 0);
  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <Header item={comment} ui={ui} />
      <Content item={comment} ui={ui} />
      <button type="button" aria-expanded={open} className={linkClass + " mt-2"} onClick={() => setOpen(v => !v)}>
        {open ? "Hide replies" : replyCount ? "View replies (" + replyCount + ")" : "View replies"}
      </button>
      {open && (
        <div className="mt-2 space-y-3 border-l border-slate-200 pl-3">
          {page.items.map(reply => (
            <div key={reply.id} className="rounded-lg bg-white p-2">
              <Header item={reply} ui={ui} />
              <Content item={reply} ui={ui} />
            </div>
          ))}
          {page.loaded && !page.items.length && !page.cursor && !page.error && <p className="text-xs text-slate-500">No replies.</p>}
          <PageControls page={page} label="replies" />
        </div>
      )}
    </div>
  );
}
function ArchivePost({ post, ui }) {
  const { Card } = ui;
  const [open, setOpen] = useState(false);
  const fetchPage = useCallback(async cursor => {
    const r = await fetchCommentsPage({ postId: post.id, cursor, limit: 10, view: VIEW });
    return { items: r.comments, cursor: r.cursor };
  }, [post.id]);
  const page = usePages(fetchPage, open);
  const count = Math.max(0, Number(post.commentCount) || 0);
  return (
    <Card className="p-0">
      <div className="p-3 sm:p-4">
        <Header item={post} ui={ui} />
        <div className="my-2 flex flex-wrap justify-center gap-2">
          {post.category && (
            <button
              type="button"
              onClick={() => ui.onFilterTopic(post.category, "All")}
              className="inline-flex items-center gap-1 rounded-full bg-purple-50 px-3 py-1 text-xs font-semibold text-purple-700 hover:bg-purple-100 hover:underline"
            >
              <span>{ui.getTopicIcon(post.category)}</span>
              <span>{post.category}</span>
            </button>
          )}

          {post.topic && (
            <button
              type="button"
              onClick={() => ui.onFilterTopic(post.category, post.topic)}
              className="rounded-full bg-purple-50 px-3 py-1 text-xs font-semibold text-purple-700 hover:bg-purple-100 hover:underline"
            >
              {post.topic}
            </button>
          )}
        </div>
        <h3 className="text-lg font-semibold text-slate-900">{post.title || "(No title)"}</h3>
        <Content item={post} ui={ui} />
        <div className="mt-3 border-t border-slate-100 pt-2">
          <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)} className="flex items-center gap-2 rounded px-2 py-1 text-sm text-slate-600 hover:bg-slate-50">
            {open ? "Hide comments" : "View comments (" + count + ")"}
          </button>
          {open && (
            <div className="mt-2 space-y-2">
              {page.items.map(comment => <ArchiveComment key={comment.id} comment={comment} postId={post.id} ui={ui} />)}
              {page.loaded && !page.items.length && !page.cursor && !page.error && <p className="text-sm text-slate-500">No comments.</p>}
              <PageControls page={page} label="comments" />
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

export default function AcademicArchiveFeed({ scope, university, category, topic, query,
  trendingTopic, myOnly, userId, ui }) {
  // Identical scoped GET parameters use the existing CloudFront cache shared by users.
  const fetchPage = useCallback(async cursor => {
    const r = await fetchPostsPage({ scope, limit: 20, cursor, withThread: false, view: VIEW });
    return { items: r.posts, cursor: r.cursor };
  }, [scope]);
  const page = usePages(fetchPage, true);
  const needle = String(query || "").trim().toLowerCase();
  const visible = page.items
    .filter(p => university === undefined || p.university === university)
    .filter(p => !myOnly || (p.authorAnonymized !== true && userId && String(p.authorId || "").trim() === userId))
    .filter(p => !trendingTopic || p.topic === trendingTopic)
    .filter(p => myOnly || trendingTopic || category === "All" || p.category === category)
    .filter(p => myOnly || trendingTopic || topic === "All" || p.topic === topic)
    .filter(p => !needle || [p.title, p.bodyHtml, p.html, p.text].some(v => String(v || "").toLowerCase().includes(needle)))
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));

  const archiveTopicLabel =
    trendingTopic ||
    (topic !== "All"
      ? topic
      : category !== "All"
        ? category
        : "All Topics/Fields");

  const archiveCommentTotal = visible.reduce(
    (sum, p) => sum + Math.max(
      0,
      Number(p.threadItemCount) || 0,
      (Number(p.commentCount) || Number(p.commentsCount) || 0) +
        (Number(p.replyCount) || 0),
      Array.isArray(p.comments) ? p.comments.length : 0
    ), 0
  );

  return (
    <div className="min-w-0 flex flex-col gap-3">
      <div className="-mb-2 rounded-none sm:rounded-lg border border-blue-100 bg-blue-50 px-4 py-1.5 shadow-sm">
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] sm:grid-cols-[110px_1fr_110px] items-center gap-2">

          <div className="text-left text-xs sm:text-sm font-semibold text-slate-600 whitespace-nowrap">
            Posts ({visible.length})
          </div>

          <div className="flex items-center justify-center gap-2 min-w-0 text-sm sm:text-base font-bold text-blue-700">
            <span aria-hidden="true">
              {category !== "All"
                ? ui.getTopicIcon(category)
                : "📚"}
            </span>
            <span className="truncate">
              {archiveTopicLabel}
            </span>
          </div>

          <div
            className="inline-flex items-center justify-end gap-1 text-xs sm:text-sm font-semibold text-slate-600"
            title="Total comments and replies in loaded posts"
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
                a8.48 8.48 0 0 1 8 8v.5z" />
            </svg>
            <span className="sr-only">Total comments: </span>
            <span>{archiveCommentTotal}</span>
          </div>

        </div>
      </div>
      {visible.map(post => <ArchivePost key={post.id} post={post} ui={ui} />)}
      {page.loaded && !visible.length && !page.error && (
        <ui.Card>
          <div className="p-4 text-center text-sm text-slate-600">
            {page.cursor ? "No matching posts on this page. Load more previous posts below." : "No archived posts match this view."}
          </div>
        </ui.Card>
      )}
      <PageControls page={page} label="previous posts" />
    </div>
  );
}
