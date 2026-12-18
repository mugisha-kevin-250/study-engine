import Link from "next/link";
import { WifiOff } from "lucide-react";

export default function OfflinePage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#141416] p-5 text-white">
      <section className="w-full max-w-md rounded-2xl border border-white/10 bg-[#1C1C1F] p-8 text-center">
        <WifiOff className="mx-auto mb-4 h-10 w-10 text-amber-300" />
        <h1 className="text-2xl font-bold">You’re offline</h1>
        <p className="mt-2 text-sm text-white/70">Previously opened syllabuses, saved reading progress, cached exam results and marks may still be available on this device. Reconnect to sign in on a new device, refresh results, sync progress or submit assessments.</p>
        <Link href="/" className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-white px-5 text-sm font-bold text-[#141416]">Try again</Link>
      </section>
    </main>
  );
}
