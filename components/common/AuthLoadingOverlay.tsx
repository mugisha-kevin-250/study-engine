"use client";

import { LoaderCircle } from "lucide-react";

export default function AuthLoadingOverlay({ title = "Please wait", detail = "Connecting securely and preparing your workspace…" }: { title?: string; detail?: string }) {
  return (
    <div className="auth-loading-overlay fixed inset-0 z-[140] flex items-center justify-center bg-[#090b10]/75 p-5 backdrop-blur-md" role="status" aria-live="polite" aria-busy="true">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#171b23] p-7 text-center shadow-2xl">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-emerald-400/30 bg-emerald-400/10">
          <LoaderCircle className="h-7 w-7 animate-spin text-emerald-300" />
        </div>
        <h2 className="text-base font-bold text-white">{title}</h2>
        <p className="mt-2 text-xs leading-6 text-slate-400">{detail}</p>
        <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full w-2/3 animate-pulse rounded-full bg-emerald-400" /></div>
        <p className="mt-3 text-[10px] text-slate-500">Please keep this window open.</p>
      </div>
    </div>
  );
}
