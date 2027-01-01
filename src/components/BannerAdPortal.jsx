import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import PlatformGoogleAd, { platformAdsLayoutEnabled } from "./PlatformGoogleAd.jsx";

const PUBLIC_HUBS = new Set([
  "/platform/global",
  "/platform/country",
  "/platform/university",
  "/marketplace",
  "/student-marketplace",
  "/platform/books",
  "/student/video-tips",
  "/student/dashboard", "/lecturer/dashboard",
  "/", "/home", "/scholarships", "/scholarship", "/fellowships", "/fellowship",
  "/funded-graduate-admission", "/international-student-news", "/scholarship-tips",
  "/edufinancing", "/study-in-us", "/stem-programs", "/stem-mba-guide",
  "/scholarship-tips/how-to-write-winning-sop",
  "/scholarship-tips/recommendation-letters",
  "/scholarship-tips/research-proposal",
  "/scholarship-tips/scholarship-cv",
  "/scholarship-tips/interview-preparation",
  "/scholarship-tips/fully-funded-masters-phd-guide",
  "/scholarship-tips/staying-on-track-abroad",
]);
const PUBLIC_DETAIL = /^\/(?:scholarship|fellowship|funded-graduate-admission|international-student-news)\/[^/]+$/;

export default function BannerAdPortal({enabled = true, canShow = true, video = false}) {
  const {pathname} = useLocation();
  const route = pathname.replace(/\/+$/, "") || "/";
  const allowed = enabled && canShow && platformAdsLayoutEnabled(video) &&
    (PUBLIC_HUBS.has(route) || PUBLIC_DETAIL.test(route));
  const [host,setHost] = useState(null);
  useEffect(() => {
    if (!allowed) { setHost(null); return; }
    setHost(document.getElementById("ad-banner"));
  }, [allowed, route]);
  if (!allowed || !host) return null;
  return createPortal(
    <PlatformGoogleAd key={route} placement="banner" slot="4919459228" format="horizontal" video={video} />,
    host
  );
}
