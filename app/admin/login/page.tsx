"use client";

import React, { useEffect, useState } from "react";
import { loginAdmin, getAdminSession, getStoredSession } from "@/lib/auth";
import type { UserProfile } from "@/types/auth";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ShieldCheck, Eye, EyeOff, AlertCircle, ArrowLeft, Lock, UserCheck } from "lucide-react";
import AuthLoadingOverlay from "@/components/common/AuthLoadingOverlay";
import ThemeToggle from "@/components/common/ThemeToggle";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("mugishaaimekevin@gmail.com");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [studentUser, setStudentUser] = useState<UserProfile | null>(null);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState<number | null>(null);
  const [lockoutRemainingSec, setLockoutRemainingSec] = useState(0);

  useEffect(() => {
    const admin = getAdminSession();
    if (admin?.role === "teacher") { router.replace("/admin"); return; }
    const student = getStoredSession();
    if (student) setStudentUser(student);
    const saved = localStorage.getItem("syllabus_admin_login_lockout");
    if (saved) {
      const until = Number(saved);
      if (until > Date.now()) setLockoutUntil(until);
      else localStorage.removeItem("syllabus_admin_login_lockout");
    }
  }, [router]);

  useEffect(() => {
    if (!lockoutUntil) return;
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((lockoutUntil - Date.now()) / 1000));
      setLockoutRemainingSec(remaining);
      if (!remaining) {
        setLockoutUntil(null);
        setFailedAttempts(0);
        localStorage.removeItem("syllabus_admin_login_lockout");
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutUntil]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMsg(null);
    if (lockoutUntil && Date.now() < lockoutUntil) {
      setErrorMsg(`Login is temporarily locked. Try again in ${Math.ceil(lockoutRemainingSec / 60)} minute(s).`);
      return;
    }
    setSubmitting(true);
    let navigating = false;
    try {
      const result = await loginAdmin(email, password);
      if (result.success) {
        localStorage.removeItem("syllabus_admin_login_lockout");
        navigating = true;
        router.replace("/admin");
        return;
      }
      const next = failedAttempts + 1;
      setFailedAttempts(next);
      if (next >= 5) {
        const until = Date.now() + 15 * 60 * 1000;
        setLockoutUntil(until);
        localStorage.setItem("syllabus_admin_login_lockout", String(until));
        setErrorMsg("Too many failed attempts. Login is locked for 15 minutes.");
      } else setErrorMsg(result.message || "Unable to sign in.");
    } catch (error: any) {
      setErrorMsg(error?.message || "Authentication error.");
    } finally {
      if (!navigating) setSubmitting(false);
    }
  };

  const locked = Boolean(lockoutUntil && Date.now() < lockoutUntil);
  return (
    <main className="st-auth-page st-auth-admin-page flex min-h-screen items-center justify-center bg-[#141416] p-4 text-[#EAEAE6]">
      <div className="st-auth-theme-control"><ThemeToggle /></div>
      {submitting && <AuthLoadingOverlay title="Opening administrator workspace" detail="Checking administrator credentials and preparing dashboard data…" />}
      <section className="st-auth-form-card relative w-full max-w-md rounded-[28px] border border-[#2E2E34] bg-[#1C1C1F] p-7 shadow-2xl sm:p-8">
        <header className="mb-7 flex items-center justify-between border-b border-[#2E2E34] pb-4">
          <Link href="/" prefetch={false} className="inline-flex items-center gap-1.5 rounded-full border border-[#323238] bg-[#141416] px-3 py-1.5 text-xs text-[#A1A1AA] hover:text-white">
            <ArrowLeft className="h-3.5 w-3.5" /> Home
          </Link>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5" />
            <span className="font-mono text-sm font-bold text-white">Administrator Login</span>
          </div>
        </header>
        {studentUser && (
          <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            <div className="mb-1 flex items-center gap-2 font-bold"><UserCheck className="h-4 w-4"/> Signed in as Student</div>
            You are currently signed in as {studentUser.fullName}. Admin access requires the authorized administrator account.
          </div>
        )}
        {locked && <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-center text-xs text-rose-300">Login locked. Try again in {Math.floor(lockoutRemainingSec / 60)}:{String(lockoutRemainingSec % 60).padStart(2,"0")}.</div>}
        {errorMsg && <div role="alert" className="mb-4 flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300"><AlertCircle className="h-4 w-4 shrink-0"/>{errorMsg}</div>}
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label htmlFor="admin-email" className="text-xs font-mono text-[#A1A1AA]">Administrator email</label>
            <input id="admin-email" type="email" required autoComplete="username" disabled={locked || submitting} value={email} onChange={e=>setEmail(e.target.value)} className="mt-1 w-full rounded-xl border border-[#2E2E34] bg-[#141416] p-3 text-sm outline-none focus:border-emerald-400 disabled:opacity-50"/>
          </div>
          <div>
            <label htmlFor="admin-password" className="text-xs font-mono text-[#A1A1AA]">Password</label>
            <div className="relative mt-1">
              <input id="admin-password" type={showPassword?"text":"password"} required autoComplete="current-password" disabled={locked || submitting} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Enter your password" className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] p-3 pr-11 text-sm outline-none focus:border-emerald-400 disabled:opacity-50"/>
              <button type="button" aria-label={showPassword?"Hide password":"Show password"} onClick={()=>setShowPassword(v=>!v)} className="absolute right-3 top-3 text-[#A1A1AA] hover:text-white">{showPassword?<EyeOff className="h-4 w-4"/>:<Eye className="h-4 w-4"/>}</button>
            </div>
          </div>
          <button type="submit" disabled={submitting || locked} className="mt-2 flex w-full items-center justify-center gap-2 rounded-full bg-emerald-500 py-3 text-xs font-bold text-[#141416] transition hover:bg-emerald-400 disabled:opacity-50">
            <Lock className="h-4 w-4"/>{submitting?"Signing in...":"Sign in to Admin Portal"}
          </button>
        </form>
        <p className="mt-6 border-t border-[#2E2E34] pt-4 text-center text-xs text-[#A1A1AA]">
          Need Student Portal access? <Link href="/auth/login" prefetch={false} className="font-bold text-white hover:underline">Student Login</Link>
        </p>
        <p className="mt-3 text-center text-[11px] text-[#71717A]">Protected by MongoDB Atlas administrator authentication.</p>
      </section>
    </main>
  );
}
