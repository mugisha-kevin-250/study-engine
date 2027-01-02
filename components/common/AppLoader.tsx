"use client";

import React from "react";

type AppLoaderProps = {
  label?: string;
  fullScreen?: boolean;
  className?: string;
};

/** Shared Study Engine loading indicator. Deliberately has no brand logo. */
export default function AppLoader({
  label = "Loading...",
  fullScreen = false,
  className = "",
}: AppLoaderProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={`flex flex-col items-center justify-center text-center text-[#52525B] ${fullScreen ? "min-h-screen w-full bg-[#141416] text-[#EAEAE6]" : "py-12"} ${className}`}
    >
      <div className="mb-3 h-8 w-8 animate-spin rounded-full border-2 border-current border-t-transparent" />
      <span className={`text-xs font-mono ${fullScreen ? "text-[#A1A1AA]" : "text-[#52525B]"}`}>{label}</span>
    </div>
  );
}
