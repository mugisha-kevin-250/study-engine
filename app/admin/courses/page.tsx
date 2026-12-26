"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BookOpen, Plus, RefreshCw, ArrowLeft, CheckCircle2 } from "lucide-react";

type Trade = { id: string; name: string; levels: string[] };
type Course = { id: string; title: string; courseCode: string; description?: string; tradeId: string; level: string; status: string; updatedAt?: string };

export default function AdminCoursesPage() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [levels, setLevels] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [courseCode, setCourseCode] = useState("");
  const [tradeId, setTradeId] = useState("");
  const [level, setLevel] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function load() {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/admin/courses", { credentials: "same-origin", cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load courses.");
      setCourses(data.courses || []); setTrades(data.trades || []); setLevels(data.levels || []);
      if (!tradeId && data.trades?.length) setTradeId(data.trades[0].id);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to load courses."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);

  const selectedTrade = trades.find(t => t.id === tradeId);
  const availableLevels = useMemo(() => {
    const values = selectedTrade?.levels?.length ? selectedTrade.levels : levels;
    return [...new Set(values)].sort((a,b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [selectedTrade, levels]);

  useEffect(() => {
    if (availableLevels.length && !availableLevels.includes(level)) setLevel(availableLevels[0]);
  }, [availableLevels, level]);

  async function createCourse(event: React.FormEvent) {
    event.preventDefault(); setSaving(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/admin/courses", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, courseCode, tradeId, level, description })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to create course.");
      setMessage(data.message || "Course created successfully.");
      setTitle(""); setCourseCode(""); setDescription("");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to create course."); }
    finally { setSaving(false); }
  }

  const tradeName = (id: string) => trades.find(t => t.id === id)?.name || id;
  return <main className="min-h-screen bg-[#141416] px-4 py-7 text-[#EAEAE6] sm:px-7">
    <div className="mx-auto max-w-6xl space-y-7">
      <Link href="/admin" className="inline-flex items-center gap-2 text-sm font-semibold text-[#A1A1AA] hover:text-white"><ArrowLeft size={16}/> Admin dashboard</Link>
      <header><span className="text-[10px] font-bold uppercase tracking-[.2em] text-cyan-300">Study Engine · Administration</span><h1 className="mt-2 text-3xl font-extrabold">Course management</h1><p className="mt-2 max-w-2xl text-sm text-[#A1A1AA]">Create courses for the school catalogue. Newly created courses are published to Teacher Management, where you can assign them to individual teachers.</p></header>

      {message && <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200"><CheckCircle2 size={18}/>{message}</div>}
      {error && <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">{error}</div>}

      <section className="rounded-3xl border border-[#303036] bg-[#1C1C1F] p-5 sm:p-7">
        <div className="mb-5 flex items-center gap-3"><span className="rounded-xl bg-cyan-400/10 p-3 text-cyan-300"><Plus size={21}/></span><div><h2 className="text-lg font-bold">Create a course</h2><p className="text-xs text-[#A1A1AA]">Set the course identity and the trade/level it belongs to.</p></div></div>
        <form onSubmit={createCourse} className="grid gap-4 md:grid-cols-2">
          <label className="grid gap-1.5 text-sm font-semibold">Course title<input required maxLength={160} value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Database Management" className="rounded-xl border border-[#3B3B43] bg-[#111113] px-3 py-3 text-white outline-none focus:border-cyan-300"/></label>
          <label className="grid gap-1.5 text-sm font-semibold">Course code<input required maxLength={40} value={courseCode} onChange={e=>setCourseCode(e.target.value.toUpperCase())} placeholder="e.g. DBM-L4-01" className="rounded-xl border border-[#3B3B43] bg-[#111113] px-3 py-3 text-white outline-none focus:border-cyan-300"/></label>
          <label className="grid gap-1.5 text-sm font-semibold">Academic trade<select required value={tradeId} onChange={e=>setTradeId(e.target.value)} className="rounded-xl border border-[#3B3B43] bg-[#111113] px-3 py-3 text-white outline-none focus:border-cyan-300"><option value="">Select a trade</option>{trades.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          <label className="grid gap-1.5 text-sm font-semibold">Level<select required value={level} onChange={e=>setLevel(e.target.value)} disabled={!availableLevels.length} className="rounded-xl border border-[#3B3B43] bg-[#111113] px-3 py-3 text-white outline-none focus:border-cyan-300"><option value="">Select a level</option>{availableLevels.map(v=><option key={v} value={v}>{v}</option>)}</select></label>
          <label className="grid gap-1.5 text-sm font-semibold md:col-span-2">Course description <span className="text-xs font-normal text-[#85858E]">Optional</span><textarea maxLength={1200} rows={3} value={description} onChange={e=>setDescription(e.target.value)} placeholder="Briefly describe what this course covers." className="resize-y rounded-xl border border-[#3B3B43] bg-[#111113] px-3 py-3 text-white outline-none focus:border-cyan-300"/></label>
          <div className="md:col-span-2"><button disabled={saving || !trades.length || !availableLevels.length} className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-5 py-3 text-sm font-extrabold text-[#101014] transition hover:bg-cyan-200 disabled:cursor-not-allowed disabled:opacity-50">{saving ? <RefreshCw size={16} className="animate-spin"/> : <Plus size={16}/>} {saving ? "Creating course…" : "Create and publish course"}</button><p className="mt-2 text-xs text-[#85858E]">The course will appear immediately in Teacher Management under Assigned courses.</p></div>
        </form>
      </section>

      <section className="rounded-3xl border border-[#303036] bg-[#1C1C1F] p-5 sm:p-7">
        <div className="mb-4 flex items-center justify-between"><div><h2 className="text-lg font-bold">School course catalogue</h2><p className="text-xs text-[#A1A1AA]">Courses available for teacher assignment.</p></div><button onClick={()=>void load()} className="inline-flex items-center gap-2 rounded-lg border border-[#3B3B43] px-3 py-2 text-xs font-bold hover:bg-[#29292F]"><RefreshCw size={14}/> Refresh</button></div>
        {loading ? <div className="py-10 text-center text-sm text-[#A1A1AA]">Loading courses…</div> : courses.length ? <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-sm"><thead className="text-xs uppercase tracking-wider text-[#85858E]"><tr><th className="px-3 py-3">Course</th><th className="px-3 py-3">Code</th><th className="px-3 py-3">Trade</th><th className="px-3 py-3">Level</th><th className="px-3 py-3">Status</th></tr></thead><tbody>{courses.map(c=><tr key={c.id} className="border-t border-[#303036]"><td className="px-3 py-3"><div className="font-bold text-white">{c.title}</div><div className="mt-1 max-w-sm text-xs text-[#85858E]">{c.description}</div></td><td className="px-3 py-3 font-mono text-xs">{c.courseCode}</td><td className="px-3 py-3">{tradeName(c.tradeId)}</td><td className="px-3 py-3">{c.level}</td><td className="px-3 py-3"><span className={c.status==="published"?"rounded-full bg-emerald-400/10 px-2 py-1 text-xs text-emerald-300":"rounded-full bg-amber-400/10 px-2 py-1 text-xs text-amber-300"}>{c.status}</span></td></tr>)}</tbody></table></div> : <div className="rounded-xl border border-dashed border-[#3B3B43] py-10 text-center text-sm text-[#85858E]"><BookOpen className="mx-auto mb-2" size={25}/>No courses have been created yet.</div>}
      </section>
    </div>
  </main>;
}
