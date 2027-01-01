// src/pages/StudentMarketplace.jsx
//import { useEffect, useMemo, useState } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
//import { Link, useNavigate } from "react-router-dom";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { reportContent } from "../lib/moderationApi"; // (or wherever you placed it)
import PlatformGoogleAd from "../components/PlatformGoogleAd.jsx";
import { AcademicLeftAdRail } from "../components/PlatformGoogleAd.jsx";
import BannerAdPortal from "../components/BannerAdPortal.jsx";
import {
  // fetchMarketplaceItems,   // ❌ no longer needed for initial load
  fetchMarketplacePage, // ✅ NEW (pagination)
  createMarketplaceItem,
  deleteMarketplaceItem,
  createMarketplaceComment,
  createMarketplaceReply,
  getMarketplaceUploadUrl,
  startMarketplaceCheckout,
  getMarketplaceEntitlement,
} from "../lib/marketplaceApi";

/* ============ Utils ============ */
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

// ✅ NEW: one canonical userId used everywhere in this page
function getCanonicalUserId(u) {
  if (!u) return null;
  const id = u.id || u.userId || u.uid || null;
  if (!id) return null;
  return String(id);
}

function initials(name = "") {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "S") + (parts[1]?.[0] || "K")).toUpperCase();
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
/* ============ NEW post badge (7 days) ============ */
const NEW_POST_MS = 7 * 24 * 60 * 60 * 1000;

function toMs(ts) {
  if (!ts) return 0;
  if (typeof ts === "number") return ts;
  const n = Number(ts);
  if (Number.isFinite(n)) return n;
  const d = new Date(ts);
  const ms = d.getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function isNewPost(createdAt) {
  const ms = toMs(createdAt);
  if (!ms) return false;
  return Date.now() - ms < NEW_POST_MS;
}

// ✅ ADD THIS RIGHT HERE (after isNewPost, before conditionClass)
function daysLeftFromPaidUntil(paidUntil) {
  const t = paidUntil ? new Date(paidUntil).getTime() : 0;
  if (!t) return null;
  const diffMs = t - Date.now();
  return Math.ceil(diffMs / (24 * 60 * 60 * 1000));
}



function conditionClass(cond = "") {
  const c = String(cond || "").trim();
  if (c === "New Arrivals") return "text-green-600 font-semibold";
  if (c === "Brand New") return "text-purple-600 font-semibold";
  if (c === "Used-like New") return "text-blue-600 font-semibold";
  if (c === "Used-Good") return "text-blue-900 font-semibold";
  if (c === "Used-Fair") return "text-black font-semibold";
  return "text-slate-500";
}

/* ============ Condition display styling ============ */
const NEW_ARRIVALS_COLOR = "#FF9900";

function getConditionMeta(cond = "") {
  const c = String(cond || "").trim();

  if (!c) return { text: "", className: "", style: {} };

  if (c === "New Arrivals") {
    return {
      text: c,
      className: "mk-cond mk-blink",
      style: { color: NEW_ARRIVALS_COLOR },
    };
  }

  if (c === "Brand New") {
    return { text: c, className: "mk-cond", style: { color: "#7C3AED" } };
  }

  if (c === "Used-like New") {
    return { text: c, className: "mk-cond", style: { color: "#2563EB" } };
  }

  if (c === "Used-Good") {
    return { text: c, className: "mk-cond", style: { color: "#1E3A8A" } };
  }

  if (c === "Used-Fair") {
    return { text: c, className: "mk-cond", style: { color: "#000000" } };
  }

  return { text: c, className: "mk-cond", style: { color: "#334155" } };
}

/* ============ IndexedDB for attachments ============ */
const DB_NAME = "sk_attachments";
const STORE = "files";
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbSet(key, blob) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(blob, key);
    tx.oncomplete = () => res(true);
    tx.onerror = () => rej(tx.error);
  });
}
async function idbGet(key) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, "readonly");
    const r = tx.objectStore(STORE).get(key);
    r.onsuccess = () => res(r.result || null);
    r.onerror = () => rej(tx.error);
  });
}
function dataURLtoBlob(dataUrl) {
  const [hdr, b64] = dataUrl.split(",");
  const mime = (hdr.match(/data:(.*?);base64/) || [, "application/octet-stream"])[1];
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}
async function makeThumb(dataUrl, maxW = 360, maxH = 360, quality = 0.72) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const r = Math.min(1, maxW / img.width, maxH / img.height);
      const w = Math.max(1, Math.round(img.width * r));
      const h = Math.max(1, Math.round(img.height * r));
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0, w, h);
      resolve(c.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
async function fileToDownscaledDataURL(file, maxW, maxH, quality = 0.84, targetKB = 480) {
  const blobUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = blobUrl;
    });
    const ratio = Math.min(1, maxW / img.width, maxH / img.height);
    const w = Math.max(1, Math.round(img.width * ratio));
    const h = Math.max(1, Math.round(img.height * ratio));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, w, h);
    let q = quality,
      dataURL = canvas.toDataURL("image/jpeg", q),
      TARGET = targetKB * 1024;
    while (dataURL.length * 0.75 > TARGET && q > 0.5) {
      q -= 0.06;
      dataURL = canvas.toDataURL("image/jpeg", q);
    }
    return dataURL;
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

/* ============ Tiny UI bits ============ */
function Card({ className = "", children, square = false }) {
  return (
    <div
      className={`${
        square ? "rounded-none" : "rounded-none sm:rounded-lg"
      } border border-slate-200/80 bg-white p-0 shadow-sm overflow-hidden ${className}`}
    >
      {children}
    </div>
  );
}
function CardHeader({ title, small = false, square = false }) {
  return (
    <div
      className={`${square ? "rounded-none" : "rounded-t-2xl"} ${
        small ? "py-1.5" : "py-2.5"
      } px-3 text-[13px] font-semibold text-center bg-[#e8f1f5] text-[#17375e]`}
    >
      {title}
    </div>
  );
}
/*function CardBody({ className = "", children }) {
  return <div className={`p-4 ${className}`}>{children}</div>;
}*/
function CardBody({ className = "", children }) {
  return <div className={`p-3 sm:p-4 ${className}`}>{children}</div>;
}
function Badge({ children }) {
  return (  
    <span className="ml-auto -mr-3 text-xs rounded-full border border-slate-200 px-2 py-0.5">
          {children}
    </span>
  );
}
function Avatar({ url, name, size = "md" }) {
  const sizeClass =
    size === "lg" ? "h-14 w-14" : size === "sm" ? "h-8 w-8" : "h-10 w-10";
  return (
    <div
      className={`${sizeClass} rounded-full bg-slate-300 overflow-hidden flex items-center justify-center`}
    >
      {url ? (
        <img src={url} alt={name} className="h-full w-full object-cover" />
      ) : (
        <span className="text-white text-sm bg-gradient-to-tr from-blue-500 to-indigo-500 h-full w-full flex items-center justify-center">
          {initials(name)}
        </span>
      )}
    </div>
  );
}
const stop = (e) => {
  e.preventDefault();
  e.stopPropagation();
};

// ✅ CloudFront base (no trailing slash)
const CLOUDFRONT_BASE =
  (import.meta.env.VITE_CLOUDFRONT_BASE &&
    String(import.meta.env.VITE_CLOUDFRONT_BASE).trim().replace(/\/+$/, "")) ||
  "";

// Convert S3-style URLs to CloudFront URLs (does NOT change format; just rewrites display URL)
function toCloudFrontUrl(input) {
  const s = String(input || "").trim();
  if (!s) return s;

  // Only rewrite if we have a CloudFront domain configured
  if (!CLOUDFRONT_BASE) return s;

  // Do NOT rewrite blob/object URLs or data URLs
  if (s.startsWith("blob:") || s.startsWith("data:")) return s;

  // If already CloudFront (or not a URL), leave it
  if (s.startsWith(CLOUDFRONT_BASE)) return s;
  if (!/^https?:\/\//i.test(s)) return s;

  // Handle common S3 URL styles by extracting path after the host
  try {
    const u = new URL(s);
    const host = u.hostname.toLowerCase();

    // Path-style: /bucket/key...
    const pathStyle = host.startsWith("s3.") || host === "s3.amazonaws.com";
    if (pathStyle) {
      const parts = u.pathname.split("/").filter(Boolean);
      // parts[0] is bucket, rest is key
      if (parts.length >= 2) {
        const key = parts.slice(1).join("/");
        return `${CLOUDFRONT_BASE}/${key}`;
      }
      return s;
    }

    // Virtual-hosted-style: bucket.s3.../key...
    const virtualStyle = host.includes(".s3");
    if (virtualStyle) {
      const key = u.pathname.replace(/^\/+/, "");
      return key ? `${CLOUDFRONT_BASE}/${key}` : s;
    }

    return s;
  } catch {
    return s;
  }
}

/**
 * ✅ FIXED: prefer CloudFront URL FIRST (global), then fallback to local-only storage.
 */
function useAttachmentUrl(att, preferFull = true) {
  const [url, setUrl] = useState(
    toCloudFrontUrl(att?.url) ||
      toCloudFrontUrl(att?.dataUrl) ||
      (preferFull
        ? null
        : toCloudFrontUrl(att?.thumbUrl) || toCloudFrontUrl(att?.thumb) || null)
  );

  useEffect(() => {
    let toRevoke = null;
    let cancelled = false;

    // If we already have a URL, do nothing.
    if (url) return;

    // If attachment has a URL, set it
    if (att?.url) {
      setUrl(toCloudFrontUrl(att.url));
      return;
    }

    // Otherwise try IndexedDB blob (same browser/device only)
    if (att?.id) {
      (async () => {
        try {
          const blob = await idbGet(att.id);
          if (cancelled) return;

          if (blob) {
            const obj = URL.createObjectURL(blob);
            toRevoke = obj;
            // IMPORTANT: don't rewrite blob: URLs
            setUrl(obj);
          } else if (att?.thumb) {
            setUrl(toCloudFrontUrl(att.thumb));
          }
        } catch (e) {
          console.warn("[Marketplace] idbGet failed:", e);
          if (!cancelled && att?.thumb) setUrl(toCloudFrontUrl(att.thumb));
        }
      })();
    } else if (att?.thumb) {
      setUrl(toCloudFrontUrl(att.thumb));
    }

    return () => {
      cancelled = true;
      if (toRevoke) URL.revokeObjectURL(toRevoke);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [att?.id, att?.url]);

  return url;
}

function AttachmentImage({ att, className = "", onClick, enlarge = false }) {
  const url = useAttachmentUrl(att, enlarge);
  if (!url) return null;
  return (
    <img
      src={url}
      alt={att.name || "image"}
      className={className}
      onClick={onClick}
      loading="lazy"
    />
  );
}
function ImageGrid({ images = [], onOpen, max = 4, tileClass = "h-40" }) {
  const len = images.length;
  if (!len) return null;
  const show = images.slice(0, max);
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
      {show.map((img, idx) => (
        <div key={(img.id || img.name || "img") + idx} className="relative">
          <AttachmentImage
            att={img}
            className={`w-full ${tileClass} object-cover rounded cursor-zoom-in`}
            onClick={() => onOpen(idx)}
          />
          {idx === show.length - 1 && len > max && (
            <button
              type="button"
              onClick={() => onOpen(idx)}
              className="absolute inset-0 rounded bg-black/50 text-white font-semibold text-sm md:text-base flex items-center justify-center"
            >
              +{len - max} more
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function WhatsAppIcon({ className = "" }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <circle cx="16" cy="16" r="14.5" stroke="currentColor" strokeWidth="3" />
      <path
        fill="currentColor"
        d="M16 7.2c-4.86 0-8.8 3.83-8.8 8.55 0 1.55.43 3.06 1.25 4.39L7.2 24.8l4.83-1.2c1.26.67 2.68 1.02 4.13 1.02 4.86 0 8.8-3.83 8.8-8.55S20.86 7.2 16 7.2zm5.06 12.25c-.21.59-1.05 1.05-1.7 1.19-.45.09-1.02.16-2.96-.62-2.5-1.02-4.1-3.55-4.23-3.72-.12-.17-1.02-1.33-1.02-2.54 0-1.2.64-1.79.87-2.04.23-.25.5-.31.67-.31h.49c.16 0 .38-.05.6.45.21.5.72 1.75.78 1.88.06.12.1.28.02.45-.08.17-.12.28-.25.43-.12.16-.26.35-.37.47-.12.12-.24.25-.1.49.14.25.62 1.02 1.33 1.65.92.82 1.7 1.07 1.95 1.19.25.12.39.1.54-.06.16-.16.62-.72.78-.96.16-.25.33-.21.55-.12.23.08 1.45.67 1.7.79.25.12.41.18.47.28.06.1.06.58-.14 1.17z"
      />
    </svg>
  );
}
function LocationPinIcon({ className = "" }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M12 2c-3.87 0-7 3.13-7 7 0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6a2.5 2.5 0 0 1 0 5.5z" />
    </svg>
  );
}


function NewPostBadge() {
  return (
    <>
      <style>{`
        @keyframes skNewBlink {
          0%, 49% { opacity: 1; transform: scale(1); }
          50%, 100% { opacity: .15; transform: scale(.98); }
        }
      `}</style>

      <span
        className="inline-flex items-center"
        style={{ animation: "skNewBlink 1s infinite" }}
        title="New post"
      >
        {/* Starburst + NEW text (looks like your sample image) */}
        <svg
          viewBox="0 0 220 90"
          className="h-4 w-auto"
          aria-hidden="true"
        >
          <path
            d="M110 2
               L125 12 L145 6 L150 22 L170 18 L168 35
               L188 40 L176 52 L192 66 L170 68 L173 86
               L150 78 L145 90 L125 80 L110 88 L95 80
               L75 90 L70 78 L47 86 L50 68 L28 66
               L44 52 L32 40 L52 35 L50 18 L70 22
               L75 6 L95 12 Z"
            fill="#e11d48"
          />
          <text
            x="110"
            y="58"
            textAnchor="middle"
            fontSize="44"
            fontWeight="800"
            fill="white"
            fontFamily="Arial, sans-serif"
          >
            NEW
          </text>
        </svg>
      </span>
    </>
  );
}













/* ============ Categories ============ */
const CATEGORY_MAP = {
  "Laptops": [ "Acer",  "Apple","Toshiba", "ASUS", "Dell","Infinix", "Razer","LG", "Lenovo", "Microsoft Surface","Samsung", "Panasonic","Alienware", "AORUS","Dynabook", "Eluktronics", "Eurocom", "Fujitsu", "Framework", "Gigabyte", "Honor", "HP", "Huawei",
      "MSI", "Origin PC",  "Purism", "Realme",  "System76", "Tecno", "VAIO", "Xiaomi", "XMG",
  ],
  "Laptop Accessories": [
    "Adapters/Chargers",
    "Batteries",
    "Cooling Pads",
    "External Hard Drives",
    "External Keyboards",
    "External Monitors",
    "External Speakers",
    "USB-Flash Disks",
    "Hard Drives",
    "Laptop stands",
    "Mouse",
    "Screen Filters",
    "Screen Protectors",
    "USB hubs",
    "Other Accessories",
  ],

  "Laptop Bags": ["Laptop backpack", "Laptop Sleeves"],

  Tablets: [
    "Acer",
    "Apple/Mac",
    "Asus",
    "Dell",
    "HP",
    "Lenovo",
    "LG",
    "Microsoft",
    "MSL",
    "Razer",
    "Samsung",
    "Toshiba",
    "Otherbrands",
  ],

  "Tablet Accessories": [
    "Bags",
    "Cases",
    "Sleeves",
    "Adapters/Charger",
    "Keyboards",
    "Mounts",
    "Screen Filters",
    "Screen Protectors",
    "Tablet stands",
    "Tablet holders",
    "Other",
  ],

  "Mobile Phones": [
    "Alcatel",
    "Apple iPhone",
    "Lg",
    "Motorola",
    "Nokia",
    "Oppo",
    "Samsung",
    "Xiaomi",
    "Aoc mobile phones",
    "ARCHOS",
    "ASUS",
    "BlackBerry",
    "BLU Products",
    "Ericsson",
    "Google Pixel",
    "HTC",
    "Huawei",
    "OnePlus",
    "Realme",
    "SONY",
    "Tecno",
    "Vivo",
  ],

  "Mobile Phone Accessories": [
    "Cases",
    "Chargers",
    "Earbuds",
    "Cellphone stands",
    "Headphones",
    "Mass storage",
    "Tripod Stands",
    "Selfie sticks",
    "Other",
  ],

  "Camera Brands": [
    "Canon",
    "Nikon",
    "Sony",
    "Fujifilm",
    "Panasonic",
    "OM System (Olympus)",
    "Leica",
    "Blackmagic Design",
    "DJI",
    "Hasselblad",
    "Other",
  ],

  "Webcam Brands": [
    "Logitech",
    "Razer",
    "Insta360",
    "Elgato",
    "OBSBOT",
    "Microsoft",
    "Dell",
    "JLab",
    "A4Tech",
    "Other",
  ],

  "Hair & Beauty Services": [
    "Braiding Services",
    "Wig installation",
    "Hair styling",
    "Loc Maintenance",
    "Weave & Sew-ins",
    "Hair coloring",
    "Natural Hair care",
  ],

  "Nail Services": [
    "Acrylic Nails",
    "Gel Manicure",
    "Pedicure",
    "Press-on Nails",
    "Nail Art",
  ],
  "Lashes & Brows": [
    "Lashes & Brows general service",
    "Eyelash Extensions",
    "Classic Lashes",
    "Hybrid Lashes",
    "Volume Lashes",
    "Lash Lifts",
    "Brow Shaping",
    "Brow Waxing",
    "Brow Threading",
    "Brow Tinting",
  ],

  "Makeup Services": [
    "Makeup Services for all events",
    "Event Makeup",
    "Party Makeup",
    "Dinner Makeup",
    "Photoshoot Makeup",
    "Graduation Makeup",
    "Everyday Makeup",
    "Makeup Lessons",
  ],

  "Skincare & Wellness": [
    "Skincare & Wellness all services",
    "Facials",
    "Deep Cleansing Facial",
    "Hydrating Facial",
    "Acne Treatment Sessions",
    "Body Waxing",
    "Massage Services",
    "Aromatherapy",
    "Skincare Consultations",
    "Product Guidance",
  ],

  "Beauty & Style Add-ons": [
    "Personal Styling",
    "Outfit Coordination",
    "Event Styling",
    "Wardrobe Planning",
    "Wardrobe Makeovers",
    "Photo-Ready Styling",
    "Jewelry & Accessory Styling",
  ],

  "Photography & Media": [
    "Social Media Shoots",
    "Instagram Shoots",
    "Graduation Photography",
    "Portrait Sessions",
  ],

  "Fitness & Wellness Coaching": [
    "Personal Training",
    "Yoga Instruction",
    "Flexibility & Strength Coaching",
    "Weight‑Loss Training",
  ],

  "Home & Dorm Décor": [
    "Dorm Setup",
    "Room Makeovers",
    "Aesthetic Interior Design",
  ],

  "Tailoring & Alterations": [
    "Clothing Repairs",
    "Custom Tailoring",
    "Fit Adjustments",
  ],

  "Meal Prep & Nutrition": [
    "Weekly Meal Prep",
    "Diet-Specific Cooking",
    "Healthy Eating Plans",
  ],

  "Men Grooming Services": [
    "Men hair-all Services",
    "Haircut",
    "Beard Trims & Shaping",
    "Hair Coloring",
    "Waves Styling",
    "Dreadlocks Maintenance",
  ],
"Fitness & Strength Coaching":["Gym Coaching",
"Bodybuilding Programs",
"Weight‑Loss Training",
"Strength & Conditioning Plans",
],

  "Phone Repair Services": [
    "Screen Replacement",
    "Battery Replacement",
    "Charging Port Repair",
    "Software Unlocking",
    "Phone Setup",
  ],

  "Laptop Repair Services": [
    "Keyboard Repair",
    "Screen Repair",
    "OS Installation",
    "Virus Removal",
    "Software Installation",
  ],
  "Car Care & Maintenance": [
    "CarCare & Maintenance services",
    "Car Wash (Interior/Exterior)",
    "Auto Detailing",
    "Jump‑Start Assistance",
    "Virus Removal",
    "Tire Pressure & Fluids Check",
  ],
  "Gaming & PC Services": [
    "Gaming & PC Services",
    "Console Repair",
    "PC Building",
    "Gaming Setup Optimization",
    "RGB & Accessory Installation",
  ],


  "Tutoring Services": [
    "Tutoring Services",
    "Math Tutoring",
    "Economics Tutoring",
    "Accounting Tutoring",
    "Programming Tutoring",
    "Writing Help",
  ],

  "Printing & Typing Services": [
    "Printing & Typing Services",
    "Printing",
    "Document Typing",
    "CV Formatting",
    "Assignment Formatting",
    "Scanning",
  ],
  "Photography & Videography": [
    "Photography & Videography",
    "Event Photography",
    "YouTube/Content Creation Filming",
    "Video Editing",
    "Portrait Sessions",  
  ],
  "Assembly & Setup Services": [
    "Furniture Assembly",
    "Dorm Room Setup",
    "Small Repairs & Adjustments",
    "IKEA Builds",  
  ],
  "Moving & Labor Services": [
    "Moving & Labor Services",
    "Dorm Move‑In/Move‑Out",
    "Heavy Lifting",
    "Furniture Transport",
    "Packing & Loading Help",  
  ],

  "Men's shoes": ["Athletic", "Loafers", "Slip-ons", "Sandals", "Slippers","Boat shoes", "Boots", "Chelsea boots", "Chukka boots", "Derbies", "Dress shoes", "Flip-flops", "Hiking boots", "Moccasins", "Monk straps", "Oxfords", "Running shoes","Sneakers", "Training shoes", "Work boots", "Other"],
  
  "Women shoes": [
    "Women sneakers",
    "Heels",
    "Sandals",
    "Flats",
    "Loafers",
    "Mules",
    "Mary Janes",
    "Wedges",
    "Other",
  ],

  "Men's perfumes and fragrances": ["Perfumes", "Fragrances", "Afnan", "Ajmal", "Amouage", "Antonio Banderas", "Armaf", "Bvlgari", "Byredo", "Calvin Klein", "Chanel", 
"Creed", "Davidoff", "Dior", "Dolce & Gabbana", "Giorgio Armani", "Guess", "Hugo Boss", "Issey Miyake", 
"Jaguar", "Jean Paul Gaultier", "Lattafa", "Le Labo", "Mancera", "Maison Francis Kurkdjian (MFK)", 
"Montale", "Nautica", "Nishane", "Paco Rabanne", "Parfums de Marly", "Penhaligon’s", "Police", "Prada", 
"Ralph Lauren", "Rasasi", "Shiseido", "Swiss Arabian", "Tom Ford", "Versace","Verse", "Xerjoff", 
"Yves Saint Laurent (YSL)","Other brands"
    ],

  "Men's Clothing": ["Athletic tops", "Belts","Blazers", "Boxers", "Briefs", "Cardigans", "Coats", "Compression shirts", "Dress shirts", "Gloves", "Hats", "Hoodies", "Jackets", "Jeans", "Joggers", "Long-sleeve shirts",
   "Overcoats", "Pants", "Polo shirts", "Puffer jackets", "Scarves", "Shirts", "Shorts", "Socks", "Suits", "Sweaters", "Sweatpants", "Sweatshirts", "Tank tops", "Ties", "Trousers", "T-shirts", "Underwear", "Vests"],    

  "Women's perfumes and fragrances": ["Perfumes", "Fragrances", "Afnan", "Ajmal", "Amouage", "Armaf", "Bvlgari", "Byredo", "Calvin Klein", "Carolina Herrera", "Chanel", "Chloé", 
    "Creed", "Dior", "Dolce & Gabbana", "Givenchy", "Giorgio Armani", "Gucci", "Issey Miyake", "Jean Paul Gaultier", "Jo Malone London", "Kayali", "Lancôme", "Lattafa", "Le Labo",
     "Maison Francis Kurkdjian (MFK)", "Mancera", "Marc Jacobs", "Montale", "Nishane", "Paco Rabanne", "Parfums de Marly", "Penhaligon’s", "Prada", "Ralph Lauren", "Rasasi", "Swiss Arabian", 
     "Tiffany & Co.", "Tom Ford", "Viktor & Rolf", "Xerjoff","Other brands"
   ],

  "Women's Clothing": ["Athletic tops", "Belts", "Blazers", "Blouses", "Bodysuits", "Boyshorts", "Bras", "Bralettes", "Bustiers", "Camisoles", "Capris", "Cardigans", "Coats", "Compression leggings", 
    "Corsets", "Crop tops", "Culottes", "Denim jackets", "Dresses", "Gloves", "Hats", "High-waist pants", "Hoodies", "Jackets", "Jeans", "Jumpsuits", "Leg warmers", "Leggings", "Leather jackets", "Overalls",
     "Panties", "Pants", "Peplum tops", "Puffer jackets", "Rompers", "Scarves", "Shapewear", "Shawls", "Shirts", "Shorts", "Skirts", "Socks", "Sports bras", "Stockings", "Sweaters", "Tank tops", "Tights", "T-shirts",
     "Trench coats", "Wraps", "Yoga pants"],

  "Rooms & Hostel Items": ["On-Campus rooms", "Off-Campus Rooms", "Room seekers"],
  "Sports & Fitness": [],
  Tickets: [],
  Services: [],
  Other: [],
};

const CATEGORY_GROUPS = [
  {
    label: "Women's Services",
    categories: ["Hair & Beauty Services", "Nail Services","Lashes & Brows",
      "Makeup Services","Skincare & Wellness","Beauty & Style Add-ons","Photography & Media","Fitness & Wellness Coaching","Home & Dorm Décor",
      "Tailoring & Alterations","Meal Prep & Nutrition",],
  },
  {
    label: "Men's Services",
    categories: ["Men Grooming Services","Fitness & Strength Coaching"],
  },
  {
    label: "Technical Services",
    categories: ["Phone Repair Services", "Laptop Repair Services","Car Care & Maintenance"],
  },
  {
    label: "General Student Services",
    categories: ["Tutoring Services", "Printing & Typing Services","Photography & Videography","Assembly & Setup Services"],
  },
];

const GROUPED_CATEGORY_NAMES = new Set(
  CATEGORY_GROUPS.flatMap((group) => group.categories)
);

const DEFAULT_MAIN_CATEGORIES = Object.keys(CATEGORY_MAP).filter(
  (category) => !GROUPED_CATEGORY_NAMES.has(category)
);

const MAIN_CATEGORIES = [
  ...DEFAULT_MAIN_CATEGORIES,
  ...CATEGORY_GROUPS.flatMap((group) => group.categories),
];

const MARKETPLACE_SCOPE = "student-marketplace"; // ⬅️ NEW

/* ============ Notifications storage helpers ============ */
const NOTI_KEY = "market_notifications__all";
function loadAllNotis() {
  return safeParse(localStorage.getItem(NOTI_KEY)) || [];
}
function saveAllNotis(all) {
  localStorage.setItem(NOTI_KEY, JSON.stringify(all));
}

// Track which comment IDs we've already turned into notifications, per user
const SEEN_COMMENTS_KEY_PREFIX = "market_seen_comments__";

function loadSeenCommentsForUser(userId) {
  if (!userId) return new Set();
  const raw = safeParse(localStorage.getItem(`${SEEN_COMMENTS_KEY_PREFIX}${userId}`));
  if (!Array.isArray(raw)) return new Set();
  return new Set(raw);
}

function saveSeenCommentsForUser(userId, set) {
  if (!userId || !set) return;
  const arr = Array.from(set);
  localStorage.setItem(`${SEEN_COMMENTS_KEY_PREFIX}${userId}`, JSON.stringify(arr));
}

/* ============ Cursor-controlled product photo magnifier ============ */
function getMarketplacePhotoZoom(stageWidth, stageHeight, naturalWidth, naturalHeight, pointerX, pointerY) {
  if (![stageWidth, stageHeight, naturalWidth, naturalHeight].every((value) => Number.isFinite(value) && value > 0)) {
    return null;
  }

  // Match object-contain exactly, including portrait images and letterboxing.
  const fit = Math.min(stageWidth / naturalWidth, stageHeight / naturalHeight);
  const width = naturalWidth * fit;
  const height = naturalHeight * fit;
  const left = (stageWidth - width) / 2;
  const top = (stageHeight - height) / 2;

  if (pointerX < left || pointerX > left + width || pointerY < top || pointerY > top + height) {
    return null;
  }

  const factor = 2.5;
  const gutter = 12;
  const leftRoom = left - gutter;
  const rightRoom = stageWidth - left - width - gutter;
  const side = rightRoom >= leftRoom - 1 ? "right" : "left";
  const sideRoom = side === "right" ? rightRoom : leftRoom;
  const sideWidth = Math.min(380, sideRoom, width * factor);
  const sideHeight = Math.min(stageHeight, sideWidth * 1.15, height * factor);
  const separate = sideWidth >= 220 && sideHeight >= 180;

  // Use otherwise-empty gallery space for a separate preview when available.
  // Wide photos fall back to a clipped, in-place magnifier.
  const preview = separate
    ? {
        left: side === "right" ? left + width + gutter : left - gutter - sideWidth,
        top: (stageHeight - sideHeight) / 2,
        width: sideWidth,
        height: sideHeight,
      }
    : { left, top, width, height };

  const zoomWidth = width * factor;
  const zoomHeight = height * factor;
  const clamp = (value, max) => Math.max(0, Math.min(value, max));
  const cropX = clamp((pointerX - left) * factor - preview.width / 2, zoomWidth - preview.width);
  const cropY = clamp((pointerY - top) * factor - preview.height / 2, zoomHeight - preview.height);

  return {
    separate,
    preview,
    zoomWidth,
    zoomHeight,
    cropX,
    cropY,
    lens: {
      left: left + cropX / factor,
      top: top + cropY / factor,
      width: preview.width / factor,
      height: preview.height / factor,
    },
  };
}

function MarketplaceZoomPhoto({ att }) {
  const url = useAttachmentUrl(att, true);
  const stageRef = useRef(null);
  const imageRef = useRef(null);
  const [zoom, setZoom] = useState(null);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setZoom(null));
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setZoom(null);
  }, [url]);

  const moveZoom = (event) => {
    // Touch users retain the normal, fully visible image and scrolling.
    if (event.pointerType !== "mouse") return;
    const stage = stageRef.current;
    const image = imageRef.current;
    if (!stage || !image || !image.complete || !image.naturalWidth || !image.naturalHeight) {
      setZoom(null);
      return;
    }
    const rect = stage.getBoundingClientRect();
    setZoom(getMarketplacePhotoZoom(
      rect.width,
      rect.height,
      image.naturalWidth,
      image.naturalHeight,
      event.clientX - rect.left,
      event.clientY - rect.top,
    ));
  };

  return (
    <div
      ref={stageRef}
      className={`relative h-full w-full min-h-0 min-w-0 overflow-hidden ${zoom ? "cursor-zoom-in" : ""}`}
      onPointerEnter={moveZoom}
      onPointerMove={moveZoom}
      onPointerLeave={() => setZoom(null)}
      onPointerCancel={() => setZoom(null)}
    >
      {url && (
        <img
          ref={imageRef}
          src={url}
          alt={att?.name || "image"}
          className="absolute inset-0 h-full w-full select-none object-contain"
          draggable={false}
          onLoad={() => setZoom(null)}
          onError={() => setZoom(null)}
        />
      )}

      {url && zoom?.separate && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-[1] bg-cyan-200/15 ring-2 ring-inset ring-cyan-300/90"
          style={zoom.lens}
        />
      )}

      {url && zoom && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute z-[2] overflow-hidden bg-[#101d30] ${zoom.separate ? "rounded-lg shadow-xl ring-1 ring-white/20" : ""}`}
          style={zoom.preview}
        >
          <img
            src={url}
            alt=""
            draggable={false}
            className="absolute max-w-none select-none"
            style={{
              width: zoom.zoomWidth,
              height: zoom.zoomHeight,
              left: -zoom.cropX,
              top: -zoom.cropY,
              maxWidth: "none",
              maxHeight: "none",
            }}
          />
        </div>
      )}
    </div>
  );
}

/* ============ Expanded marketplace photo viewer ============ */
function MarketplacePhotoViewer({
  images,
  index,
  details,
  item,
  onClose,
  onStep,
  onSelect,
  onLike,
  onSave,
  onReport,
  onViewSeller,
  viewingSeller,
}) {
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const { seller, bodyText, hasPrice, priceNum, currencyLabel, mobile, whatsapp, locationText } = details;
  const condition = getConditionMeta(item.condition);
  const hasMultiple = images.length > 1;

  // A single native modal keeps the background inactive and handles focus.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    closeRef.current?.focus({ preventScroll: true });

    return () => {
      if (dialog.open) dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected && typeof previousFocus.focus === "function") {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, []);

  const navigationClass = "absolute top-1/2 -translate-y-1/2 z-10 flex h-11 w-11 items-center justify-center rounded-xl border border-white/25 bg-slate-900/85 text-3xl leading-none text-white shadow-lg transition hover:bg-slate-700 focus-visible:ring-2 focus-visible:ring-cyan-300";

  return (
    <dialog
      ref={dialogRef}
      aria-label="Marketplace listing photos and details"
      className="fixed inset-0 m-auto h-[100dvh] max-h-none w-full max-w-none overflow-hidden border-0 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/80 md:h-[92dvh] md:w-[96vw] md:max-w-[1440px] md:rounded-2xl"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (!hasMultiple || event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          onStep(event.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <div className="text-xs font-semibold tracking-wide text-[#256b85]">Student Marketplace</div>
            <div className="truncate text-base font-semibold text-[#183b66] sm:text-lg">{item.title || "Listing photos"}</div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close photo viewer"
            className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-[#256b85]"
          >
            <span aria-hidden="true" className="text-lg leading-none">×</span>
            Close
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain md:grid md:grid-cols-[minmax(0,1fr)_minmax(320px,400px)] md:overflow-hidden">
          {/* Gallery: only images belonging to the selected listing. */}
          <section aria-label="Listing photos" className="flex min-w-0 flex-col bg-[#101d30] text-white md:min-h-0">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5 text-sm sm:px-5">
              <div className="flex min-w-0 items-center gap-3">
                <span className="font-medium text-slate-200">Photos</span>
                <span className="hidden text-xs text-slate-400 [@media(hover:hover)_and_(pointer:fine)]:inline">
                  Hover over the photo to zoom
                </span>
              </div>
              <span aria-live="polite" className="rounded-md bg-white/10 px-2.5 py-1 tabular-nums">{index + 1} / {images.length}</span>
            </div>

            <div className="relative flex h-[48dvh] min-h-[220px] min-w-0 items-center justify-center overflow-hidden px-3 py-3 sm:px-12 md:h-auto md:min-h-0 md:flex-1">
              <MarketplaceZoomPhoto
                key={`${images[index]?.id || "photo"}-${index}`}
                att={images[index]}
              />
              {hasMultiple && (
                <>
                  <button type="button" onClick={() => onStep(-1)} aria-label="Previous photo" className={`${navigationClass} left-2 sm:left-4`}>‹</button>
                  <button type="button" onClick={() => onStep(1)} aria-label="Next photo" className={`${navigationClass} right-2 sm:right-4`}>›</button>
                </>
              )}
            </div>

            {hasMultiple && (
              <div className="shrink-0 border-t border-white/10 px-4 py-3">
                <div className="flex gap-2 overflow-x-auto overscroll-x-contain pb-1 sm:justify-start">
                  {images.map((photo, photoIndex) => (
                    <button
                      key={`${photo?.id || "thumb"}-${photoIndex}`}
                      type="button"
                      onClick={() => onSelect(photoIndex)}
                      aria-label={`View photo ${photoIndex + 1}`}
                      aria-current={photoIndex === index ? "true" : undefined}
                      className={`h-16 w-20 shrink-0 overflow-hidden rounded-lg border-2 bg-slate-800 transition sm:h-20 sm:w-24 ${photoIndex === index ? "border-cyan-300 opacity-100" : "border-transparent opacity-70 hover:opacity-100"} focus-visible:ring-2 focus-visible:ring-cyan-300`}
                    >
                      <AttachmentImage
                        att={photo?.thumbUrl || photo?.thumb ? { ...photo, url: photo.thumbUrl || photo.thumb } : photo}
                        className="h-full w-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Details: reuse the listing card's already-resolved data. */}
          <aside className="min-w-0 bg-white md:min-h-0 md:overflow-y-auto md:overscroll-contain" aria-label="Listing details">
            <div className="space-y-5 p-5 sm:p-6">
              <div>
                {(item.mainCategory || item.subCategory) && (
                  <p className="mb-2 break-words text-xs font-semibold text-[#256b85]">
                    {[item.mainCategory, item.subCategory].filter(Boolean).join(" / ")}
                  </p>
                )}
                <h2 className="break-words text-2xl font-bold leading-tight text-[#183b66]">{item.title || "Listing"}</h2>
                {hasPrice && (
                  <div className="mt-3 break-words text-3xl font-bold tracking-tight text-slate-900">
                    {currencyLabel}{priceNum.toFixed(2)}
                  </div>
                )}
                {(condition.text || item.listingLabel) && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {condition.text && (
                      <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-semibold" style={condition.style}>{condition.text}</span>
                    )}
                    {item.listingLabel && (
                      <span className="rounded-md border border-teal-100 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800">{item.listingLabel}</span>
                    )}
                  </div>
                )}
                {locationText && (
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(locationText)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-4 flex items-start gap-2 text-sm text-slate-600 hover:text-[#256b85] hover:underline"
                  >
                    <LocationPinIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#256b85]" />
                    <span className="break-words min-w-0">{locationText}</span>
                  </a>
                )}
              </div>

              <div className="border-t border-slate-200 pt-5">
                <h3 className="mb-2 text-sm font-bold text-slate-900">Description</h3>
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700 [overflow-wrap:anywhere]">{bodyText || "No description provided."}</p>
              </div>

              <div className="border-t border-slate-200 pt-5">
                <h3 className="mb-3 text-sm font-bold text-slate-900">Seller information</h3>
                <div className="flex items-center gap-3">
                  <div className="shrink-0"><Avatar url={seller.photoUrl} name={seller.name} size="lg" /></div>
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold text-slate-900">{seller.name}</p>
                    {seller.program && <p className="break-words text-xs text-slate-600">{seller.program}</p>}
                    {item.createdAt && <p className="mt-1 text-xs text-slate-500">Listed {new Date(item.createdAt).toLocaleString()}</p>}
                  </div>
                </div>

                {(whatsapp || mobile) && (
                  <div className="mt-4 space-y-2">
                    {whatsapp && (
                      <a href={`https://wa.me/${whatsapp.replace(/[^\d]/g, "")}`} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-lg bg-emerald-700 px-3 py-3 text-white hover:bg-emerald-800">
                        <WhatsAppIcon className="h-5 w-5 shrink-0" />
                        <span className="min-w-0 break-words text-sm"><span className="block font-semibold">WhatsApp</span><span className="block text-xs text-emerald-100">{whatsapp}</span></span>
                      </a>
                    )}
                    {mobile && (
                      <a href={`tel:${mobile}`} className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-3 text-[#183b66] hover:bg-slate-50">
                        <span aria-hidden="true" className="shrink-0 text-lg">☎</span>
                        <span className="min-w-0 break-words text-sm"><span className="block font-semibold">Call seller</span><span className="block text-xs text-slate-600">{mobile}</span></span>
                      </a>
                    )}
                  </div>
                )}

                {onViewSeller && (
                  <button type="button" onClick={onViewSeller} className="mt-3 w-full rounded-lg border border-[#256b85]/30 bg-[#edf5f7] px-3 py-2.5 text-sm font-semibold text-[#183b66] hover:bg-[#e0eef2]">
                    {viewingSeller ? "Back to all listings" : "View all listings of this seller"}
                  </button>
                )}
              </div>

              <div className="border-t border-slate-200 pt-4">
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={onLike} aria-pressed={Boolean(item._liked)} className="rounded-lg border border-slate-200 px-2 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                    👍 {item._liked ? "Liked" : "Like"} {item.likes > 0 && <span className="text-slate-500">({item.likes})</span>}
                  </button>
                  <button type="button" onClick={onSave} aria-pressed={Boolean(item.saved)} className="rounded-lg border border-slate-200 px-2 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                    {item.saved ? "★ Saved" : "☆ Save"}
                  </button>
                </div>
                <button type="button" onClick={onReport} className="mt-3 text-sm text-slate-600 hover:text-red-700 hover:underline">
                  🚩 Report misconduct
                </button>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </dialog>
  );
}

/* ============ Page ============ */
export default function StudentMarketplace() {
  const navigate = useNavigate();
  const location = useLocation();


  // ✅ Seller filter comes from URL: ?seller=<id>
  const sellerOnlyId = useMemo(() => {
    const qs = new URLSearchParams(location.search || "");
    return (qs.get("seller") || "").trim() || null;
  }, [location.search]);

  // ✅ Set/clear seller filter without leaving marketplace
  function setSellerFilter(id) {
    const qs = new URLSearchParams(location.search || "");
    if (id) qs.set("seller", String(id));
    else qs.delete("seller");

    navigate(
      { pathname: location.pathname, search: qs.toString() ? `?${qs.toString()}` : "" },
      { replace: true }
    );
  }













  const [user] = useState(() => loadActiveUser());
  const userId = useMemo(() => getCanonicalUserId(user), [user]); // ✅ NEW
  const me = useMemo(() => (user ? { ...user, id: userId } : null), [user, userId]); // ✅ NEW
  const uni = user?.university || "";

  const [payOpen, setPayOpen] = useState(false);
  const [payBusy, setPayBusy] = useState(false);
  const [payInfo, setPayInfo] = useState(null);
  const [payPlan, setPayPlan] = useState("semester");
  const [payReason, setPayReason] = useState("payment");
  const [payNotice, setPayNotice] = useState("");
  const [payLimitCount, setPayLimitCount] = useState(null);
  const [returnSessionId, setReturnSessionId] = useState("");
  const [billingNow, setBillingNow] = useState(Date.now);
  const checkoutBusyRef = useRef(false);
  const [subToast, setSubToast] = useState(() => {
    try {
      if (userId) {
        const saved = JSON.parse(sessionStorage.getItem(`mk_sub_toast__${userId}`) || "null");
        if (saved?.open) return saved;
      }
    } catch {}
    return { open: false, type: "info", msg: "", id: 0 };
  });

  useEffect(() => {
    if (!userId) return;
    try {
      const key = `mk_sub_toast__${userId}`;
      if (subToast?.open) sessionStorage.setItem(key, JSON.stringify(subToast));
      else sessionStorage.removeItem(key);
    } catch {}
  }, [subToast, userId]);

  function activeAccess(ent) {
    return ent?.isPaid === true && toMs(ent.paidUntil) > Date.now();
  }

  function confirmedCheckout(ent, sessionId) {
    return Boolean(sessionId && ent?.lastPaymentRef === sessionId &&
      !ent?.paymentPending && activeAccess(ent));
  }

  function paymentSuccess(ent) {
    setPayInfo(ent);
    setPayReason("payment");
    setPayNotice("");
    setPayOpen(false);
    setReturnSessionId("");
    setSubToast({
      open: true,
      type: "success",
      msg: ent.plan === "month_unlimited"
        ? "Your 30-day Monthly access is active. You can maintain up to 30 active ads."
        : "Your 120-day Semester access is active, with unlimited ad posting.",
      id: Date.now(),
    });
  }

  // Fetch once when the Marketplace opens; the return handler owns its own refresh.
  useEffect(() => {
    if (!userId) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("paid") === "1" || params.get("canceled") === "1") return;
    let cancelled = false;
    getMarketplaceEntitlement(userId).then((ent) => {
      if (!cancelled) setPayInfo(ent);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [userId]);

  // Local expiry clock; no recurring entitlement API requests.
  useEffect(() => {
    if (!payInfo?.paidUntil) return;
    setBillingNow(Date.now());
    const tick = () => setBillingNow(Date.now());
    const timer = window.setInterval(tick, 60000);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, [payInfo?.paidUntil]);

  useEffect(() => {
    if (!user) navigate("/login?role=student", { replace: true });
  }, [user, navigate]);


  // A Stripe redirect is not proof of payment. Match the completed Checkout
  // session against the authenticated backend entitlement before announcing success.
  useEffect(() => {
    if (!userId) return;
    const params = new URLSearchParams(location.search || "");
    const paid = params.get("paid") === "1";
    const canceled = params.get("canceled") === "1";
    const sessionId = params.get("session_id") || "";
    if (!paid && !canceled) return;

    if (location.pathname !== "/student-marketplace") {
      navigate(`/student-marketplace${location.search || ""}`, { replace: true });
      return;
    }

    let cancelled = false;
    const cleanUrl = () => {
      params.delete("paid");
      params.delete("canceled");
      params.delete("session_id");
      const nextSearch = params.toString();
      navigate({ pathname: location.pathname, search: nextSearch ? `?${nextSearch}` : "" }, { replace: true });
    };

    const run = async () => {
      if (canceled) {
        setPayBusy(false);
        setSubToast({ open: true, type: "canceled", msg: "Checkout canceled. No new access is activated unless your payment is verified.", id: Date.now() });
        await openPaywall("payment");
        if (!cancelled) cleanUrl();
        return;
      }

      setReturnSessionId(sessionId);
      setPayBusy(true);
      setPayReason("pending");
      setPayNotice("We are confirming your payment. Please do not pay again.");
      setPayOpen(true);
      const started = Date.now();
      let lastEnt = null;
      while (!cancelled && Date.now() - started < 15000) {
        try {
          const ent = await getMarketplaceEntitlement(userId);
          if (cancelled) return;
          lastEnt = ent;
          setPayInfo(ent);
          if (confirmedCheckout(ent, sessionId)) {
            paymentSuccess(ent);
            setPayBusy(false);
            cleanUrl();
            return;
          }
          // A legacy return without a session ID cannot confirm this payment.
          if (!sessionId) break;
        } catch {}
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
      if (cancelled) return;
      if (lastEnt) setPayInfo(lastEnt);
      setPayBusy(false);
      setPayNotice("Payment confirmation is still pending. Check your status before starting another payment.");
    };
    void run();
    return () => { cancelled = true; };
  }, [location.search, location.pathname, navigate, userId]);

  useEffect(() => {
    if (!userId || !payInfo?.paidUntil || payInfo?.paymentPending) return;
    const remaining = toMs(payInfo.paidUntil) - billingNow;
    const daysLeft = Math.ceil(remaining / (24 * 60 * 60 * 1000));
    const expired = remaining <= 0;
    if (!expired && ![10, 5, 1].includes(daysLeft)) return;
    const key = `mk_expiry_toast__${userId}__${String(payInfo.paidUntil)}__${expired ? "expired" : daysLeft}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {}
    const label = payInfo.plan === "month_unlimited" ? "Monthly" : "Semester";
    setSubToast({
      open: true,
      type: expired ? "expired" : "info",
      msg: expired
        ? `Your ${label} access has expired. Renew to post new ads. Existing paid ads become eligible for deletion five days after expiry.`
        : `Your ${label} access expires in ${daysLeft} day${daysLeft === 1 ? "" : "s"}. Renewal is manual; you will not be charged automatically.`,
      id: Date.now(),
    });
  }, [payInfo?.paidUntil, payInfo?.plan, payInfo?.paymentPending, billingNow, userId]);

  /* ---------- Seed & load items (scoped to this university) ---------- */
  // ✅ DISABLED (no seeded items)
  const seeded = useMemo(() => [], [uni]);

  const [items, setItems] = useState(seeded);
  // ✅ Pagination state
  const [cursor, setCursor] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadMoreSentinelRef = useRef(null);

  /// 🔄 NEW: load & poll listings from backend (global marketplace)
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState("");
  const firstLoadRef = useMemo(() => ({ done: false }), []);

  // ✅ NEW: thread cache + loading map (lazy-loaded per item)
  const [threadByItemId, setThreadByItemId] = useState(() => ({})); // { [itemId]: flatComments[] }
  const [threadLoading, setThreadLoading] = useState(() => ({})); // { [itemId]: true/false }

  // ✅ NEW: load a single thread on demand
  async function ensureThreadLoaded(itemId) {
    if (!itemId) return;
    if (threadByItemId[itemId]) return; // already have it

    setThreadLoading((m) => ({ ...m, [itemId]: true }));
    try {
      const res = await fetch(`/api/marketplace/thread?itemId=${encodeURIComponent(itemId)}`, {
        credentials: "include",
      });
      const data = await res.json();
      const nested = Array.isArray(data?.comments) ? data.comments : [];

      // Flatten nested replies into your existing flat shape
      const flat = [];
      for (const c of nested) {
        if (!c) continue;
        const rootId = c.id || `c_${Math.random().toString(36).slice(2)}`;
        flat.push({
          id: rootId,
          parentId: null,
          text: c.text || "",
          authorId: c.authorId || "",
          author: c.authorName || c.author || "",
          authorProgram: c.authorProgram || "",
          authorPhoto: c.authorPhoto || "",
          createdAt: c.createdAt || null,
        });

        if (Array.isArray(c.replies)) {
          for (const rpl of c.replies) {
            if (!rpl) continue;
            flat.push({
              id: rpl.id || `r_${Math.random().toString(36).slice(2)}`,
              parentId: rootId,
              text: rpl.text || "",
              authorId: rpl.authorId || "",
              author: rpl.authorName || rpl.author || "",
              authorProgram: rpl.authorProgram || "",
              authorPhoto: rpl.authorPhoto || "",
              createdAt: rpl.createdAt || null,
            });
          }
        }
      }

      setThreadByItemId((m) => ({ ...m, [itemId]: flat }));
    } catch (e) {
      console.error("[Marketplace] thread load failed", e);
    } finally {
      setThreadLoading((m) => ({ ...m, [itemId]: false }));
    }
  }

  async function openPaywall(reason = "payment", details = {}, knownEnt = null) {
    let ent = knownEnt;
    if (!ent) {
      try { ent = await getMarketplaceEntitlement(userId); } catch {}
    }
    if (ent) setPayInfo(ent);
    const hasAccess = activeAccess(ent);
    const isLimit = ent?.limitReached === true || (reason === "limit" && ent?.canPost !== true);
    const pending = reason === "pending" || ent?.paymentPending === true;
    if (!pending && hasAccess && !isLimit &&
        (ent.plan !== "month_unlimited" || (reason === "limit" && ent.canPost === true))) {
      setPayOpen(false);
      setSubToast({ open: true, type: "info", msg: "Your Marketplace access is active. You can continue posting.", id: Date.now() });
      return;
    }
    const nextReason = pending ? "pending" : isLimit ? "limit" :
      (!hasAccess && (reason === "expired" || ent?.paidUntil)) ? "expired" : "payment";
    setPayReason(nextReason);
    setPayLimitCount(Number.isFinite(details.activeAds) ? details.activeAds : null);
    setPayPlan("semester");
    setPayNotice(pending ? "Your payment is being confirmed. Please do not pay again." : "");
    setPayOpen(true);
  }

  function manageMyListings() {
    setPayOpen(false);
    setShowMine(true);
    setSellerFilter(null);
    setCatFilter("All");
    setSubFilter("All");
    setQ("");
    setMobileSort("top");
    setMobileMarketPanel("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function checkPaymentStatus() {
    if (checkoutBusyRef.current || payBusy) return;
    checkoutBusyRef.current = true;
    setPayBusy(true);
    try {
      const ent = await getMarketplaceEntitlement(userId);
      setPayInfo(ent);
      if (confirmedCheckout(ent, returnSessionId)) {
        paymentSuccess(ent);
        const params = new URLSearchParams(location.search || "");
        params.delete("paid"); params.delete("canceled"); params.delete("session_id");
        navigate({ pathname: location.pathname, search: params.toString() ? `?${params}` : "" }, { replace: true });
      } else if (!returnSessionId && activeAccess(ent) && !ent.paymentPending) {
        setPayOpen(false);
        setSubToast({ open: true, type: "info", msg: "Your current Marketplace access is active.", id: Date.now() });
      } else {
        setPayNotice("Payment confirmation is not available yet. Check again before paying.");
      }
    } catch {
      setPayNotice("Could not check payment status. Please try again.");
    } finally {
      checkoutBusyRef.current = false;
      setPayBusy(false);
    }
  }

  async function beginCheckout(provider) {
    if (checkoutBusyRef.current || payBusy || payReason === "pending") return;
    checkoutBusyRef.current = true;
    setPayBusy(true);
    setPayNotice("");
    try {
      const out = await startMarketplaceCheckout({
        userId,
        provider,
        plan: payReason === "limit" || payReason === "over-limit" ? "semester" : payPlan,
        email: user?.email || "",
        name: user?.name || user?.fullName || "Student",
      });
      if (typeof out?.url !== "string" || !out.url.startsWith("https://")) {
        throw new Error("Checkout is not available. Please try again.");
      }
      window.location.assign(out.url);
    } catch (e) {
      const code = e?.data?.error || e?.message;
      if (code === "PAYMENT_ACTIVATION_PENDING") {
        setPayReason("pending");
        setPayNotice("Your payment is being confirmed. Please do not pay again.");
      } else if (code === "MONTHLY_PLAN_AD_LIMIT_EXCEEDED") {
        setPayReason("over-limit");
        setPayLimitCount(Number.isFinite(e?.data?.activeAds) ? e.data.activeAds : null);
        setPayPlan("semester");
      } else if (code === "SUBSCRIPTION_ALREADY_ACTIVE") {
        setPayNotice("You already have active access. You can renew after it expires, or upgrade Monthly to Semester.");
        try { setPayInfo(await getMarketplaceEntitlement(userId)); } catch {}
      } else if (code === "CHECKOUT_RETRY_REQUIRED") {
        setPayNotice("Please retry your existing Checkout. Do not open another payment page.");
      } else if (code === "MARKETPLACE_MAINTENANCE") {
        setPayNotice("Marketplace payments are temporarily unavailable. Please try again shortly.");
      } else {
        setPayNotice(e?.data?.message || e?.message || "Payment could not be started. Please try again.");
      }
    } finally {
      checkoutBusyRef.current = false;
      setPayBusy(false);
    }
  }

  const paidAccessActive = activeAccess(payInfo);
  const monthlyAccessActive = paidAccessActive && payInfo?.plan === "month_unlimited";
  const semesterAccessActive = paidAccessActive && payInfo?.plan === "semester_unlimited";
  const limitModal = payReason === "limit";
  const overLimitModal = payReason === "over-limit";
  const pendingModal = payReason === "pending";
  const expiredModal = payReason === "expired";
  const displayAdCount = payLimitCount ?? (Number.isFinite(payInfo?.activeAds) ? payInfo.activeAds : null);
  const monthlyUnavailable = limitModal || overLimitModal || monthlyAccessActive || semesterAccessActive;

// ✅ ADD onReport HERE (inside StudentMarketplace)
// ✅ Hardened onReport (drop-in replacement)
async function onReport({ itemType, itemId, postId, commentId = "", replyId = "" }) {
  const it = String(itemType || "").trim();
  const iid = String(itemId || "").trim();
  const pid = String(postId || "").trim();

  if (!it || !iid || !pid) {
    alert("Cannot report: missing item id. Please refresh and try again.");
    return;
  }

  const reason = prompt(
    "Report reason? (harassment, spam, sexual, hate, misinformation, copyright, other)",
    "spam"
  );
  if (!reason) return;

  const details = prompt("Optional details (what happened?)", "") || "";

  const me2 = user || me || {};
  const reportedByEmail = String(me2.email || "").trim().toLowerCase();

  try {
    await reportContent({
      itemType: it,
      itemId: iid,
      postId: pid,
      commentId,
      replyId,
      scope: MARKETPLACE_SCOPE, // "student-marketplace"
      reportedByUserId: me2.id || userId || "",
      reportedByEmail,
      reportedByRole: me2.role || "student",
      reason,
      details,
    });

    alert("Report submitted. Thank you.");
  } catch (e) {
    console.error("[Marketplace] report failed:", e);
    alert(e?.message || "Report failed. Please try again.");
  }
}



  // ✅ Normalize backend rows into your UI shape (same mapping rules as your current loadFromApi)
  function normalizeMarketplaceRows(remote = []) {
    return (remote || []).map((r) => {
      if (!r || typeof r !== "object") return r;

      const createdAt =
        r.createdAt ||
        r.created_at ||
        r.timestamp ||
        (typeof r.time === "number" ? r.time : Date.now());

      const rawSeller =
        r.seller && typeof r.seller === "object"
          ? r.seller
          : {
              id: r.sellerId ?? null,
              name: r.sellerName ?? null,
              program: r.sellerProgram ?? "",
              photoUrl: r.sellerPhotoUrl ?? "",
            };

      const seller = {
        id:
          rawSeller?.id ??
          rawSeller?.uid ??
          rawSeller?.userId ??
          rawSeller?.ownerId ??
          rawSeller?.authorId ??
          r.sellerId ??
          null,
        name:
          rawSeller?.name ??
          rawSeller?.fullName ??
          rawSeller?.author ??
          r.sellerName ??
          "Student",
        program: rawSeller?.program ?? rawSeller?.authorProgram ?? r.sellerProgram ?? "",
        photoUrl: rawSeller?.photoUrl ?? rawSeller?.avatarUrl ?? r.sellerPhotoUrl ?? "",
      };

      const images = Array.isArray(r.images)
        ? r.images.map((img) => {
            if (!img || typeof img !== "object") return img;
            const next = { ...img };
            if (next.url) next.url = toCloudFrontUrl(next.url);
            if (next.dataUrl) next.dataUrl = toCloudFrontUrl(next.dataUrl);
            if (next.thumb) next.thumb = toCloudFrontUrl(next.thumb);
            return next;
          })
        : r.images;

      return {
        ...r,
        university: r.university || r.location || "",
        createdAt,
        seller,
        ...(images !== undefined ? { images } : {}),
        // ✅ Feed should NOT carry comments; threads are fetched lazily per item
        comments: [],
      };
    });
  }

  useEffect(() => {
    let cancelled = false;
    let timerId = null;

    async function loadFromApi() {
      if (cancelled) return;

      if (!firstLoadRef.done) setFeedLoading(true);
      setFeedError("");

      try {
        // ✅ Page 1 only (fast) + scoped to this university for correct cursor
        const page = await fetchMarketplacePage({
          limit: 50,
          cursor: null,
          university: uni || "",
          includeComments: false,
        });

        if (cancelled) return;

        console.log("[StudentMarketplace] raw fetchMarketplacePage p1:", page);

        const mapped = normalizeMarketplaceRows(page.items || []);

        // ✅ Update cursor for "Load more"
        setCursor(page.cursor ?? null);

        // ✅ Merge backend items with existing local ones without losing likes/save state
        setItems((prev) => {
          const prevArr = Array.isArray(prev) ? prev : [];
          const byId = new Map();

          for (const p of mapped || []) {
            if (!p) continue;

            const existing = p.id ? prevArr.find((x) => x.id === p.id) : null;

            // Start from existing (local), then overlay backend – so local-only fields stay.
            let merged = { ...(existing || {}), ...p };

            // Preserve like/save state when present locally
            merged.likes = typeof existing?.likes === "number" ? existing.likes : p.likes || 0;
            merged.saved = typeof existing?.saved === "boolean" ? existing.saved : !!p.saved;
            merged._liked = typeof existing?._liked === "boolean" ? existing._liked : !!p._liked;

            // ✅ Keep existing local seller if backend didn’t send it
            if (!p.seller && existing?.seller) merged.seller = existing.seller;

            // ✅ Ensure createdAt exists
            merged.createdAt = merged.createdAt || merged.created_at || Date.now();

            // ✅ Feed comments stay empty; thread cache holds real comments
            merged.comments = [];

            const key = merged.id || `backend_${Math.random().toString(36).slice(2)}`;
            byId.set(key, merged);
          }

          // Keep purely local items (offline) that backend doesn't know yet
          for (const p of prevArr) {
            if (!p) continue;
            const key = p.id || `local_${Math.random().toString(36).slice(2)}`;
            if (!byId.has(key)) byId.set(key, p);
          }

          return Array.from(byId.values());
        });
      } catch (err) {
        console.error("[StudentMarketplace] fetchMarketplacePage failed", err);
        if (!cancelled) setFeedError("Could not load marketplace listings.");
      } finally {
        if (!cancelled && !firstLoadRef.done) setFeedLoading(false);
        firstLoadRef.done = true;
      }
    }

    loadFromApi();
    timerId = window.setInterval(loadFromApi, 30000); // every 30s

    return () => {
      cancelled = true;
      if (timerId) window.clearInterval(timerId);
    };
    // ✅ IMPORTANT: include uni so the feed refresh + cursor are per-university
  }, [MARKETPLACE_SCOPE, uni]);

  // ✅ Load more (pagination)
  async function loadMore() {
    if (!cursor || loadingMore) return;

    setLoadingMore(true);
    try {
      const page = await fetchMarketplacePage({
        limit: 50,
        cursor,
        university: uni || "",
        includeComments: false,
      });

      const mapped = normalizeMarketplaceRows(page.items || []);
      const nextCursor = page.cursor ?? null;

      setItems((prev) => {
        const prevArr = Array.isArray(prev) ? prev : [];
        const seen = new Set(prevArr.map((x) => x?.id).filter(Boolean));
        const deduped = mapped.filter((x) => x?.id && !seen.has(x.id));
        return [...prevArr, ...deduped];
      });

      setCursor(nextCursor);
    } catch (err) {
      console.error("[StudentMarketplace] loadMore failed", err);
    } finally {
      setLoadingMore(false);
    }
  }
  // ✅ Auto-load the next marketplace page when user nears the bottom
useEffect(() => {
  const sentinel = loadMoreSentinelRef.current;

  if (!sentinel || !cursor) return;

  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries[0];

      if (entry?.isIntersecting && cursor && !loadingMore) {
        loadMore();
      }
    },
    {
      root: null,
      rootMargin: "300px 0px",
      threshold: 0,
    }
  );

  observer.observe(sentinel);

  return () => {
    observer.disconnect();
  };
}, [cursor, loadingMore]);

  /* ---------- Notifications ---------- */
  const [notiOpen, setNotiOpen] = useState(false);
  const [notis, setNotis] = useState(() => loadAllNotis());
  const myUnread = notis.filter((n) => n.toUserId === userId && !n.read).length; // ✅ canonical
  const [focusThread, setFocusThread] = useState(null); // { itemId, rootId }

  useEffect(() => {
    saveAllNotis(notis);
  }, [notis]);

  // 🔔 NOTE:
  // We no longer auto-load all comments in the feed (performance).
  // This effect now only derives notifications for threads already loaded into cache.
  useEffect(() => {
    if (!userId) return;

    const seen = loadSeenCommentsForUser(userId);
    const nextSeen = new Set(seen);
    let seenChanged = false;
    const newNotis = [];

    const markSeen = (commentId) => {
      if (!commentId) return false;
      if (nextSeen.has(commentId)) return false;
      nextSeen.add(commentId);
      seenChanged = true;
      return true;
    };

    for (const item of items || []) {
      if (!item?.id) continue;

      const flat = threadByItemId[item.id];
      if (!Array.isArray(flat) || !flat.length) continue;

      const sellerId = item.seller?.id;
      if (!sellerId) continue;

      const { getRoot } = buildCommentIndex(flat);

      for (const c of flat) {
        if (!c || !c.id) continue;
        if (!markSeen(c.id)) continue;

        const viewerId = c.authorId;
        if (!viewerId) continue;

        const root = getRoot(c);
        const rootAuthorId = root?.authorId;

        let toUserId = null;
        if (viewerId === sellerId) {
          if (rootAuthorId && rootAuthorId !== sellerId) toUserId = rootAuthorId;
        } else {
          toUserId = sellerId;
        }

        if (!toUserId || toUserId === viewerId) continue;
        if (toUserId !== userId) continue;

        newNotis.push({
          toUserId,
          fromUserId: viewerId,
          itemId: item.id,
          rootId: root?.id || c.id,
          message: `${c.author || "Someone"} replied on "${item.title}"`,
        });
      }
    }

    if (newNotis.length) {
      setNotis((all) => {
        const stamped = newNotis.map((n) => ({
          id: `n${Date.now()}_${Math.random().toString(36).slice(2)}`,
          ...n,
          createdAt: Date.now(),
          read: false,
        }));
        return [...stamped, ...all].slice(0, 200);
      });
    }

    if (seenChanged) saveSeenCommentsForUser(userId, nextSeen);
  }, [items, userId, threadByItemId]);

  const pushNotification = ({ toUserId, fromUserId, itemId, message, rootId }) => {
    const n = {
      id: `n${Date.now()}_${Math.random().toString(36).slice(2)}`,
      toUserId,
      fromUserId,
      itemId,
      rootId,
      message,
      createdAt: Date.now(),
      read: false,
    };
    setNotis((all) => [n, ...all].slice(0, 200));
  };

  const markNotiRead = (id) =>
    setNotis((all) => all.map((n) => (n.id === id ? { ...n, read: true } : n)));
  const markAllRead = () =>
    setNotis((all) => all.map((n) => (n.toUserId === userId ? { ...n, read: true } : n)));

  const jumpToListing = (itemId) => {
    const el = document.getElementById(`listing-${itemId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      el.classList.add("ring-2", "ring-blue-400");
      setTimeout(() => el.classList.remove("ring-2", "ring-blue-400"), 1800);
    }
  };

  /* ---------- Composer ---------- */
  const [openComposer, setOpenComposer] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const createBusyRef = useRef(false);
  const deletedListingIdsRef = useRef(new Set());
  const deletingListingIdsRef = useRef(new Set());
  const [title, setTitle] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState("$");
  const [mainCategory, setMainCategory] = useState(MAIN_CATEGORIES[0]);
  const [subCategory, setSubCategory] = useState(CATEGORY_MAP[MAIN_CATEGORIES[0]][0] || "");
  const [condition, setCondition] = useState("");
  const [desc, setDesc] = useState("");
  const [photos, setPhotos] = useState([]);
  const [sellerMobile, setSellerMobile] = useState("");
  const [sellerWhatsapp, setSellerWhatsapp] = useState("");
  const [sellerLocation, setSellerLocation] = useState(""); // ✅ NEW
  const [listingLabel, setListingLabel] = useState("");

  useEffect(() => {
    const first = CATEGORY_MAP[mainCategory]?.[0] ?? "";
    setSubCategory(first);
  }, [mainCategory]);

  async function persistAttachments(images = []) {
    const imgDescs = [];

    for (let i = 0; i < images.length; i++) {
      const src = images[i];
      const id = `mk_img_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const blob = dataURLtoBlob(src.dataUrl);

      await idbSet(id, blob);

      const thumb = await makeThumb(src.dataUrl, 360, 360, 0.72);

      let url = "";

      try {
        const up = await getMarketplaceUploadUrl({
          fileName: src.name || "image.jpg",
          contentType: blob.type || "image/jpeg",
        });

        if (up?.uploadUrl) {
          const putRes = await fetch(up.uploadUrl, {
            method: "PUT",
            headers: { "content-type": blob.type || "image/jpeg" },
            body: blob,
          });
          if (!putRes.ok) throw new Error(`S3 PUT failed: ${putRes.status}`);

          if (up?.url) {
            url = toCloudFrontUrl(up.url);
          } else if (up?.key) {
            const cleanKey = String(up.key || "").replace(/^\/+/, "");
            if (CLOUDFRONT_BASE && cleanKey) {
              url = `${CLOUDFRONT_BASE}/${cleanKey}`;
            }
          }
        }
      } catch (e) {
        console.warn("[Marketplace] upload failed, using local-only image:", e);
      }

      imgDescs.push({
        id,
        name: src.name || "image.jpg",
        mime: blob.type || "image/jpeg",
        thumb,
        ...(url ? { url } : {}),
      });
    }

    return imgDescs;
  }

  const onPickPhotos = async (e) => {
    const files = Array.from(e.target.files || []).filter((f) => f.type.startsWith("image/"));
    const slots = Math.max(0, 6 - photos.length);
    const chosen = files.slice(0, slots);

    const dataUrls = await Promise.all(
      chosen.map((f) => fileToDownscaledDataURL(f, 2200, 2200, 0.9, 1400))
    );

    const next = dataUrls.map((dataUrl, i) => ({
      name: chosen[i].name,
      dataUrl,
    }));
    setPhotos((arr) => [...arr, ...next]);
    e.target.value = "";
  };

  const onCreate = async (e) => {
    e.preventDefault();
    if (!title.trim() || !price || createBusyRef.current) return;
    createBusyRef.current = true;
    setCreateBusy(true);

    try {
      // Recheck only known blocked/expired access before uploading attachments.
      // The create endpoint remains the authority even when local state is stale.
      if (payInfo && (payInfo.canPost === false || payInfo.paymentPending ||
          (payInfo.paidUntil && toMs(payInfo.paidUntil) <= Date.now()))) {
        const ent = await getMarketplaceEntitlement(userId);
        setPayInfo(ent);
        if (ent?.canPost === false || ent?.paymentPending) {
          await openPaywall(ent.paymentPending ? "pending" : ent.limitReached ? "limit" : "payment", {}, ent);
          return;
        }
      }
      const imgs = await persistAttachments(photos);
      const tempId = `m${Date.now()}`;

      const myProgram =
        user?.program || user?.academicProgram || user?.programName || user?.selectedProgram || "";

      const myPhoto =
        user?.photoUrl ||
        user?.avatarUrl ||
        user?.profileImageUrl ||
        user?.profilePhotoUrl ||
        "";

      const baseItem = {
        title: title.trim(),
        price: Number(price),
        currency: (currency || "").slice(0, 4),
        mainCategory,
        subCategory: CATEGORY_MAP[mainCategory]?.length ? subCategory : "",
        condition,
        description: desc.trim(),
        images: imgs,
        likes: 0,
        saved: false,
        comments: [],

        sellerMobile: sellerMobile.trim(),
        sellerWhatsapp: sellerWhatsapp.trim(),
        sellerLocation: sellerLocation.trim(),
        listingLabel,

        seller: {
          id: userId, // ✅ canonical
          name: user?.name || user?.fullName || "Student",
          program: myProgram,
          photoUrl: myPhoto,
        },

        university: uni,
        createdAt: Date.now(),
        deleted: false,
      };

      const newItem = {
        id: tempId,
        scope: MARKETPLACE_SCOPE,
        ...baseItem,
      };

      const saved = await createMarketplaceItem({
        title: baseItem.title,
        description: baseItem.description,
        price: baseItem.price,
        currency: baseItem.currency,
        category: `${baseItem.mainCategory}${baseItem.subCategory ? ` • ${baseItem.subCategory}` : ""}`,
        condition: baseItem.condition || "Used",
        images: imgs,
        sellerId: baseItem.seller?.id || null,
        sellerName: baseItem.seller?.name || null,
        sellerProgram: baseItem.seller?.program || "",
        sellerPhotoUrl: baseItem.seller?.photoUrl || "",
        sellerMobile: baseItem.sellerMobile || "",
        sellerWhatsapp: baseItem.sellerWhatsapp || "",
        sellerLocation: baseItem.sellerLocation || "",
        listingLabel: baseItem.listingLabel || "",
        location: uni || null,
      });

      if (!saved?.id) throw new Error("Your listing could not be confirmed. Please check My listings before retrying.");

      const merged = { ...newItem, ...saved, id: saved.id };
      if (saved.price == null) merged.price = newItem.price;
      if (saved.currency == null) merged.currency = newItem.currency;
      if (!Array.isArray(saved.images)) merged.images = newItem.images;
      if (!saved.seller) merged.seller = newItem.seller;
      merged.createdAt = saved.createdAt || saved.created_at || newItem.createdAt;
      merged.comments = [];

      setItems((prev = []) => [merged, ...prev.filter((i) => i.id !== merged.id)]);
      setOpenComposer(false);
      setTitle("");
      setPrice("");
      setDesc("");
      setPhotos([]);
      setCurrency("$");
      setMainCategory(MAIN_CATEGORIES[0]);
      setSubCategory(CATEGORY_MAP[MAIN_CATEGORIES[0]][0] || "");
      setCondition("");
      setSellerMobile("");
      setSellerWhatsapp("");
      setSellerLocation("");
      setListingLabel("");

      // Keep the local allowance hint current without a new request per ad.
      setPayInfo((prev) => {
        if (!prev) return prev;
        if (activeAccess(prev) && prev.plan === "month_unlimited" && Number.isFinite(prev.activeAds)) {
          const activeAds = prev.activeAds + 1;
          return { ...prev, activeAds, limitReached: activeAds >= 30, canPost: activeAds < 30 };
        }
        if (!prev.isPaid && prev.freeRemaining > 0) {
          return { ...prev, freeRemaining: 0, canPost: false };
        }
        return prev;
      });
    } catch (err) {
      const code = err?.data?.error || err?.message;
      if (code === "MONTHLY_AD_LIMIT_REACHED") {
        await openPaywall("limit", err?.data || {});
      } else if (code === "PAYMENT_ACTIVATION_PENDING") {
        await openPaywall("pending");
      } else if (err?.status === 402 || code === "PAYMENT_REQUIRED") {
        await openPaywall("payment");
      } else {
        console.error("[StudentMarketplace] createMarketplaceItem failed", err);
        alert(code === "MARKETPLACE_MAINTENANCE"
          ? "Marketplace posting is temporarily unavailable. Your draft has been kept."
          : code === "LISTING_TRANSACTION_CONFLICT"
            ? "Your listing was not posted. Please retry."
            : (err?.data?.message || err?.message || "Could not post your listing. Please try again."));
      }
    } finally {
      createBusyRef.current = false;
      setCreateBusy(false);
    }
  };

  /* ---------- Filters ---------- */
  const [q, setQ] = useState("");
  const [catFilter, setCatFilter] = useState("All");
  const [subFilter, setSubFilter] = useState("All");
  const [showMine, setShowMine] = useState(false);
  const [mobileMarketPanel, setMobileMarketPanel] = useState("");
  const [mobileSort, setMobileSort] = useState("top");

  // ✅ NEW: show listings for a specific seller (set by "View all listings")
  /*const [sellerOnlyId, setSellerOnlyId] = useState(null); // string | null*/

  /*const visibleItems = items.filter((i) => !i.deleted).filter((i) => i.university === uni);

  const filtered = visibleItems
    .filter((i) => (catFilter === "All" ? true : i.mainCategory === catFilter))
    .filter((i) => (subFilter === "All" ? true : (i.subCategory || "") === subFilter))
    .filter((i) => (showMine ? i.seller && i.seller.id === userId : true)) // ✅ canonical
    .filter((i) =>
      q
        ? i.title.toLowerCase().includes(q.toLowerCase()) ||
          i.description.toLowerCase().includes(q.toLowerCase())
        : true
    );*/

  const visibleItems = items
  .filter((i) => !i.deleted && !deletedListingIdsRef.current.has(i.id))
  .filter((i) => !Number(i.ttl || 0) || Number(i.ttl) > Math.floor(Date.now() / 1000))
  .filter((i) => i.university === uni);

/*const filtered = visibleItems
  .filter((i) => (catFilter === "All" ? true : i.mainCategory === catFilter))
  .filter((i) => (subFilter === "All" ? true : (i.subCategory || "") === subFilter))
  // ✅ If sellerOnlyId is set, show only that seller’s listings.
  // Otherwise, keep your existing "My listings" toggle behavior.
  .filter((i) => {
    const sid = String(i?.seller?.id || "").trim();
    if (sellerOnlyId) return sid === String(sellerOnlyId);
    if (showMine) return sid === String(userId);
    return true;
  })
  .filter((i) =>
    q
      ? i.title.toLowerCase().includes(q.toLowerCase()) ||
        i.description.toLowerCase().includes(q.toLowerCase())
      : true
  );*/
  const filteredBase = visibleItems
  .filter((i) => (catFilter === "All" ? true : i.mainCategory === catFilter))
  .filter((i) => (subFilter === "All" ? true : (i.subCategory || "") === subFilter))
  // ✅ If sellerOnlyId is set, show only that seller’s listings.
  // Otherwise, keep your existing "My listings" toggle behavior.
  .filter((i) => {
    const sid = String(i?.seller?.id || "").trim();

    if (sellerOnlyId) return sid === String(sellerOnlyId);

    if (showMine) return sid === String(userId);

    return true;
  })
  .filter((i) =>
    q
      ? i.title.toLowerCase().includes(q.toLowerCase()) ||
        i.description.toLowerCase().includes(q.toLowerCase())
      : true
  );

const filtered =
  mobileSort === "saved"
    ? filteredBase.filter((i) => i.saved)
    : mobileSort === "newest"
    ? [...filteredBase].sort(
        (a, b) =>
          new Date(b.createdAt || 0).getTime() -
          new Date(a.createdAt || 0).getTime()
      )
    : filteredBase;





  /* ---------- Interactions & comment/notification logic ---------- */
  const toggleLike = (id) =>
    setItems((prev) =>
      prev.map((i) =>
        i.id === id
          ? {
              ...i,
              likes: i._liked ? i.likes - 1 : i.likes + 1,
              _liked: !i._liked,
            }
          : i
      )
    );
  const toggleSave = (id) =>
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, saved: !i.saved } : i)));

  const buildCommentIndex = (comments = []) => {
    const byId = new Map();
    comments.forEach((c) => byId.set(c.id, c));
    const getRoot = (c) => {
      let cur = c;
      while (cur && cur.parentId) cur = byId.get(cur.parentId);
      return cur || c;
    };
    return { byId, getRoot };
  };

  // ✅ Updated: optimistic comment writes go into thread cache (NOT feed items)
  const addComment = (itemId, text, viewer, parentId = null) => {
    if (!text || !text.trim()) return;
    const trimmed = text.trim();

    const comment = {
      id: `c${Date.now()}_${Math.random().toString(36).slice(2)}`,
      parentId: parentId || null,
      text: trimmed,
      authorId: viewer?.id,
      author: viewer?.name,
      authorProgram: viewer?.program,
      authorPhoto: viewer?.photoUrl,
      createdAt: Date.now(),
    };

    // 1️⃣ Optimistic cache update
    setThreadByItemId((m) => {
      const prev = Array.isArray(m[itemId]) ? m[itemId] : [];
      const next = [...prev, comment];

      // 🔔 keep your existing notification logic
      const item = (items || []).find((x) => x?.id === itemId);
      const sellerId = item?.seller?.id;
      const title = item?.title || "this item";

      const { getRoot } = buildCommentIndex(next);
      const root = getRoot(comment);
      const rootAuthorId = root?.authorId;

      let toUserId = null;
      if (viewer?.id === sellerId) {
        if (rootAuthorId && rootAuthorId !== sellerId) toUserId = rootAuthorId;
      } else {
        toUserId = sellerId;
      }

      if (toUserId && toUserId !== viewer?.id) {
        pushNotification({
          toUserId,
          fromUserId: viewer?.id,
          itemId,
          rootId: root?.id || comment.id,
          message: `${viewer?.name || "Someone"} replied on "${title}"`,
        });
      }

      return { ...m, [itemId]: next };
    });

    // 2️⃣ Persist to backend so comments are global and survive refresh
    (async () => {
      try {
        if (!parentId) {
          await createMarketplaceComment({
            itemId,
            text: trimmed,
            authorId: viewer?.id,
            authorName: viewer?.name,
            authorProgram: viewer?.program,
            authorPhoto: viewer?.photoUrl,
          });
        } else {
          await createMarketplaceReply({
            itemId,
            commentId: parentId,
            text: trimmed,
            authorId: viewer?.id,
            authorName: viewer?.name,
            authorProgram: viewer?.program,
            authorPhoto: viewer?.photoUrl,
          });
        }
      } catch (err) {
        console.error("[StudentMarketplace] addComment backend save failed", err);
      }
    })();
  };

  const deleteListing = async (id) => {
    if (deletingListingIdsRef.current.has(id)) return;
    deletingListingIdsRef.current.add(id);
    try {
      await deleteMarketplaceItem(id);
      deletedListingIdsRef.current.add(id);
      setItems((prev) => prev.map((i) => (i.id === id ? { ...i, deleted: true } : i)));
      setPayInfo((prev) => {
        if (!activeAccess(prev) || prev.plan !== "month_unlimited" || !Number.isFinite(prev.activeAds)) return prev;
        const activeAds = Math.max(0, prev.activeAds - 1);
        return { ...prev, activeAds, limitReached: activeAds >= 30, canPost: !prev.paymentPending && activeAds < 30 };
      });
    } catch (err) {
      console.error("[StudentMarketplace] deleteMarketplaceItem failed", err);
      alert(err?.data?.message || "Could not delete this listing. Please try again.");
    } finally {
      deletingListingIdsRef.current.delete(id);
    }
  };

  /* ---------- Read more helper ---------- */
  function ReadMore({ text }) {
    const [open, setOpen] = useState(false);
    return (
      <div className="text-sm text-slate-700">
        <p className={`${open ? "" : "line-clamp-2"} whitespace-pre-wrap`}>{text}</p>
        {text && text.length > 0 && (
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

  /* ---------- Lightbox ---------- */
  const [lightbox, setLightbox] = useState({
    open: false,
    items: [],
    index: 0,
    details: null,
  });
  const openLightbox = (images, index, details) => {
    if (!Array.isArray(images) || !images.length || !images[index]) return;
    setLightbox({ open: true, items: images, index, details });
  };
  const closeLightbox = () => setLightbox({ open: false, items: [], index: 0, details: null });
  const step = (dir) =>
    setLightbox((l) => l.items.length ? {
      ...l,
      index: (l.index + dir + l.items.length) % l.items.length,
    } : l);
  const selectLightboxPhoto = (index) =>
    setLightbox((l) => l.items[index] ? { ...l, index } : l);
  const selectedPhotoListing = lightbox.open
    ? visibleItems.find((item) => item.id === lightbox.details?.listingId)
    : null;

  // Close the viewer if its listing is no longer available to this page.
  useEffect(() => {
    if (lightbox.open && !selectedPhotoListing) {
      setLightbox({ open: false, items: [], index: 0, details: null });
    }
  }, [lightbox.open, selectedPhotoListing]);

  /* ---------- UI ---------- */
  const currentSubcats = CATEGORY_MAP[catFilter] || [];
  const subFilterOptions = catFilter === "All" ? [] : currentSubcats;

  return (
    <div className="min-h-screen bg-[#f3f6fb] relative">
      <style>{`
  .mk-cond{
    font-weight: 700;
    font-size: 0.95rem; /* slightly bigger than your old text-xs */
    line-height: 1.1;
  }
  .mk-blink{
    animation: mkBlink 1s infinite;
  }
  @keyframes mkBlink{
    0%, 100% { opacity: 1; }
    50% { opacity: 0.2; }
  }
`}</style>

      {/* Notifications bell */}
      <div className="fixed right-4 bottom-6 z-40">
        <button
          onClick={() => setNotiOpen((o) => !o)}
          className="relative rounded-full border border-slate-200 bg-white shadow px-3 py-2 text-sm hover:bg-slate-50"
          title="Notifications"
        >
          🔔 Notifications
          {myUnread > 0 && (
            <span className="absolute -top-2 -right-2 bg-red-600 text-white text-[10px] rounded-full px-1.5 py-0.5">
              {myUnread}
            </span>
          )}
        </button>
        {notiOpen && (
          <div className="mt-2 w-80 max-h-[60vh] overflow-auto rounded-xl border border-slate-200 bg-white shadow-lg">
            <div className="px-3 py-2 flex items-center gap-2 border-b border-slate-100">
              <div className="font-semibold text-sm">Notifications</div>
              <button onClick={markAllRead} className="ml-auto text-xs text-blue-600 underline">
                Mark all read
              </button>
            </div>
            <ul className="divide-y divide-slate-100">
              {notis.filter((n) => n.toUserId === userId).length === 0 && (
                <li className="px-3 py-3 text-sm text-slate-500">No notifications yet.</li>
              )}
              {notis
                .filter((n) => n.toUserId === userId)
                .map((n) => (
                  <li
                    key={n.id}
                    className={`px-3 py-2 ${n.read ? "bg-white" : "bg-blue-50/40"}`}
                  >
                    <button
                      className="w-full text-left"
                      onClick={() => {
                        markNotiRead(n.id);
                        setNotiOpen(false);
                        setFocusThread({ itemId: n.itemId, rootId: n.rootId });

                        // ✅ Ensure thread loaded before jump highlight if user opens it
                        ensureThreadLoaded(n.itemId);

                        jumpToListing(n.itemId);
                      }}
                    >
                      <div className="text-sm text-slate-900">{n.message}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {timeAgo(n.createdAt)} ago • Go to thread
                      </div>
                    </button>
                  </li>
                ))}
            </ul>
          </div>
        )}
      </div>

      {/* Layout */}
     
        {/*<main className="max-w-[1360px] mx-auto px-0 sm:px-3 lg:px-5 pt-[115px] pb-3 sm:pt-3 lg:py-6 grid grid-cols-1 lg:grid-cols-[260px_minmax(780px,1fr)_260px] gap-2 sm:gap-3 lg:gap-5">*/}
          {/* Student Marketplace announcement strip */}
      <div
        className="w-full h-[28px] bg-[#1E3A5F]"
        aria-label="ScholarsKnowledge marketplace announcements"
      />

      {/* Layout */}
      <main className="max-w-[1360px] mx-auto px-0 sm:px-3 lg:px-5 pt-[115px] pb-3 sm:pt-1 lg:pt-2 lg:pb-6 grid grid-cols-1 lg:grid-cols-[260px_minmax(780px,1fr)_260px] gap-2 sm:gap-3 lg:gap-5">
        {/* LEFT: Filters */}
        <aside className="hidden lg:block space-y-2 pb-32">
         
          <Card square>
  <div className="border-b border-[#244c75] bg-gradient-to-r from-[#183b66] via-[#20517b] to-[#256b85] px-3 py-1.5">
    <div className="grid grid-cols-[30px_1fr_30px] items-center gap-1">
      <div className="ml-1 flex h-7 w-7 items-center justify-center rounded-md bg-white/15 ring-1 ring-white/25">
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5"
          aria-hidden="true"
        >
          <path
            d="M2.75 4.5h2.1l1.05 5.1a1.8 1.8 0 0 0 1.76 1.4h8.2a1.8 1.8 0 0 0 1.74-1.31l1.2-4.19H6.2"
            fill="none"
            stroke="white"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="9.2" cy="17.4" r="1.7" fill="white" />
          <circle cx="16.4" cy="17.4" r="1.7" fill="white" />
          <path
            d="M8.1 14.2h8.7"
            stroke="white"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
      </div>

      {/*<span className="text-center text-sm font-bold text-white">*/}
        <span className="text-center text-[14px] font-bold leading-none tracking-tight text-white whitespace-nowrap">
        Student Marketplace
      </span>

      <span
        aria-hidden="true"
        className="mr-1 flex h-6 w-6 items-center justify-center rounded-full bg-[#e7f2f6] text-base font-black leading-none text-[#174568] shadow-sm ring-2 ring-white/30"
      >
        $
      </span>
    </div>
  </div>
  <CardBody className="!px-3 !py-2">
    <p className="text-[11px] leading-4 text-slate-700 text-center">Only for {uni || "your university"}.</p>
    {feedError && <p className="mt-2 text-xs text-red-600 text-center">{feedError}</p>}
    {/*<div className="mt-1 text-[11px] text-slate-500 text-center h-4">
      {feedLoading ? "Refreshing listings…" : "\u00A0"}
    </div>*/}
  </CardBody>
</Card>

         <div className="mb-0">
  <button
    onClick={() =>
      setShowMine((v) => {
        const next = !v;
        if (next) setSellerFilter(null);
        return next;
      })
    }
    className={`w-full rounded-full px-4 py-1.5 text-[13px] font-semibold transition ${
      showMine
        ? "bg-[#205b7e] text-white border border-[#205b7e]"
        : "bg-[#deedff] border border-[#c4daf3] text-[#244560] hover:bg-[#d2e5fc]"
    }`}
  >
    My listings: {showMine ? "On" : "Off"}
  </button>
</div>


             {showMine && (
  <p className="mt-2 text-center text-xs text-slate-500">
    Showing only your listings.
  </p>
)}

          {/*<Card square>
            <CardHeader title="Search" square />
            <CardBody>
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search listings…"
                className="w-full border border-slate-200 rounded px-3 py-2"
              />
            </CardBody>
          </Card>

          {/*<Card square>
            <CardHeader title="Search" square />
            <CardBody>
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search listings…"
                className="w-full border border-slate-200 rounded px-3 py-2"
              />
            </CardBody>
          </Card>*/}

          <Card square className="!mt-2">
            <CardHeader title="Search by Category" square small />
            <CardBody className="!px-3 !py-2 space-y-2">
              <select
                value={catFilter}
                onChange={(e) => {
                  setCatFilter(e.target.value);
                  setSubFilter("All");
                }}
                className="w-full border border-[#cbdbe4] rounded px-3 py-1.5 text-[13px] bg-[#f8fbfc] text-[#203e59] focus:border-[#327c97] focus:outline-none"
              >
<option value="All">All</option>

{DEFAULT_MAIN_CATEGORIES.map((c) => (
  <option key={c} value={c}>
    {c}
  </option>
))}

{CATEGORY_GROUPS.map((group) => (
 
  <optgroup
  key={group.label}
  label={"━━ " + group.label + " ━━"}
  className={
    group.label === "Women's Services"
      ? "bg-pink-100 text-pink-700 font-bold"
      : group.label === "Men's Services"
      ? "bg-blue-100 text-blue-700 font-bold"
      : group.label === "Technical Services"
      ? "bg-indigo-100 text-indigo-700 font-bold"
      : "bg-amber-100 text-amber-700 font-bold"
  }
>
      {group.categories.map((c) => (
      <option key={c} value={c}>
        {c}
      </option>
    ))}
  </optgroup>
))}
              </select>

              {subFilterOptions.length > 0 && (
                <select
                  value={subFilter}
                  onChange={(e) => setSubFilter(e.target.value)}
                  className="w-full border border-[#cbdbe4] rounded px-3 py-1.5 text-[13px] bg-[#f8fbfc] text-[#203e59] focus:border-[#327c97] focus:outline-none"
                >
                  <option>All</option>
                  {subFilterOptions.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              )}
            </CardBody>
          </Card>

          <Card square>
            <CardHeader title="Students' links" square small />
            <CardBody className="!px-3 !py-2 text-[13px] space-y-1 text-center">
              <Link
                to="/platform/university"
                className="inline-flex items-center justify-center w-full rounded px-3 py-1.5 border border-[#d7e4ea] bg-[#f8fbfc] text-[#244560] hover:bg-[#edf5f8] hover:border-[#b7d1de] transition-colors"
              >
                University Academic Platform
              </Link>
              <Link
                to="/platform/country"
                className="block w-full text-left px-4 py-2 text-[13px] text-[#244560] hover:bg-[#edf5f8] border-b border-[#e0eaf0] transition-colors"
              >
                Country Academic Platform
              </Link>
              <Link
                to="/platform/global"
                className="inline-flex items-center justify-center w-full rounded px-3 py-1.5 border border-[#d7e4ea] bg-[#f8fbfc] text-[#244560] hover:bg-[#edf5f8] hover:border-[#b7d1de] transition-colors"
              >
                Global Academic Platform
              </Link>
              <Link
                to="/student/dashboard?tab=profile"
                className="inline-flex items-center justify-center w-full rounded px-3 py-1.5 border border-[#d7e4ea] bg-[#f8fbfc] text-[#244560] hover:bg-[#edf5f8] hover:border-[#b7d1de] transition-colors"
              >
                View My Profile
              </Link>
            </CardBody>
          </Card>

        <AcademicLeftAdRail placement="sidebar"  tall={(filtered)?.length >= 5}  contentCount={(filtered)?.length} />

</aside>

        {/* CENTER: Composer + Feed */}
        {/*<section className="space-y-4">*/}
        <section className="space-y-1">
          <Card>
            <CardBody>
              {!openComposer ? (
                <div className="flex items-center gap-3">
                  <Avatar url={user?.photoUrl} name={user?.name} />
                  <button
                    onClick={() => setOpenComposer(true)}
                    
                    className="flex-1 text-left border border-slate-200 rounded-full px-4 py-3 bg-white hover:bg-slate-50 text-slate-600"
                  >
                    Create listing to start your business
                  </button>
                </div>
              ) : (

                
               <form onSubmit={onCreate} className="space-y-3 px-4 sm:px-0">
  <div className="flex items-center gap-3">
    <Avatar url={user?.photoUrl} name={user?.name} />

    {/*<div className="min-w-0 flex-1">*/}
      <div className="min-w-0 flex-1">
  
      <div className="text-base sm:text-sm font-semibold text-slate-900 truncate">
        {user?.name}
      </div>
      <div className="text-sm sm:text-xs text-slate-600 truncate">
        {user?.program}
      </div>
    </div>

    <div className="hidden sm:flex ml-auto items-center gap-2">
      <select
        value={mainCategory}
        onChange={(e) => setMainCategory(e.target.value)}
        className="border border-slate-200 rounded px-2 py-1 text-sm"
      >
        {DEFAULT_MAIN_CATEGORIES.map((c) => (
  <option key={c} value={c}>{c}</option>
))}

{CATEGORY_GROUPS.map((group) => (
 
    <optgroup
  key={group.label}
  label={"━━ " + group.label + " ━━"}
  className={
    group.label === "Women's Services"
      ? "bg-pink-100 text-pink-700 font-bold"
      : group.label === "Men's Services"
      ? "bg-blue-100 text-blue-700 font-bold"
      : group.label === "Technical Services"
      ? "bg-indigo-100 text-indigo-700 font-bold"
      : "bg-amber-100 text-amber-700 font-bold"
  }
>
    {group.categories.map((c) => (
      <option key={c} value={c}>{c}</option>
    ))}
  </optgroup>
))}
      </select>

      {CATEGORY_MAP[mainCategory]?.length > 0 && (
        <select
          value={subCategory}
          onChange={(e) => setSubCategory(e.target.value)}
          className="border border-slate-200 rounded px-2 py-1 text-sm"
        >
          {CATEGORY_MAP[mainCategory].map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      )}
    </div>
  </div>

  <div className="grid grid-cols-2 gap-2 sm:hidden">
    <select
      value={mainCategory}
      onChange={(e) => setMainCategory(e.target.value)}
      className="w-full border border-slate-200 rounded-xl px-3 py-3 text-sm bg-white"
    >
      {DEFAULT_MAIN_CATEGORIES.map((c) => (
  <option key={c} value={c}>{c}</option>
))}

{CATEGORY_GROUPS.map((group) => (
    <optgroup
  key={group.label}
  label={"━━ " + group.label + " ━━"}
  className={
    group.label === "Women's Services"
      ? "bg-pink-100 text-pink-700 font-bold"
      : group.label === "Men's Services"
      ? "bg-blue-100 text-blue-700 font-bold"
      : group.label === "Technical Services"
      ? "bg-indigo-100 text-indigo-700 font-bold"
      : "bg-amber-100 text-amber-700 font-bold"
  }
>
    {group.categories.map((c) => (
      <option key={c} value={c}>{c}</option>
    ))}
  </optgroup>
))}
    </select>

    {CATEGORY_MAP[mainCategory]?.length > 0 && (
      <select
        value={subCategory}
        onChange={(e) => setSubCategory(e.target.value)}
        className="w-full border border-slate-200 rounded-xl px-3 py-3 text-sm bg-white"
      >
        {CATEGORY_MAP[mainCategory].map((s) => (
          <option key={s} value={s}>{s}</option>
        ))}
      </select>
    )}
  </div>

  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
    <input
      value={title}
      onChange={(e) => setTitle(e.target.value)}
      placeholder="Title (e.g., Dell XPS 13, 16GB RAM)"
      className="w-full border border-slate-200 rounded-xl sm:rounded px-3 py-3 sm:py-2 text-sm"
    />

    <div className="flex items-center gap-2">
      <input
        value={currency}
        onChange={(e) => setCurrency(e.target.value)}
        placeholder="$"
        className="w-16 sm:w-16 border border-slate-200 rounded-xl sm:rounded px-3 py-3 sm:py-2 text-center text-sm"
        maxLength={4}
      />
      <input
        value={price}
        onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ""))}
        placeholder="Price"
        className="w-full border border-slate-200 rounded-xl sm:rounded px-3 py-3 sm:py-2 text-sm"
      />
    </div>
  </div>

  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
    <select
      value={condition}
      onChange={(e) => setCondition(e.target.value)}
      className={`border border-slate-200 rounded-xl sm:rounded px-3 py-3 sm:py-2 font-semibold bg-white ${
        condition === "New Arrivals"
          ? "text-green-600"
          : condition === "Brand New"
          ? "text-purple-600"
          : condition === "Used-like New"
          ? "text-blue-600"
          : condition === "Used-Good"
          ? "text-blue-900"
          : condition === "Used-Fair"
          ? "text-black"
          : "text-slate-700"
      }`}
    >
      <option value="" className="font-semibold text-slate-700">
        Condition (optional)
      </option>
      <option className="font-semibold text-purple-600">Brand New</option>
      <option className="font-semibold text-blue-600">Used-like New</option>
      <option className="font-semibold text-blue-900">Used-Good</option>
      <option className="font-semibold text-black">Used-Fair</option>
    </select>

    <label className="w-full border border-slate-200 rounded-xl sm:rounded px-3 py-3 sm:py-2 text-sm text-slate-700 cursor-pointer inline-flex items-center gap-2 bg-white">
      📷 Photos (max 6)
      <input type="file" accept="image/*" multiple className="hidden" onChange={onPickPhotos} />
    </label>
  </div>

  <textarea
    value={desc}
    onChange={(e) => setDesc(e.target.value)}
    rows={3}
    placeholder="Describe the item, condition, campus pickup point…"
    className="w-full border border-slate-200 rounded-xl sm:rounded px-3 py-3 sm:py-2 text-sm"
  />

  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
    <input
      value={sellerWhatsapp}
      onChange={(e) => setSellerWhatsapp(e.target.value)}
      placeholder="WhatsApp number e.g. +1 202 555 0123"
      className="w-full border border-slate-200 rounded-xl sm:rounded px-3 py-3 sm:py-2 text-sm"
    />
    <input
      value={sellerMobile}
      onChange={(e) => setSellerMobile(e.target.value)}
      placeholder="Mobile number e.g. +1 202 555 0456"
      className="w-full border border-slate-200 rounded-xl sm:rounded px-3 py-3 sm:py-2 text-sm"
    />
    <input
      value={sellerLocation}
      onChange={(e) => setSellerLocation(e.target.value)}
      placeholder="Location of availability e.g. Campus Gate A, Dorm B, City Center"
      className="w-full border border-slate-200 rounded-xl sm:rounded px-3 py-3 sm:py-2 text-sm"
    />

    <select
  value={listingLabel}
  onChange={(e) => setListingLabel(e.target.value)}
  className="w-full border border-slate-200 rounded-xl sm:rounded px-3 py-3 sm:py-2 text-sm bg-white text-slate-700"
>
  <option value="">Listing option (optional)</option>
  <option value="Price Negotiable">Price Negotiable</option>
  <option value="Promotion">📣 Promotion</option>
  <option value="Sales">Sales</option>
</select>
  </div>

  {photos.length > 0 && (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
      {photos.map((img, idx) => (
        <div key={idx} className="relative">
          <img src={img.dataUrl} alt={img.name} className="w-full h-32 object-cover rounded" />
          <button
            type="button"
            onClick={() => setPhotos((arr) => arr.filter((_, i) => i !== idx))}
            className="absolute right-1 top-1 bg-white/80 text-xs px-1 rounded"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  )}

  <div className="grid grid-cols-2 gap-3 sm:flex sm:items-center sm:justify-end">
    <button
      type="button"
      disabled={createBusy}
      onClick={() => {
        setOpenComposer(false);
        setTitle("");
        setPrice("");
        setDesc("");
        setPhotos([]);
        setCurrency("$");
        setMainCategory(MAIN_CATEGORIES[0]);
        setSubCategory(CATEGORY_MAP[MAIN_CATEGORIES[0]][0] || "");
        setCondition("");
        setSellerMobile("");
        setSellerWhatsapp("");
        setSellerLocation("");
      }}
      className="rounded-full border border-slate-200 px-4 py-3 sm:py-2 text-sm font-semibold hover:bg-slate-50"
    >
      Cancel
    </button>

    <button
      type="submit"
      disabled={createBusy}
      className="rounded-full bg-blue-600 text-white px-4 py-3 sm:py-2 text-sm font-semibold hover:bg-blue-700 disabled:opacity-60"
    >
      {createBusy ? "Posting…" : "Post"}
    </button>
  </div>
</form>



              )}
            </CardBody>
          </Card>

          {/* MOBILE marketplace navigation/filter card */}
<Card className="block lg:hidden overflow-hidden">
  <div className="border border-slate-200 bg-white">

    {/*<div className="px-4 pt-3 flex items-center gap-2 text-sm text-slate-600">*/}
    <div className="px-4 pt-3 flex items-center gap-1 overflow-x-auto whitespace-nowrap text-sm text-slate-600">
  <span className="shrink-0">Showing:</span>

  <button
    type="button"
    onClick={() => setMobileSort("top")}
    className={
      "shrink-0 rounded-full px-2.5 py-1 text-xs font-medium " +
      (mobileSort === "top"
        ? "bg-blue-600 text-white"
        : "border border-slate-200 bg-white")
    }
  >
    Top
  </button>

  <button
    type="button"
    onClick={() => setMobileSort("newest")}
    className={
      "shrink-0 rounded-full px-2.5 py-1 text-xs font-medium " +
      (mobileSort === "newest"
        ? "bg-blue-600 text-white"
        : "border border-slate-200 bg-white")
    }
  >
    ⭐Newest
  </button>

  <button
    type="button"
    onClick={() => setMobileSort("saved")}
    className={
      "shrink-0 rounded-full px-2.5 py-1 text-xs font-medium " +
      (mobileSort === "saved"
        ? "bg-blue-600 text-white"
        : "border border-slate-200 bg-white")
    }
  >
    Saved
  </button>

  <button
    type="button"
    onClick={() =>
      setMobileMarketPanel((p) => (p === "safety" ? "" : "safety"))
    }
    className={
      "shrink-0 rounded-full px-2.5 py-1 text-xs font-medium " +
      (mobileMarketPanel === "safety"
        ? "bg-blue-600 text-white"
        : "border border-slate-200 bg-white")
    }
  >
    ⚠️ Safety tips
  </button>
</div>

    <div className="px-4 py-3 grid grid-cols-3 gap-2">
      <button
        type="button"
        onClick={() => {
          setShowMine((v) => !v);
          setSellerFilter(null);
          setMobileMarketPanel("");
        }}
        className={`rounded-full border px-3 py-2 text-xs font-medium ${
          showMine ? "bg-blue-600 text-white border-blue-600" : "bg-white border-slate-200"
        }`}
      >
        My listings
      </button>

      <button
        type="button"
        onClick={() =>
          setMobileMarketPanel((p) => (p === "links" ? "" : "links"))
        }
        className={`rounded-full border px-3 py-2 text-xs font-medium ${
          mobileMarketPanel === "links"
            ? "bg-blue-600 text-white border-blue-600"
            : "bg-white border-slate-200"
        }`}
      >
        Students' links
      </button>

      <button
        type="button"
        onClick={() =>
          setMobileMarketPanel((p) => (p === "category" ? "" : "category"))
        }
        className={`rounded-full border px-3 py-2 text-xs font-medium ${
          mobileMarketPanel === "category"
            ? "bg-blue-600 text-white border-blue-600"
            : "bg-white border-slate-200"
        }`}
      >
        Category
      </button>
    </div>

    {mobileMarketPanel === "safety" && (
  <div className="px-4 pb-3">
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="bg-[#7bdad1]/90 px-3 py-2 text-sm font-semibold text-slate-900">
        <span className="inline-flex items-center gap-2">
          <img
            src="/images/Studentmarketsafety.jpg"
            alt="Warning"
            className="h-6 w-6 shrink-0 object-contain"
          />
          <span>Marketplace Safety tips</span>
          <img
            src="/images/Studentmarketsafety1.png"
            alt="Safety"
            className="h-6 w-6 shrink-0 object-contain"
          />
        </span>
      </div>

      <div className="p-4">
        <ul className="text-sm text-[#344e62] list-disc pl-5 space-y-1">
          <li>Meet on campus in public places.</li>
          <li>Do not pay or send any money to anybody.</li>
          <li>Check items before you pay.</li>
          <li>Avoid scam or suspicious conversation.</li>
        </ul>
      </div>
    </div>
  </div>
)}

    {mobileMarketPanel === "links" && (
      <div className="px-4 pb-3 grid grid-cols-1 gap-2">
        <Link to="/platform/university" className="rounded-xl border border-slate-200 px-4 py-3 text-sm">
          University Academic Platform
        </Link>
        <Link to="/platform/country"
      className="rounded-xl border border-slate-200 px-4 py-3 text-sm">
      Country Academic Platform
        </Link>

        <Link to="/platform/global" className="rounded-xl border border-slate-200 px-4 py-3 text-sm">
          Global Academic Platform
        </Link>

        <Link to="/student/dashboard?tab=profile" className="rounded-xl border border-slate-200 px-4 py-3 text-sm">
          Back to dashboard
        </Link>
      </div>
    )}


    {mobileMarketPanel === "category" && (
      <div className="px-4 pb-3 grid grid-cols-1 gap-2">
        <select
          value={catFilter}
          onChange={(e) => {
            setCatFilter(e.target.value);
            setSubFilter("All");
          }}
          className="w-full rounded-xl border border-slate-200 px-3 py-3 text-sm bg-white"
        >
          
  <option value="All">All categories</option>

{DEFAULT_MAIN_CATEGORIES.map((c) => (
  <option key={c} value={c}>{c}</option>
))}

{CATEGORY_GROUPS.map((group) => (
  <optgroup key={group.label} label={group.label}>
    {group.categories.map((c) => (
      <option key={c} value={c}>{c}</option>
    ))}
  </optgroup>
))}
        </select>

        {subFilterOptions.length > 0 && (
          <select
            value={subFilter}
            onChange={(e) => setSubFilter(e.target.value)}
            className="w-full rounded-xl border border-slate-200 px-3 py-3 text-sm bg-white"
          >
            <option value="All">All subcategories</option>
            {subFilterOptions.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        )}
      </div>
    )}

    <div className="px-4 pb-4">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search listings..."
        className="w-full rounded border border-slate-200 px-3 py-3 text-sm"
      />
    </div>
  </div>
</Card>

          {/*{filtered.map((item) => {*/}
          {((bannerRows) => (
    <>
      <BannerAdPortal enabled={bannerRows.length > 0} />
      {bannerRows.map((item, idx) => {
            const sellerFromPost = item.seller && typeof item.seller === "object" ? item.seller : {};

            const seller = {
              id: sellerFromPost.id ?? sellerFromPost.uid ?? item.sellerId ?? item.authorId ?? item.ownerId ?? null,
              name:
                sellerFromPost.name ??
                sellerFromPost.fullName ??
                item.sellerName ??
                item.authorName ??
                item.author ??
                item.userName ??
                "Student",
              program: sellerFromPost.program ?? item.sellerProgram ?? item.authorProgram ?? item.program ?? "",
              photoUrl:
                sellerFromPost.photoUrl ??
                sellerFromPost.avatarUrl ??
                item.sellerPhotoUrl ??
                item.sellerPhoto ??
                item.authorPhoto ??
                item.photoUrl ??
                "",
            };

            const mobile = (item.sellerMobile ?? item.mobile ?? "").toString().trim();
            const whatsapp = (item.sellerWhatsapp ?? item.whatsapp ?? "").toString().trim();
            const locationText = (item.sellerLocation ?? item.availabilityLocation ?? item.locationText ?? "")
              .toString()
              .trim();

            const itemForComments = item.seller ? item : { ...item, seller };

            const bodyText =
              typeof item.description === "string" && item.description.trim().length
                ? item.description
                : typeof item.text === "string"
                ? item.text
                : "";

            const rawPrice = item.price ?? item.meta?.price ?? item.meta?.marketplace?.price ?? item.details?.price ?? item.extra?.price;

            const priceNum = Number(rawPrice);
            const hasPrice = Number.isFinite(priceNum);

            const rawCurrency =
              item.currency ??
              item.meta?.currency ??
              item.meta?.marketplace?.currency ??
              item.details?.currency ??
              item.extra?.currency ??
              "";

            const currencyLabel = String(rawCurrency).trim() || (hasPrice ? "$" : "");

           return (
  <div key={item.id} className="space-y-1">
    <Card id={`listing-${item.id}`}>
    
    <CardBody>
                  
<div className="hidden sm:flex items-center gap-3">
  <Avatar url={seller.photoUrl} name={seller.name} />

  <div className="min-w-0">
    <div className="font-semibold text-slate-900">{seller.name}</div>
    <div className="text-xs text-slate-500">
      {seller.program} {item.createdAt ? `• ${new Date(item.createdAt).toLocaleString()}` : ""}
    </div>
  </div>

  

  <Badge>
    <button
      type="button"
      className="hover:underline focus-visible:underline focus:outline-none"
      title={`Show all ${item.mainCategory} listings`}
      onClick={() => {
        setSellerFilter(null);
        setShowMine(false);
        setQ("");
        setMobileSort("top");
        setCatFilter(item.mainCategory || "All");
        setSubFilter("All");
      }}
    >
      {item.mainCategory}
    </button>
    {item.subCategory && (
      <>
        {" • "}
        <button
          type="button"
          className="hover:underline focus-visible:underline focus:outline-none"
          title={`Show ${item.subCategory} listings in ${item.mainCategory}`}
          onClick={() => {
            setSellerFilter(null);
            setShowMine(false);
            setQ("");
            setMobileSort("top");
            setCatFilter(item.mainCategory || "All");
            setSubFilter(item.subCategory);
          }}
        >
          {item.subCategory}
        </button>
      </>
    )}
  </Badge>

  {seller.id === userId && (
  <button
    type="button"
    onClick={() => deleteListing(item.id)}
    className="ml-2 text-xs rounded-full border border-red-200 text-red-600 px-2 py-0.5 hover:bg-red-50"
    title="Delete listing"
  >
    Delete
  </button>
)}
</div>


{/* Mobile seller header */}
<div className="sm:hidden flex items-start gap-3">
  <Avatar url={seller.photoUrl} name={seller.name} />

  <div className="min-w-0 flex-1 relative pr-16">

    {seller.id === userId && (
      <button
        type="button"
        onClick={() => deleteListing(item.id)}
        className="absolute top-0 right-0 shrink-0 text-xs rounded-full border border-red-200 text-red-600 px-2 py-0.5 hover:bg-red-50"
        title="Delete listing"
      >
        Delete
      </button>
    )}

    <div className="font-semibold text-slate-900 text-[15px] leading-5 truncate">
      {seller.name}
    </div>

    <div className="text-xs text-slate-500 truncate">
      {seller.program}
    </div>

    
    {/*</div><div className="mt-1 flex justify-center sm:justify-start">*/}
    <div className="mt-1 flex justify-start pr-2">
  {/*<span className="inline-flex items-center rounded-full bg-rose-100 text-rose-800 px-3 py-1 text-xs font-medium border border-rose-200">*/}
    <span className="inline-flex items-center whitespace-nowrap rounded-full bg-rose-100 text-rose-800 px-2.5 py-1 text-[11px] font-medium border border-rose-200">
    {item.mainCategory}
    {item.subCategory ? ` • ${item.subCategory}` : ""}
  </span>
</div>

    {item.createdAt && (
      <div className="mt-1 text-xs text-slate-500">
        {new Date(item.createdAt).toLocaleString()}
      </div>
    )}
  </div>
</div>

                  <div className="mt-2">
                    <div className="text-lg font-semibold text-slate-900">{item.title}</div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700">
                      <div className="flex items-center flex-wrap gap-x-2">
                        <span>
                          {currencyLabel}
                          {hasPrice ? priceNum.toFixed(2) : ""}
                        </span>

                        {/*{item.condition ? <span className="text-xs text-slate-500">• {item.condition}</span> : null}*/}

                        {item.condition ? (
  (() => {
    const meta = getConditionMeta(item.condition);
    return (
      <span className={`ml-2 ${meta.className}`} style={meta.style}>
        • {meta.text}
      </span>
    );
  })()
) : null}

      </div>

                      {(mobile || whatsapp || locationText) && (
                        /*<div className="flex items-center gap-3 ml-6">*/
                        <div className="flex items-center gap-3 ml-1.5">
                          {whatsapp && (
                            <a
                              href={`https://wa.me/${whatsapp.replace(/[^\d]/g, "")}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-2 text-emerald-600 hover:underline"
                              title="Chat on WhatsApp"
                            >
                              <WhatsAppIcon className="h-4 w-4" />
                              <span>{whatsapp}</span>
                            </a>
                          )}

                          {mobile && (
                            <a
                              href={`tel:${mobile}`}
                              className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                              title={`Mobile: ${mobile}`}
                            >
                              <span className="text-sm">📞</span>
                              <span className="text-sm">{mobile}</span>
                            </a>
                          )}
                        </div>
                      )}

                     {/* {locationText && (
  <span
    className="inline-flex items-center gap-2 text-slate-700"
    title={`Location: ${locationText}`}
  >
    <span className="inline-flex items-center gap-1">
      <LocationPinIcon className="h-4 w-4 text-red-600" />
      <span className="text-sm">{locationText}</span>
    </span>*/}

    {/*</div>{locationText && (
  <span className="inline-flex items-center gap-2 text-slate-700">
    <span className="relative inline-flex items-center gap-1 group">*/}
      {locationText && (
  <>
    {item.listingLabel ? (
  <span
    /*className={`inline-flex items-center gap-1 text-sm font-semibold ${*/
      className={`inline-flex items-center gap-1 text-sm font-semibold whitespace-nowrap ${
      item.listingLabel === "Promotion"
        ? "text-amber-600"
        : item.listingLabel === "Sales"
        ? "text-red-600"
        : "text-emerald-700"
    }`}
  >
    {item.listingLabel === "Promotion" ? (
  <span aria-hidden="true" className="inline-flex items-center">
    <svg
      viewBox="0 0 32 32"
      className="h-5 w-5"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Megaphone body */}
      <g transform="rotate(-18 16 17)">
        <path
          d="M6 14.5H11V21H6C4.9 21 4 20.1 4 19V16.5C4 15.4 4.9 14.5 6 14.5Z"
          fill="#EC4899"
        />
        <path
          d="M11 14.5L22 9.5V26L11 21Z"
          fill="#F9A8D4"
        />
        <path
          d="M20.5 10C20.5 8.9 21.4 8 22.5 8C23.6 8 24.5 8.9 24.5 10V25.5C24.5 26.6 23.6 27.5 22.5 27.5C21.4 27.5 20.5 26.6 20.5 25.5V10Z"
          fill="#DB2777"
        />
        <path
          d="M9 21H13L12 26H9.5L9 21Z"
          fill="#A855F7"
        />
      </g>

      {/* Sound waves */}
      <path
        d="M24 7C26.3 8 27.8 9.7 28.5 12"
        stroke="#FBBF24"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M25 3.5C28.7 5 31 7.7 31.5 11"
        stroke="#FBBF24"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  </span>
) : null}

    <span>{item.listingLabel}</span>
  </span>
) : null}


    <span className="relative inline-flex items-center gap-1 group whitespace-nowrap text-slate-700">
      <LocationPinIcon className="h-4 w-4 text-red-600" />

      <a
        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
          locationText
        )}`}
        target="_blank"
        rel="noreferrer"
        className="text-sm hover:underline"
        title={`View ${locationText} on Google Maps`}
      >
        {locationText}
      </a>

      {/* Google Maps preview on hover */}
      <span
        className="
          hidden group-hover:block
          absolute z-50
          bottom-full left-1/2 -translate-x-1/2
          mb-2
          w-72 h-44
          bg-white border border-slate-200
          rounded-lg shadow-lg
          overflow-hidden
        "
      >
        <iframe
          title={`Map of ${locationText}`}
          src={`https://www.google.com/maps?q=${encodeURIComponent(
            locationText
          )}&output=embed`}
          className="w-full h-full border-0"
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
        />
      </span>
    </span>



    {/* ✅ NEW badge appears after location and blinks for 7 days */}
    {isNewPost(item.createdAt) && <NewPostBadge />}
  {/*</span>*/}
  </>
)}

                    </div>

                    <div className="mt-1">
                      <ReadMore text={bodyText} />
                    </div>
                  </div>

                  {item.images?.length > 0 && (
                    <div className="mt-3">
                      <ImageGrid
                        images={item.images}
                        onOpen={(idx) => openLightbox(item.images, idx, {
                          listingId: item.id,
                          seller,
                          bodyText,
                          hasPrice,
                          priceNum,
                          currencyLabel,
                          mobile,
                          whatsapp,
                          locationText,
                        })}
                        max={4}
                        tileClass="h-44"
                      />
                    </div>
                  )}


                 
{/*<div className="mt-3 flex items-center gap-6 text-sm text-slate-600">*/}
<div className="mt-3 flex flex-wrap sm:flex-nowrap items-center gap-x-6 gap-y-3 text-sm text-slate-600">
                    <button onClick={() => toggleLike(item.id)} className="flex items-center gap-2 rounded px-2 py-1 hover:bg-slate-50">
                      👍 Like {item.likes > 0 && <span className="text-slate-500">({item.likes})</span>}
                    </button>
                    <button onClick={() => toggleSave(item.id)} className="flex items-center gap-2 rounded px-2 py-1 hover:bg-slate-50">
                      {item.saved ? "★ Saved" : "☆ Save"}
                    </button>

                    {/* ✅ ADD THIS */}
                   <button
                    type="button"
                     /*onClick={() => onReport({ itemType: "marketplace_item", itemId: item.id, postId: item.id })}*/

                     onClick={() => {
  const targetId = String(item?.id || item?.itemId || item?.pk || "").trim();
  return onReport({
    itemType: "marketplace_item",
    itemId: targetId,
    postId: targetId,
  });
}}



                  className="flex items-center gap-2 rounded px-2 py-1 hover:bg-slate-50"
                   >
                  🚩 Report misconduct
                    </button>
                                     
{String(sellerOnlyId || "") === String(seller?.id || "") ? (
  // ✅ Already viewing this seller => hide "View all listings"
  <button
    type="button"
    onClick={() => {
      setSellerFilter(null); // clears seller filter
      window.scrollTo({ top: 0, behavior: "smooth" });
    }}
    /*className="text-blue-600 underline"*/
    /*className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 hover:bg-green-100"*/
    className="w-full sm:w-auto justify-center sm:justify-start inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 hover:bg-green-100"
  >
    Back to all listings
  </button>
) : (
  // ✅ Not viewing this seller => show "View all listings"
  <button
    type="button"
    onClick={() => {
      const sid = String(seller?.id || "").trim();
      if (!sid) return;

      setShowMine(false);
      setSellerFilter(sid);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }}
    /*className="text-blue-600 underline"*/
    /*className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"*/
    className="w-full sm:w-auto justify-center sm:justify-start inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
  >
    View all listings of this seller
  </button>
)}

{/*<Link to="/student-dashboard" className="ml-auto text-purple-600 underline">*/}
<Link to="/student/dashboard" className="w-full text-center sm:w-auto sm:text-left sm:ml-auto text-purple-600 underline">
  Back to Dashboard
</Link>
</div>








                  {/* ✅ Lazy-loaded comments: use cache + onOpen */}
                  <Comments
                    item={{ ...itemForComments, comments: threadByItemId[item.id] || [] }}
                    currentUser={me} // ✅ canonical user injected here
                    focusThread={focusThread}
                    onAdd={(txt, parentId) => addComment(item.id, txt, me, parentId)} // ✅ canonical viewer
                    onOpen={() => ensureThreadLoaded(item.id)}
                    loading={!!threadLoading[item.id]}
                  />
               
           </CardBody>
         </Card>
         {(idx + 1) % 10 === 0 && (
      <PlatformGoogleAd placement="feed" />
)}
</div>
        
          );
         })}
    </>
  ))(filtered)}

          {/* ✅ Auto-scroll pagination sentinel */}
           {cursor && (
             <div
               ref={loadMoreSentinelRef}
              className="h-1 w-full"
               aria-hidden="true"
              />
              )}

{/* Optional loading indicator while next page is being fetched */}
{loadingMore && (
  <div className="py-3 text-center text-sm text-slate-500">
    Loading more listings…
  </div>
)}
        </section>

        {/* RIGHT: Tips / rules */}
        {/*<aside className="space-y-4 pb-32">*/}
        <aside className="hidden lg:block space-y-4 pb-32">
          <Card square>
             <Card square>
             
            <div className="border-b border-[#285a7a] bg-gradient-to-r from-[#183b66] via-[#20517b] to-[#256b85] px-3 py-2">
  <div className="grid grid-cols-[42px_minmax(0,1fr)] items-center gap-2">
    <div className="ml-1 flex h-8 w-8 items-center justify-center rounded-md bg-white/15 ring-1 ring-white/25">
      <img
        src="/images/Start business.webp"
        alt="Business icon"
        className="h-5 w-5 object-contain"
      />
    </div>

    <span className="text-center text-sm font-bold text-white">
      Start your Business Today
    </span>
  </div>
</div>

<div className="bg-[#edf5f7] px-2 py-1">
  <p className="text-sm font-semibold leading-6 text-[#29485e]">
    Are you passionate about business? Start listing your business now.
  </p>
</div>

            <div className="border-b border-[#247a83] bg-gradient-to-r from-[#205b76] via-[#216f7e] to-[#278b88] px-3 py-2">
  <div className="grid grid-cols-[30px_1fr_30px] items-center gap-1">
    <img
      src="/images/Studentmarketsafety.jpg"
      alt="Warning"
      className="ml-1 h-5 w-5 justify-self-start object-contain"
    />

    {/*<span className="text-center text-sm font-bold text-white">*/}
      <span className="text-center text-[15px] font-bold leading-none tracking-tight text-white whitespace-nowrap">
      Marketplace Safety Tips
    </span>

    <img
      src="/images/Studentmarketsafety1.png"
      alt="Verification"
      className="mr-1 h-5 w-5 justify-self-end object-contain"
    />
  </div>
</div>
<CardBody>
  <ul className="text-sm text-[#344e62] list-disc pl-5 space-y-1">
    <li>Meet on campus in public places.</li>
    <li>Do not pay or send any money to anybody.</li>
    <li>Check items before you pay.</li>
    <li>Avoid scam or suspecious conversation.</li>
  </ul>
</CardBody>
          </Card>
          
          </Card>

  <PlatformGoogleAd placement="sidebar" sticky  tall={(filtered)?.length >= 5} />

</aside>
      </main>


      {/* ✅ Subscription toast popup (add here) */}
      {subToast.open && (
        <div className="fixed top-[88px] left-1/2 -translate-x-1/2 z-[99999] px-4 w-full">
          <div className="mx-auto max-w-xl">
            <div
              className={`rounded-2xl border shadow-xl overflow-hidden ${
                subToast.type === "success"
                  ? "border-emerald-200 bg-white"
                  : "border-slate-200 bg-white"
              }`}
            >
              <div className="flex items-start gap-3 p-4">
                <div
                  className={`h-10 w-10 rounded-2xl border flex items-center justify-center text-xl ${
                    subToast.type === "success"
                      ? "bg-emerald-50 border-emerald-100"
                      : "bg-slate-50 border-slate-100"
                  }`}
                >
                  {subToast.type === "success" ? "✅" : "ℹ️"}
                </div>

                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900">
                    {/*{subToast.type === "success" ? "Subscription successful" : "Payment canceled"}*/}
                    {subToast.type === "success" ? "Payment confirmed" :
                      subToast.type === "expired" ? "Marketplace access expired" :
                      subToast.type === "canceled" ? "Checkout canceled" : "Marketplace reminder"}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600">
                    {subToast.msg}
                  </div>
                  {subToast.type === "expired" && (
                    <button type="button" onClick={() => {
                      setSubToast((t) => ({ ...t, open: false }));
                      void openPaywall("expired");
                    }} className="mt-2 text-xs font-semibold text-blue-700 underline">
                      Renew access
                    </button>
                  )}
                </div>

              
                <button
                 type="button"
                  onClick={() => setSubToast((t) => ({ ...t, open: false }))}
                className="ml-auto inline-flex items-center justify-center h-9 w-9 rounded-full border border-slate-200 hover:bg-slate-50 text-slate-700"
                aria-label="Close"
                 title="Close"
               >
                  ✕
              </button>
              </div>

              <div className={`${subToast.type === "success" ? "bg-emerald-500" : "bg-slate-400"} h-1`} />
            </div>
          </div>
        </div>
      )}
  

{/* ✅ PAYWALL MODAL (inserted right before the page wrapper closes) */}
{payOpen && (
  <div className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-[2px]">
    <div className="h-[100dvh] overflow-y-auto overscroll-contain px-3 py-4 sm:px-4 sm:py-8">
      <div className="mx-auto w-full max-w-2xl bg-white rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="px-4 py-4 sm:px-6 sm:py-5 bg-gradient-to-r from-blue-600 to-indigo-600 text-white">
          <div className="flex items-start gap-4">
            <div className="h-12 w-12 rounded-2xl bg-white/15 flex items-center justify-center text-2xl">
              🛍️
            </div>

            <div className="min-w-0">
              <div className="text-sm uppercase tracking-wide text-white/85">
                Welcome to University Students' Marketplace
              </div>
              <div className="text-xl sm:text-2xl font-bold leading-tight">
                {pendingModal ? "Confirming your payment" :
                  limitModal ? "Monthly ad limit reached" :
                  overLimitModal ? "Monthly plan limit exceeded" :
                  expiredModal ? "Renew Marketplace access" : "Choose Marketplace access"}
              </div>
              <div className="mt-1 text-sm text-white/90">
                {pendingModal ? "Please wait while we verify your payment." :
                  limitModal ? "You have reached your limit of 30 active ads." :
                  overLimitModal ? "The Monthly plan allows a maximum of 30 active ads." :
                  expiredModal ? "Your paid access has expired. Choose a plan to continue posting." :
                  monthlyAccessActive ? "You can upgrade to Semester for unlimited ad posting." :
                  "Choose a plan to continue posting after your free listing."}
              </div>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="px-4 py-5 pb-28 sm:px-6 sm:py-6 sm:pb-6">
          {pendingModal ? (
            <div role="status" className="space-y-4">
              <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-slate-700">{payNotice || "Payment verification is pending. Please do not pay again."}</p>
              <button type="button" disabled={payBusy} onClick={checkPaymentStatus} className="w-full rounded-2xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60">{payBusy ? "Checking…" : "Check payment status"}</button>
              <button type="button" disabled={payBusy} onClick={() => setPayOpen(false)} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm disabled:opacity-60">Close</button>
            </div>
          ) : (
          <>
          {(limitModal || overLimitModal) && (
            <div role="alert" className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-slate-800">
              <p className="font-semibold">{displayAdCount !== null ? `${displayAdCount} / 30 active ads` : "30 active ads"}</p>
              <p className="mt-1">{limitModal ? "Delete one or more existing ads to make space for new listings, or upgrade to Semester for unlimited ad posting." : "Delete ads until you have 30 or fewer, or choose Semester for unlimited ads."}</p>
              <button type="button" disabled={payBusy} onClick={manageMyListings} className="mt-3 rounded-xl border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-800 hover:bg-slate-50">Manage My Listings</button>
            </div>
          )}
          {/* Value cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-2xl border border-slate-200 p-4 bg-slate-50">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                📣 Visibility
              </div>
              <div className="mt-1 text-xs text-slate-600">
                Put your listings in front of students at your university.
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 p-4 bg-slate-50">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                ⚡ Speed
              </div>
              <div className="mt-1 text-xs text-slate-600">
                Post ads and respond to buyers instantly.
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 p-4 bg-slate-50">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                🎓 Semester Access
              </div>
              <div className="mt-1 text-xs text-slate-600">
                Unlimited listings for 120 days.
              </div>
            </div>
          </div>

          {/* Pricing */}
          <div className="mt-5 rounded-2xl border border-slate-200 p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setPayPlan("month")}
                disabled={payBusy || monthlyUnavailable}
                aria-pressed={payPlan === "month" && !monthlyUnavailable}
                className={`rounded-2xl border p-4 text-left disabled:opacity-50 disabled:cursor-not-allowed ${
                  payPlan === "month"
                    ? "border-blue-600 bg-blue-50"
                    : "border-slate-200 bg-white hover:bg-slate-50"
                }`}
              >
                <div className="flex flex-col gap-1">
                  <div className="text-sm font-semibold text-slate-900">Monthly</div>
                  <div className="text-xs text-slate-600">
                    Up to <b>30 active ads for 30 days</b>. Delete ads to make space for new listings.
                    {monthlyUnavailable && <span className="mt-1 block font-semibold">{monthlyAccessActive ? "Current plan" : "Not available for this purchase"}</span>}
                  </div>
                </div>
                <div className="mt-3">
                  <div className="text-xs text-slate-500">One-time payment</div>
                  <div className="text-2xl font-extrabold text-slate-900">$39.99</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setPayPlan("semester")}
                disabled={payBusy || semesterAccessActive}
                aria-pressed={payPlan === "semester"}
                className={`rounded-2xl border p-4 text-left disabled:opacity-50 disabled:cursor-not-allowed ${
                  payPlan === "semester"
                    ? "border-blue-600 bg-blue-50"
                    : "border-slate-200 bg-white hover:bg-slate-50"
                }`}
              >
                <div className="flex flex-col gap-1">
                  <div className="text-sm font-semibold text-slate-900">Semester</div>
                  <div className="text-xs text-slate-600">
                    <b>Unlimited ads for 120 days.</b>
                    {monthlyAccessActive && <span className="mt-1 block">Upgrade for the full semester price and start a new 120-day period.</span>}
                  </div>
                </div>
                <div className="mt-3">
                  <div className="text-xs text-slate-500">One-time payment</div>
                  <div className="text-2xl font-extrabold text-slate-900">$99.99</div>
                </div>
              </button>
            </div>

            <div className="mt-3 text-xs text-slate-500">
              {paidAccessActive
                ? `Current access ends: ${new Date(toMs(payInfo.paidUntil)).toLocaleString()}`
                : payInfo?.paidUntil ? `Previous access expired: ${new Date(toMs(payInfo.paidUntil)).toLocaleString()}` : "Secure Stripe Checkout."}
              <p className="mt-2 font-semibold text-slate-700">No automatic renewal or automatic charges. Access activates after payment is verified.</p>
              <p className="mt-1">After access expires, new ads require renewal. Existing paid ads have a five-day deletion grace period.</p>
            </div>
          </div>

          {/* Actions */}
          {payNotice && <p role="alert" className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{payNotice}</p>}
          <div className="mt-5 grid grid-cols-1 gap-2">
            <button
              type="button"
              disabled={payBusy || semesterAccessActive || (payPlan === "month" && monthlyUnavailable)}
              onClick={() => beginCheckout("stripe")}
              className="w-full rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white px-4 py-3 text-sm font-semibold shadow hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2"
            >
              <span className="text-base">💳</span>
              {payBusy ? "Opening secure Checkout…" : monthlyAccessActive || limitModal ? "Upgrade to Semester — $99.99" : `Pay ${payPlan === "month" ? "$39.99" : "$99.99"} with Card (Stripe)`}
            </button>

            {/*<button
              disabled={payBusy}
              onClick={() => beginCheckout("flutterwave")}
              className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold hover:bg-slate-50 disabled:opacity-60 flex items-center justify-center gap-2"
            >
              <span className="text-base">📱</span>
              Subscribe with Mobile Money (Flutterwave)
            </button>*/}

            <button
              disabled={payBusy}
              onClick={() => setPayOpen(false)}
              className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm hover:bg-slate-50 flex items-center justify-center gap-2"
            >
              <span className="text-base">⏸️</span>
              Not now
            </button>
          </div>

          <div className="mt-4 text-[11px] text-slate-500 text-center">
            By purchasing access, you agree to the marketplace rules and safety guidelines.
          </div>
          </>
          )}
        </div>
      </div>
    </div>
  </div>
)}
      {lightbox.open && selectedPhotoListing && lightbox.items.length > 0 && (
        <MarketplacePhotoViewer
          images={lightbox.items}
          index={lightbox.index}
          details={lightbox.details}
          item={selectedPhotoListing}
          onClose={closeLightbox}
          onStep={step}
          onSelect={selectLightboxPhoto}
          onLike={() => toggleLike(selectedPhotoListing.id)}
          onSave={() => toggleSave(selectedPhotoListing.id)}
          onReport={() => {
            const targetId = String(selectedPhotoListing?.id || selectedPhotoListing?.itemId || selectedPhotoListing?.pk || "").trim();
            return onReport({ itemType: "marketplace_item", itemId: targetId, postId: targetId });
          }}
          viewingSeller={String(sellerOnlyId || "") === String(lightbox.details.seller?.id || "")}
          onViewSeller={lightbox.details.seller?.id ? () => {
            const sid = String(lightbox.details.seller.id).trim();
            if (!sid) return;
            closeLightbox();
            if (String(sellerOnlyId || "") === sid) {
              setSellerFilter(null);
            } else {
              setShowMine(false);
              setSellerFilter(sid);
            }
            requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));
          } : undefined}
        />
      )}
</div>
  );
}



/* ============ Comments component (two-way threads + focus-from-notification) ============ */
function autoGrow(e) {
  e.target.style.height = "auto";
  e.target.style.height = `${e.target.scrollHeight}px`;
}

// ✅ UPDATED SIGNATURE: onOpen + loading
function Comments({ item, onAdd, currentUser, focusThread, onOpen, loading }) {
  const [open, setOpen] = useState(true);
  const [text, setText] = useState("");
  const [replyForId, setReplyForId] = useState(null);
  const [replyText, setReplyText] = useState("");

  const isSeller = item.seller && item.seller.id === currentUser?.id;

  const byId = new Map((item.comments || []).map((c) => [c.id, c]));
  const getRoot = (c) => {
    let cur = c;
    while (cur && cur.parentId) cur = byId.get(cur.parentId);
    return cur || c;
  };

  const all = item.comments || [];
  const visible = isSeller
    ? all
    : all.filter((c) => {
        const root = getRoot(c);
        return root.authorId === currentUser?.id || c.authorId === currentUser?.id;
      });

  const parents = visible.filter((c) => !c.parentId);
  const repliesByParent = visible.reduce((acc, c) => {
    if (c.parentId) {
      (acc[c.parentId] ||= []).push(c);
    }
    return acc;
  }, {});

  useEffect(() => {
    if (!focusThread) return;
    if (focusThread.itemId !== item.id) return;

    // ✅ Ensure thread exists before trying to scroll to a comment
    onOpen?.();

    setOpen(true);
    const id = `comment-${focusThread.rootId}`;
    setTimeout(() => {
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("ring-2", "ring-emerald-400", "rounded-xl");
        setTimeout(() => el.classList.remove("ring-2", "ring-emerald-400", "rounded-xl"), 1800);
        setReplyForId(null);
      }
    }, 80);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusThread, item.id]);

  const privacyNote = isSeller ? "Only you and the commenter see each thread." : "Only you and the seller see this thread.";

  const submitTopLevel = (e) => {
    e.preventDefault();
    onAdd(text, null);
    setText("");
  };
  const submitReply = (e, parentId) => {
    e.preventDefault();
    if (!replyText.trim()) return;
    onAdd(replyText, parentId);
    setReplyText("");
    setReplyForId(null);
  };

  return (
    <div className="mt-3">
      <div className="flex items-center gap-2">
        <button
          onClick={() => {
            setOpen((o) => {
              const next = !o;
              if (next) onOpen?.(); // ✅ lazy load on open
              return next;
            });
          }}
          className="text-sm text-slate-600 hover:underline"
        >
          {/*💬 Comments {visible.length ? `(${visible.length})` : ""}*/}
        </button>

        {loading && <span className="text-[11px] text-slate-500">Loading…</span>}

        {/*<span className="text-[11px] text-slate-500">{privacyNote}</span>*/}
      </div>

      {open && (
        <div className="mt-2 space-y-3">
          {parents.map((c) => (
            <div key={c.id} id={`comment-${c.id}`} className="space-y-2">
              <div className="flex items-start gap-2">
                <div className="flex-shrink-0">
                  <Avatar url={c.authorPhoto} name={c.author} size="sm" />
                </div>
                <div className="min-w-0 bg-slate-50 rounded-2xl px-3 py-2 max-w-full">
                  <div className="text-sm font-medium text-slate-900">{c.author}</div>
                  <div className="text-xs text-slate-500">{c.authorProgram || ""}</div>
                  <div className="text-sm text-slate-800 mt-1 whitespace-pre-wrap">{c.text}</div>

                  <button onClick={() => setReplyForId(replyForId === c.id ? null : c.id)} className="mt-2 text-xs text-blue-600 underline">
                    {replyForId === c.id ? "Cancel reply" : "Reply"}
                  </button>

                  {(repliesByParent[c.id] || []).map((r) => (
                    <div key={r.id} className="mt-3 pl-4 border-l border-slate-200">
                      <div className="flex items-start gap-2">
                        <div className="flex-shrink-0">
                          <Avatar url={r.authorPhoto} name={r.author} size="sm" />
                        </div>
                        <div className="min-w-0 bg-white rounded-2xl px-3 py-2 border border-slate-100">
                          <div className="text-sm font-medium text-slate-900">{r.author}</div>
                          <div className="text-xs text-slate-500">{r.authorProgram || ""}</div>
                          <div className="text-sm text-slate-800 mt-1 whitespace-pre-wrap">{r.text}</div>
                        </div>
                      </div>
                    </div>
                  ))}

                  <div className="mt-2 pl-4">
                    <button
                      type="button"
                      onClick={() => setReplyForId(replyForId === c.id ? null : c.id)}
                      className="text-xs text-blue-600 underline"
                    >
                      {replyForId === c.id ? "Cancel reply" : "Reply"}
                    </button>
                  </div>

                  {replyForId === c.id && (
                    <form onSubmit={(e) => submitReply(e, c.id)} className="mt-2 pl-4">
                      <div className="flex items-start gap-2">
                        {(() => {
                          const threadReplies = repliesByParent[c.id] || [];
                          const lastMsg = threadReplies.length ? threadReplies[threadReplies.length - 1] : c;

                          const replyToName =
                            lastMsg?.authorId && lastMsg.authorId === currentUser?.id
                              ? c.author || "them"
                              : lastMsg?.author || c.author || "them";

                          return (
                            <>
                              <textarea
                                value={replyText}
                                onChange={(e) => {
                                  setReplyText(e.target.value);
                                  autoGrow(e);
                                }}
                                onInput={autoGrow}
                                placeholder={`Reply to ${replyToName}…`}
                                rows={1}
                                className="flex-1 border border-slate-200 rounded-2xl px-3 py-2 resize-none overflow-hidden leading-5"
                              />
                              <button type="submit" className="rounded-full border border-slate-200 px-3 py-1.5 hover:bg-slate-50">
                                Reply
                              </button>
                            </>
                          );
                        })()}
                      </div>
                    </form>
                  )}
                </div>
              </div>
            </div>
          ))}

        </div>
      )}
    </div>
  );
}
