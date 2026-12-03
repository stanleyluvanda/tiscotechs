// src/pages/AdminScholarshipList.jsx
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { AdminAuthSession } from "../lib/adminAuthSession.js";
import useNoIndex from "../lib/useNoIndex";

const CT_SCH = "SCHOLARSHIP";
const CT_FEL = "FELLOWSHIP";

/* ---- Viewport-contained preview and revision modal ---- */
function Modal({ open, onClose, title, children, actions }) {
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [open]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 flex items-center justify-center p-3 sm:p-6" style={{ zIndex: 2147483000 }}>
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={title}
        className="relative flex flex-col w-full max-w-5xl min-h-0 overflow-hidden rounded-2xl bg-white shadow-xl border border-slate-200"
        style={{ maxHeight: "calc(100dvh - 48px)" }}>
        <div className="shrink-0 flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <h3 className="text-lg font-semibold break-words">{title}</h3>
          <button type="button" aria-label="Close dialog" onClick={onClose} className="shrink-0 text-slate-500 hover:text-slate-700">✕</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">{children}</div>
        <div className="shrink-0 flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-white px-5 py-3">
          <button type="button" onClick={onClose} className="rounded border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50">Close</button>
          {actions}
        </div>
      </div>
    </div>, document.body
  );
}

// Render rich content in an isolated frame without scripts or network access.
function RichHtml({ html }) {
  if (!html) return null;
  return <iframe title="Content preview" sandbox="" className="w-full h-56 border rounded"
    srcDoc={`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><style>body{font:14px system-ui;overflow-wrap:anywhere}</style>${String(html)}`} />;
}
function RevisionRichHtml({ html }) {
  if (!html) return null;
  const allowed = new Set(["P", "DIV", "SPAN", "BR", "UL", "OL", "LI", "STRONG", "B", "EM", "I", "U", "S", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "PRE", "CODE", "A"]);
  const template = document.createElement("template");
  template.innerHTML = String(html);
  function render(node, key) {
    if (node.nodeType === 3) return node.textContent;
    if (node.nodeType !== 1 || !allowed.has(node.tagName)) return null;
    const Tag = node.tagName === "A" ? "span" : node.tagName.toLowerCase();
    if (Tag === "br") return <br key={key} />;
    return <Tag key={key}>{Array.from(node.childNodes).map(render)}</Tag>;
  }
  return <div className="prose-sm max-w-none break-words">{Array.from(template.content.childNodes).map(render)}</div>;
}
const richFields = new Set(["description", "eligibility", "benefits", "howToApply", "additionalInformation"]);
const revisionLabels = { title: "Title", provider: "University / Provider", country: "Country", level: "Academic Level", field: "Field of Study", fundingType: "Funding Type", deadline: "Deadline", link: "Provider URL", partnerApplyUrl: "Application URL", description: "Description", eligibility: "Eligibility", youtubeUrl: "YouTube Video", benefits: "Funding Benefits", howToApply: "How to Apply", additionalInformation: "Additional Information", amount: "Funding Amount", notes: "Internal Notes", imageUrl: "Banner URL", imageData: "Banner Data", providerLogoUrl: "Provider Logo URL", providerLogoData: "Provider Logo Data" };
function RevisionValue({ field, value }) {
  if (richFields.has(field)) return value ? <RevisionRichHtml html={value} /> : <span>—</span>;
  return <div className="whitespace-pre-wrap break-words text-sm [overflow-wrap:anywhere]">{Array.isArray(value) ? value.join(", ") : String(value ?? "—")}</div>;
}
async function adminJson(path, options = {}) {
  const response = await AdminAuthSession.authenticatedFetch(path, options);
  return response.json();
}
const listingPath = id => `/api/scholarships/${encodeURIComponent(id)}`;
async function fetchType(contentType, q, status, signal) {
  const items = [];
  let page = 1;
  while (true) {
    const params = new URLSearchParams({contentType, q, status, page: String(page), pageSize: "100"});
    const data = await adminJson(`/api/scholarships/admin/list?${params}`, {signal});
    if (!Array.isArray(data.items) || !Number.isSafeInteger(data.total) || data.total < 0 || data.items.some(x => x.contentType !== contentType || !x.id)) throw new Error("Invalid listing response.");
    items.push(...data.items);
    if (items.length >= data.total) break;
    if (data.items.length !== 100) throw new Error("Listings changed during retrieval. Please refresh.");
    page++;
  }
  if (new Set(items.map(x => String(x.id))).size !== items.length) throw new Error("Listings changed during retrieval. Please refresh.");
  return items;
}

function num(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
}

function orgLabel(item) {
  return (
    item?.orgName ||
    item?.organization ||
    item?.university ||
    item?.provider ||
    item?.partnerName ||
    item?.partnerEmail ||
    item?.postedByEmail ||
    "Unknown"
  );
}

function isExpiredByDeadline(deadline) {
  const d = String(deadline || "").trim();
  if (!d) return false;

  let ts = Date.parse(d);

  if (!Number.isFinite(ts) && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
    ts = Date.parse(`${d}T23:59:59`);
  }
  if (!Number.isFinite(ts)) return false;

  return ts < Date.now();
}

function typeLabel(item) {
  return String(item?.contentType || CT_SCH).toUpperCase() === CT_FEL
    ? "Fellowship"
    : "Scholarship";
}

function publicViewPath(item) {
  return String(item?.contentType || CT_SCH).toUpperCase() === CT_FEL
    ? `/fellowship/${item.id}`
    : `/scholarship/${item.id}`;
}

export default function AdminScholarshipList() {
  useNoIndex();

  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("pending");
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewItem, setPreviewItem] = useState(null);

  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(null);
  const [revisionError, setRevisionError] = useState("");
  const [revisionLoading, setRevisionLoading] = useState(false);
  const [revisionItem, setRevisionItem] = useState(null);
  const lock = useRef(false);
  const revisionRequest = useRef(null);
  const sessionEpoch = useRef(0);

  useEffect(() => {
    function reset() {
      sessionEpoch.current++;
      revisionRequest.current?.abort();
      setItems([]); setTotal(0); setPreviewOpen(false); setPreviewItem(null);
      setRevisionItem(null); setRevision(null); setRevisionLoading(false);
      setRefresh(x => x + 1);
    }
    window.addEventListener(AdminAuthSession.SESSION_EVENT, reset);
    return () => { window.removeEventListener(AdminAuthSession.SESSION_EVENT, reset); revisionRequest.current?.abort(); sessionEpoch.current++; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const epoch = sessionEpoch.current;
    setLoading(true); setErr(""); setItems([]); setTotal(0);
    const timer = setTimeout(async () => {
      try {
        const results = await Promise.all([CT_SCH, CT_FEL].map(type => fetchType(type, q, status, controller.signal)));
        const merged = results.flat().sort((a,b) => Number(b.createdAt || 0) - Number(a.createdAt || 0) || String(b.id).localeCompare(String(a.id)));
        if (!controller.signal.aborted && epoch === sessionEpoch.current) {
          setItems(merged); setTotal(merged.length);
          setPage(p => Math.min(p, Math.max(1, Math.ceil(merged.length / pageSize))));
        }
      } catch (e) {
        if (!controller.signal.aborted && epoch === sessionEpoch.current) setErr(e.message || "Failed to load");
      } finally {
        if (!controller.signal.aborted && epoch === sessionEpoch.current) setLoading(false);
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [q, status, refresh]);

  const pagedItems = useMemo(() => items.slice((page-1)*pageSize, page*pageSize), [items,page]);
  const totalPages = Math.max(1, Math.ceil(total/pageSize));

  async function mutate(path, method, body, onSuccess) {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    const epoch = sessionEpoch.current;
    try {
      await adminJson(path, {method, ...(body === undefined ? {} : {body: JSON.stringify(body)})});
      if (epoch === sessionEpoch.current) { onSuccess?.(); setRefresh(x => x+1); }
    } catch (e) {
      if (epoch === sessionEpoch.current) {
        alert(e.message || "Request failed");
        if (e.status === 409 || e.status === 404) { setRevision(null); setRevisionItem(null); setRefresh(x => x+1); }
      }
    } finally { lock.current = false; setBusy(false); }
  }
  function setStatusAction(id, next) {
    if (confirm(`Change the original listing status to ${next}?`)) return mutate(listingPath(id), "PUT", {status: next});
  }
  function setFeaturedAction(id, featuredLevel) {
    return mutate(listingPath(id), "PUT", {featured: featuredLevel !== "STANDARD", featuredLevel});
  }
  function remove(id) {
    if (confirm("Permanently delete this listing?")) return mutate(listingPath(id), "DELETE");
  }
  function closeRevision() {
    if (lock.current) return;
    revisionRequest.current?.abort(); setRevisionItem(null); setRevision(null); setRevisionLoading(false);
  }
  async function review(s) {
    revisionRequest.current?.abort();
    const controller = new AbortController(); revisionRequest.current = controller;
    const epoch = sessionEpoch.current;
    setRevisionItem(s); setRevision(null); setRevisionError(""); setRevisionLoading(true);
    try {
      const data = await adminJson(`${listingPath(s.id)}/admin-revision`, {signal: controller.signal});
      if (data.ok !== true || String(data.listingId) !== String(s.id) || data.contentType !== s.contentType || !Number.isSafeInteger(data.revision) || !data.approvedItem || !data.proposedItem || !data.changes || typeof data.changes !== "object" || !Object.keys(data.changes).length) throw new Error("Invalid revision response.");
      if (!controller.signal.aborted && epoch === sessionEpoch.current) setRevision(data);
    } catch(e) {
      if (!controller.signal.aborted && epoch === sessionEpoch.current) setRevisionError(e.message || "Unable to load revision.");
    } finally { if (!controller.signal.aborted && epoch === sessionEpoch.current) setRevisionLoading(false); }
  }
  function decide(action) {
    if (!revision || !revisionItem || (action === "approve" && revision.baseMatches !== true)) return;
    if (!confirm(`${action === "approve" ? "Approve" : "Reject"} the proposed revision?`)) return;
    return mutate(`${listingPath(revisionItem.id)}/admin-revision`, "PUT", {revision: revision.revision, action}, () => {setRevision(null); setRevisionItem(null);});
  }

  function preview(s) {
    setPreviewItem(s);
    setPreviewOpen(true);
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <style>{`
        .prose-sm ul { list-style: disc; padding-left: 1.25rem; margin: 0.5rem 0 0.75rem; }
        .prose-sm ol { list-style: decimal; padding-left: 1.25rem; margin: 0.5rem 0 0.75rem; }
        .prose-sm li { display: list-item; margin: 0.25rem 0; }
        .prose-sm p { margin: 0.5rem 0; }
        .prose-sm a { text-decoration: underline; }
      `}</style>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Admin · Scholarships</h1>

      </div>

      <div className="mt-4 flex flex-wrap gap-3 items-center">
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Search by title, provider, country…"
          className="w-full md:w-80 border border-slate-300 rounded px-3 py-2 text-sm"
        />
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="border border-slate-300 rounded px-3 py-2 text-sm"
          title="Filter by status"
        >
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="revision">Pending Revisions</option>
          <option value="archived">Archived</option>
          <option value="all">All</option>
        </select>
      </div>

      <button disabled={busy || loading} onClick={() => setRefresh(x => x+1)} className="mt-3 border rounded px-3 py-1 text-sm">Refresh</button>
      {loading && <div className="mt-6 text-slate-600">Loading…</div>}
      {err && <div className="mt-6 text-red-600">Error: {err}</div>}
      {!loading && !err && pagedItems.length === 0 && (
        <div className="mt-6 text-slate-600">No results.</div>
      )}

      <ul className="mt-6 grid gap-3">
        {(!loading && !err ? pagedItems : []).map((s) => (
          <li key={s.id} className="border border-slate-200 rounded-lg p-4 bg-white">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-lg font-semibold">{s.title}</div>
                <div className="text-sm text-slate-600">
                  {s.provider}
                  {s.country ? ` • ${s.country}` : ""}
                  {s.level ? ` • ${s.level}` : ""}
                  {s.field ? ` • ${s.field}` : ""}
                  {s.fundingType
                    ? ` • ${Array.isArray(s.fundingType) ? s.fundingType.join(", ") : s.fundingType}`
                    : ""}
                </div>

                <div className="mt-1 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full border text-slate-700">
                      Status: <b>{s.status || "pending"}</b>
                    </span>
                    {s.pendingRevision === true && <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-amber-800">Revision Pending</span>}

                    <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700 whitespace-nowrap">
                      Type: {typeLabel(s)}
                    </span>
                    <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 whitespace-nowrap">
    Promotion: {s.featuredLevel || "STANDARD"}
  </span>

                    {s.deadline ? (
                      <span className="text-slate-500 whitespace-nowrap">
                        Deadline: {s.deadline}
                      </span>
                    ) : null}

                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700 whitespace-nowrap">
                      Views: {num(s?.views)}
                    </span>
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700 whitespace-nowrap">
                      Apply: {num(s?.applyClicks)}
                    </span>
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700 whitespace-nowrap">
                      Website: {num(s?.websiteClicks)}
                    </span>

                    <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] text-indigo-800 max-w-full truncate">
                      Org: {orgLabel(s)}
                    </span>

                    {isExpiredByDeadline(s?.deadline) ? (
                      <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 whitespace-nowrap">
                        Expired
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-end gap-2">
                {s.pendingRevision === true && <button disabled={busy} onClick={() => review(s)} className="border border-amber-400 rounded px-3 py-1.5 text-sm text-amber-800">Review Revision</button>}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => preview(s)}
                    className="text-sm border border-slate-300 rounded px-3 py-1.5 hover:bg-slate-50"
                  >
                    Preview
                  </button>

                  <Link
                    to={publicViewPath(s)}
                    className="text-sm border border-slate-300 rounded px-3 py-1.5 hover:bg-slate-50"
                  >
                    View
                  </Link>



                  <button
                    disabled={busy || false}
                    onClick={() => remove(s.id)}
                    className="text-sm border border-red-300 text-red-700 rounded px-3 py-1.5 hover:bg-red-50"
                  >
                    Delete
                  </button>
                </div>

                <div className="flex gap-2">
                  <button
                    disabled={busy || s.pendingRevision === true}
                    onClick={() => setStatusAction(s.id, "approved")}
                    className="text-xs border border-green-300 text-green-700 rounded px-2 py-1 hover:bg-green-50"
                  >
                    Approve
                  </button>
                  <button
                    disabled={busy || s.pendingRevision === true}
                    onClick={() => setStatusAction(s.id, "rejected")}
                    className="text-xs border border-amber-300 text-amber-700 rounded px-2 py-1 hover:bg-amber-50"
                  >
                    Reject
                  </button>
                  <button
                    disabled={busy || s.pendingRevision === true}
                    onClick={() => setStatusAction(s.id, "pending")}
                    className="text-xs border border-slate-300 text-slate-700 rounded px-2 py-1 hover:bg-slate-50"
                  >
                    Mark Pending
                  </button>
                </div>

                <div className="flex gap-2">
  <button
    disabled={busy || s.pendingRevision === true}
                    onClick={() => setFeaturedAction(s.id, "STANDARD")}
    className="text-xs border border-slate-300 text-slate-700 rounded px-2 py-1 hover:bg-slate-50"
  >
    Standard
  </button>

  <button
    disabled={busy || s.pendingRevision === true}
                    onClick={() => setFeaturedAction(s.id, "FEATURED")}
    className="text-xs border border-blue-300 text-blue-700 rounded px-2 py-1 hover:bg-blue-50"
  >
    Featured
  </button>

  <button
    disabled={busy || s.pendingRevision === true}
                    onClick={() => setFeaturedAction(s.id, "PREMIUM_FEATURED")}
    className="text-xs border border-purple-300 text-purple-700 rounded px-2 py-1 hover:bg-purple-50"
  >
    Premium
  </button>
</div>




              </div>
            </div>
          </li>
        ))}
      </ul>

      {totalPages > 1 && (
        <div className="mt-6 flex items-center justify-center gap-2">
          <button
            className="px-3 py-1.5 text-sm rounded border border-slate-300 disabled:opacity-50"
            disabled={loading || busy || page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Prev
          </button>
          <div className="text-sm text-slate-600">
            Page {page} of {totalPages}
          </div>
          <button
            className="px-3 py-1.5 text-sm rounded border border-slate-300 disabled:opacity-50"
            disabled={loading || busy || page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Next
          </button>
        </div>
      )}

      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={previewItem ? previewItem.title : "Preview"}
      >
        {previewItem ? (
          <div className="space-y-6">
            <div className="text-sm text-slate-600">
              <span className="font-medium">{previewItem.provider}</span>
              {previewItem.country ? ` • ${previewItem.country}` : ""}
              {previewItem.level ? ` • ${previewItem.level}` : ""}
              {previewItem.field ? ` • ${previewItem.field}` : ""}
            </div>

            {previewItem.description && (
              <section>
                <h4 className="text-base font-semibold">
                  {String(previewItem?.contentType || CT_SCH).toUpperCase() === CT_FEL
                    ? "Fellowship Description"
                    : "Scholarship Description"}
                </h4>
                <div className="mt-2">
                  <RichHtml html={previewItem.description} />
                </div>
              </section>
            )}

            {previewItem.eligibility && (
              <section>
                <h4 className="text-base font-semibold">Eligibility</h4>
                <div className="mt-2">
                  <RichHtml html={previewItem.eligibility} />
                </div>
              </section>
            )}

            {previewItem.benefits && (
              <section>
                <h4 className="text-base font-semibold">Benefits</h4>
                <div className="mt-2">
                  <RichHtml html={previewItem.benefits} />
                </div>
              </section>
            )}

            {previewItem.howToApply && (
              <section>
                <h4 className="text-base font-semibold">How to Apply</h4>
                <div className="mt-2">
                  <RichHtml html={previewItem.howToApply} />
                </div>
              </section>
            )}

            {previewItem.notes ? (
              <section>
                <h4 className="text-base font-semibold">Notes (internal)</h4>
                <div className="mt-2 text-sm text-slate-700 whitespace-pre-wrap">
                  {previewItem.notes}
                </div>
              </section>
            ) : null}
          </div>
        ) : null}
      </Modal>
      <Modal open={Boolean(revisionItem)} onClose={closeRevision} title="Review proposed revision" actions={revision && <>
            <button disabled={busy || revision.baseMatches !== true} onClick={() => decide("approve")} className="border rounded px-3 py-2 text-green-700 disabled:opacity-50">Approve Revision</button>
            <button disabled={busy} onClick={() => decide("reject")} className="border rounded px-3 py-2 text-red-700 disabled:opacity-50">Reject Revision</button>
        </>}>
        {revisionLoading && <p>Loading revision…</p>}
        {revisionError && <p className="text-red-700">{revisionError}</p>}
        {revision && <div className="space-y-4">
          <p className="text-sm">{revisionItem?.title} — Original listing remains approved until a revision is approved.</p>
          {revision.baseMatches !== true && <p className="text-red-700">The original listing has changed. Approval is unavailable.</p>}
          {Object.keys(revision.changes).map(field => <section key={field} className="border border-slate-200 rounded-lg p-3">
            <h4 className="font-semibold mb-3">{revisionLabels[field] || field}</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="min-w-0 rounded-lg bg-slate-50 p-3 [overflow-wrap:anywhere]"><div className="text-xs font-semibold text-slate-600 mb-2">Currently approved</div><RevisionValue field={field} value={revision.approvedItem[field]} /></div>
              <div className="min-w-0 rounded-lg bg-amber-50 p-3 [overflow-wrap:anywhere]"><div className="text-xs font-semibold text-amber-900 mb-2">Proposed changes</div><RevisionValue field={field} value={revision.proposedItem[field]} /></div>
            </div>
          </section>)}

        </div>}
      </Modal>
    </div>
  );
}