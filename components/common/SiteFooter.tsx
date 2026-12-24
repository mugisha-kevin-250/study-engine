"use client";

import React from "react";
import FooterParticleBackground from "@/components/common/FooterParticleBackground";
import Link from "next/link";
import {
  ArrowUpRight,
  BookOpen,
  GraduationCap,
  ShieldCheck,
  LogIn,
  UserPlus,
  Download,
  CircleHelp,
  Sparkles,
  Layers3,
} from "lucide-react";

const installerUrl =
  "https://github.com/mugisha-kevin-250/study-engine/releases/latest/download/SkillTrack-Rwanda-Desktop-Setup.exe";

const linkClass =
  "group inline-flex items-center gap-2.5 text-sm font-medium text-blue-100/75 transition-colors duration-200 hover:text-white";

export default function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="st-site-footer relative isolate mt-8 overflow-hidden rounded-[30px] border border-[#173d7d] bg-[#071a3b] text-white shadow-[0_24px_70px_rgba(8,31,75,.22)]">
      <FooterParticleBackground />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="absolute -right-24 -top-40 h-[360px] w-[360px] rounded-full border border-blue-300/10 shadow-[0_0_0_32px_rgba(96,165,250,.035),0_0_0_72px_rgba(96,165,250,.025)]" />
        <div className="absolute -bottom-48 left-[28%] h-[320px] w-[320px] rounded-full bg-blue-500/10 blur-3xl" />
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-300/50 to-transparent" />
      </div>

      <div className="relative z-10 grid gap-10 px-6 py-8 sm:px-9 sm:py-10 lg:grid-cols-12 lg:gap-8">
        <section className="lg:col-span-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-blue-200/20 bg-blue-300/10 px-3.5 py-2 text-xs font-extrabold uppercase tracking-[.16em] text-blue-100">
            <span className="grid h-6 w-6 place-items-center rounded-full bg-blue-400 text-[#071a3b]">
              <BookOpen className="h-3.5 w-3.5" />
            </span>
            Study Engine
          </div>

          <h2 className="mt-6 max-w-md text-3xl font-black leading-[1.08] tracking-tight text-white sm:text-4xl" style={{ color: "#ffffff" }}>
            Learn a trade.
            <span className="block text-sky-300">
              Build your future.
            </span>
          </h2>
          <p className="mt-4 max-w-lg text-sm leading-7 text-blue-100/70">
            One learning space for Rwanda&apos;s TVET students and educators — bringing
            course syllabi, practical work, assessments and collaboration together.
          </p>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/auth/register"
              prefetch={false}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-emerald-500 px-5 py-3 text-sm font-extrabold text-white shadow-lg shadow-emerald-950/30 transition-all hover:-translate-y-0.5 hover:bg-emerald-400 hover:shadow-emerald-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#071a3b]"
            >
              <UserPlus className="h-4 w-4" />
              Join Study Engine
            </Link>
            <a
              href={installerUrl}
              className="st-footer-installer inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-blue-200/35 bg-blue-900/60 px-5 py-3 text-sm font-bold text-white transition-all hover:-translate-y-0.5 hover:border-blue-200/60 hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
            >
              <Download className="h-4 w-4" />
              Desktop installer
            </a>
          </div>
        </section>

        <section className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:col-span-7 lg:pl-8">
          <div>
            <div className="mb-5 flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[.18em] text-sky-300">
              <GraduationCap className="h-4 w-4" />
              Student access
            </div>
            <ul className="space-y-4">
              <li><Link href="/" className={linkClass + " st-footer-link"}><BookOpen className="h-4 w-4 text-sky-300/80" />Course catalog</Link></li>
              <li><Link href="/auth/login" prefetch={false} className={linkClass + " st-footer-link"}><LogIn className="h-4 w-4 text-sky-300/80" />Student login</Link></li>
              <li><Link href="/auth/register" prefetch={false} className={linkClass}><UserPlus className="h-4 w-4 text-sky-300/80" />Create account</Link></li>
              <li><Link href="/student/questions" prefetch={false} className={linkClass}><CircleHelp className="h-4 w-4 text-sky-300/80" />Questions</Link></li>
            </ul>
          </div>

          <div>
            <div className="mb-5 flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[.18em] text-sky-300">
              <ShieldCheck className="h-4 w-4" />
              Educators
            </div>
            <ul className="space-y-4">
              <li><Link href="/admin" prefetch={false} className={linkClass}><Layers3 className="h-4 w-4 text-sky-300/80" />Teacher portal</Link></li>
              <li><Link href="/admin/login" prefetch={false} className={linkClass}><ShieldCheck className="h-4 w-4 text-sky-300/80" />Secure sign in</Link></li>
              <li><Link href="/tips" prefetch={false} className={linkClass}><Sparkles className="h-4 w-4 text-sky-300/80" />Learning tips</Link></li>
            </ul>
          </div>

          <div className="col-span-2 sm:col-span-1">
            <div className="mb-5 text-[11px] font-extrabold uppercase tracking-[.18em] text-sky-300">
              About
            </div>
            <p className="max-w-[210px] text-sm leading-6 text-blue-100/65">
              Supporting skills, confidence and practical learning through technology.
            </p>
            <a
              href="https://mugisha-aime-kevin.web.app/"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex items-center gap-1.5 text-sm font-bold text-white transition-colors hover:text-sky-300"
            >
              Mugisha Aime Kevin
              <ArrowUpRight className="h-4 w-4" />
            </a>
          </div>
        </section>
      </div>

      <div className="relative z-10 mx-6 border-t border-blue-100/25 sm:mx-9" />
      <div className="relative z-10 flex flex-col gap-3 px-6 py-5 text-xs text-blue-100/80 sm:flex-row sm:items-center sm:justify-between sm:px-9">
        <p>© {year} Study Engine. All rights reserved.</p>
        <p className="font-semibold tracking-wide text-blue-100/65">
          WORK <span className="px-1.5 text-emerald-400">•</span> COURAGE
          <span className="px-1.5 text-emerald-400">•</span> SOLIDARITY
        </p>
        <a
          href="https://mugisha-aime-kevin.web.app/"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 transition-colors hover:text-white"
        >
          Built by Mugisha Aime Kevin <ArrowUpRight className="h-3.5 w-3.5" />
        </a>
      </div>
    </footer>
  );
}
