import React from "react";

const COLORS = [
  "#1D4ED8",
  "#15803D",
  "#7E22CE",
  "#C2410C",
  "#0F766E",
  "#BE185D"
];

export default function FormerMemberAvatar({
  record,
  size = "md",
  compact = false
}) {
  const index = record?.formerMemberAvatarColor;

  const color =
    Number.isInteger(index) &&
    index >= 0 &&
    index < COLORS.length
      ? COLORS[index]
      : COLORS[0];

  const sizeClass = compact
    ? size === "lg" ? "h-12 w-12"
      : size === "sm" ? "h-7 w-7"
      : "h-9 w-9"
    : size === "lg" ? "h-16 w-16"
      : size === "sm" ? "h-8 w-8"
      : "h-10 w-10";

  return (
    <div
      role="img"
      aria-label="Former Member"
      className={
        sizeClass +
        " shrink-0 rounded-full flex items-center justify-center text-white font-medium"
      }
      style={{ backgroundColor: color }}
    >
      <span className={
        size === "sm" ? "text-[10px]" : "text-xs"
      }>
        FM
      </span>
    </div>
  );
}
