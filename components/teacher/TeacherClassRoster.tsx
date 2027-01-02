"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUpDown, Download, GraduationCap, Search, Users } from "lucide-react";
import AppLoader from "@/components/common/AppLoader";
import { getAllUserProfiles, getAllExamAttempts } from "@/lib/db";
import type { UserProfile } from "@/types/auth";

type TeacherScope = { classes?: string[]; tradeIds?: string[]; levels?: string[]; courseOptions?: { tradeId?: string; level?: string }[] };
type Attempt = { studentUid?: string; percentage?: number; score?: number; maxScore?: number; submittedAt?: string; status?: string };

const norm = (v: unknown) => String(v || "").trim().toLowerCase();
function inScope(student: UserProfile, teacher: TeacherScope) {
  const trades = [...(teacher.classes || []), ...(teacher.tradeIds || [])].map(norm).filter(Boolean);
  const course = (teacher.courseOptions || []).some(c => norm(c.tradeId) === norm(student.tradeId) && norm(c.level) === norm(student.level));
  const tradeMatch = trades.includes("all") || trades.includes(norm(student.tradeId));
  const levels = (teacher.levels || []).map(norm);
  const levelMatch = !levels.length || levels.includes("all") || levels.includes(norm(student.level));
  return (tradeMatch || course) && levelMatch;
}

export default function TeacherClassRoster({ teacher }: { teacher: TeacherScope }) {
  const [students, setStudents] = useState<UserProfile[]>([]);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("name-asc");
  useEffect(() => {
    let active = true;
    Promise.all([getAllUserProfiles(), getAllExamAttempts()])
      .then(([users, marks]) => {
        if (!active) return;
        setStudents(users.filter(u => u.role === "student" && inScope(u, teacher)));
        setAttempts(marks as Attempt[]);
      })
      .catch(err => console.error("Could not load class roster:", err))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [teacher]);

  const rows = useMemo(() => {
    const query = norm(search);
    const mapped = students.filter(s => !query || norm(s.fullName).includes(query) || norm(s.username).includes(query))
      .map(student => {
        const mine = attempts.filter(a => a.studentUid === student.uid && (a.status === "submitted" || !a.status));
        const average = mine.length ? mine.reduce((sum, a) => sum + (Number(a.percentage) || (Number(a.maxScore) ? (Number(a.score) || 0) / Number(a.maxScore) * 100 : 0)), 0) / mine.length : null;
        return { student, average, count: mine.length };
      });
    mapped.sort((a, b) => {
      if (sort.startsWith("mark")) {
        const av = a.average ?? -1, bv = b.average ?? -1;
        return sort === "mark-desc" ? bv - av : av - bv;
      }
      const cmp = a.student.fullName.localeCompare(b.student.fullName);
      return sort === "name-desc" ? -cmp : cmp;
    });
    return mapped;
  }, [students, attempts, search, sort]);

  const downloadClassResults = () => {
    const headers = ["Student Name", "Username", "Email", "Trade / Class", "Level", "Average Mark (%)", "Submitted Assessments"];
    const escape = (value: unknown) => '"' + String(value ?? "").replace(/"/g, '""') + '"';
    const csv = "\uFEFF" + [headers, ...rows.map(({ student, average, count }) => [
      student.fullName || "", student.username || "", student.email || "", student.tradeId || "",
      student.level || "", average === null ? "" : average.toFixed(1), count
    ])].map(row => row.map(escape).join(",")).join("\\r\\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `study-engine-class-results-${new Date().toISOString().slice(0,10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return <main className="min-h-screen bg-[#f5f8ff] px-4 py-6 text-slate-900 sm:px-6">
    <div className="mx-auto max-w-6xl space-y-6">
      <Link href="/teacher/" className="inline-flex items-center gap-2 rounded-xl border border-blue-700 bg-blue-700 px-4 py-2.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200"><ArrowLeft size={17}/>Back to dashboard</Link>
      <section className="rounded-3xl border border-blue-100 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-blue-100 text-blue-800"><GraduationCap size={24}/></span><div><p className="text-xs font-black uppercase tracking-widest text-blue-700">Teacher workspace</p><h1 className="text-2xl font-black">Class Performance</h1><p className="mt-1 text-sm text-slate-500">Explore your classes: view students, assessment marks and academic progress. This page is read-only for results.</p></div></div>
        <div className="mt-6 grid gap-3 sm:grid-cols-[1fr_auto]">
          <label className="relative block"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search student name or username" className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-10 pr-3 text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"/></label>
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700"><ArrowUpDown size={16}/><select value={sort} onChange={e=>setSort(e.target.value)} className="min-w-0 bg-transparent py-3 outline-none"><option value="name-asc">Name: A to Z</option><option value="name-desc">Name: Z to A</option><option value="mark-desc">Marks: highest first</option><option value="mark-asc">Marks: lowest first</option></select></label>
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2 text-sm font-semibold text-slate-600"><Users size={17}/>{rows.length} students</div><button type="button" onClick={downloadClassResults} disabled={loading || rows.length===0} className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"><Download size={16}/>Download class Excel (CSV)</button></div>
        {loading ? <AppLoader label="Loading students and marks..." className="py-14"/> : rows.length === 0 ? <p className="mt-5 rounded-2xl bg-slate-50 p-8 text-center text-sm text-slate-500">No students found in your assigned classes.</p> :
          <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200"><table className="w-full min-w-[620px] text-left text-sm"><thead className="bg-blue-50 text-xs uppercase tracking-wide text-slate-600"><tr><th className="px-4 py-3">Student</th><th className="px-4 py-3">Trade / class</th><th className="px-4 py-3">Level</th><th className="px-4 py-3">Average mark</th><th className="px-4 py-3">Assessments</th></tr></thead><tbody className="divide-y divide-slate-100">{rows.map(({student,average,count})=><tr key={student.uid} className="hover:bg-slate-50"><td className="px-4 py-3"><p className="font-bold text-slate-900">{student.fullName}</p><p className="text-xs text-slate-500">{student.email}</p></td><td className="px-4 py-3 text-slate-700">{student.tradeId}</td><td className="px-4 py-3 text-slate-700">{student.level}</td><td className="px-4 py-3 font-extrabold text-blue-800">{average === null ? "No marks yet" : average.toFixed(1)+"%"}</td><td className="px-4 py-3 text-slate-600">{count}</td></tr>)}</tbody></table></div>}
        <p className="mt-4 text-xs leading-5 text-slate-500">Marks are calculated from submitted exam attempts currently recorded in Study Engine. Students without submitted attempts are shown as “No marks yet”.</p>
      </section>
    </div>
  </main>;
}
