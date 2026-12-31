import { useEffect, useLayoutEffect } from "react";
import { useLocation } from "react-router-dom";

const ORIGIN = "https://www.scholarsknowledge.com";
const BRAND = "ScholarsKnowledge";

export const PUBLIC_PAGES = {
  "/": {"title":"ScholarsKnowledge | Scholarships, Fellowships & Academic Opportunities","description":"Discover international scholarships, fellowships, funded graduate admissions, education financing and academic resources for students and lecturers."},
  "/about": {"title":"About Us | ScholarsKnowledge","description":"Learn about ScholarsKnowledge and its mission to connect students, lecturers and education communities with academic opportunities worldwide."},
  "/partner": {"title":"Academic Partnerships | ScholarsKnowledge","description":"Explore partnership opportunities for universities, scholarship providers, foundations and education organizations on ScholarsKnowledge."},
  "/edufinancing": {"title":"EduFinancing | ScholarsKnowledge","description":"Explore education financing resources and funding options to support international study and academic goals."},
  "/study-in-us": {"title":"Study in the U.S. | ScholarsKnowledge","description":"Find information for international students considering education in the United States, including admissions and student resources."},
  "/scholarships": {"title":"International Scholarships | ScholarsKnowledge","description":"Explore fully and partially funded scholarships from universities, governments and other providers. Review eligibility, deadlines and application details."},
  "/fellowships": {"title":"International Fellowships & Research Funding | ScholarsKnowledge","description":"Explore graduate, doctoral, postdoctoral and professional fellowship opportunities and research funding from providers worldwide."},
  "/funded-graduate-admission": {"title":"Funded Graduate Admissions | ScholarsKnowledge","description":"Discover funded master's and PhD admission opportunities, including scholarships, tuition waivers, assistantships and research funding."},
  "/funding-programs": {"title":"International Education Funding Programs | ScholarsKnowledge","description":"Explore funding programs for international students, including scholarship schemes, government programs and university funding resources."},
  "/international-student-news": {"title":"International Student News | ScholarsKnowledge","description":"Read news and updates about international education, student opportunities, university admissions and study-related developments."},
  "/stem-programs": {"title":"STEM Programs for International Students | ScholarsKnowledge","description":"Explore science, technology, engineering and mathematics programs and information for international students."},
  "/stem-mba-guide": {"title":"STEM MBA Programs in the United States | ScholarsKnowledge","description":"Explore information about STEM MBA programs in the United States for students planning graduate business studies."},
  "/contact": {"title":"Contact Us | ScholarsKnowledge","description":"Contact ScholarsKnowledge with questions about academic opportunities, resources or partnerships."},
  "/scholarship-tips": {"title":"Scholarship Application Tips | ScholarsKnowledge","description":"Find practical scholarship application guidance, from statements of purpose and recommendation letters to interviews and research proposals."},
  "/scholarship-tips/how-to-write-winning-sop": {"title":"How to Write a Statement of Purpose | ScholarsKnowledge","description":"Learn how to prepare a clear statement of purpose for scholarships and graduate admissions."},
  "/scholarship-tips/recommendation-letters": {"title":"Scholarship Recommendation Letters | ScholarsKnowledge","description":"Learn how to request and prepare strong recommendation letters for scholarship applications."},
  "/scholarship-tips/research-proposal": {"title":"How to Write a Research Proposal | ScholarsKnowledge","description":"Explore guidance for writing a research proposal for graduate programs, scholarships and research opportunities."},
  "/scholarship-tips/scholarship-cv": {"title":"How to Write a Scholarship CV | ScholarsKnowledge","description":"Learn how to organize your academic achievements and experience in a scholarship application CV."},
  "/scholarship-tips/interview-preparation": {"title":"Scholarship Interview Preparation | ScholarsKnowledge","description":"Find preparation tips and guidance for scholarship application interviews."},
  "/scholarship-tips/fully-funded-masters-phd-guide": {"title":"Fully Funded Master's and PhD Application Guide | ScholarsKnowledge","description":"Explore guidance for finding and applying to fully funded master's and doctoral programs."},
  "/scholarship-tips/staying-on-track-abroad": {"title":"Staying on Track While Studying Abroad | ScholarsKnowledge","description":"Explore practical academic and personal planning tips for students studying abroad."},
  "/fellowship-guide": {"title":"Fellowship Application Guide | ScholarsKnowledge","description":"Learn about fellowship opportunities and how to prepare an effective fellowship application."},
  "/privacy-policy": {"title":"Privacy Policy | ScholarsKnowledge","description":"Read the privacy policy for the ScholarsKnowledge platform.","sitemap":false},
  "/terms-of-use": {"title":"Terms of Use | ScholarsKnowledge","description":"Read the terms of use for the ScholarsKnowledge platform.","sitemap":false}
};

const ALIASES = {
  "/home": "/",
  "/scholarship": "/scholarships",
  "/fellowship": "/fellowships",
  "/eduinfo": "/edufinancing",
};

const DETAIL_TYPES = {
  scholarship: "Scholarship",
  fellowship: "Fellowship",
  "funded-graduate-admission": "Funded Graduate Admission",
  "funding-programs": "Funding Program",
  "international-student-news": "International Student News",
};

export function getRouteMetadata(pathname) {
  const path = String(pathname || "/").replace(/\/+$/, "") || "/";
  const lower = path.toLowerCase();
  const canonicalPath = ALIASES[lower] || lower;
  const page = Object.hasOwn(PUBLIC_PAGES, canonicalPath) && PUBLIC_PAGES[canonicalPath];

  if (page) {
    return {
      ...page,
      canonical: ORIGIN + canonicalPath,
      indexable: true,
      schema: canonicalPath === "/" ? {
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: BRAND,
        url: ORIGIN + "/",
      } : null,
    };
  }

  const match = /^\/([^/]+)\/([^/]+)$/.exec(path);
  const kind = match?.[1]?.toLowerCase();

  if (kind && Object.hasOwn(DETAIL_TYPES, kind)) {
    try {
      const id = decodeURIComponent(match[2]);

      if (id && !/[\\/\u0000-\u001f]/.test(id)) {
        return {
          title: DETAIL_TYPES[kind] + " | " + BRAND,
          description: "Explore " + DETAIL_TYPES[kind].toLowerCase() + " information on ScholarsKnowledge.",
          canonical: ORIGIN + "/" + kind + "/" + encodeURIComponent(id),
          indexable: true,
          detail: kind,
          identifier: id,
          schema: null,
        };
      }
    } catch {
      // Invalid URL encoding is not an indexable content page.
    }
  }

  // No account identifier, search query or member information enters metadata.
  return {
    title: BRAND,
    description: "",
    canonical: "",
    indexable: false,
    schema: null,
  };
}

function plainText(value) {
  if (typeof value !== "string") return "";
  let text = value;

  // A detached template is inert: no content is inserted into the page.
  if (typeof document !== "undefined") {
    try {
      const template = document.createElement("template");
      template.innerHTML = value.replace(
        /<\/(?:p|div|li|h[1-6]|section|article|td|tr)>|<br\s*\/?>/gi, "$& "
      );
      template.content.querySelectorAll("script,style,noscript")
        .forEach(node => node.remove());
      text = template.content.textContent || "";
    } catch {
      text = value.replace(/<[^>]*>/g, " ");
    }
  } else {
    text = value.replace(/<[^>]*>/g, " ");
  }

  return text.replace(/\s+/g, " ").trim();
}

function excerpt(value, length = 160) {
  const text = plainText(value);
  if (text.length <= length) return text;
  const prefix = text.slice(0, length - 1);
  const boundary = prefix.lastIndexOf(" ");
  return (boundary > length * 0.65 ? prefix.slice(0, boundary) : prefix) + "…";
}

function dateValue(value) {
  if (!value) return "";
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? d.toISOString() : "";
}

export function getDetailMetadata(pathname, resource, options = {}) {
  const route = getRouteMetadata(pathname);
  if (!route.detail) return route;

  if (options.confirmedMissing) {
    return {
      ...route, title: "Page not found | " + BRAND,
      description: "", canonical: "", indexable: false, schema: null,
    };
  }

  const idField = route.detail === "international-student-news" ? "slug" : "id";

  // Never publish the previous item's metadata while changing detail routes.
  if (options.loading || options.error || !resource ||
      String(resource[idField] ?? "") !== route.identifier) {
    return route;
  }

  const status = String(resource.status || resource.publicationStatus || "").toLowerCase();

  if (resource.isPublished === false || resource.published === false ||
      ["draft","private","hidden","unpublished","queued","removed","deleted","rejected"].includes(status)) {
    return {
      ...route, title: BRAND, description: "",
      canonical: "", indexable: false, schema: null,
    };
  }

  const title = plainText(resource.title);
  if (!title) return route;

  let canonical = route.canonical;

  if (route.detail === "scholarship" || route.detail === "fellowship") {
    const content = String(resource.contentType || "").toUpperCase();
    const actual = content === "FELLOWSHIP" ? "fellowship" :
      content === "SCHOLARSHIP" ? "scholarship" :
      content === "FUNDED_GRAD_ADMISSION" ? "funded-graduate-admission" : route.detail;

    canonical = ORIGIN + "/" + actual + "/" + encodeURIComponent(route.identifier);
  }

  const provider = plainText(resource.provider);
  const country = plainText(resource.country);
  const fallback = "Explore details about " + title +
    (provider ? " from " + provider : "") +
    (country ? " in " + country : "") + " on ScholarsKnowledge.";

  const description = excerpt(
    resource.excerpt || resource.summary || resource.description ||
    resource.articleHtml || fallback
  ) || excerpt(fallback);

  let schema = null;

  // Article markup only for actual published news content, not scholarship offers.
  if (route.detail === "international-student-news") {
    const published = dateValue(resource.publishedAt);
    const modified = dateValue(resource.updatedAt);
    let image = "";

    try {
      const url = new URL(resource.imageUrl || "");
      if (["https:", "http:"].includes(url.protocol)) image = url.href;
    } catch {}

    schema = {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: title,
      description,
      mainEntityOfPage: canonical,
      publisher: {"@type":"Organization", name:BRAND, url:ORIGIN + "/"},
      ...(published ? {datePublished:published} : {}),
      ...(modified ? {dateModified:modified} : {}),
      ...(image ? {image} : {}),
    };
  }

  return {
    ...route,
    title: title.endsWith(" | " + BRAND) ? title : title + " | " + BRAND,
    description,
    canonical,
    schema,
  };
}

function setMeta(name, content) {
  let tag = document.head.querySelector('meta[name="' + name + '"][data-sk-seo]');
  if (!content) {
    tag?.remove();
    return;
  }
  if (!tag) {
    tag = document.createElement("meta");
    tag.name = name;
    tag.setAttribute("data-sk-seo", name);
    document.head.appendChild(tag);
  }
  tag.content = content;
}

function applyMetadata(meta) {
  document.title = meta.title;

  setMeta("description", meta.description);
  // Own only this tag; do not remove the site's existing useNoIndex tags.
  setMeta("robots", meta.indexable ? "" : "noindex, nofollow");

  let canonical = document.head.querySelector('link[rel="canonical"][data-sk-seo]');

  if (meta.canonical && meta.indexable) {
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      canonical.setAttribute("data-sk-seo", "canonical");
      document.head.appendChild(canonical);
    }
    canonical.href = meta.canonical;
  } else {
    canonical?.remove();
  }

  let schema = document.getElementById("sk-seo-structured-data");

  if (meta.schema && meta.indexable) {
    if (!schema) {
      schema = document.createElement("script");
      schema.id = "sk-seo-structured-data";
      schema.type = "application/ld+json";
      document.head.appendChild(schema);
    }
    schema.textContent = JSON.stringify(meta.schema);
  } else {
    schema?.remove();
  }
}

export default function RouteSeo() {
  const { pathname } = useLocation();

  useLayoutEffect(() => {
    applyMetadata(getRouteMetadata(pathname));
  }, [pathname]);

  return null;
}

export function useDetailSeo(resource, options = {}) {
  const { pathname } = useLocation();
  const { loading = false, error = "", confirmedMissing = false } = options;

  useEffect(() => {
    if (getRouteMetadata(pathname).detail) {
      applyMetadata(getDetailMetadata(pathname, resource, {
        loading, error, confirmedMissing,
      }));
    }
  }, [pathname, resource, loading, error, confirmedMissing]);
}
