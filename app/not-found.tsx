import Link from "next/link";
import { SearchX } from "lucide-react";

export default function NotFound() {
  return (
    <main className="flex min-h-[65vh] items-center justify-center p-5">
      <section className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#1C1C1F] p-8 text-center">
        <SearchX className="mx-auto mb-4 h-10 w-10 text-white/60" />
        <p className="font-mono text-xs font-bold tracking-widest text-white/50">404 · PAGE NOT FOUND</p>
        <h1 className="mt-3 text-2xl font-extrabold text-white">We can’t find that page</h1>
        <p className="mt-2 text-sm text-white/70">The link may be incorrect or the page may have moved.</p>
        <Link href="/" className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-white px-5 text-sm font-bold text-[#141416]">Return to SkillTrack Rwanda</Link>
      </section>
    </main>
  );
}
