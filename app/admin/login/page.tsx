"use client";

import React, { useEffect, useState } from "react";
import { loginAdmin, getAdminSession, getStoredSession } from "@/lib/auth";
import { UserProfile } from "@/types/auth";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ShieldCheck, Eye, EyeOff, AlertCircle, ArrowLeft, Lock, UserCheck } from "lucide-react";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("mugishaimekevin@gmail.com");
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
    const saved = localStorage.getItem("skilltrack_admin_login_lockout");
    if (saved) {
      const until = Number(saved);
      if (until > Date.now()) setLockoutUntil(until);
      else localStorage.removeItem("skilltrack_admin_login_lockout");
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
        localStorage.removeItem("skilltrack_admin_login_lockout");
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutUntil]);

  const locked = Boolean(lockoutUntil && Date.now() < lockoutUntil);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMsg(null);
    if (locked) { setErrorMsg(`Too many failed attempts. Try again in ${Math.ceil(lockoutRemainingSec / 60)} minutes.`); return; }
    if (!email.trim() || !password) { setErrorMsg("Enter your administrator email and password."); return; }
    setSubmitting(true);
    try {
      const result = await loginAdmin(email, password);
      if (result.success) { router.replace("/admin"); return; }
      if (result.needsEmailVerification) { setErrorMsg(result.message || "Check your email to verify your administrator account."); return; }
      const attempts = failedAttempts + 1;
      setFailedAttempts(attempts);
      if (attempts >= 5) {
        const until = Date.now() + 15 * 60 * 1000;
        setLockoutUntil(until);
        localStorage.setItem("skilltrack_admin_login_lockout", String(until));
        setErrorMsg("Too many failed attempts. Sign-in is locked for 15 minutes.");
      } else setErrorMsg(result.message || `Sign-in failed. ${5 - attempts} attempts remaining.`);
    } catch (error: any) {
      setErrorMsg(error?.message || "Authentication error. Please try again.");
    } finally { setSubmitting(false); }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#141416] p-4 text-[#EAEAE6]">
      <section className="w-full max-w-md rounded-[28px] border border-[#2E2E34] bg-[#1C1C1F] p-6 shadow-2xl sm:p-8">
        <div className="mb-7 flex items-center justify-between border-b border-[#2E2E34] pb-4">
          <Link href="/" prefetch={false} className="inline-flex items-center gap-2 rounded-full border border-[#323238] bg-[#141416] px-3 py-2 text-xs text-[#A1A1AA] hover:text-white"><ArrowLeft className="h-3.5 w-3.5" /> Back to SkillTrack</Link>
          <div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-emerald-400" /><span className="text-sm font-bold text-white">Administrator</span></div>
        </div>
        <div className="mb-6 flex items-center gap-3">
          <img src="/icons/skilltrack-mark.svg" alt="SkillTrack Rwanda" className="h-12 w-12" />
          <div><h1 className="text-xl font-extrabold text-white">SkillTrack Rwanda</h1><p className="text-xs text-[#A1A1AA]">Teacher administration portal</p></div>
        </div>
        {studentUser && <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200"><div className="mb-1 flex items-center gap-2 font-bold"><UserCheck className="h-4 w-4" /> Signed in as student</div><p className="text-[11px] text-amber-300/80">You are signed in as <strong>{studentUser.fullName}</strong>. Use the authorized teacher administrator account to continue.</p></div>}
        {locked && <div className="mb-4 rounded-xl border border-rose-500/50 bg-rose-500/10 p-4 text-center text-xs text-rose-300"><AlertCircle className="mx-auto mb-2 h-6 w-6" /><p className="font-bold">Security lockout active</p><p className="mt-2 font-mono text-base text-white">{Math.floor(lockoutRemainingSec / 60)}:{String(lockoutRemainingSec % 60).padStart(2, "0")}</p></div>}
        {errorMsg && <div role="alert" className="mb-4 flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300"><AlertCircle className="h-4 w-4 shrink-0" /><span>{errorMsg}</span></div>}
        <div className="mb-5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs leading-5 text-emerald-100">
          First-time administrator setup: enter the email and password, then verify the link sent to your inbox. Email verification is required before administrator access is granted. Two-step authenticator codes are no longer required.
        </div>
        <form onSubmit={submit} className="space-y-4">
          <div><label htmlFor="admin-email" className="text-xs text-[#A1A1AA]">Administrator email</label><input id="admin-email" type="email" autoComplete="username" required disabled={locked} value={email} onChange={e => setEmail(e.target.value)} placeholder="Administrator email" className="mt-1 w-full rounded-xl border border-[#2E2E34] bg-[#141416] p-3 text-sm text-white outline-none focus:border-emerald-400 disabled:opacity-50" /></div>
          <div><label htmlFor="admin-password" className="text-xs text-[#A1A1AA]">Password</label><div className="relative mt-1"><input id="admin-password" type={showPassword ? "text" : "password"} autoComplete="current-password" required disabled={locked} value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] p-3 pr-11 text-sm text-white outline-none focus:border-emerald-400 disabled:opacity-50" /><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(v => !v)} className="absolute right-3 top-3 text-[#A1A1AA] hover:text-white">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></div></div>
          <button type="submit" disabled={submitting || locked} className="flex w-full items-center justify-center gap-2 rounded-full bg-emerald-500 py-3 text-sm font-bold text-[#141416] transition hover:bg-emerald-400 disabled:opacity-50"><Lock className="h-4 w-4" /> {submitting ? "Signing in..." : "Sign in to admin portal"}</button>
        </form>
        <div className="mt-6 border-t border-[#2E2E34] pt-4 text-center text-xs text-[#A1A1AA]">Need student access? <Link href="/auth/login" prefetch={false} className="font-bold text-white hover:underline">Student login</Link></div>
      </section>
    </main>
  );
}
