"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { signInWithEmailAndPassword, signOut } from "firebase/auth";
import { auth } from "@/lib/firebase";

export default function TeacherLoginPage() {
  const router = useRouter();
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function submit(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();setBusy(true);setError("");
    if(!auth){setError("Teacher sign-in is unavailable. Check Firebase Authentication configuration.");setBusy(false);return;}
    try{
      const credential=await signInWithEmailAndPassword(auth,email.trim().toLowerCase(),password);
      const token=await credential.user.getIdToken();
      const response=await fetch("/api/staff",{headers:{Authorization:"Bearer "+token},cache:"no-store"});
      const data=await response.json();
      if(!response.ok||!data.teacher){
        await signOut(auth);
        throw new Error(data.error||"This account has not been assigned as an active teacher. Contact the administrator.");
      }
      router.replace("/teacher/questions");
    }catch(e){setError(e instanceof Error?e.message:"Unable to sign in.");}
    finally{setBusy(false);}
  }
  return <main className="flex min-h-screen items-center justify-center bg-[#0c1018] p-5 text-white"><section className="w-full max-w-md rounded-2xl border border-white/10 bg-white/5 p-7"><Link href="/" className="text-sm text-cyan-300">← Home</Link><h1 className="mt-5 text-2xl font-bold">Teacher portal</h1><p className="mt-2 text-sm text-slate-400">Sign in using the teacher account created by your administrator.</p><form onSubmit={submit} className="mt-6 space-y-4"><label className="block text-sm">Email<input required type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} className="mt-1 w-full rounded-lg bg-slate-900 p-3"/></label><label className="block text-sm">Password<input required type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} className="mt-1 w-full rounded-lg bg-slate-900 p-3"/></label>{error&&<p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}<button disabled={busy} className="w-full rounded-xl bg-cyan-400 p-3 font-bold text-slate-950 disabled:opacity-50">{busy?"Signing in…":"Sign in to teacher portal"}</button></form><p className="mt-4 text-xs text-slate-400">Teachers can only access classes and levels assigned by the administrator.</p></section></main>;
}
