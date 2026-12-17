// src/pages/AdminDashboard.jsx
import { useState, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AdminAuthSession } from "../lib/adminAuthSession.js";

export default function AdminDashboard() {
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  const logoutInProgress = useRef(false);

  const logout = async () => {
    if (logoutInProgress.current) return;

    logoutInProgress.current = true;
    setLoggingOut(true);

    try {
      await AdminAuthSession.logout();
    } catch {
      window.alert(
        "Local Admin sign-out will continue, but server session revocation could not be confirmed."
      );
    } finally {
      navigate("/admin/login", { replace: true });
    }
  };

  return (
    <div
      className="max-w-7xl mx-auto px-4 lg:px-8 py-6 lg:py-8"
      style={{
        fontFamily: "Arial, Helvetica, sans-serif",
        letterSpacing: "normal",
        wordSpacing: "normal",
      }}
    >
      {/* Dashboard heading */}
      <div className="rounded-lg border border-slate-200 bg-white px-5 py-5 sm:px-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#17365d]">
              Administration
            </div>

            <h1 className="text-2xl font-bold text-[#17365d]">
              Admin Dashboard
            </h1>

            <p className="mt-2 text-[14px] leading-relaxed text-slate-600">
              Manage ScholarsKnowledge members, academic opportunities,
              content and administrative operations.
            </p>
          </div>

          <button
            onClick={logout}
            disabled={loggingOut}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <AdminIcon name="logout" className="h-4 w-4" />

            {loggingOut ? "Logging out…" : "Logout"}
          </button>
        </div>
      </div>

      {/* Administrative sections */}
      <div className="mt-6 mb-4">
        <h2 className="text-lg font-semibold text-[#17365d]">
          Management
        </h2>

        <p className="mt-1 text-[13px] text-slate-600">
          Select an administrative section to continue.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">

        <AdminCard
          icon="members"
          title="Members"
          body="View and manage registered Students & Lecturers. Filter by role, continent, country & university; search; export CSV; deactivate/reactivate."
          to="/admin/members"
          cta="Open Members"
        />

        <AdminCard
          icon="scholarships"
          title="Scholarships"
          body="Review, create, and edit scholarships submitted by providers."
          to="/admin/scholarships"
          cta="Open Scholarships"
        />

        <AdminCard
          icon="admissions"
          title="Funded Graduate Admission"
          body="Review and approve funded graduate admission opportunities submitted by partners/universities."
          to="/admin/funded-graduate-admissions"
          cta="Open Funded Admissions"
        />

        <AdminCard
          icon="news"
          title="International Student News"
          body="Review, approve, publish, edit, and reject international student news submitted by partners or created by administrators."
          to="/admin/international-student-news"
          cta="Open Student News"
        />

        <AdminCard
          icon="media"
          title="Posts & Media"
          body="Create announcements, upload video posts (YouTube), and share materials."
          to="/admin/posts/video-new"
          cta="New Video Post"
        />

        <AdminCard
          icon="inbox"
          title="Support Inbox"
          body="View messages sent from the Contact page. Mark as read, reply status, and track issues."
          to="/admin/support"
          cta="Open Inbox"
        />

        <AdminCard
          icon="moderation"
          title="Moderation"
          body="Review reports (posts, comments, replies, marketplace). Hide/remove/publish items and close reports."
          to="/admin/moderation"
          cta="Open Moderation"
        />
      </div>

      {/* Quick access */}
      <div className="mt-6 rounded-lg border border-slate-200 bg-white shadow-sm">

        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-4">
          <AdminIcon
            name="links"
            className="h-5 w-5 text-[#17365d]"
          />

          <h2 className="text-[15px] font-semibold text-[#17365d]">
            Quick Access
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-5">

          <QuickLink to="/admin/members">
            Members
          </QuickLink>

          <QuickLink to="/admin/scholarships">
            Scholarships
          </QuickLink>

          <QuickLink to="/admin/funded-graduate-admissions">
            Funded Graduate Admission
          </QuickLink>

          <QuickLink to="/admin/international-student-news">
            International Student News
          </QuickLink>

          <QuickLink to="/admin/posts/video-new">
            New Video Post
          </QuickLink>

          <QuickLink to="/admin/posts/videos">
            Manage Video Posts
          </QuickLink>

          <QuickLink to="/admin/consents">
            Student Alert Consents
          </QuickLink>

          <QuickLink to="/admin/support">
            Support Inbox
          </QuickLink>

          <QuickLink to="/admin/moderation">
            Moderation
          </QuickLink>

        </div>
      </div>
    </div>
  );
}

function AdminCard({ icon, title, body, to, cta }) {
  return (
    <div className="flex h-full flex-col rounded-lg border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">

      <div className="flex items-center gap-3">

        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#eaf0f8] text-[#17365d]">
          <AdminIcon name={icon} className="h-6 w-6" />
        </div>

        <h2 className="text-[16px] font-semibold leading-snug text-[#17365d]">
          {title}
        </h2>

      </div>

      <p className="mt-3 flex-1 text-[14px] leading-[1.6] text-slate-600">
        {body}
      </p>

      <div className="mt-5">
        <Link
          to={to}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#17365d] px-4 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#244b7a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#17365d]"
        >
          {cta}

          <AdminIcon
            name="arrow"
            className="h-4 w-4"
          />
        </Link>
      </div>

    </div>
  );
}

function QuickLink({ to, children }) {
  return (
    <Link
      to={to}
      className="flex items-center justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-3 text-[13px] font-medium text-[#17365d] transition-colors hover:border-blue-200 hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#17365d]"
    >
      <span>{children}</span>

      <AdminIcon
        name="arrow"
        className="h-4 w-4 shrink-0"
      />
    </Link>
  );
}

/* Presentation-only SVG icons.
   No external icon dependency or API request is required. */

function AdminIcon({ name, className = "h-5 w-5" }) {
  const paths = {
    members: (
      <>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </>
    ),

    scholarships: (
      <>
        <path d="m2 10 10-5 10 5-10 5-10-5Z" />
        <path d="M6 12v5c3 3 9 3 12 0v-5" />
        <path d="M22 10v6" />
      </>
    ),

    admissions: (
      <>
        <path d="M12 7v14" />
        <path d="M3 4h5a4 4 0 0 1 4 4v13a5 5 0 0 0-4-2H3Z" />
        <path d="M21 4h-5a4 4 0 0 0-4 4v13a5 5 0 0 1 4-2h5Z" />
      </>
    ),

    news: (
      <>
        <rect x="4" y="3" width="16" height="18" rx="2" />
        <rect x="7" y="6" width="4" height="4" rx="0.5" />
        <path d="M14 7h3M14 10h3M7 14h10M7 17h10" />
      </>
    ),

    media: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="m10 9 5 3-5 3Z" />
      </>
    ),

    inbox: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="m3 7 9 6 9-6" />
      </>
    ),

    moderation: (
      <>
        <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),

    links: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
      </>
    ),

    logout: (
      <>
        <path d="M10 17l5-5-5-5" />
        <path d="M15 12H3" />
        <path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7" />
      </>
    ),

    arrow: (
      <>
        <path d="M5 12h14" />
        <path d="m12 5 7 7-7 7" />
      </>
    ),
  };

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {paths[name] || null}
    </svg>
  );
}