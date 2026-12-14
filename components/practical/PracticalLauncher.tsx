"use client";
import Link from "next/link";
import { ClipboardList } from "lucide-react";
export default function PracticalLauncher() {
  return <Link href="/practical" aria-label="Open Practical Assessment Studio"
    className="fixed bottom-5 right-5 z-[60] inline-flex items-center gap-2 rounded-full border border-white/15 bg-[#EAEAE6] px-4 py-3 text-sm font-semibold text-[#141416] shadow-2xl transition hover:-translate-y-0.5 hover:bg-white">
    <ClipboardList size={17}/><span>Practical Assessments</span>
  </Link>;
}
