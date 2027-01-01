import PlatformGoogleAd, { platformAdsLayoutEnabled, publicAdClass, PublicLeftAd } from "../components/PlatformGoogleAd.jsx";
import { AcademicLeftAdRail } from "../components/PlatformGoogleAd.jsx";
import BannerAdPortal from "../components/BannerAdPortal.jsx";
// src/pages/Scholarship.jsx
import { Fragment, useEffect, useMemo, useState } from "react";
//import { Link } from "react-router-dom";
import { Link, useSearchParams } from "react-router-dom";
import { REGIONS } from "../data/regions";
import { FIELDS_OF_STUDY } from "../data/fieldsOfStudy";
import { shouldSendTrackOnce } from "../lib/trackGate"; // already imported in your file
/*import {
  listScholarships,
  readScholarshipsCache,
} from "../utils/scholarshipsApi"; */// ✅ unified source (API + fallback + cache)
import {
  listAllScholarships,
  readScholarshipsCache,
} from "../utils/scholarshipsApi";



// ✅ Google Ads (same component you used in dashboards)
//import GoogleSidebarAd from "../components/GoogleSidebarAd.jsx";

const CONTENT_TYPE = "SCHOLARSHIP";
const CONTINENT_NAMES = Object.keys(REGIONS);

/* Build a quick lookup: country (lowercase) -> continent */
const COUNTRY_TO_CONTINENT = (() => {
  const map = {};
  for (const [cont, countries] of Object.entries(REGIONS)) {
    countries.forEach((c) => {
      map[String(c).toLowerCase()] = cont;
    });
  }
  return map;
})();

// Compact dropdown options (shown as checkboxes inside the popover)
const LEVEL_OPTIONS = [
  "Undergraduate",
  "Masters",
  "PhD",
  "Undergraduate / Masters",
  "Masters / PhD",
];

// --- helpers ---
function stripHtml(html = "") {
  const tmp = document.createElement("div");
  tmp.innerHTML = html;
  return tmp.textContent || tmp.innerText || "";
}
function truncate(s = "", n = 180) {
  const t = s.trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
}
function prepareScholarships(list) {
  if (!Array.isArray(list)) return [];

  return list.map((item) => {
    const descriptionText =
      item.descriptionText ||
      stripHtml(item.description || "");

    return {
      ...item,
      descriptionText,
    };
  });
}

/** Apply client-side filters/sort/pagination (used after fetching approved list) */
function filterSortPaginate({
  list,
  q,
  continent,
  country,
  field,
  funding,
  levels,
  sort,
  page,
  pageSize,
}) {
  let out = Array.isArray(list) ? list.slice() : [];

  // Search (title/provider/country/field/description)
  if (q.trim()) {
    const qq = q.trim().toLowerCase();
    out = out.filter((s) => {
      const hay =
        [
          s.title,
          s.provider,
          s.country,
          s.field,
          s.level,
          /*stripHtml(s.description || ""),*/
          s.descriptionText,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
      return hay.includes(qq);
    });
  }

  // Continent filter
  if (continent && continent !== "All") {
    out = out.filter((s) => {
      // 1) If item already has an explicit continent, use it
      const direct = String(s.continent || "").trim();
      if (direct && direct !== "All") {
        return direct === continent;
      }

      // 2) Otherwise infer from country via REGIONS
      const cName = String(s.country || "").toLowerCase();
      if (!cName) return false;
      const inferred = COUNTRY_TO_CONTINENT[cName];
      return inferred === continent;
    });
  }

  // Country
  if (country && country !== "All") {
    out = out.filter(
      (s) => String(s.country || "").toLowerCase() === country.toLowerCase()
    );
  }

  // Field
  if (field && field !== "All") {
    out = out.filter(
      (s) => String(s.field || "").toLowerCase() === field.toLowerCase()
    );
  }

  // Level (multi)
  if (levels && levels.length > 0) {
    const setLv = new Set(levels.map((x) => x.toLowerCase()));
    out = out.filter((s) => setLv.has(String(s.level || "").toLowerCase()));
  }

  // Funding
  if (funding && funding !== "All") {
    const fNeedle = funding.toLowerCase();
    out = out.filter((s) => {
      const val = s.fundingType || s.funding;
      if (!val) return false;
      if (Array.isArray(val))
        return val.some((v) => String(v).toLowerCase() === fNeedle);
      return String(val).toLowerCase() === fNeedle;
    });
  }

  // Sort
  if (sort === "newest") {
    out.sort((a, b) => {
      const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      if (tb !== ta) return tb - ta;
      return (Number(b.id) || 0) - (Number(a.id) || 0);
    });
  } else if (sort === "deadlineAsc") {
    out.sort(
      (a, b) =>
        new Date(a.deadline || "2100-01-01") -
        new Date(b.deadline || "2100-01-01")
    );
  } else if (sort === "deadlineDesc") {
    out.sort(
      (a, b) =>
        new Date(b.deadline || "1900-01-01") -
        new Date(a.deadline || "1900-01-01")
    );
  } else if (sort === "title") {
    out.sort((a, b) => String(a.title || "").localeCompare(String(b.title || "")));
  }

  const total = out.length;
  const start = (page - 1) * pageSize;
  const end = start + pageSize;
  return { items: out.slice(start, end), total };
}

const guides = [
  {
  title: "Fellowships & Funding Opportunities for International Students",
  category: "Fellowships",
  emoji: "🏆",
  time: "Browse",
  link: "/fellowships",
},
{
  title: "University-Funded Admission Opportunities for International Students",
  category: "University Funding",
  emoji: "🏫",
  time: "Browse",
  link: "/funded-graduate-admission",
},
  {
    title: "How to Write and Structure a Winning Statement of Purpose",
    category: "Application Documents",
    emoji: "📝",
    time: "12 min read",
    link: "/scholarship-tips/how-to-write-winning-sop",
  },
  {
    title: "How to Get Strong Recommendation Letters",
    category: "Letters & References",
    emoji: "📬",
    time: "9 min read",
    link: "/scholarship-tips/recommendation-letters",
  },
  {
    title: "How to Write a Research Proposal",
    category: "Research Writing",
    emoji: "🔬",
    time: "11 min read",
    link: "/scholarship-tips/research-proposal#what",
  },
  {
    title: "How to Write a Winning Scholarship CV",
    category: "Application Documents",
    emoji: "📄",
    time: "8 min read",
    link: "/scholarship-tips/scholarship-cv#difference",
  },
  {
    title: "Scholarship Interview Questions & Answers",
    category: "Interview Preparation",
    emoji: "🎤",
    time: "13 min read",
    link: "/scholarship-tips/interview-preparation",
  },
  {
    title: "Fully Funded Master's & PhD Application Guide",
    category: "Planning",
    emoji: "🎓",
    time: "15 min read",
    link: "/scholarship-tips/fully-funded-masters-phd-guide",
  },
  {
  title: "STEM MBA Universities & Programs Guide",
  category: "STEM MBA",
  emoji: "💼",
  time: "12 min read",
  link: "/stem-mba-guide#universities",
},
  {
    title: "Staying On Track Abroad: What International Students Must Do",
    category: "Study Abroad",
    emoji: "🌍",
    time: "14 min read",
    link: "/scholarship-tips/staying-on-track-abroad",
  },
];




function RelatedGuideLinks() {
  return (
    <div className="pt-2">
  <div className="mb-5 text-center">
    <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
      Related Guides
    </p>

    <div className="mx-auto mt-2 h-1 w-14 rounded-full bg-[#163A70]" />
  </div>

      <div className="mt-4 space-y-4">
        {guides.map((guide) => (
          <Link
            key={guide.title}
            to={guide.link}
            className="group block border-b border-slate-200 pb-4 last:border-b-0"
          >
            <div className="flex items-start gap-3">
              <span className="text-xl">{guide.emoji}</span>

              <div>
                <p className="text-sm font-bold leading-5 text-slate-900 group-hover:text-blue-700">
                  {guide.title}
                </p>

                <p className="mt-1 text-xs text-slate-500">
                  {guide.category} · {guide.time}
                </p>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}



function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    const mediaQuery = window.matchMedia(query);

    const handleChange = () => {
      setMatches(mediaQuery.matches);
    };

    handleChange();

    mediaQuery.addEventListener("change", handleChange);

    return () => {
      mediaQuery.removeEventListener("change", handleChange);
    };
  }, [query]);

  return matches;
}

export default function Scholarship() {
  // Start at the top whenever this page is opened.
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, []);

  const isLargeScreen = useMediaQuery("(min-width: 1024px)");
  const isExtraLargeScreen = useMediaQuery("(min-width: 1280px)");
  // ✅ NEW: baseItems is the full approved list (cache → then API refresh)
  const [baseItems, setBaseItems] = useState(() => {
    const cached = readScholarshipsCache("approved", CONTENT_TYPE);
    /*return cached?.items || [];*/
    return prepareScholarships(cached?.items || []);
  });

  const [loading, setLoading] = useState(() => {
  const cached = readScholarshipsCache("approved", CONTENT_TYPE);
  return !(cached?.items && cached.items.length > 0);
});

  const [err, setErr] = useState("");
  const [usedFallback, setUsedFallback] = useState(false); // informational banner (cache/dev)

  // Filters / sorting / pagination
  const [q, setQ] = useState("");
  const [continent, setContinent] = useState("All");
  const [country, setCountry] = useState("All");
  const [field, setField] = useState("All");
  const [funding, setFunding] = useState("All");
  const [searchParams] = useSearchParams();

  // ⭐ Level as multi-select stored in array, shown via compact dropdown
  const [levels, setLevels] = useState([]);
  const [levelOpen, setLevelOpen] = useState(false);

  // Default to NEWEST so fresh posts appear first
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const displayPageSize = 20;

  // Close the level dropdown when clicking outside
  useEffect(() => {
    function onDocClick(e) {
      if (!e.target.closest?.("[data-level-popover]")) {
        setLevelOpen(false);
      }
    }
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, []);


  // ✅ AUTO-APPLY filters from URL query params (country/continent/etc.)
  useEffect(() => {
    // Read params
    const qpQ = (searchParams.get("q") || "").trim();
    const qpContinent = (searchParams.get("continent") || "").trim();
    const qpCountry = (searchParams.get("country") || "").trim();
    const qpField = (searchParams.get("field") || "").trim();
    const qpFunding = (searchParams.get("funding") || "").trim();
    const qpSort = (searchParams.get("sort") || "").trim();

    // Apply ONLY when present (don’t override normal usage)
    let changed = false;

    if (qpQ) {
      setQ(qpQ);
      changed = true;
    }

    if (qpContinent) {
      setContinent(qpContinent);
      setCountry("All"); // reset so countryOptions can update cleanly
      changed = true;
    }

    if (qpCountry) {
      // If they provide country, infer continent too (best UX)
      const inferred = COUNTRY_TO_CONTINENT[qpCountry.toLowerCase()];
      if (inferred) setContinent(inferred);
      setCountry(qpCountry);
      changed = true;
    }

    if (qpField) {
      setField(qpField);
      changed = true;
    }

    if (qpFunding) {
      setFunding(qpFunding);
      changed = true;
    }

    if (qpSort) {
      setSort(qpSort);
      changed = true;
    }

    if (changed) setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Country options depend on continent
  const countryOptions = useMemo(() => {
    if (continent === "All") {
      const set = new Set();
      for (const c of CONTINENT_NAMES) REGIONS[c].forEach((x) => set.add(x));
      return ["All", ...Array.from(set).sort((a, b) => a.localeCompare(b))];
    }
    return ["All", ...REGIONS[continent]];
  }, [continent]);

  // Funding options inferred from baseItems (not paged items)
  const fundingOptions = useMemo(() => {
    const set = new Set();
    baseItems.forEach((s) => {
      const val = s.fundingType || s.funding;
      if (!val) return;
      if (Array.isArray(val)) val.forEach((v) => v && set.add(String(v)));
      else set.add(String(val));
    });
    return ["All", ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [baseItems]);

  // Toggle a checkbox value in levels
  const toggleLevel = (val) => {
    setLevels((prev) => (prev.includes(val) ? prev.filter((v) => v !== val) : [...prev, val]));
    setPage(1);
  };

  // ✅ NEW: apply filters instantly from baseItems (no network)
  const { items, total } = useMemo(() => {
    return filterSortPaginate({
      list: baseItems,
      q,
      continent,
      country,
      field,
      funding,
      levels,
      sort,
      page,
      /*pageSize,*/
      pageSize: displayPageSize,
    });
  }, [baseItems, q, continent, country, field, funding, levels, sort, page]);

  // ✅ Load approved list ONCE (not every filter change)
  useEffect(() => {
    let alive = true;

    (async () => {
      setErr("");

      // If we have no cache, show loading spinner
      /*if (!baseItems || baseItems.length === 0) setLoading(true);*/
      if (!baseItems || baseItems.length === 0) {
  setLoading(true);
} else {
  setLoading(false); // 👈 ensures instant UI when cache exists
}

      try {
        /*const res = await listScholarships({
          status: "approved",
          contentType: CONTENT_TYPE, // ✅ prevents FUNDED_GRAD_ADMISSION from mixing in
          q: "", // ✅ fetch once; keep filtering client-side for instant UI
          page: 1,
          pageSize: 200, // generous; your client filtering expects a big list
        });*/
        const res = await listAllScholarships({
  status: "approved",
  contentType: CONTENT_TYPE,
  q: "",
  pageSize: 100,
  view: "summary",
});

        if (!alive) return;

        /*const next = Array.isArray(res?.items) ? res.items : [];
        setBaseItems(next);*/
        const next = prepareScholarships(res?.items);
        setBaseItems(next);

        // informational banner: dev local or cache is not "offline", but you can show if you want
        const source = res?.meta?.source || "api";
        setUsedFallback(source !== "api");

        setLoading(false);
      } catch (e) {
        if (!alive) return;
        setErr(e?.message || "Failed to load scholarships");
        setLoading(false);
      }
    })();

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // ✅ only once

  const resetFilters = () => {
    setQ("");
    setContinent("All");
    setCountry("All");
    setField("All");
    setFunding("All");
    setLevels([]);
    setSort("newest"); // keep newest as default
    setPage(1);
  };

  /*const totalPages = Math.max(1, Math.ceil(total / pageSize));*/
  const totalPages = Math.max(1,Math.ceil(total / displayPageSize));

// 🔵 Track scholarship interactions (fire-and-forget) + single-device guard
const trackScholarship = (id, type) => {
  try {
    const sid = String(id || "");
    const t = String(type || "").toLowerCase();
    if (!sid || !t) return;

    // ✅ Count only once per device (persistent guard)
    const gateKey = `sch:${sid}:${t}`;
    if (!shouldSendTrackOnce(gateKey)) return;

    fetch(
      /*`${import.meta.env.VITE_SCHOLARSHIPS_API_BASE}/api/scholarships/${encodeURIComponent(sid)}/track`,*/
      `https://d9xoeam8jbfti.cloudfront.net/api/scholarships/${encodeURIComponent(sid)}/track`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: t }),
        keepalive: true,
      }
    ).catch(() => {});
  } catch {
    // silent fail — never break UI
  }
};


  // ✅ AdSense content gate: only show ads when there is real publisher content
  const canShowAds = !loading && items.length >= 4;
  const featuredItems = useMemo(() => {
  const list = Array.isArray(baseItems) ? baseItems : [];

  return list
    .filter(
      (s) =>
        s.featured === true ||
        s.featuredLevel === "FEATURED" ||
        s.featuredLevel === "PREMIUM_FEATURED"
    )
    .slice(0, 8);
}, [baseItems]);

  const popularDestinations = [
  {
    name: "United States",
    flag: "/images/flags/us.webp",
  },
  {
    name: "Canada",
    flag: "/images/flags/ca.webp",
  },
  {
    name: "United Kingdom",
    flag: "/images/flags/gb.webp",
  },
  {
    name: "Australia",
    flag: "/images/flags/au.webp",
  },
  {
    name: "Germany",
    flag: "/images/flags/de.webp",
  },
  {
    name: "Austria",
    flag: "/images/flags/at.webp",
  },
  {
    name: "China",
    flag: "/images/flags/cn.webp",
  },
  {
    name: "Denmark",
    flag: "/images/flags/dk.webp",
  },
  {
    name: "Finland",
    flag: "/images/flags/fi.webp",
  },
  {
    name: "France",
    flag: "/images/flags/fr.webp",
  },
  {
    name: "Hungary",
    flag: "/images/flags/hu.webp",
  },
  {
    name: "Ireland",
    flag: "/images/flags/ie.webp",
  },
  {
    name: "Italy",
    flag: "/images/flags/it.webp",
  },
  {
    name: "Japan",
    flag: "/images/flags/jp.webp",
  },
  {
    name: "South Korea",
    flag: "/images/flags/kr.webp",
  },
  {
    name: "Netherlands",
    flag: "/images/flags/nl.webp",
  },
  {
    name: "New Zealand",
    flag: "/images/flags/nz.webp",
  },
  {
    name: "Saudi Arabia",
    flag: "/images/flags/sa.webp",
  },
  {
    name: "Singapore",
    flag: "/images/flags/sg.webp",
  },
  {
    name: "Sweden",
    flag: "/images/flags/se.webp",
  },
  {
    name: "Switzerland",
    flag: "/images/flags/ch.webp",
  },
  {
    name: "Turkey",
    flag: "/images/flags/tr.webp",
  },
  {
    name: "United Arab Emirates",
    flag: "/images/flags/ae.webp",
  },
];


  return (
    /*<div className="min-h-screen bg-slate-50 pb-10">*/
      <div className={publicAdClass("min-h-screen bg-slate-50 pb-10 overflow-x-hidden", "xl:overflow-x-clip", !loading && !err && items.length > 0)}>
      {/* TOP ADSENSE BANNER AREA */}
    

      {/* HERO */}
      <section
        className="relative border-b border-slate-200 bg-slate-900 bg-cover bg-center"
        style={{ backgroundImage: "url(/images/Scholarship1.webp)" }}
      >
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/85 via-slate-900/60 to-slate-900/20" />
        {/*<div className="relative mx-auto max-w-[1400px] px-3 sm:px-4 py-8 lg:py-10">*/}
          <div className="relative mx-auto max-w-[1400px] px-3 sm:px-4 py-5 lg:py-6">

{/*{isLargeScreen && (
  <div className="pointer-events-none absolute right-4 top-4 h-[150px] w-[520px] max-h-[150px] max-w-[520px] overflow-hidden">
    <GoogleBannerAd reserveSpace={false} />
  </div>
)}*/}




          <div className="max-w-3xl">
            <h1
  /*className="text-2xl sm:text-3xl lg:text-[38px] font-extrabold leading-tight text-white whitespace-nowrap"*/
  className="text-2xl sm:text-3xl lg:text-[38px] font-extrabold leading-tight text-white"
  style={{ textShadow: "0 2px 12px rgba(0,0,0,0.55)" }}
>
  Scholarships &amp; Funding Opportunities for International Students
</h1>
            <p
  /*className="mt-3 text-sm sm:text-base font-medium text-white/90 whitespace-nowrap"*/
  className="mt-3 text-sm sm:text-base font-medium text-white/90"
  style={{ textShadow: "0 2px 10px rgba(0,0,0,0.55)" }}
>
  Explore verified scholarships and funding opportunities offered by universities, foundations, governments, and accredited global providers.
</p>
          </div>

         
        </div>
      </section>

      {/*</div><div className="mx-auto max-w-[1400px] px-3 sm:px-4 pt-6">*/}
      <div className="mx-auto max-w-[1400px] px-0 sm:px-4 pt-6">
        {/* Optional subtle banner if you want to surface cache/dev mode */}
        {usedFallback && (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Showing cached scholarships for faster loading.
          </div>
        )}

        {/* FEATURED SCHOLARSHIPS */}
        {featuredItems.length > 0 && (
            <section className="mb-5 px-3 sm:px-0">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-amber-500">★</span>
                <h2 className="text-lg font-bold text-slate-900">Featured & Sponsored Scholarships</h2>
                <span className="hidden text-sm text-slate-500 sm:inline">Hand-picked opportunities from global providers</span>
              </div>
            </div>

            {/*<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">*/}
              <div className="flex gap-3 overflow-x-auto pb-2">
              {/*{featuredItems.map((s) => {
                const logo = s.providerLogoUrl || s.providerLogoData || "";
               
                const fundingStr = Array.isArray(s.fundingType) ? s.fundingType.join(", ") : s.fundingType || s.funding || "";
                return (*/}
                  {featuredItems.map((s) => {
  const logo = s.providerLogoUrl || s.providerLogoData || "";
  const bannerImage = s.imageUrl || s.imageData || "";
  const fundingStr = Array.isArray(s.fundingType)
    ? s.fundingType.join(", ")
    : s.fundingType || s.funding || "";

  const isPremium = s.featuredLevel === "PREMIUM_FEATURED";

  return (
                  
                 
                    

                  <article
  key={`featured-${s.id}`}
  className="flex w-[calc((100%-36px)/4)] min-w-[310px] shrink-0 flex-col overflow-hidden rounded border border-slate-300/80 bg-white shadow-sm transition-colors hover:border-slate-400"
>
  <div className="px-4 pt-3">
    <span
      className={[
        "inline-flex rounded-sm border px-2 py-1 text-[11px] font-semibold leading-none",
        isPremium
          ? "border-amber-200 bg-amber-50 text-amber-800"
          : "border-blue-100 bg-blue-50 text-[#163A70]",
      ].join(" ")}
    >
      {isPremium ? "Sponsored" : "Featured"}
    </span>
  </div>

  <div className="min-h-[112px] px-4 py-4">
    <div className="flex items-start gap-3">
      {logo ? (
        <img
          src={logo}
          alt={`${s.provider || "Provider"} logo`}
          className="h-14 w-14 shrink-0 rounded border border-slate-200 bg-white object-contain p-1"
          loading="lazy"
          decoding="async"
          onError={(e) => {
            e.currentTarget.style.display = "none";
          }}
        />
      ) : (
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded border border-slate-200 bg-blue-50 text-lg font-bold text-blue-700">
          SK
        </div>
      )}

      <div className="min-w-0">
        <h3 className="line-clamp-2 text-sm font-bold leading-5 text-slate-900">
          {s.title}
        </h3>

        {s.provider && (
          <p className="mt-1 truncate text-xs font-semibold text-slate-700">
            {s.provider}
          </p>
        )}

        {s.country && (
          <p className="mt-1 text-xs text-slate-600">{s.country}</p>
        )}
      </div>
    </div>
  </div>

  {bannerImage && (
    <div className="h-48 w-full shrink-0 border-y border-slate-200 bg-slate-100">
      <img
        src={bannerImage}
        alt={`${s.provider || "Provider"} banner`}
        className="h-full w-full object-cover"
        loading="lazy"
        decoding="async"
        onError={(e) => {
          e.currentTarget.style.display = "none";
        }}
      />
    </div>
  )}

  <div className="mt-auto flex min-h-[64px] flex-wrap items-center justify-between gap-x-3 gap-y-2 bg-slate-50/60 px-4 py-3">
    {fundingStr && (
      <div className="inline-flex rounded-sm border border-emerald-100 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
        {fundingStr}
      </div>
    )}

    <Link
      to={`/scholarship/${s.id}`}
      onClick={() => trackScholarship(s.id, "view")}
      className="inline-flex shrink-0 items-center rounded-sm text-sm font-semibold text-[#163A70] hover:text-blue-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
    >
      View details →
    </Link>
  </div>
</article>


                );
              })}
            </div>
          </section>
        )}




        {/* Hero search bar */}
<div className="mx-3 mt-4 rounded border border-slate-300/80 bg-white p-2 shadow-sm sm:mx-0">
  <button
    type="button"
    onClick={() => setMobileFiltersOpen((v) => !v)}
    aria-expanded={mobileFiltersOpen}
    className="flex w-full items-center justify-between rounded bg-[#163A70] px-4 py-3 text-sm font-semibold text-white hover:bg-[#102C56] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 lg:hidden"
  >
    <span>Search & Filter Scholarships</span>
    <span>{mobileFiltersOpen ? "▲" : "▼"}</span>
  </button>

  <div
    className={[
      "grid-cols-1 items-stretch gap-2 sm:grid-cols-2 lg:grid lg:grid-cols-4 xl:grid-cols-[minmax(150px,1.55fr)_minmax(125px,0.9fr)_minmax(125px,0.9fr)_minmax(145px,1fr)_minmax(145px,1fr)_minmax(145px,1fr)_96px]",
      mobileFiltersOpen ? "mt-2 grid" : "hidden lg:grid",
    ].join(" ")}
  >
    <input
      value={q}
      aria-label="Search scholarships"
      onChange={(e) => {
        setQ(e.target.value);
        setPage(1);
      }}
      placeholder="Search by title, provider, country..."
      className="h-10 w-full min-w-0 rounded border border-slate-300 bg-white px-3 text-sm text-slate-700 placeholder:text-slate-400 outline-none transition-colors hover:border-slate-400 focus:border-[#163A70] focus:ring-2 focus:ring-blue-100 lg:col-span-2 xl:col-span-1"
    />

    <select
      value={continent}
      aria-label="Filter by continent"
      onChange={(e) => {
        setContinent(e.target.value);
        setCountry("All");
        setPage(1);
      }}
      className="h-10 w-full min-w-0 rounded border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none transition-colors hover:border-slate-400 focus:border-[#163A70] focus:ring-2 focus:ring-blue-100"
    >
      {["All", ...CONTINENT_NAMES].map((c) => (
        <option key={c} value={c}>
          {c === "All" ? "All Continents" : c}
        </option>
      ))}
    </select>

    <select
      value={country}
      aria-label="Filter by country"
      onChange={(e) => {
        setCountry(e.target.value);
        setPage(1);
      }}
      className="h-10 w-full min-w-0 rounded border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none transition-colors hover:border-slate-400 focus:border-[#163A70] focus:ring-2 focus:ring-blue-100"
    >
      {countryOptions.map((c) => (
        <option key={c} value={c}>
          {c === "All" ? "All Countries" : c}
        </option>
      ))}
    </select>

    <div className="relative min-w-0" data-level-popover>
      <button
        type="button"
        onClick={() => setLevelOpen((o) => !o)}
        aria-expanded={levelOpen}
        aria-haspopup="menu"
        className="flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded border border-slate-300 bg-white px-3 text-left text-sm text-slate-700 outline-none transition-colors hover:border-slate-400 hover:bg-slate-50 focus:border-[#163A70] focus:ring-2 focus:ring-blue-100"
      >
        <span className="min-w-0 truncate">
          {levels.length
            ? `Study Level (${levels.length})`
            : "All Study Levels"}
        </span>
        <span className="shrink-0 text-slate-500">▾</span>
      </button>

      {levelOpen && (
        <div
          className="absolute z-30 mt-1 w-full rounded border border-slate-300 bg-white shadow-md sm:w-64"
          role="menu"
          data-level-popover
        >
          <div className="max-h-64 space-y-1 overflow-auto p-2">
            {LEVEL_OPTIONS.map((opt) => {
              const checked = levels.includes(opt);

              return (
                <label
                  key={opt}
                  className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1 hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    className="accent-blue-600"
                    checked={checked}
                    onChange={() => toggleLevel(opt)}
                  />
                  <span className="text-sm text-slate-700">{opt}</span>
                </label>
              );
            })}
          </div>

          <div className="flex items-center justify-between border-t border-slate-100 px-2 py-2">
            <button
              type="button"
              onClick={() => setLevels([])}
              className="text-xs text-slate-600 underline"
            >
              Clear
            </button>

            <button
              type="button"
              onClick={() => setLevelOpen(false)}
              className="rounded-sm border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>

    <select
      value={funding}
      aria-label="Filter by funding type"
      onChange={(e) => {
        setFunding(e.target.value);
        setPage(1);
      }}
      className="h-10 w-full min-w-0 rounded border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none transition-colors hover:border-slate-400 focus:border-[#163A70] focus:ring-2 focus:ring-blue-100"
    >
      {fundingOptions.map((f) => (
        <option key={f} value={f}>
          {f === "All" ? "All Funding Types" : f}
        </option>
      ))}
    </select>

    <select
      value={sort}
      aria-label="Sort scholarships"
      onChange={(e) => {
        setSort(e.target.value);
        setPage(1);
      }}
      className="h-10 w-full min-w-0 rounded border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none transition-colors hover:border-slate-400 focus:border-[#163A70] focus:ring-2 focus:ring-blue-100"
    >
      <option value="newest">Sort by Newest</option>
      <option value="deadlineAsc">Deadline (soonest)</option>
      <option value="deadlineDesc">Deadline (latest)</option>
      <option value="title">Title (A–Z)</option>
    </select>

    <button
      type="button"
      onClick={resetFilters}
      className="h-10 w-full rounded border border-[#163A70] bg-[#163A70] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#102C56] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
    >
      Reset
    </button>
  </div>
</div>













       <div className="grid grid-cols-1 gap-5 xl:grid-cols-[220px_minmax(0,1fr)_300px]">
<BannerAdPortal enabled={!loading && !err && items.length > 0} />
<aside
  className="hidden xl:block min-w-0"
  aria-hidden={!platformAdsLayoutEnabled() || loading || !!err || items.length === 0}
>
  {platformAdsLayoutEnabled() && !loading && !err && items.length > 0 && (
    <AcademicLeftAdRail placement="sidebar" tall={items.length >= 5} contentCount={items.length} />
  )}
</aside>

  {/* LEFT VERTICAL ADS */}
  {/*<aside className="hidden xl:block">
    <div className="sticky top-24 space-y-6">
      <GoogleSidebarAd
        className="w-full"
        minHeight={600}
      />
    </div>
  </aside>*/}


          {/* MAIN LIST */}
<main className="min-w-0">


  {/*<div className="mt-4">*/}
  <div className="mt-4 px-3 sm:px-0">
  <h2 className="text-base font-bold text-slate-900">
    All Scholarships:
    <span className="ml-2 text-sm font-normal text-slate-500">
      {total} opportunities found
    </span>
  </h2>
</div>

  {/* States */}
  {loading && baseItems.length === 0 && (
    <div className="mt-6 rounded-xl border border-slate-200 bg-white p-4 text-slate-600">
      Loading scholarships…
    </div>
  )}

  {err && (
    <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-red-600">
      {err}
    </div>
  )}

  {!loading && !err && items.length === 0 && (
    <div className="mt-6 rounded-xl border border-slate-200 bg-white p-4 text-slate-600">
      No scholarships found.
    </div>
  )}

 {/* Scholarship list */}
<ul className="mt-3 overflow-hidden rounded-md border border-slate-200/70 bg-white shadow-sm">
  {items.map((s, index) => {
    const fundingStr = Array.isArray(s.fundingType)
      ? s.fundingType.join(", ")
      : s.fundingType || s.funding || "";

    const logo =
      s.providerLogoUrl ||
      s.providerLogoData ||
      "";

    const cardImage =
      s.imageUrl ||
      s.imageData ||
      logo ||
      "";

    return (
      <Fragment key={s.id}>
        <li className="border-b border-slate-200/70 last:border-b-0">
          <Link
            to={`/scholarship/${s.id}`}
            onClick={() => trackScholarship(s.id, "view")}
            className="group block px-4 py-5 transition hover:bg-slate-50 sm:px-5"
          >
            {/* Mobile-only full-width scholarship title */}
            <h3 className="mb-4 text-lg font-bold leading-6 text-slate-950 group-hover:text-blue-700 md:hidden">
              {s.title}
            </h3>

            {/* Image and scholarship information */}
            {/*<div className="flex items-start gap-4">*/}
            <div className="flex flex-col gap-4 md:flex-row md:items-start">
              {/* Scholarship image */}
              <div className="h-52 w-full shrink-0 overflow-hidden border border-slate-200/70 bg-slate-100 md:h-40 md:w-60">
                {cardImage ? (
                  <img
                    src={cardImage}
                    alt={`${s.title || "Scholarship"} image`}
                    /*className="h-full w-full object-cover"*/
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    loading="lazy"
                    decoding="async"
                    onError={(event) => {
                      event.currentTarget.style.display = "none";
                    }}
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-blue-50 text-lg font-bold text-blue-700">
                    SK
                  </div>
                )}
              </div>

              {/* Scholarship information */}
              <div className="min-w-0 flex-1">
                {/* Desktop and tablet title */}
                <h3 className="hidden line-clamp-3 text-base font-bold leading-6 text-slate-950 group-hover:text-blue-700 md:block lg:text-lg">
                  {s.title}
                </h3>

                {s.provider ? (
                  <p className="line-clamp-2 text-sm font-semibold text-slate-700 md:mt-2">
                    {s.provider}
                  </p>
                ) : null}

                {s.deadline ? (
                  <p className="mt-2 text-sm text-slate-500">
                    Deadline:{" "}
                    <span className="font-semibold text-orange-700">
                      {s.deadline}
                    </span>
                  </p>
                ) : (
                  <p className="mt-2 text-sm text-slate-500">
                    Deadline not specified
                  </p>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {s.country ? (
                    <span className="text-xs font-medium text-slate-600">
                      {s.country}
                    </span>
                  ) : null}

                  {fundingStr ? (
                    <>
                      {s.country ? (
                        <span
                          className="text-slate-300"
                          aria-hidden="true"
                        >
                          •
                        </span>
                      ) : null}

                      <span className="text-xs font-semibold text-emerald-700">
                        {fundingStr}
                      </span>
                    </>
                  ) : null}
                </div>
              </div>
            </div>
          </Link>
        </li>

        {(!loading && !err && items.length > 0) && (index + 1) % 5 === 0 && index + 1 < items.length && (
<PlatformGoogleAd placement="feed" as="li" slot="8031660537" format="fluid" layoutKey="-fb+5w+4e-db+86" className="border-b border-slate-200/70 bg-white px-3" />
)}
      </Fragment>
    );
  })}
</ul>
            {/* Pagination */}
            {totalPages > 1 && (
              <div className="mt-6 flex items-center justify-center gap-2">
                <button
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Prev
                </button>
                <div className="text-sm text-slate-600">Page {page} of {totalPages}</div>
                <button
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            )}
          </main>

          {/* RIGHT SIDEBAR */}
<aside className="hidden xl:block">
  <div className="space-y-4">


              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <h3 className="text-sm font-bold text-slate-900">Popular scholarship Destinations</h3>
                <div className="mt-3 space-y-2">
                  {popularDestinations.map((item) => (
  <button
    key={item.name}
    type="button"
    onClick={() => {
      setCountry(item.name);

      const inferred =
        COUNTRY_TO_CONTINENT[item.name.toLowerCase()];

      if (inferred) setContinent(inferred);

      setPage(1);
    }}
    className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50"
  >
    <img
      src={item.flag}
      alt={item.name}
      className="h-5 w-8 rounded border border-slate-200 object-cover"
      loading="lazy"
    />

    <span>Study in {item.name}</span>
    
  </button>
))}
                </div>
              </div>
              <RelatedGuideLinks />
            </div>

<PlatformGoogleAd placement="sidebar" sticky tall={items.length >= 5} enabled={!loading && !err && items.length > 0} />
</aside>
        </div>
      </div>
      {/* DISCLAIMER */}
<section className="mt-10 -mx-4 sm:mx-0 border-y border-amber-200 bg-amber-50 px-4 py-6 shadow-sm">
  <div className="mx-auto max-w-[1400px]">
    <h3 className="text-base font-bold text-amber-900">
      Disclaimer
    </h3>

    <p className="mt-2 text-sm leading-7 text-amber-900/90">
      The funding information presented on this page is provided for general
      informational purposes only. Eligibility criteria, application deadlines,
      study levels, participating countries, funding benefits, and application
      procedures may change without prior notice. Applicants are strongly
      advised to verify all information directly with the official university,
      scholarship provider, fellowship organization, or funding institution
      before submitting an application.
    </p>
  </div>
</section>

      {/* SCHOLARSHIP CTA */}
<section className="mt-0 bg-gradient-to-r from-blue-900 via-blue-700 to-blue-600 px-4 py-12 text-center text-white">
  <h2 className="text-3xl font-extrabold">
    Your Scholarship Journey Starts Here
  </h2>

  <p className="mx-auto mt-4 max-w-3xl text-lg text-blue-100">
    Discover verified scholarships, fellowships, grants, and funding opportunities
    from universities, governments, foundations, and international organizations
    around the world.
  </p>

  <div className="mt-8 flex flex-wrap justify-center gap-4">
   
  </div>
</section>

{/* SCHOLARSHIP FOOTER */}
<section className="bg-blue-950 px-4 py-10 text-white">
  <div className="mx-auto grid max-w-7xl gap-8 md:grid-cols-4">

    <div>
      <h3 className="text-lg font-bold">Scholarships</h3>
      <div className="mt-4 space-y-2 text-sm text-slate-300">
        <Link to="/scholarships" className="block hover:text-white">All Scholarships</Link>
        <Link to="/fellowships" className="block hover:text-white">Fellowships</Link>
        <Link to="/funded-graduate-admission" className="block hover:text-white">Funded Graduate Admissions</Link>
        <Link to="/scholarship-tips" className="block hover:text-white">Application Tips</Link>
      </div>
    </div>

    <div>
      <h3 className="text-lg font-bold">Funding</h3>
      <div className="mt-4 space-y-2 text-sm text-slate-300">
        <Link to="/scholarships?funding=Fully Funded" className="block hover:text-white">Fully Funded</Link>
        <Link to="/scholarships?funding=Partial Funding" className="block hover:text-white">Partial Funding</Link>
        <Link to="/scholarships?funding=Tuition Waiver" className="block hover:text-white">Tuition Waivers</Link>
      </div>
    </div>

    <div>
      <h3 className="text-lg font-bold">For Universities & Organizations</h3>
      <div className="mt-4 space-y-2 text-sm text-slate-300">
        <Link to="/partner-submit-scholarship" className="block hover:text-white">Post a Scholarship</Link>
        <Link to="/partner" className="block hover:text-white">Partner With Us</Link>
      </div>
    </div>

    <div>
      <h3 className="text-lg font-bold">ScholarsKnowledge</h3>
      <p className="mt-4 text-sm leading-6 text-slate-300">
        Connecting students with trusted scholarship and funding opportunities
        from around the world.
      </p>
    </div>

  </div>
</section>
{/* COPYRIGHT FOOTER */}
<div className="border-t border-slate-800 bg-slate-950 py-5">
  <div className="mx-auto max-w-7xl px-4 text-center">
    <p className="text-sm text-slate-300">
      © 2026 ScholarsKnowledge
    </p>
  </div>
</div>
    </div>
  );
}
