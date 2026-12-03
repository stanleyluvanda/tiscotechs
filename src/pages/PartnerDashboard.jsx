// src/pages/PartnerDashboard.jsx
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { partnerAuthenticatedFetch } from "../lib/partnerAuthenticatedApi";
import { ScholarsAuthSession } from "../lib/scholarsAuthSession";
const CT_SCH = "SCHOLARSHIP", CT_FEL = "FELLOWSHIP", CT_FGA = "FUNDED_GRAD_ADMISSION";
const TYPES = [CT_SCH, CT_FEL, CT_FGA];
const PAGE_SIZE = 20;
const emptyPages = () => Object.fromEntries(TYPES.map(t => [t, 1]));
const emptyLists = () => Object.fromEntries(TYPES.map(t => [t, {items: [], total: 0}]));
function loadEmail() {
  try { const p = JSON.parse(localStorage.getItem("partnerAuth") || "null"); return String(p?.email || p?.username || p?.user || "").trim().toLowerCase(); } catch { return ""; }
}
function Modal({ open, onClose, title, children }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full max-w-3xl rounded-2xl bg-white shadow-xl border border-slate-200">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h3 className="text-lg font-semibold">{title}</h3>
          <button
            onClick={onClose}
            className="text-slate-500 hover:text-slate-700"
          >
            ✕
          </button>
        </div>
        <div className="p-4 overflow-y-auto" style={{ maxHeight: "70vh" }}>
          {children}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 px-4 py-3">
          <button
            onClick={onClose}
            className="rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function RichHtml({ html }) {
  return html ? <iframe title="Content preview" sandbox="" className="w-full h-56 border rounded" srcDoc={`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><style>body{font:14px system-ui;overflow-wrap:anywhere}</style>${String(html)}`} /> : null;
}
export default function PartnerDashboard() {
  const navigate = useNavigate();
  const [email, setEmail] = useState(loadEmail);
  const [lists, setLists] = useState(emptyLists);
  const [pages, setPages] = useState(emptyPages);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [q, setQ] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const generation = useRef(0);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewItem, setPreviewItem] = useState(null);
  const [previewKind, setPreviewKind] = useState(CT_SCH);
  function invalidate() {
    generation.current++;
    setLists(emptyLists()); setLoading(true); setPreviewOpen(false); setPreviewItem(null);
  }
  useEffect(() => {
    const changed = () => { invalidate(); setEmail(loadEmail()); setPages(emptyPages()); setRefresh(v => v+1); };
    const storage = e => { if (!e.key || e.key === "partnerAuth" || /session|token|auth|user/i.test(e.key)) changed(); };
    window.addEventListener("auth:changed", changed); window.addEventListener("user:updated", changed); window.addEventListener("storage", storage);
    return () => { generation.current++; window.removeEventListener("auth:changed", changed); window.removeEventListener("user:updated", changed); window.removeEventListener("storage", storage); };
  }, []);
  useEffect(() => {
    if (!email) { navigate("/partner/login", {replace:true}); return; }
    const controller = new AbortController();
    const version = ++generation.current;
    setLoading(true); setErr(""); setLists(emptyLists()); setPreviewOpen(false); setPreviewItem(null);
    const timer = setTimeout(async () => {
      try {
        const userId = await ScholarsAuthSession.getUserId();
        const token = await ScholarsAuthSession.getAccessToken();
        if (!userId || !token) throw new Error("Please log in again.");
        const entries = await Promise.all(TYPES.map(async type => {
          const params = new URLSearchParams({partnerEmail:email, contentType:type, status:statusFilter, q:q.trim(), page:String(pages[type]), pageSize:String(PAGE_SIZE)});
          const res = await partnerAuthenticatedFetch("/api/scholarships/partner/list?"+params, {signal:controller.signal});
          const data = await res.json();
          if (!Array.isArray(data.items) || !Number.isSafeInteger(data.total) || data.total < 0 || data.items.some(i => !i.id || i.contentType !== type || String(i.partnerEmail || "").trim().toLowerCase() !== email || typeof i.pendingRevision !== "boolean") || new Set(data.items.map(i=>i.id)).size !== data.items.length) throw new Error("Unexpected listing response.");
          return [type, data];
        }));
        if (controller.signal.aborted || version !== generation.current) return;
        if (loadEmail() !== email || await ScholarsAuthSession.getUserId() !== userId || await ScholarsAuthSession.getAccessToken() !== token) throw new Error("Session changed. Refresh and try again.");
        if (controller.signal.aborted || version !== generation.current) return;
        const next = Object.fromEntries(entries);
        const clamped = Object.fromEntries(TYPES.map(t => [t, Math.min(pages[t], Math.max(1, Math.ceil(next[t].total/PAGE_SIZE)))]));
        if (TYPES.some(t=>clamped[t] !== pages[t])) { setPages(clamped); return; }
        setLists(next);
      } catch(e) { if (!controller.signal.aborted && version === generation.current) { setLists(emptyLists()); setErr(e.message || "Unable to load listings."); } }
      finally { if (!controller.signal.aborted && version === generation.current) setLoading(false); }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); generation.current++; };
  }, [email, navigate, pages, q, statusFilter, refresh]);
  async function mutate(item, method) {
    if (lock.current || loading || err || loadEmail() !== email) return;
    if (method === "DELETE" && !window.confirm("Delete this item? This cannot be undone.")) return;
    lock.current = true; setBusy(true);
    const version = generation.current;
    try {
      const path = "/api/scholarships/"+encodeURIComponent(item.id)+(method === "PATCH" ? "/status" : "");
      await partnerAuthenticatedFetch(path, {method, ...(method === "PATCH" ? {headers:{"Content-Type":"application/json"}, body:JSON.stringify({status:"pending"})} : {})});
    } catch(e) { if (version === generation.current) window.alert(e.message || "Request failed."); }
    finally { lock.current=false; setBusy(false); if (version === generation.current) { invalidate(); setRefresh(v=>v+1); } }
  }
  function preview(kind,item) { setPreviewKind(kind); setPreviewItem(item); setPreviewOpen(true); }
  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <h1 className="text-2xl font-bold">Partner Dashboard</h1>

        <div className="flex flex-wrap items-center gap-2">
          {import.meta.env.DEV ? <span className="text-sm text-slate-500">Creation unavailable in isolated testing</span> : <>
          <Link
            to="/partner/submit-scholarship"
            className="rounded bg-blue-600 text-white px-4 py-2 text-sm font-semibold hover:bg-blue-700"
          >
            + Add Scholarship
          </Link>

          <Link
           to="/partner/submit-scholarship"
           className="rounded bg-violet-600 text-white px-4 py-2 text-sm font-semibold hover:bg-violet-700"
          >
           + Add Fellowship
          </Link>

          {/* If you already have a route for funded grad submission, keep it.
              If not, you can change this path later. */}
          <Link
            to="/partner/submit-funded-graduate-admission"
            className="rounded bg-slate-900 text-white px-4 py-2 text-sm font-semibold hover:bg-slate-800"
            title="Submit a university-funded graduate program opportunity"
          >
            + Add Funded Grad Program
          </Link>
          </>}
        </div>
      </div>

      <div className="mt-6 rounded-2xl bg-white shadow-sm border border-slate-200 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-slate-600">
            Signed in as <span className="font-medium">{email || "Unknown partner"}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              value={q}
              onChange={(e) => { invalidate(); setPages(emptyPages()); setQ(e.target.value); }}
              placeholder="Search my listings…"
              className="w-full sm:w-64 rounded border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={statusFilter}
              onChange={(e) => { invalidate(); setPages(emptyPages()); setStatusFilter(e.target.value); }}
              className="rounded border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="all">All statuses</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="archived">Archived</option>
              <option value="revision">Pending revision</option>
            </select>
          </div>
        </div>

        <button disabled={busy} onClick={() => { invalidate(); setRefresh(v=>v+1); }} className="mt-3 rounded border px-3 py-1 text-sm">Refresh</button>
        {loading ? <div className="py-12 text-center text-slate-600">Loading…</div> : err ? <div className="py-12 text-center text-red-600">{err}</div> : TYPES.map(type => {
          const {items,total} = lists[type];
          const funded = type === CT_FGA;
          const heading = funded ? "My Funded Graduate Programs" : type === CT_FEL ? "My Fellowships" : "My Scholarships";
          const publicPath = funded ? "/funded-graduate-admission/" : type === CT_FEL ? "/fellowship/" : "/scholarship/";
          const editPath = funded ? "/partner/submit-funded-graduate-admission" : "/partner/submit-scholarship";
          return <div key={type} className="mt-8">
            <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold text-slate-900">{heading}</h2><span className="text-xs text-slate-500">{total} item{total === 1 ? "" : "s"}</span></div>
            {!items.length ? <div className="py-8 text-center text-slate-600">No listings found.</div> : <div className="mt-3 overflow-x-auto"><table className="min-w-full text-sm"><thead><tr className="text-left border-b border-slate-200">{["Title",funded ? "University" : "Provider","Status","Deadline","Actions"].map(h=><th key={h} className="py-2 pr-3">{h}</th>)}</tr></thead><tbody>
              {items.map(it=><tr key={it.id} className="border-b border-slate-100">
                <td className="py-2 pr-3"><div className="font-medium">{it.title}</div><div className="text-slate-500">{it.country || "Multiple"} • {it.level || "—"}</div></td>
                <td className="py-2 pr-3">{it.provider}</td><td className="py-2 pr-3"><span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5">{it.status || "pending"}</span>{it.pendingRevision && <div className="mt-1 text-xs text-amber-700">Revision pending review</div>}</td><td className="py-2 pr-3">{it.deadline || "—"}</td>
                <td className="py-2 pr-3"><div className="flex flex-wrap gap-2">
                  <button disabled={busy} onClick={()=>preview(type,it)} className="rounded border border-slate-300 px-2 py-1 hover:bg-slate-50">Preview</button>
                  {!import.meta.env.DEV && it.status === "approved" && <Link to={publicPath+encodeURIComponent(it.id)} className="rounded border border-slate-300 px-2 py-1">View</Link>}
                  {!busy && ["pending","approved"].includes(it.status) && <Link to={editPath+"?editId="+encodeURIComponent(it.id)} className="rounded border border-blue-300 text-blue-700 px-2 py-1 hover:bg-blue-50">Edit</Link>}
                  {it.status === "archived" && <button disabled={busy} onClick={()=>mutate(it,"PATCH")} className="rounded border border-green-300 text-green-700 px-2 py-1">Unarchive</button>}
                  <button disabled={busy} onClick={()=>mutate(it,"DELETE")} className="rounded border border-red-300 text-red-700 px-2 py-1">Delete</button>
                </div></td></tr>)}
            </tbody></table></div>}
            <div className="mt-3 flex items-center justify-end gap-3 text-sm"><button disabled={busy || pages[type] <= 1} onClick={()=>{invalidate();setPages(p=>({...p,[type]:p[type]-1}));}} className="rounded border px-2 py-1 disabled:opacity-40">Previous</button><span>Page {pages[type]} of {Math.max(1,Math.ceil(total/PAGE_SIZE))}</span><button disabled={busy || pages[type]*PAGE_SIZE >= total} onClick={()=>{invalidate();setPages(p=>({...p,[type]:p[type]+1}));}} className="rounded border px-2 py-1 disabled:opacity-40">Next</button></div>
          </div>;
        })}
      </div>
      {/* Preview modal */}
      <Modal
        open={previewOpen && !loading && !err}
        onClose={() => { setPreviewOpen(false); setPreviewItem(null); }}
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

            {/*</div>{previewItem.description && (
              <section>
                <h4 className="text-base font-semibold">
                  {previewKind === CT_FGA ? "Program Description" : "Scholarship Description"}
                </h4>*/}
          {previewItem.description && (
  <section>
    <h4 className="text-base font-semibold">
      {previewKind === CT_FGA
        ? "Program Description"
        : previewKind === CT_FEL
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
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
