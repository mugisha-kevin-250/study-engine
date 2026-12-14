"use client";

import React from "react";
import Link from "next/link";
import { ArrowUpRight, ShieldCheck, LogIn, UserPlus, GraduationCap, Code2 } from "lucide-react";

export default function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="glow-border mt-6 rounded-[28px] border border-[#2E2E34] bg-[#1C1C1F] p-6 text-[#EAEAE6] shadow-2xl sm:p-10">
      <div className="grid grid-cols-1 gap-8 border-b border-[#2E2E34] pb-8 md:grid-cols-12">
        <div className="space-y-4 md:col-span-6">
          <Link href="/" className="inline-flex items-center gap-3 rounded-2xl border border-[#35353B] bg-[#141416] px-3 py-2.5 transition hover:border-emerald-400/60">
            <img src="/icons/skilltrack-mark.svg" alt="" className="h-10 w-10" />
            <span className="font-extrabold tracking-tight text-white">SkillTrack <span className="text-emerald-400">Rwanda</span></span>
          </Link>
          <h2 className="max-w-md text-xl font-extrabold leading-snug tracking-tight text-white sm:text-2xl">Learn. Practice. Progress.</h2>
          <p className="max-w-lg text-xs leading-relaxed text-[#A1A1AA] sm:text-sm">A digital learning and assessment platform connecting students and teachers through course materials, assignments, study groups, and practical assessments.</p>
        </div>
        <div className="space-y-3 md:col-span-3">
          <span className="block text-[11px] font-mono font-bold uppercase tracking-widest text-[#71717A]">Portals &amp; Access</span>
          <ul className="space-y-3 text-xs font-semibold">
            <li><Link href="/" className="inline-flex items-center gap-2 text-[#EAEAE6] transition hover:text-emerald-400"><GraduationCap className="h-4 w-4 text-[#A1A1AA]" /> Course Catalog</Link></li>
            <li><Link href="/auth/login" prefetch={false} className="inline-flex items-center gap-2 text-[#EAEAE6] transition hover:text-emerald-400"><LogIn className="h-4 w-4 text-[#A1A1AA]" /> Student Login</Link></li>
            <li><Link href="/auth/register" prefetch={false} className="inline-flex items-center gap-2 text-[#EAEAE6] transition hover:text-emerald-400"><UserPlus className="h-4 w-4 text-[#A1A1AA]" /> Register Student</Link></li>
            <li><Link href="/admin" prefetch={false} className="inline-flex items-center gap-2 text-[#EAEAE6] transition hover:text-emerald-400"><ShieldCheck className="h-4 w-4 text-[#A1A1AA]" /> Teacher Admin Portal</Link></li>
          </ul>
        </div>
        <div className="space-y-3 md:col-span-3">
          <span className="block text-[11px] font-mono font-bold uppercase tracking-widest text-[#71717A]">Resources</span>
          <ul className="space-y-3 text-xs font-semibold">
            <li><Link href="/tips" prefetch={false} className="text-[#EAEAE6] transition hover:text-emerald-400">Developer Tips</Link></li>
            <li><Link href="/admin/login" prefetch={false} className="text-[#EAEAE6] transition hover:text-emerald-400">Administrator Sign In</Link></li>
            <li><a href="https://mugisha-aime-kevin.web.app/" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-emerald-400 transition hover:text-emerald-300"><Code2 className="h-3.5 w-3.5" /> mugisha-aime-kevin.com <ArrowUpRight className="h-3.5 w-3.5" /></a></li>
          </ul>
        </div>
      </div>
      <div className="flex flex-col justify-between gap-4 pt-7 sm:flex-row sm:items-end">
        <div className="text-2xl font-black tracking-tight sm:text-4xl"><span className="mr-2 text-[#71717A]">by</span><a href="https://mugisha-aime-kevin.web.app/" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-white underline decoration-[#2E2E34] underline-offset-8 transition hover:text-emerald-400 hover:decoration-emerald-400">mugisha-aime-kevin.com <ArrowUpRight className="h-6 w-6 sm:h-8 sm:w-8" /></a></div>
        <p className="text-[11px] font-mono text-[#71717A]">&copy; {year} SkillTrack Rwanda. All rights reserved.</p>
      </div>
    </footer>
  );
}
