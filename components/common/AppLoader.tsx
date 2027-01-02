"use client";

import React from "react";

type AppLoaderProps = {
  label?: string;
  fullScreen?: boolean;
  className?: string;
};

/** Shared Study Engine loader with a bright, accessible surface. */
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
      className={`flex flex-col items-center justify-center text-center ${fullScreen ? "min-h-screen w-full bg-[#F5F8FF] text-blue-700" : "py-12 text-[#52525B]"} ${className}`}
    >
      <div className={`mb-3 h-9 w-9 animate-spin rounded-full border-[3px] border-current border-t-transparent ${fullScreen ? "text-blue-600" : "text-current"}`} />
      <span className={`text-xs font-semibold ${fullScreen ? "text-slate-600" : "text-[#52525B]"}`}>{label}</span>
    </div>
  );
}
