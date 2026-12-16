"use client";

import { useEffect } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error("[app-error-boundary]", error); }, [error]);
  return (
    <main className="flex min-h-[65vh] items-center justify-center p-5">
      <section role="alert" className="w-full max-w-lg rounded-2xl border border-rose-400/20 bg-[#1C1C1F] p-6 text-center shadow-xl">
        <AlertTriangle className="mx-auto mb-4 h-10 w-10 text-rose-400" />
        <h1 className="text-xl font-bold text-white">This page encountered a problem</h1>
        <p className="mt-2 text-sm text-white/70">Your account and saved work have not been intentionally changed. Try loading this page again.</p>
        {error.digest && <p className="mt-3 text-xs text-white/40">Reference: {error.digest}</p>}
        <button type="button" onClick={() => reset()} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-5 text-sm font-bold text-[#141416]"><RefreshCw className="h-4 w-4" /> Try again</button>
      </section>
    </main>
  );
}
