// src/pages/PartnerSubmitScholarship.jsx
import { useEffect, useMemo, useRef, useState } from "react";
import { REGIONS } from "../data/regions";
import { FIELDS_OF_STUDY } from "../data/fieldsOfStudy";
import Quill from "quill";
import "quill/dist/quill.snow.css";
import { Link, useSearchParams } from "react-router-dom";
import { partnerAuthenticatedFetch } from "../lib/partnerAuthenticatedApi";
const ISOLATED_TEST = import.meta.env.DEV && window.location.origin === "http://localhost:5176";
const SizeStyle = Quill.import("attributors/style/size");

SizeStyle.whitelist = [
  "small",
  "large",
  "huge",
];

Quill.register(SizeStyle, true);

// Normalize API base (empty string if not set) and strip trailing slashes
// IMPORTANT: Partner scholarship submission must hit the Scholarships API.
const API_BASE = (
  import.meta.env.VITE_SCHOLARSHIPS_API_BASE ||
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE ||
  ""
).replace(/\/+$/, "");

function isCloudfrontUrl(u = "") {
  return /^https:\/\/[^/]+\.cloudfront\.net\//i.test(String(u || ""));
}

/** Accept multiple backend response field names without breaking existing backend */
function pickCloudfrontUrl(obj) {
  if (!obj || typeof obj !== "object") return "";
  return (
    obj.cloudfrontUrl ||
    obj.cloudFrontUrl ||
    obj.publicUrl ||
    obj.url ||
    obj.cdnUrl ||
    obj.cdnURL ||
    obj.location ||
    ""
  );
}

async function getUploadUrl({ fileName, contentType }) {
  if (!API_BASE) throw new Error("Missing API_BASE (VITE_SCHOLARSHIPS_API_BASE).");

  /*const res = await fetch(`${API_BASE}/api/scholarships/upload-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName, contentType }),
  });*/

  const res = await partnerAuthenticatedFetch("/api/scholarships/partner/upload-url", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ fileName, contentType }),
});

  const txt = await res.text();
  if (!res.ok) throw new Error(`upload-url HTTP ${res.status}: ${txt}`);

  let j = {};
  try {
    j = JSON.parse(txt);
  } catch {
    // keep {}
  }

  const uploadUrl = j.uploadUrl;
  const publicUrl = pickCloudfrontUrl(j);

  if (!uploadUrl || !publicUrl) {
    throw new Error(`upload-url response missing fields. Got: ${txt}`);
  }

  return { uploadUrl, publicUrl };
}

async function putFileToS3(uploadUrl, file) {
  const put = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": file.type },
    body: file,
  });
  if (!put.ok) {
    const txt = await put.text().catch(() => "");
    throw new Error(`PUT upload failed HTTP ${put.status}: ${txt}`);
  }
}

async function importHostedUrlToCloudfront(url) {
  if (!API_BASE) throw new Error("Missing API_BASE.");

  /*const res = await fetch(`${API_BASE}/api/scholarships/import-image`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });*/
  /*const res = await partnerAuthenticatedFetch("/api/scholarships/import-image", {*/
  const res = await partnerAuthenticatedFetch("/api/scholarships/partner/import-image", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ url }),
});

  const txt = await res.text();
  if (!res.ok) throw new Error(`import-image HTTP ${res.status}: ${txt}`);

  let j = {};
  try {
    j = JSON.parse(txt);
  } catch {
    // keep {}
  }

  const cf = pickCloudfrontUrl(j);
  if (!cf) throw new Error(`import-image 200 OK but no CloudFront URL. Got: ${txt}`);

  // normalize
  return { ...j, cloudfrontUrl: cf };
}

/** Match the same values you filter on in Scholarship.jsx */
const LEVEL_OPTIONS = [
  "Undergraduate",
  "Masters",
  "PhD",
  "PostDoctoral Research",
  "Postdoctoral Fellowships",
  "Research Fellowship",
  "Research",
  "Undergraduate / Masters",
  "Masters / PhD",
  "Non-Degree"
];

/** Standardized funding choices (same vocabulary your filters expect) */
const FUNDING_OPTIONS = [
  "Full Funding",
  "Partial Funding",
  "Tuition Only",
  "Monthly Stipend",
  "Accommodation",
  "Living Expenses",
  "Research Assistantship",
  "Teaching Assistantship",
  "Fellowship",
  "Grant",
];

const quillModules = {
  toolbar: [
    [{ header: [1, 2, 3, false] }],
    [{ size: ["small", false, "large", "huge"] }],
    ["bold", "italic", "underline"],
    [{ list: "ordered" }, { list: "bullet" }],
    ["link"],
    [{ color: [] }],
    ["clean"],
  ],
};

const Delta = Quill.import("delta");

const BULLET_LINE_RE = /^\s*[•●▪◦‣⁃*\-–—]\s+/;
const ORDERED_LINE_RE = /^\s*\d+[.)]\s+/;

/**
 * Preserve bullet/number formatting when a partner pastes plain text.
 * Returns true only when the pasted block contains recognizable list lines.
 */
function pastePlainTextLists(quill, text) {
  const source = String(text || "").replace(/\r\n?/g, "\n");
  const lines = source.split("\n");

  const hasRecognizableList = lines.some(
    (line) => BULLET_LINE_RE.test(line) || ORDERED_LINE_RE.test(line)
  );

  if (!hasRecognizableList) return false;

  const range = quill.getSelection(true) || {
    index: quill.getLength() - 1,
    length: 0,
  };

  const delta = new Delta()
    .retain(range.index)
    .delete(range.length);

  lines.forEach((rawLine, index) => {
    const isLastLine = index === lines.length - 1;

    if (BULLET_LINE_RE.test(rawLine)) {
      const content = rawLine.replace(BULLET_LINE_RE, "");
      delta.insert(content);
      delta.insert("\n", { list: "bullet" });
      return;
    }

    if (ORDERED_LINE_RE.test(rawLine)) {
      const content = rawLine.replace(ORDERED_LINE_RE, "");
      delta.insert(content);
      delta.insert("\n", { list: "ordered" });
      return;
    }

    delta.insert(rawLine);
    if (!isLastLine) delta.insert("\n");
  });

  quill.updateContents(delta, "user");
  quill.setSelection(range.index + Math.max(0, source.length), 0, "silent");
  return true;
}

/* ---- Helper: get the logged-in partner's email (from localStorage.partnerAuth) ---- */
function getPartnerEmail() {
  try {
    const raw = localStorage.getItem("partnerAuth");
    if (!raw) return "";
    const obj = JSON.parse(raw);
    return obj.email || obj.userEmail || obj.username || obj.user || obj.name || "";
  } catch {
    return "";
  }
}
function getPublisherName() {
  try {
    const partnerRaw = localStorage.getItem("partnerAuth");
    const currentRaw =
      localStorage.getItem("currentUser") ||
      sessionStorage.getItem("currentUser");

    const partner = partnerRaw ? JSON.parse(partnerRaw) : null;
    const currentUser = currentRaw ? JSON.parse(currentRaw) : null;

    const user = partner || currentUser || {};

    return (
      user.organization ||
      user.organizationName ||
      user.orgName ||
      user.companyName ||
      user.providerName ||
      user.name ||
      user.fullName ||
      "ScholarsKnowledge"
    );
  } catch {
    return "ScholarsKnowledge";
  }
}

function formatDateForDisplay(value) {
  if (!value) return "";
  const d = new Date(`${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

async function optimizeImageFile(
  file,
  { maxWidth = 1280, maxHeight = 1280, quality = 0.58 } = {}
) {
  if (!file || !file.type.startsWith("image/")) return file;

  // Keep SVG unchanged
  if (file.type === "image/svg+xml") return file;

  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  const img = await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = dataUrl;
  });

  const width = img.width || 0;
  const height = img.height || 0;
  if (!width || !height) return file;

  const ratio = Math.min(maxWidth / width, maxHeight / height, 1);
  const targetWidth = Math.max(1, Math.round(width * ratio));
  const targetHeight = Math.max(1, Math.round(height * ratio));

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return file;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const blob = await new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), "image/webp", quality);
  });

  if (!blob) return file;

  const baseName = String(file.name || "image")
    .replace(/\.[^.]+$/, "")
    .replace(/[^\w.\-]+/g, "_");

  return new File([blob], `${baseName}.webp`, {
    type: "image/webp",
    lastModified: Date.now(),
  });
}

function getYouTubeVideoId(url = "") {
  const value = String(url || "").trim();
  if (!value) return "";

  try {
    const parsed = new URL(value);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();

    if (host === "youtu.be") {
      return parsed.pathname.split("/").filter(Boolean)[0] || "";
    }

    if (
      host === "youtube.com" ||
      host === "m.youtube.com" ||
      host === "music.youtube.com"
    ) {
      if (parsed.pathname === "/watch") {
        return parsed.searchParams.get("v") || "";
      }

      const parts = parsed.pathname.split("/").filter(Boolean);

      if (
        ["embed", "shorts", "live"].includes(parts[0]) &&
        parts[1]
      ) {
        return parts[1];
      }
    }
  } catch {
    return "";
  }

  return "";
}






export default function PartnerSubmitScholarship() {
  const [searchParams] = useSearchParams();
  const editId = searchParams.get("editId") || "";
  return <PartnerScholarshipForm key={editId || "create"} editId={editId} />;
}

function PartnerScholarshipForm({ editId }) {
  const isEditMode = Boolean(editId);

  const [editLoading, setEditLoading] = useState(isEditMode);
  const [editReady, setEditReady] = useState(false);
  const [editRevision, setEditRevision] = useState(null);
  const [editReviewStatus, setEditReviewStatus] = useState("");
  const originalEditItemRef = useRef(null);
  const submitLock = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [sessionInvalid, setSessionInvalid] = useState(false);
  const sessionInvalidRef = useRef(false);
  const aliveRef = useRef(true);
  const mediaBusy = useRef({ image: false, logo: false });
  const mediaVersion = useRef({ image: 0, logo: 0 });
  useEffect(() => {
    aliveRef.current = true;
    const invalidate = () => {
      sessionInvalidRef.current = true;
      setSessionInvalid(true);
      setEditReady(false);
      originalEditItemRef.current = null;
      mediaVersion.current.image++;
      mediaVersion.current.logo++;
      setErr("Account session changed. Reload this page before continuing.");
    };
    const storage = (event) => {
      if (!event.key || ["partnerAuth", "currentUser"].includes(event.key)) invalidate();
    };
    window.addEventListener("auth:changed", invalidate);
    window.addEventListener("storage", storage);
    return () => {
      aliveRef.current = false;
      mediaVersion.current.image++;
      mediaVersion.current.logo++;
      window.removeEventListener("auth:changed", invalidate);
      window.removeEventListener("storage", storage);
    };
  }, []);

  const [form, setForm] = useState({
  contentType: "SCHOLARSHIP",
  featured: false,
  featuredLevel: "STANDARD",
  title: "",
  provider: "",
  continent: "All",
  country: "Multiple",
  level: "",
  field: "",
  fundingType: [],
deadlineMode: "single",
deadline: "",
deadlineOpen: "",
deadlineClose: "",
deadlineManualText: "",
link: "",
  partnerApplyUrl: "",
  description: "",
  eligibility: "",
  youtubeUrl: "",
  benefits: "",
  howToApply: "",
  additionalInformation: "",
  amount: "",
  notes: "",
  imageUrl: "",
  imageData: "",
  providerLogoUrl: "",
  providerLogoData: "",
});

  

  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [uploadingImg, setUploadingImg] = useState(false);
  const [imgPreview, setImgPreview] = useState("");
  

  // ✅ NEW: provider logo upload state
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoPreview, setLogoPreview] = useState("");
  // ✅ NEW: searchable field-of-study dropdown state
  const [fieldQuery, setFieldQuery] = useState("");
  const [showFieldMenu, setShowFieldMenu] = useState(false);

  const partnerEmail = getPartnerEmail();
  const publisherName = getPublisherName();
  const youtubeVideoId = useMemo(
  () => getYouTubeVideoId(form.youtubeUrl),
  [form.youtubeUrl]
);

  // ✅ NEW: filtered field-of-study options
const filteredFields = useMemo(() => {
  const q = String(fieldQuery || "").trim().toLowerCase();
  if (!q) return FIELDS_OF_STUDY;
  return FIELDS_OF_STUDY.filter((f) => f.toLowerCase().includes(q));
}, [fieldQuery]);

  // ✅ Step A: states + helper for "paste link => CloudFront"
  const [importingHosted, setImportingHosted] = useState(false);
  const pendingHostedRef = useRef("");

  // ✅ NEW: provider logo "paste link => CloudFront"
  const [importingLogoHosted, setImportingLogoHosted] = useState(false);
  const pendingLogoHostedRef = useRef("");
  const logoImportTimerRef = useRef(null);
  const lastLogoImportedRef = useRef("");


  // Auto-import debounce + loop guard
  const importTimerRef = useRef(null);
  const lastImportedRef = useRef(""); // remembers the raw URL that was imported

  // Load the existing opportunity in Partner edit mode.
useEffect(() => {
  if (sessionInvalid) return;
  if (!isEditMode) {
    setEditLoading(false);
    setEditReady(false);
    return;
  }

  const controller = new AbortController();

  async function loadEditItem() {
    try {
      setEditLoading(true);
      setEditReady(false);
      setErr("");
      setMsg("");
      originalEditItemRef.current = null;

      const res = await partnerAuthenticatedFetch(
        `/api/scholarships/${encodeURIComponent(editId)}/partner-edit`,
        {
          method: "GET",
          signal: controller.signal,
        }
      );

      const data = await res.json();

      if (!res.ok || data.ok === false) {
        throw new Error(
          data.error || "Unable to load this opportunity."
        );
      }

      const item = data.item;

      if (!item || typeof item !== "object") {
        throw new Error("Invalid opportunity response.");
      }

      if (
        !["SCHOLARSHIP", "FELLOWSHIP"].includes(
          item.contentType
        )
      ) {
        throw new Error(
          "This opportunity cannot be edited using this form."
        );
      }

      if (controller.signal.aborted || !aliveRef.current || sessionInvalidRef.current) return;

      const editableFields = [
        "title",
        "provider",
        "country",
        "level",
        "field",
        "link",
        "partnerApplyUrl",
        "description",
        "eligibility",
        "youtubeUrl",
        "benefits",
        "howToApply",
        "additionalInformation",
        "amount",
        "notes",
        "imageUrl",
        "imageData",
        "providerLogoUrl",
        "providerLogoData",
      ];

      const loadedFields = {};

      for (const field of editableFields) {
        loadedFields[field] = String(item[field] ?? "");
      }

      const originalDeadline = String(item.deadline ?? "");

      const isSingleDate =
        /^\d{4}-\d{2}-\d{2}$/.test(originalDeadline);

      const fundingTypes = Array.isArray(item.fundingType)
        ? [...item.fundingType]
        : item.fundingType
          ? [String(item.fundingType)]
          : [];

      setForm((previous) => ({
        ...previous,
        ...loadedFields,
        contentType: item.contentType,
        fundingType: fundingTypes,
        deadlineMode: isSingleDate || !originalDeadline
          ? "single"
          : "range",
        deadline: isSingleDate ? originalDeadline : "",
        deadlineOpen: "",
        deadlineClose: "",
        deadlineManualText: isSingleDate
          ? ""
          : originalDeadline,
      }));

      setImgPreview(
        item.imageUrl || item.imageData || ""
      );

      setLogoPreview(
        item.providerLogoUrl ||
        item.providerLogoData ||
        ""
      );

      originalEditItemRef.current = item;
      setFieldQuery(loadedFields.field);
      setShowFieldMenu(false);
      for (const [key, ref] of [
        ["description", descQuillRef], ["eligibility", eligQuillRef],
        ["benefits", beneQuillRef], ["howToApply", howQuillRef],
        ["additionalInformation", additionalQuillRef],
      ]) {
        if (ref.current) {
          ref.current.clipboard.dangerouslyPasteHTML(loadedFields[key], "silent");
          ref.current.history.clear();
        }
      }

      setEditRevision(
        data.revision ?? item.revision ?? item.updatedAt ?? null
      );

      setEditReviewStatus(
        data.reviewStatus ||
        item.reviewStatus ||
        item.status ||
        ""
      );

      setEditReady(true);

    } catch (error) {
      if (controller.signal.aborted || !aliveRef.current || sessionInvalidRef.current) return;

      setEditReady(false);
      setErr(
        error?.message || "Unable to load the opportunity."
      );

    } finally {
      if (!controller.signal.aborted) {
        setEditLoading(false);
      }
    }
  }

  loadEditItem();

  return () => controller.abort();
}, [editId, isEditMode, sessionInvalid]);




  async function importMedia(kind, rawUrl) {
    const logo = kind === "logo";
    const field = logo ? "providerLogoUrl" : "imageUrl";
    const dataField = logo ? "providerLogoData" : "imageData";
    const preview = logo ? setLogoPreview : setImgPreview;
    const busy = logo ? setImportingLogoHosted : setImportingHosted;
    const raw = String(rawUrl || "").trim();
    if (!raw || sessionInvalidRef.current || submitLock.current || (isEditMode && !editReady)) return;
    if (isEditMode && raw === String(originalEditItemRef.current?.[field] || "").trim()) return;
    if (isCloudfrontUrl(raw)) { preview(raw); return; }
    if (!/^https?:\/\//i.test(raw) && !/^data:image\/[a-z0-9.+-]+;base64,/i.test(raw)) return;
    if (ISOLATED_TEST || mediaBusy.current[kind]) return;
    const version = mediaVersion.current[kind];
    mediaBusy.current[kind] = true;
    busy(true);
    try {
      const result = await importHostedUrlToCloudfront(raw);
      const cf = result.cloudfrontUrl;
      if (!isCloudfrontUrl(cf)) throw new Error("Invalid CloudFront image URL returned.");
      if (!aliveRef.current || version !== mediaVersion.current[kind]) return;
      preview(cf);
      setForm(f => ({ ...f, [field]: cf, [dataField]: "" }));
    } catch (error) {
      if (aliveRef.current && version === mediaVersion.current[kind]) setErr(error.message || "Image import failed.");
    } finally {
      mediaBusy.current[kind] = false;
      if (aliveRef.current) busy(false);
    }
  }
  const forceImportLogoHostedUrl = raw => importMedia("logo", raw);
  const forceImportHostedUrl = raw => importMedia("image", raw);

  async function pickMedia(kind, event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || sessionInvalid || submitLock.current || mediaBusy.current[kind] || (isEditMode && !editReady)) return;
    if (ISOLATED_TEST) { setErr("Image uploads are unavailable in isolated testing."); return; }
    if (!file.type.startsWith("image/")) { setErr("Please choose a valid image file."); return; }
    const logo = kind === "logo";
    const busy = logo ? setUploadingLogo : setUploadingImg;
    const preview = logo ? setLogoPreview : setImgPreview;
    const field = logo ? "providerLogoUrl" : "imageUrl";
    const dataField = logo ? "providerLogoData" : "imageData";
    const version = ++mediaVersion.current[kind];
    mediaBusy.current[kind] = true;
    busy(true);
    setErr("");
    try {
      const optimized = await optimizeImageFile(file, logo ? {maxWidth:320,maxHeight:320,quality:0.55} : {maxWidth:1280,maxHeight:720,quality:0.58});
      if (!aliveRef.current || version !== mediaVersion.current[kind]) return;
      const {uploadUrl, publicUrl} = await getUploadUrl({fileName: optimized.name.replace(/[^\w.\-]+/g,"_"), contentType: optimized.type});
      if (!isCloudfrontUrl(publicUrl)) throw new Error("Invalid CloudFront image URL returned.");
      if (!aliveRef.current || version !== mediaVersion.current[kind]) return;
      await putFileToS3(uploadUrl, optimized);
      if (!aliveRef.current || version !== mediaVersion.current[kind]) return;
      preview(publicUrl);
      setForm(f => ({...f,[field]:publicUrl,[dataField]:""}));
    } catch (error) {
      if (aliveRef.current && version === mediaVersion.current[kind]) setErr(error.message || "Image upload failed.");
    } finally {
      mediaBusy.current[kind] = false;
      if (aliveRef.current) busy(false);
    }
  }
  const onPickLogo = event => pickMedia("logo", event);
  const onPickImage = event => pickMedia("image", event);
  function clearMedia(kind) {
    if (submitLock.current || sessionInvalid || mediaBusy.current[kind]) return;
    mediaVersion.current[kind]++;
    if (kind === "logo") {
      setLogoPreview("");
      setForm(f => ({...f,providerLogoUrl:"",providerLogoData:""}));
    } else {
      setImgPreview("");
      setForm(f => ({...f,imageUrl:"",imageData:""}));
    }
  }
  const clearLogo = () => clearMedia("logo");
  const clearImage = () => clearMedia("image");

  /** ===== Country options depend on selected continent ===== */
  const countryOptions = useMemo(() => {
    if (form.continent === "All") {
      const set = new Set();
      for (const list of Object.values(REGIONS)) list.forEach((c) => set.add(c));
      return ["Multiple", ...Array.from(set).sort((a, b) => a.localeCompare(b))];
    }
    return ["Multiple", ...(REGIONS[form.continent] || [])];
  }, [form.continent]);

  /** ===== Basic input handlers ===== */
// Editing imageUrl/providerLogoUrl clears base64 + clears preview so auto-import can refresh it
const onChange = (e) => {
  const { name, value } = e.target;
  if (submitLock.current || sessionInvalidRef.current) return;
  if (name === "imageUrl") mediaVersion.current.image++;
  if (name === "providerLogoUrl") mediaVersion.current.logo++;

  setForm((f) => {
    if (name === "continent") return { ...f, continent: value, country: "Multiple" };
    if (name === "imageUrl") return { ...f, imageUrl: value, imageData: "" }; // clear banner base64
    if (name === "providerLogoUrl") return { ...f, providerLogoUrl: value, providerLogoData: "" }; // ✅ NEW clear logo base64
    return { ...f, [name]: value };
  });

  if (name === "imageUrl") setImgPreview("");
  if (name === "providerLogoUrl") setLogoPreview(""); // ✅ NEW
};

  // ✅ Step B: update existing auto-import effect to use forceImportHostedUrl
  useEffect(() => {
    const raw = String(form.imageUrl || "").trim();

    if (importTimerRef.current) clearTimeout(importTimerRef.current);
    if (isEditMode && (!editReady || raw === String(originalEditItemRef.current?.imageUrl || "").trim())) return;
    if (!raw || ISOLATED_TEST || uploadingImg || importingHosted || sessionInvalid) return;

    // if already CloudFront, just preview it
    if (isCloudfrontUrl(raw)) {
      setImgPreview(raw);
      return;
    }

    // ✅ Change 2 + 3: do NOT reject data:, and only proceed for http(s) OR data:image;base64
    const isHttp = /^https?:\/\//i.test(raw);
    const isDataImage = /^data:image\/[a-z0-9.+-]+;base64,/i.test(raw);
    if (!isHttp && !isDataImage) return;

    // avoid re-import loop for the same raw URL
    if (lastImportedRef.current === raw) return;

    // debounce typing
    importTimerRef.current = setTimeout(() => {
      forceImportHostedUrl(raw);
    }, 700);

    return () => {
      if (importTimerRef.current) clearTimeout(importTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.imageUrl, isEditMode, editReady, uploadingImg, sessionInvalid]);

  const toggleFunding = (v) => {
    setForm((f) => {
      const has = f.fundingType.includes(v);
      return {
        ...f,
        fundingType: has ? f.fundingType.filter((x) => x !== v) : [...f.fundingType, v],
      };
    });
  };



  useEffect(() => {
  const raw = String(form.providerLogoUrl || "").trim();

  if (logoImportTimerRef.current) clearTimeout(logoImportTimerRef.current);
  if (isEditMode && (!editReady || raw === String(originalEditItemRef.current?.providerLogoUrl || "").trim())) return;
  if (!raw || ISOLATED_TEST || uploadingLogo || importingLogoHosted || sessionInvalid) return;

  if (isCloudfrontUrl(raw)) {
    setLogoPreview(raw);
    return;
  }

  const isHttp = /^https?:\/\//i.test(raw);
  const isDataImage = /^data:image\/[a-z0-9.+-]+;base64,/i.test(raw);
  if (!isHttp && !isDataImage) return;

  if (lastLogoImportedRef.current === raw) return;

  logoImportTimerRef.current = setTimeout(() => {
    forceImportLogoHostedUrl(raw);
  }, 700);

  return () => {
    if (logoImportTimerRef.current) clearTimeout(logoImportTimerRef.current);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [form.providerLogoUrl, isEditMode, editReady, uploadingLogo, sessionInvalid]);



  /** ===== Quill editors (four) — host refs & instances ===== */
  const descHostRef = useRef(null);
  const eligHostRef = useRef(null);
  const beneHostRef = useRef(null);
  const howHostRef = useRef(null);
  const additionalHostRef = useRef(null);

  const descQuillRef = useRef(null);
  const eligQuillRef = useRef(null);
  const beneQuillRef = useRef(null);
  const howQuillRef = useRef(null);
  const additionalQuillRef = useRef(null);

  // Initialize Quill editors once (guard against React StrictMode double-invoke)
  useEffect(() => {
    const init = (host, key, placeholder) => {
      if (!host) return null;
      if (host.dataset.inited === "1" || host.__quill) return host.__quill;

      const q = new Quill(host, {
        theme: "snow",
        placeholder,
        modules: quillModules,
      });
      host.dataset.inited = "1";
      host.__quill = q;

      // Preserve plain-text bullets such as:
      // • Item, - Item, * Item, 1. Item, or 1) Item.
      q.root.addEventListener("paste", (event) => {
  const clipboard = event.clipboardData;
  if (!clipboard) return;

  const html = clipboard.getData("text/html");
  const text = clipboard.getData("text/plain");

  const hasMeaningfulHtml =
    html &&
    /<\s*(p|div|br|ul|ol|li|strong|b|em|i|u|a|h[1-6])\b/i.test(html);

  // Let Quill handle rich content from ChatGPT, Word,
  // Google Docs, websites, and other formatted sources.
  if (hasMeaningfulHtml) {
    return;
  }

  // Only manually convert bullets when the clipboard
  // contains plain text without meaningful HTML.
  if (pastePlainTextLists(q, text)) {
    event.preventDefault();
  }
});

      // Keep form state (HTML) in sync as user types
      q.on("text-change", (_delta, _old, source) => {
        if (source === "silent") return;
        setForm((f) => ({ ...f, [key]: q.root.innerHTML }));
      });
      return q;
    };

    descQuillRef.current = init(
      descHostRef.current,
      "description",
      "Write a clear, concise description of the scholarship…"
    );
    eligQuillRef.current = init(
      eligHostRef.current,
      "eligibility",
      "Who can apply? Add bullet points for clarity."
    );
    beneQuillRef.current = init(
      beneHostRef.current,
      "benefits",
      "What does the scholarship cover? Use bullets or numbers."
    );
    howQuillRef.current = init(
      howHostRef.current,
      "howToApply",
      "Steps to apply. You can insert links to external sites."
    );
    additionalQuillRef.current = init(
      additionalHostRef.current,
     "additionalInformation",
     "Add any extra information applicants should know."
    );

    ["description", "eligibility", "benefits", "howToApply","additionalInformation"].forEach((k) =>
      setForm((f) => ({ ...f, [k]: f[k] ?? "" }))
    );
    

    return () => {
      descQuillRef.current = null;
      eligQuillRef.current = null;
      beneQuillRef.current = null;
      howQuillRef.current = null;
       additionalQuillRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    for (const ref of [descQuillRef, eligQuillRef, beneQuillRef, howQuillRef, additionalQuillRef]) {
      ref.current?.enable(!submitting && !sessionInvalid && (isEditMode ? editReady && !editLoading : !ISOLATED_TEST));
    }
  }, [isEditMode, editReady, editLoading, submitting, sessionInvalid]);

  /** ===== Submit (API-first, then local fallback) ===== */
  const submit = async (e) => {
    e.preventDefault();
    if (submitLock.current || sessionInvalidRef.current) return;
    if (ISOLATED_TEST && !isEditMode) { setErr("Creation is unavailable in isolated testing."); return; }
    if (mediaBusy.current.image || mediaBusy.current.logo) { setErr("Please wait for image operations to finish."); return; }
    submitLock.current = true;
    setSubmitting(true);
    try { await submitListing(); }
    finally { submitLock.current = false; if (aliveRef.current) setSubmitting(false); }
  };
  const submitListing = async () => {
    setMsg("");
    setErr("");


    // Prevent submission before the existing listing is loaded.
if (isEditMode) {
  if (editLoading || !editReady || !originalEditItemRef.current) {
    setErr("Please wait until the opportunity has loaded successfully.");
    return;
  }

  if (uploadingImg || uploadingLogo || importingHosted || importingLogoHosted) {
    setErr("Please wait until all image operations have completed.");
    return;
  }

  // Authenticated edit submission (never falls through to create).
  const original = originalEditItemRef.current;

if (!form.title.trim() || !form.provider.trim()) {
  setErr("Please provide both Title and Provider.");
  return;
}

const editableFields = [
  "title",
  "provider",
  "country",
  "level",
  "field",
  "fundingType",
  "link",
  "partnerApplyUrl",
  "description",
  "eligibility",
  "youtubeUrl",
  "benefits",
  "howToApply",
  "additionalInformation",
  "amount",
  "notes",
  "imageUrl",
  "imageData",
  "providerLogoUrl",
  "providerLogoData",
];

const changes = {};

for (const field of editableFields) {
  const previousValue =
    field === "fundingType"
      ? Array.isArray(original[field])
        ? original[field]
        : original[field]
          ? [String(original[field])]
          : []
      : String(original[field] ?? "");

  const nextValue =
    field === "fundingType"
      ? form[field]
      : String(form[field] ?? "");

  if (
    JSON.stringify(previousValue) !==
    JSON.stringify(nextValue)
  ) {
    changes[field] = nextValue;
  }
}

// Preserve the original deadline unless its controls were changed.
const originalDeadline = String(original.deadline ?? "");
const originalIsSingleDate =
  /^\d{4}-\d{2}-\d{2}$/.test(originalDeadline);

const originalDeadlineMode =
  originalIsSingleDate || !originalDeadline
    ? "single"
    : "range";

const deadlineChanged =
  form.deadlineMode !== originalDeadlineMode ||
  form.deadline !==
    (originalIsSingleDate ? originalDeadline : "") ||
  Boolean(form.deadlineOpen) ||
  Boolean(form.deadlineClose) ||
  form.deadlineManualText !==
    (originalIsSingleDate ? "" : originalDeadline);

if (deadlineChanged) {
  let nextDeadline = "";

  if (form.deadlineMode === "single") {
    nextDeadline = form.deadline
      ? formatDateForDisplay(form.deadline)
      : "";
  } else {
    const openText = form.deadlineOpen
      ? formatDateForDisplay(form.deadlineOpen)
      : "";

    const closeText = form.deadlineClose
      ? formatDateForDisplay(form.deadlineClose)
      : "";

    const manualText = String(
      form.deadlineManualText || ""
    ).trim();

    if (openText && closeText) {
      nextDeadline = `${openText} – ${closeText}`;
    } else if (openText) {
      nextDeadline = `Opens ${openText}`;
    } else if (closeText) {
      nextDeadline = `Closes ${closeText}`;
    }

    if (manualText) {
      nextDeadline = nextDeadline
        ? `${nextDeadline} • ${manualText}`
        : manualText;
    }
  }

  if (nextDeadline !== originalDeadline) {
    changes.deadline = nextDeadline;
  }
}

// Validate newly changed image URLs.
for (const field of ["imageUrl", "providerLogoUrl"]) {
  if (
    Object.hasOwn(changes, field) &&
    changes[field] &&
    !isCloudfrontUrl(changes[field])
  ) {
    setErr("Please complete the image import before saving.");
    return;
  }
}

if (Object.keys(changes).length === 0) {
  setMsg("No changes detected.");
  return;
}

try {
  setEditLoading(true);

  const res = await partnerAuthenticatedFetch(
    `/api/scholarships/${encodeURIComponent(editId)}/partner-edit`,
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        revision: editRevision,
        changes,
      }),
    }
  );

  const data = await res.json();


  if (!res.ok || data.ok !== true) {
    throw new Error(
      data.error || "Unable to save your changes."
    );
  }

  if (!aliveRef.current || sessionInvalidRef.current) return;
  setEditRevision(data.revision);

  setEditReviewStatus(
    data.reviewStatus || data.status || "pending"
  );

  originalEditItemRef.current = {
    ...original,
    ...changes,
    updatedAt: data.revision,
    status: data.status || original.status,
    reviewStatus:
      data.reviewStatus || data.status || "pending",
  };

  setMsg(
    data.changed === false
      ? "No changes detected."
      : data.pendingRevision === true
        ? "Revision submitted for Admin review. The original approved listing remains unchanged."
        : data.status === "approved"
          ? "Changes saved. No pending revision remains."
          : "Changes saved. This listing remains pending Admin approval."
  );

  // Require a fresh retrieval before another edit submission.
  setMsg(previous => previous + " Reload the page to make further edits.");
  setEditReady(false);

} catch (error) {
  if ([401, 403, 409].includes(error?.status)) setEditReady(false);
  setErr(error?.status === 409 ? "This opportunity has changed. Reload the page before editing again." : error?.message || "Unable to save your changes.");
} finally {
  setEditLoading(false);
}

return;
}

    // Validate required
    if (!form.title.trim() || !form.provider.trim()) {
      setErr("Please provide both Title and Provider.");
      return;
    }
    if (!form.level) {
      setErr("Please select an Academic Level.");
      return;
    }
    if (!partnerEmail) {
      setErr("You must be logged in as a Partner to submit (missing partner email).");
      return;
    }

    // ✅ Step D: Block submit while import is running
    if (importingHosted) {
      setErr("Please wait: importing hosted image URL to CloudFront…");
      return;
    }

    // ✅ Enforce: if an image URL is present, it must be CloudFront
    const imgUrl = String(form.imageUrl || "").trim();
    if (imgUrl && !isCloudfrontUrl(imgUrl)) {
      setErr("Image URL must be imported to CloudFront first (wait for import) or upload the file.");
      return;
    }


    // ✅ NEW: Block submit while provider logo import is running
  if (importingLogoHosted) {
    setErr("Please wait: importing provider logo URL to CloudFront…");
    return;
  }

  // ✅ NEW: Enforce provider logo URL (if present) is CloudFront
  const logoUrl = String(form.providerLogoUrl || "").trim();
  if (logoUrl && !isCloudfrontUrl(logoUrl)) {
    setErr(
      "Provider logo URL must be imported to CloudFront first (wait for import) or upload the file."
    );
    return;
  }
  

let finalDeadline = "";

if (form.deadlineMode === "single") {
  finalDeadline = form.deadline ? formatDateForDisplay(form.deadline) : "";
} else {
  const openText = form.deadlineOpen
    ? formatDateForDisplay(form.deadlineOpen)
    : "";
  const closeText = form.deadlineClose
    ? formatDateForDisplay(form.deadlineClose)
    : "";
  const manualText = String(form.deadlineManualText || "").trim();

  if (openText && closeText) {
    finalDeadline = `${openText} – ${closeText}`;
  } else if (openText) {
    finalDeadline = `Opens ${openText}`;
  } else if (closeText) {
    finalDeadline = `Closes ${closeText}`;
  }

  if (manualText) {
    finalDeadline = finalDeadline
      ? `${finalDeadline} • ${manualText}`
      : manualText;
  }
}

  const payload = {
  //contentType: "SCHOLARSHIP",
  contentType: form.contentType || "SCHOLARSHIP",
  featured: Boolean(form.featured),
  featuredLevel: form.featuredLevel || "STANDARD",
  title: form.title,
  provider: form.provider,
  country: form.country,
  level: form.level,
  field: form.field,
  fundingType: form.fundingType,
  /*deadline: form.deadline,*/
  deadline: finalDeadline,
  link: form.link,
  partnerApplyUrl: form.partnerApplyUrl,
  description: form.description,
  eligibility: form.eligibility,
  youtubeUrl: String(form.youtubeUrl || "").trim(),
  benefits: form.benefits,
  howToApply: form.howToApply,
  additionalInformation: form.additionalInformation,
  amount: form.amount,
  notes: form.notes,
  imageUrl: imgUrl,
  imageData: form.imageData || "",
  providerLogoUrl: logoUrl,
  providerLogoData: form.providerLogoData || "",
  partnerEmail: String(partnerEmail),
  // Publisher information
    publishedBy: publisherName,

publishedAt: Date.now(),

updatedBy: "",
updatedAt: null,

  createdAt: Date.now(),
  status: "pending",
};

    // 1) Try backend first if API_BASE present
    /*if (API_BASE) {
      try {
        const res = await fetch(`${API_BASE}/api/scholarships`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });*/
  // 1) Try backend first if API_BASE present
if (API_BASE) {
  try {
    /*const res = await partnerAuthenticatedFetch("/api/scholarships", {*/
    const res = await partnerAuthenticatedFetch("/api/scholarships/partner/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

        const txt = await res.text();
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${txt}`);

        let data = {};
        try {
          data = JSON.parse(txt);
        } catch {
          // keep {}
        }

        if (!aliveRef.current || sessionInvalidRef.current) return;
        if (data.ok === false || !data.id) throw new Error("Submission response could not be confirmed. Check your dashboard before retrying.");
        //setMsg(`Saved! Scholarship #${data?.id ?? ""} created.`);
        setMsg(
  `Saved! ${form.contentType === "FELLOWSHIP" ? "Fellowship" : "Scholarship"} #${data?.id ?? ""} created.`
    );
        setErr("");
        resetFormAndEditors();
        return;
      /*} catch (apiErr) {
        console.warn("Submit via API failed; falling back to localStorage:", apiErr);
      }*/
     } catch (apiErr) {
  console.error("Authenticated submission failed:", apiErr);

  setMsg("");
  setErr(
    apiErr?.message ||
    "Unable to submit your listing. Please try again."
  );

  return;
}

    }

    setErr("Scholarships API is not configured. Nothing was saved.");
  };

  function resetFormAndEditors() {
    setForm({
  contentType: "SCHOLARSHIP",
  featured: false,
  featuredLevel: "STANDARD",
  title: "",
  provider: "",
  continent: "All",
  country: "Multiple",
  level: "",
  field: "",
  fundingType: [],
deadlineMode: "single",
deadline: "",
deadlineOpen: "",
deadlineClose: "",
deadlineManualText: "",
link: "",
  partnerApplyUrl: "",
  description: "",
  eligibility: "",
  youtubeUrl: "",
  benefits: "",
  howToApply: "",
  additionalInformation: "",
  amount: "",
  notes: "",
  imageUrl: "",
  imageData: "",
  providerLogoUrl: "",
  providerLogoData: "",
});
    setImgPreview("");
    lastImportedRef.current = "";
    pendingHostedRef.current = "";
    setImportingHosted(false);

    setLogoPreview("");
    lastLogoImportedRef.current = "";
    pendingLogoHostedRef.current = "";
    setImportingLogoHosted(false);

    if (importTimerRef.current) {
      clearTimeout(importTimerRef.current);
      importTimerRef.current = null;
    }

    [descQuillRef, eligQuillRef, beneQuillRef, howQuillRef,additionalQuillRef].forEach((r) => {
      if (r.current) r.current.setContents([]);
    });
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#eef3ff] via-white to-[#f5f7fb]">
      {/* wider container */}
      <div className="max-w-3xl lg:max-w-4xl mx-auto px-4 py-8">
        {/*<h1 className="text-2xl font-bold">Submit a Scholarship</h1>
        <p className="mt-1 text-slate-600">Partners and universities can list their opportunities here.</p>*/}
        <h1 className="text-2xl font-bold">
  {isEditMode ? (form.contentType === "FELLOWSHIP" ? "Edit Fellowship" : "Edit Scholarship") : (form.contentType === "FELLOWSHIP" ? "Submit a Fellowship" : "Submit a Scholarship")}
</h1>
<p className="mt-1 text-slate-600">
  {isEditMode ? "Update your existing opportunity and submit changes for review." : "Partners and universities can list their opportunities here."}
</p>

        {/* Bordered card around the whole form & messages (matches login style) */}
        <div className="mt-6 bg-white border border-slate-200 rounded-2xl shadow-sm">
          {/* a bit more breathing room */}
          <div className="p-6 md:p-8">
            {/* Heads-up if not logged in as partner */}
            {!partnerEmail && (
              <div className="mb-4 p-3 rounded bg-amber-50 border border-amber-200 text-amber-800">
                You’re not logged in as a Partner. Please{" "}
                <a href="/partner/login" className="underline">
                  log in
                </a>{" "}
                to submit and manage your listings.
              </div>
            )}

            {msg && (
              <div className="mb-4 p-3 rounded bg-green-50 border border-green-200 text-green-700">
                {msg}
              </div>
            )}
            {err && (
              <div className="mb-4 p-3 rounded bg-red-50 border border-red-200 text-red-700">
                {err}
              </div>
            )}

            {isEditMode && <div className="mb-4 text-sm text-slate-600">
              {editLoading ? "Loading or saving opportunity…" : editReviewStatus ? `Review status: ${editReviewStatus}` : ""}
              {" "}<Link to="/partner/dashboard" className="underline">Back to dashboard</Link>
            </div>}
            {ISOLATED_TEST && <p className="mb-4 text-sm text-slate-600">Isolated testing: creation, image uploads and external image imports are unavailable.</p>}
            <form onSubmit={submit} className="space-y-6">
              <fieldset disabled={submitting || sessionInvalid || (isEditMode ? editLoading || !editReady : ISOLATED_TEST)} className="space-y-6 min-w-0">
              {/* Top grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                 <label className="block">
      <div className="text-sm font-medium">Listing Type *</div>

      <select
        name="contentType"
        disabled={isEditMode}
        value={form.contentType}
        onChange={onChange}
        className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
      >
        <option value="SCHOLARSHIP">Scholarship</option>
        <option value="FELLOWSHIP">Fellowship</option>
      </select>
    </label>

    {!isEditMode && <label className="block">
  <div className="text-sm font-medium">Promotion Type</div>

  <select
    name="featuredLevel"
    value={form.featuredLevel}
    onChange={(e) => {
      const value = e.target.value;

      setForm((f) => ({
        ...f,
        featuredLevel: value,
        featured: value !== "STANDARD",
      }));
    }}
    className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
  >
    <option value="STANDARD">Standard Listing</option>
    <option value="FEATURED">Featured Scholarship</option>
    <option value="PREMIUM_FEATURED">Premium Featured</option>
  </select>

  <p className="mt-1 text-xs text-slate-500">
    Featured listings can appear in the Featured Scholarships section.
  </p>
</label>}

                <label className="block">
                  {/*<div className="text-sm font-medium">Scholarship Title *</div>*/}
                  <div className="text-sm font-medium">
  {form.contentType === "FELLOWSHIP" ? "Fellowship Title *" : "Scholarship Title *"}
</div>
                  <input
                    name="title"
                    value={form.title}
                    onChange={onChange}
                    required
                    className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
                  />
                </label>

                <label className="block">
                  <div className="text-sm font-medium">Provider/University *</div>
                  <input
                    name="provider"
                    value={form.provider}
                    onChange={onChange}
                    required
                    className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
                  />
                </label>

                {/* Continent + Country */}
                <label className="block">
                  <div className="text-sm font-medium">Continent</div>
                  <select
                    name="continent"
                    value={form.continent}
                    onChange={onChange}
                    className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
                  >
                    {["All", ...Object.keys(REGIONS)].map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <div className="text-sm font-medium">Country</div>
                  <select
                    name="country"
                    value={form.country}
                    onChange={onChange}
                    className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
                  >
                    {(isEditMode && form.country && !countryOptions.includes(form.country) ? [form.country, ...countryOptions] : countryOptions).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>

                {/* Level */}
                <label className="block">
                  <div className="text-sm font-medium">Academic Level *</div>
                  <select
                    name="level"
                    value={form.level}
                    onChange={onChange}
                    required
                    className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
                  >
                    <option value="">— Select —</option>
                    {(isEditMode && form.level && !LEVEL_OPTIONS.includes(form.level) ? [form.level, ...LEVEL_OPTIONS] : LEVEL_OPTIONS).map((lv) => (
                      <option key={lv} value={lv}>
                        {lv}
                      </option>
                    ))}
                  </select>
                </label>

                {/* Field of Study */}
                

<label className="block relative">
  <div className="text-sm font-medium">Field of Study</div>

  <input
    type="text"
    value={fieldQuery || form.field}
    onFocus={() => {
      setFieldQuery(form.field || "");
      setShowFieldMenu(true);
    }}
    onChange={(e) => {
      const v = e.target.value;
      setFieldQuery(v);
      setForm((f) => ({ ...f, field: v }));
      setShowFieldMenu(true);
    }}
    onBlur={() => {
      setTimeout(() => setShowFieldMenu(false), 150);
    }}
    placeholder="Select or type field of study"
    className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
  />

  {showFieldMenu && (
    <div className="absolute z-20 mt-1 w-full max-h-72 overflow-y-auto rounded-md border border-slate-300 bg-white shadow-lg">
      <button
        type="button"
        onMouseDown={() => {
          setForm((f) => ({ ...f, field: "" }));
          setFieldQuery("");
          setShowFieldMenu(false);
        }}
        className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50"
      >
        — Clear selection —
      </button>

      {filteredFields.map((f) => (
        <button
          key={f}
          type="button"
          onMouseDown={() => {
            setForm((prev) => ({ ...prev, field: f }));
            setFieldQuery(f);
            setShowFieldMenu(false);
          }}
          className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50"
        >
          {f}
        </button>
      ))}

      {fieldQuery.trim() && !FIELDS_OF_STUDY.includes(fieldQuery.trim()) && (
        <div className="border-t border-slate-200 px-3 py-2 text-sm text-slate-600 bg-slate-50">
          Use typed field: <span className="font-medium">{fieldQuery.trim()}</span>
        </div>
      )}
    </div>
  )}
</label>

                <div className="block md:col-span-2">
  <div className="text-sm font-medium">Deadline</div>

  <div className="mt-2 flex flex-wrap gap-4">
    <label className="inline-flex items-center gap-2 text-sm text-slate-700">
      <input
        type="radio"
        name="deadlineMode"
        value="single"
        checked={form.deadlineMode === "single"}
        onChange={onChange}
      />
      <span>Single deadline</span>
    </label>

    <label className="inline-flex items-center gap-2 text-sm text-slate-700">
      <input
        type="radio"
        name="deadlineMode"
        value="range"
        checked={form.deadlineMode === "range"}
        onChange={onChange}
      />
      <span>Open and close deadline</span>
    </label>
  </div>

  {form.deadlineMode === "single" ? (
    <div className="mt-3">
      <input
        type="date"
        name="deadline"
        value={form.deadline}
        onChange={onChange}
        className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
      />
    </div>
  ) : (

   
  <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-4">
  <label className="block">
    <div className="text-xs text-slate-600 mb-1">Opening date</div>
    <input
      type="date"
      name="deadlineOpen"
      value={form.deadlineOpen}
      onChange={onChange}
      className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
    />
  </label>

  <label className="block">
    <div className="text-xs text-slate-600 mb-1">Closing date</div>
    <input
      type="date"
      name="deadlineClose"
      value={form.deadlineClose}
      onChange={onChange}
      className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
    />
  </label>

  <label className="block md:col-span-2">
    <div className="text-xs text-slate-600 mb-1">
      Additional deadline text (optional)
    </div>
    <input
      type="text"
      name="deadlineManualText"
      value={form.deadlineManualText}
      onChange={onChange}
      placeholder="e.g., Open annually, Ongoing (Annual), Cycle: 2026–2027"
      className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
    />
  </label>
</div>

  )}

  <p className="mt-2 text-xs text-slate-500">
    Choose either one final deadline or an application window.
  </p>
</div>

                <label className="block">
                  <div className="text-sm font-medium">Provider URL</div>
                  <input
                    name="link"
                    value={form.link}
                    onChange={onChange}
                    placeholder="https://example.edu/scholarship"
                    className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
                  />
                </label>

                <label className="block md:col-span-2">
                  <div className="text-sm font-medium">Apply on Partner URL</div>
                  <input
                    name="partnerApplyUrl"
                    value={form.partnerApplyUrl}
                    onChange={onChange}
                    placeholder="https://example.edu/apply"
                    className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
                  />
                </label>

                {/* Optional amount */}
                <label className="block md:col-span-2">
                  <div className="text-sm font-medium">Maximum Award Amount (optional)</div>
                  <input
                    name="amount"
                    value={form.amount}
                    onChange={onChange}
                    placeholder="e.g., Up to $10,000 or Up to €8,500"
                    className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    This will appear on the public scholarship page if provided.
                  </p>
                </label>
              </div>


              {/* Provider Logo (NEW) */}
<div className="bg-slate-50/60 p-4 rounded-lg border border-slate-200">
  <div className="text-sm font-medium">Provider Logo (University / Company / Foundation)</div>
  <p className="mt-1 text-xs text-slate-600">
    Upload the provider logo. This will appear on the public scholarship list and details pages.
  </p>

  {/* URL input */}
  <label className="block mt-3">
    <div className="text-sm font-medium">Hosted Logo URL</div>
    <input
      name="providerLogoUrl"
      disabled={ISOLATED_TEST || uploadingLogo || importingLogoHosted}
      value={form.providerLogoUrl}
      onChange={onChange}
      placeholder="https://example.edu/logo.png"
      className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
    />
    {(uploadingLogo || importingLogoHosted) && (
      <div className="mt-2 text-[11px] text-slate-500">
        {importingLogoHosted ? "Importing hosted logo URL to CloudFront…" : "Processing logo…"}
      </div>
    )}
  </label>

  <div className="my-3 text-center text-xs text-slate-500">— or —</div>

  {/* File picker */}
  <div className="flex items-center gap-3">
    <label className="inline-flex items-center px-3 py-2 border border-slate-300 rounded cursor-pointer text-sm hover:bg-white">
      <input type="file" accept="image/*" disabled={ISOLATED_TEST || uploadingLogo || importingLogoHosted} onChange={onPickLogo} className="hidden" />
      Choose Logo…
    </label>
    {uploadingLogo && <span className="text-xs text-slate-500">Processing logo…</span>}
    {!!logoPreview && (
      <button
        type="button"
        disabled={ISOLATED_TEST || uploadingLogo || importingLogoHosted}
        onClick={clearLogo}
        className="text-xs border border-slate-300 rounded px-2 py-1 hover:bg-white"
      >
        Remove logo
      </button>
    )}
  </div>

  {/* Preview */}
  {logoPreview ? (
    <div className="mt-3">
      <div className="text-xs text-slate-600 mb-1">Preview</div>
      <img
        src={logoPreview}
        alt="Provider logo preview"
        className="h-14 w-14 object-contain bg-white rounded border border-slate-200 p-1"
      />
      {isCloudfrontUrl(logoPreview) && (
        <div className="mt-1 text-[11px] text-green-700">✅ CloudFront URL detected</div>
      )}
    </div>
  ) : form.providerLogoUrl ? (
    <div className="mt-3">
      <div className="text-xs text-slate-600 mb-1">Preview</div>
      <img
        src={form.providerLogoUrl}
        alt="Provider logo preview"
        className="h-14 w-14 object-contain bg-white rounded border border-slate-200 p-1"
        onError={() => setErr("Could not load the hosted provider logo URL.")}
      />
    </div>
  ) : null}
</div>


              {/* Logo/Banner */}
              <div className="bg-slate-50/60 p-4 rounded-lg border border-slate-200">
                {/*<div className="text-sm font-medium">Scholarship Banner</div>
                <p className="mt-1 text-xs text-slate-600">
                  Add a hosted image URL (preferred) or upload a file. This appears above the “At a glance” card on
                  the Scholarship details page.
                </p>*/}
                <div className="text-sm font-medium">
  {form.contentType === "FELLOWSHIP" ? "Fellowship Banner" : "Scholarship Banner"}
</div>
<p className="mt-1 text-xs text-slate-600">
  Add a hosted image URL (preferred) or upload a file. This appears above the “At a glance” card on
  the {form.contentType === "FELLOWSHIP" ? "Fellowship" : "Scholarship"} details page.
</p>

                {/* URL input */}
                <label className="block mt-3">
                  <div className="text-sm font-medium">Hosted Image URL</div>
                  <input
                    name="imageUrl"
                    disabled={ISOLATED_TEST || uploadingImg || importingHosted}
                    value={form.imageUrl}
                    onChange={onChange}
                    // ✅ Step C: import immediately on paste + on blur
                    placeholder="https://example.edu/logo.png"
                    className="mt-1 w-full border border-slate-300 rounded px-3 py-2 text-sm"
                  />
                  {(uploadingImg || importingHosted) && (
                    <div className="mt-2 text-[11px] text-slate-500">
                      {importingHosted ? "Importing hosted URL to CloudFront…" : "Processing image…"}
                    </div>
                  )}
                </label>

                <div className="my-3 text-center text-xs text-slate-500">— or —</div>

                {/* File picker */}
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center px-3 py-2 border border-slate-300 rounded cursor-pointer text-sm hover:bg-white">
                    <input type="file" accept="image/*" disabled={ISOLATED_TEST || uploadingImg || importingHosted} onChange={onPickImage} className="hidden" />
                    Choose Image…
                  </label>
                  {uploadingImg && <span className="text-xs text-slate-500">Processing image…</span>}
                  {!!imgPreview && (
                    <button
                      type="button"
                      disabled={ISOLATED_TEST || uploadingImg || importingHosted}
                      onClick={clearImage}
                      className="text-xs border border-slate-300 rounded px-2 py-1 hover:bg-white"
                    >
                      Remove image
                    </button>
                  )}
                </div>

                {/* Preview */}
                {imgPreview ? (
                  <div className="mt-3">
                    <div className="text-xs text-slate-600 mb-1">Preview</div>
                    <img src={imgPreview} alt="Selected preview" className="max-h-32 rounded border border-slate-200" />
                    {isCloudfrontUrl(imgPreview) && (
                      <div className="mt-1 text-[11px] text-green-700">✅ CloudFront URL detected</div>
                    )}
                  </div>
                ) : form.imageUrl ? (
                  <div className="mt-3">
                    <div className="text-xs text-slate-600 mb-1">Preview</div>
                    <img
                      src={form.imageUrl}
                      alt="Image preview"
                      className="max-h-32 rounded border border-slate-200"
                      onError={() => setErr("Could not load the hosted image URL.")}
                    />
                  </div>
                ) : null}
              </div>

              {/* Funding Type */}
              <div>
                <div className="text-sm font-medium mb-1">Funding Type (choose all that apply)</div>
                <div className="flex flex-wrap gap-2">
                  {FUNDING_OPTIONS.map((ft) => (
                    <label
                      key={ft}
                      className="inline-flex items-center gap-2 border border-slate-300 rounded px-2 py-1 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={form.fundingType.includes(ft)}
                        onChange={() => toggleFunding(ft)}
                      />
                      <span>{ft}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Editors */}

              <div className="space-y-6 bg-slate-50/60 p-4 rounded-lg border border-slate-200">
  <div>
    {/*<div className="text-sm font-medium">Scholarship Description</div>*/}
    <div className="text-sm font-medium">
  {form.contentType === "FELLOWSHIP" ? "Fellowship Description" : "Scholarship Description"}
</div>
    <div
      ref={descHostRef}
      className="mt-2 bg-white border border-slate-300 rounded"
      style={{ minHeight: 180 }}
    />
  </div>

  <div>
    <div className="text-sm font-medium">Eligibility (HTML ok)</div>
    <div
      ref={eligHostRef}
      className="mt-2 bg-white border border-slate-300 rounded"
      style={{ minHeight: 160 }}
    />
  </div>

<div>
  <label className="block">
    <div className="text-sm font-medium">
      YouTube Video Link (Optional)
    </div>

    <input
      type="url"
      name="youtubeUrl"
      value={form.youtubeUrl}
      onChange={onChange}
      placeholder="https://www.youtube.com/watch?v=..."
      className="mt-2 w-full rounded border border-slate-300 px-3 py-2 text-sm"
    />

    <p className="mt-1 text-xs text-slate-500">
      Add a campus tour, scholarship explanation, academic program,
      fellowship, or research opportunity video.
    </p>
  </label>

  {form.youtubeUrl && !youtubeVideoId && (
    <p className="mt-2 text-xs text-red-600">
      Enter a valid YouTube video URL.
    </p>
  )}

  {youtubeVideoId && (
    <div className="mt-3 max-w-sm">
      <div className="mb-1 text-xs font-medium text-slate-600">
        Video preview
      </div>

      <div className="relative aspect-video overflow-hidden rounded-md border border-slate-200 bg-slate-100">
        <img
          src={`https://i.ytimg.com/vi/${youtubeVideoId}/hqdefault.jpg`}
          alt="YouTube video preview"
          loading="lazy"
          className="h-full w-full object-cover"
        />

        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-black/70 text-white shadow">
            <span className="ml-0.5 text-lg">▶</span>
          </div>
        </div>
      </div>
    </div>
  )}
</div>
  <div>
    <div className="text-sm font-medium">Benefits (HTML ok)</div>
    <div
      ref={beneHostRef}
      className="mt-2 bg-white border border-slate-300 rounded"
      style={{ minHeight: 160 }}
    />
  </div>

  <div>
    <div className="text-sm font-medium">How to Apply (HTML ok)</div>
    <div
      ref={howHostRef}
      className="mt-2 bg-white border border-slate-300 rounded"
      style={{ minHeight: 160 }}
    />
  </div>

  <div>
  <div className="text-sm font-medium">Additional Information (HTML ok)</div>
  <div
    ref={additionalHostRef}
    className="mt-2 bg-white border border-slate-300 rounded"
    style={{ minHeight: 160 }}
  />
</div>
</div>


              <div className="pt-2">
                {/*<button className="rounded bg-blue-600 text-white px-4 py-2 text-sm font-semibold hover:bg-blue-700">
                  Submit Scholarship
                </button>*/}
                <button className="rounded bg-blue-600 text-white px-4 py-2 text-sm font-semibold hover:bg-blue-700">
  {submitting ? "Saving…" : isEditMode ? "Save Changes & Submit for Approval" : (form.contentType === "FELLOWSHIP" ? "Submit Fellowship" : "Submit Scholarship")}
</button>
              </div>
              </fieldset>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
