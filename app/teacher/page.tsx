"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type Teacher = { fullName?: string; email?: string; classes?: string[]; tradeIds?: string[]; levels?: string[]; classOptions?: { id: string; name: string }[] };

export default function TeacherPortalPage() {
  const router = useRouter();
  const [teacher, setTeacher] = useState<Teacher | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await fetch("/api/staff", { credentials: "include", cache: "no-store" });
        const data = await response.json();
        if (!response.ok || !data.teacher) {
          if (response.status === 401) { router.replace("/teacher/login"); return; }
          throw new Error(data.error || "Your active teacher assignment could not be loaded. Contact the administrator.");
        }
        if (active) setTeacher(data.teacher);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Unable to load your teacher dashboard.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [router]);

  if (loading) return <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900"><div className="text-center"><div className="mx-auto mb-3 h-9 w-9 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" /><p className="font-semibold">Loading teacher dashboard…</p><p className="mt-1 text-sm text-slate-500">Verifying your assigned classes and tools.</p></div></main>;

  if (error || !teacher) return <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900"><section className="w-full max-w-lg rounded-2xl border border-red-200 bg-white p-7 shadow-sm"><h1 className="text-2xl font-bold">Teacher dashboard unavailable</h1><p className="mt-3 text-sm text-red-700">{error || "Teacher account details were not returned."}</p><p className="mt-3 text-sm text-slate-600">Please sign in again. If your account was approved but this continues, ask the administrator to check your teacher assignment.</p><Link className="mt-5 inline-block rounded-lg bg-blue-700 px-5 py-3 font-semibold text-white" href="/teacher/login">Return to teacher login</Link></section></main>;

  const classNames = (teacher.classes || teacher.tradeIds || []).map(id => teacher.classOptions?.find(item => item.id === id)?.name || id);
  return <main className="min-h-screen bg-slate-50 p-5 text-slate-900 md:p-10"><div className="mx-auto max-w-5xl space-y-7">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><Link href="/" className="text-sm font-medium text-blue-700">← Home</Link><p className="mt-5 text-sm font-semibold uppercase tracking-wider text-blue-700">Study Engine · Teacher workspace</p><h1 className="mt-2 text-3xl font-bold md:text-4xl">Welcome{teacher.fullName ? ", " + teacher.fullName : ""}</h1><p className="mt-2 text-slate-600">Manage your assigned classes, prepare assessments and support your students.</p></div><Link href="/teacher/login" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold">Sign in again</Link></header>
    <section className="grid gap-4 md:grid-cols-2"><article className="rounded-2xl border border-slate-200 bg-white p-5"><p className="text-sm text-slate-500">Teacher account</p><h2 className="mt-1 text-lg font-bold">{teacher.email || "Signed in"}</h2><p className="mt-2 text-sm text-emerald-700">Active teacher access</p></article><article className="rounded-2xl border border-slate-200 bg-white p-5"><p className="text-sm text-slate-500">Assigned levels</p><h2 className="mt-1 text-lg font-bold">{(teacher.levels || []).join(", ") || "No levels assigned"}</h2><p className="mt-2 text-sm text-slate-600">Contact the administrator to change assignments.</p></article></section>
    <section className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="text-xl font-bold">Your assigned classes / trades</h2>{classNames.length ? <div className="mt-3 flex flex-wrap gap-2">{classNames.map(name=><span key={name} className="rounded-full bg-blue-50 px-3 py-2 text-sm font-medium text-blue-800">{name}</span>)}</div> : <p className="mt-2 text-sm text-amber-700">No classes are assigned yet. Contact the administrator.</p>}</section>
    <section><h2 className="mb-3 text-xl font-bold">Teacher tools</h2><div className="grid gap-4 md:grid-cols-2"><Link href="/teacher/questions" className="rounded-2xl border border-slate-200 bg-white p-6 transition hover:border-blue-400 hover:shadow-sm"><span className="text-2xl">✦</span><h3 className="mt-3 text-lg font-bold">Teacher AI assistant</h3><p className="mt-1 text-sm text-slate-600">Chat with SkillTrack AI, generate questions, review drafts and publish assessments.</p><span className="mt-4 inline-block text-sm font-semibold text-blue-700">Open AI assistant →</span></Link><Link href="/practical" className="rounded-2xl border border-slate-200 bg-white p-6 transition hover:border-blue-400 hover:shadow-sm"><span className="text-2xl">▣</span><h3 className="mt-3 text-lg font-bold">Practical assessment workspace</h3><p className="mt-1 text-sm text-slate-600">Open the practical assessment area to review practical assessment activity.</p><span className="mt-4 inline-block text-sm font-semibold text-blue-700">Open practical workspace →</span></Link></div></section>
  </div></main>;
}
