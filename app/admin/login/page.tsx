"use client";

import React, { useEffect, useState } from "react";
import { loginAdmin, getAdminSession, getStoredSession } from "@/lib/auth";
import type { UserProfile } from "@/types/auth";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ShieldCheck, Eye, EyeOff, AlertCircle, ArrowLeft, UserCheck } from "lucide-react";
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
    <main className="st-auth-page st-auth-login-page st-auth-teacher-page st-auth-admin-page flex min-h-screen items-center justify-center p-4">
      <div className="st-auth-theme-control"><ThemeToggle /></div>
      {submitting && <AuthLoadingOverlay title="Opening administrator workspace" detail="Checking administrator credentials and preparing dashboard data…" />}
      <section className="st-auth-form-shell">
        <div className="st-auth-form-heading">
          <Link href="/" prefetch={false} className="st-auth-back"><ArrowLeft size={15}/> Home</Link>
          <div className="st-auth-brand-mark"><ShieldCheck size={18}/></div>
          <span className="st-auth-form-kicker">ADMINISTRATOR ACCESS</span>
          <h2>Welcome back</h2>
          <p>Sign in securely to manage Study Engine and your school workspace.</p>
        </div>
        {studentUser && <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"><div className="mb-1 flex items-center gap-2 font-bold"><UserCheck className="h-4 w-4"/> Signed in as Student</div>You are currently signed in as {studentUser.fullName}. Administrator access requires the authorized account.</div>}
        {locked && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-center text-xs font-semibold text-rose-700">Login locked. Try again in {Math.floor(lockoutRemainingSec / 60)}:{String(lockoutRemainingSec % 60).padStart(2,"0")}.</div>}
        {errorMsg && <div role="alert" className="mb-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700"><AlertCircle className="h-4 w-4 shrink-0"/>{errorMsg}</div>}
        <form onSubmit={submit} className="space-y-4">
          <div><label htmlFor="admin-email" className="st-auth-field-label">Administrator email</label><input id="admin-email" type="email" required autoComplete="username" disabled={locked || submitting} value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@school.rw" className="mt-1 w-full rounded-xl border p-3 text-sm disabled:opacity-60"/></div>
          <div><label htmlFor="admin-password" className="st-auth-field-label">Password</label><div className="relative mt-1"><input id="admin-password" type={showPassword?"text":"password"} required autoComplete="current-password" disabled={locked || submitting} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Enter your password" className="w-full rounded-xl border p-3 pr-11 text-sm disabled:opacity-60"/><button type="button" aria-label={showPassword?"Hide password":"Show password"} onClick={()=>setShowPassword(v=>!v)} className="absolute right-3 top-3 text-slate-500 hover:text-blue-700">{showPassword?<EyeOff className="h-4 w-4"/>:<Eye className="h-4 w-4"/>}</button></div></div>
          <button type="submit" disabled={submitting || locked} className="st-auth-submit w-full rounded-xl py-3 text-sm font-bold">{submitting?"Signing in…":"Sign in to Administrator Workspace"}</button>
          <p className="pt-2 text-center text-sm text-slate-600">Need Student Portal access? <Link href="/auth/login" prefetch={false} className="font-bold text-blue-700 hover:underline">Student login</Link></p>
          <p className="text-center text-sm text-slate-600">Teacher? <Link href="/teacher/login" prefetch={false} className="font-bold text-blue-700 hover:underline">Teacher login</Link></p>
        </form>
        <div className="st-auth-security-note"><ShieldCheck size={16}/> Protected by MongoDB Atlas administrator authentication</div>
      </section>
      <aside className="st-auth-story">
        <header className="st-auth-story-heading"><span>STUDY ENGINE · ADMINISTRATION</span><h1>Lead with purpose<br/><em>support every learner.</em></h1><p>Manage school learning, teaching teams, assessments and student progress from one secure administration workspace.</p></header>
        <div className="st-auth-info-panel">
          <span className="st-auth-info-kicker">STUDY ENGINE · SCHOOL ADMINISTRATION</span>
          <h2>Organise learning.<br/><strong>Build futures.</strong></h2>
          <p>Your administrator workspace brings school setup, teacher assignments, student support and academic oversight together.</p>
          <div className="st-auth-info-points">
            <div><p><b>Manage school programmes</b><small>Organise trades, levels, courses and learning resources.</small></p></div>
            <div><p><b>Support teachers and students</b><small>Assign classes, manage access and follow learner progress.</small></p></div>
            <div><p><b>Oversee assessment</b><small>Review school-wide academic results and practical assessment activity.</small></p></div>
          </div>
          <div className="st-auth-info-footer">WORK · COURAGE · SOLIDARITY</div>
        </div>
      </aside>
    </main>
  );
}
