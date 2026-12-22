"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import AuthLoadingOverlay from "@/components/common/AuthLoadingOverlay";
import { saveAdminSession } from "@/lib/auth";

export default function TeacherLoginPage() {
  const router = useRouter();
  const [email,setEmail] = useState("");
  const [password,setPassword] = useState("");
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
      navigating = true; router.replace("/teacher/questions");
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to sign in."); }
    finally { if (!navigating) setBusy(false); }
  }
  return <main className="flex min-h-screen items-center justify-center bg-[#0c1018] p-5 text-white">{busy && <AuthLoadingOverlay title="Opening teacher workspace" detail="Verifying your account and loading teacher tools…" />}<form onSubmit={submit} className="w-full max-w-md space-y-5 rounded-2xl border border-white/10 bg-white/5 p-7"><Link href="/" className="text-sm text-cyan-300">← Home</Link><header><h1 className="text-2xl font-bold">Teacher Login</h1><p className="mt-2 text-sm text-slate-400">Use your existing SkillTrack email and password.</p></header>{error&&<p className="rounded-lg bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}<label className="block text-sm">Email<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} className="mt-1 w-full rounded-lg bg-slate-900 p-3"/></label><label className="block text-sm">Password<input required type="password" value={password} onChange={e=>setPassword(e.target.value)} className="mt-1 w-full rounded-lg bg-slate-900 p-3"/></label><button disabled={busy} className="w-full rounded-lg bg-cyan-400 p-3 font-bold text-slate-950 disabled:opacity-50">{busy?"Signing in…":"Sign in as teacher"}</button><p className="text-center text-sm text-slate-400">Not a teacher? <Link href="/auth/login" className="font-semibold text-cyan-300">Student login</Link></p><p className="text-center text-sm text-slate-400">New teacher? <Link href="/teacher/register" className="font-semibold text-cyan-300">Register here</Link></p></form></main>;
}
