"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import AuthLoadingOverlay from "@/components/common/AuthLoadingOverlay";
import ThemeToggle from "@/components/common/ThemeToggle";
import { saveAdminSession } from "@/lib/auth";
import { ArrowLeft, GraduationCap, Eye, EyeOff, ShieldCheck, AlertCircle } from "lucide-react";

export default function TeacherLoginPage() {
  const router = useRouter();
  const [email,setEmail] = useState("");
  const [password,setPassword] = useState("");
  const [showPassword,setShowPassword] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  async function submit(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); let navigating = false;
    try {
      const response = await fetch("/api/students", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:"login",identifier:email,password,accountType:"teacher"}), cache:"no-store"
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Sign in failed.");
      if (!data.teacher) throw new Error("This SkillTrack account has not been assigned an active teacher role. Contact the administrator.");
      saveAdminSession({ ...data.user, role: "teacher", status: "approved", sessionIssuedAt: Date.now(), sessionExpiresAt: Date.now() + 8 * 60 * 60 * 1000 });
      navigating = true; router.replace("/teacher");
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to sign in."); }
    finally { if (!navigating) setBusy(false); }
  }
  return <main className="st-auth-page st-auth-login-page st-auth-teacher-page flex min-h-screen items-center justify-center p-4">
    <div className="st-auth-theme-control"><ThemeToggle /></div>
    {busy && <AuthLoadingOverlay title="Opening teacher workspace" detail="Verifying your account and loading teacher tools…" />}
    <section className="st-auth-form-shell">
      <div className="st-auth-form-heading">
        <Link href="/" className="st-auth-back"><ArrowLeft size={15}/> Home</Link>
        <div className="st-auth-brand-mark"><ShieldCheck size={18}/></div>
        <span className="st-auth-form-kicker">TEACHER ACCESS</span>
        <h2>Welcome back</h2>
        <p>Sign in to continue to your teaching workspace.</p>
      </div>
      <form onSubmit={submit} className="space-y-4">
        {error && <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0"/><span>{error}</span></div>}
        <div><label className="st-auth-field-label" htmlFor="teacher-email">Email address</label><input id="teacher-email" required type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@school.rw" className="mt-1 w-full rounded-xl border p-3 text-sm"/></div>
        <div><div className="flex items-center justify-between"><label className="st-auth-field-label" htmlFor="teacher-password">Password</label><Link href="/auth/login" className="text-xs font-semibold text-blue-700 hover:underline">Student login</Link></div>
          <div className="relative mt-1"><input id="teacher-password" required type={showPassword?"text":"password"} autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Enter your password" className="w-full rounded-xl border p-3 pr-11 text-sm"/><button type="button" onClick={()=>setShowPassword(v=>!v)} className="absolute right-3 top-3 text-slate-500" aria-label={showPassword?"Hide password":"Show password"}>{showPassword?<EyeOff size={18}/>:<Eye size={18}/>}</button></div>
        </div>
        <button disabled={busy} type="submit" className="st-auth-submit w-full rounded-xl py-3 text-sm font-bold">{busy?"Signing in…":"Sign in to Teacher Workspace"}</button>
        <p className="pt-3 text-center text-sm text-slate-600">Need a teacher account? <Link href="/teacher/register" className="font-bold text-blue-700 hover:underline">Register here</Link></p>
      </form>
      <div className="st-auth-security-note"><ShieldCheck size={16}/> Secure access for approved teachers</div>
    </section>
    <aside className="st-auth-story">
  <header className="st-auth-story-heading"><span>STUDY ENGINE · TEACHER WORKSPACE</span><h1>Teach with clarity<br/><em>support every learner.</em></h1><p>Access your assigned teaching workspace to prepare learning activities, manage assessments and guide student progress.</p></header>
  <div className="st-auth-info-panel">
    <span className="st-auth-info-kicker">STUDY ENGINE · TEACHER WORKSPACE</span>
    <h2>Inspire learning.<br/><strong>Shape futures.</strong></h2>
    <p>Your teaching workspace brings classroom planning, assessment and learner support together. Sign in with your approved teacher account to continue.</p>
    <div className="st-auth-info-points">
      <div><p><b>Prepare learning activities</b><small>Create questions, assignments and practical assessments for your classes.</small></p></div>
      <div><p><b>Review and give feedback</b><small>Check learner work and explain strengths and areas to improve.</small></p></div>
      <div><p><b>Support student progress</b><small>Use assessment insights to guide every learner towards better outcomes.</small></p></div>
    </div>
    <div className="st-auth-info-footer">TEACH · GUIDE · EMPOWER</div>
  </div>
</aside>
  </main>;
}
