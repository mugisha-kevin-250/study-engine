"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, ShieldCheck, Users } from "lucide-react";
import { getAllUserProfiles, subscribeToAllUserProfiles, updateStudentStatus, logActivity } from "@/lib/db";
import { getAdminSession } from "@/lib/auth";
import type { UserProfile } from "@/types/auth";

type TeacherScope = { fullName?: string; name?: string; email?: string; classes?: string[]; tradeIds?: string[]; levels?: string[]; courseOptions?: { tradeId?: string; level?: string }[] };

function normalize(value: unknown) {
  return String(value || "").trim().toLowerCase();
}

function isAssigned(student: UserProfile, teacher: TeacherScope) {
  const tradeScopes = [...(teacher.classes || []), ...(teacher.tradeIds || [])].map(normalize).filter(Boolean);
  const courseScopes = teacher.courseOptions || [];
  const hasTradeScope = tradeScopes.includes("all") || tradeScopes.includes(normalize(student.tradeId));
  const hasCourseScope = courseScopes.some(c => normalize(c.tradeId) === normalize(student.tradeId) && normalize(c.level) === normalize(student.level));
  const levels = (teacher.levels || []).map(normalize);
  const hasLevelScope = levels.length === 0 || levels.includes("all") || levels.includes(normalize(student.level));
  return (hasTradeScope || hasCourseScope) && hasLevelScope;
}

export default function TeacherSuspendedStudents({ teacher }: { teacher: TeacherScope }) {
  const [students, setStudents] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeToAllUserProfiles(list => {
      if (active) { setStudents(list.filter(u => u.role === "student")); setLoading(false); }
    });
    getAllUserProfiles().then(list => {
      if (active) { setStudents(list.filter(u => u.role === "student")); setLoading(false); }
    }).catch(() => { if (active) setLoading(false); });
    return () => { active = false; unsubscribe(); };
  }, []);

  const assigned = useMemo(() => students.filter(s => isAssigned(s, teacher)), [students, teacher]);
  const suspended = assigned.filter(s => s.status === "rejected" && (!!s.suspensionReason || (s.unfocusedCount || 0) >= 10));
  const scopeCount = assigned.length;

  async function approve(student: UserProfile) {
    const session = getAdminSession();
    if (!session || session.role !== "teacher") {
      setNotice("Your teacher session could not be verified. Please sign in again.");
      return;
    }
    if (!isAssigned(student, teacher)) {
      setNotice("You can only manage students in your assigned classes.");
      return;
    }
    if (!window.confirm(`Approve ${student.fullName} and restore access to Study Engine?`)) return;
    setBusyUid(student.uid);
    setNotice("");
    try {
      await updateStudentStatus(student.uid, "approved");
      setStudents(prev => prev.map(s => s.uid === student.uid ? { ...s, status: "approved", unfocusedCount: 0, suspensionReason: "" } : s));
      await logActivity({
        userId: session.uid,
        userName: session.fullName,
        userEmail: session.email,
        userLevel: session.level,
        action: "TEACHER_APPROVE_SUSPENDED_STUDENT",
        details: `Teacher ${session.fullName} restored student ${student.fullName} (${student.email}) from an assigned class: ${student.tradeId} / ${student.level}. Focus strikes reset to 0.`
      });
      setNotice(`${student.fullName} has been approved and can sign in again.`);
    } catch (error) {
      console.error("Teacher student approval failed:", error);
      setNotice("Could not update this student's account. Please try again or contact the administrator.");
    } finally {
      setBusyUid(null);
    }
  }

  return <section className="rounded-[26px] border border-amber-200 bg-white p-5 shadow-sm sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 place-items-center rounded-2xl bg-amber-50 text-amber-700"><ShieldCheck size={22}/></span>
        <div><h2 className="text-lg font-black text-slate-900">Suspended students</h2><p className="mt-1 text-xs text-slate-500">Review and restore students only in your assigned classes and levels.</p></div>
      </div>
      <span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800">{suspended.length} suspended</span>
    </div>
    <div className="mt-4 grid grid-cols-2 gap-3">
      <div className="rounded-xl bg-slate-50 p-3"><p className="text-xl font-black text-slate-900">{scopeCount}</p><p className="text-[11px] text-slate-500">Students in your assigned scope</p></div>
      <div className="rounded-xl bg-amber-50 p-3"><p className="text-xl font-black text-amber-800">{suspended.length}</p><p className="text-[11px] text-amber-700">Require review</p></div>
    </div>
    {notice && <p role="status" className="mt-4 rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs font-semibold text-blue-800">{notice}</p>}
    {loading ? <div className="flex items-center gap-2 py-8 text-sm text-slate-500"><RefreshCw size={16} className="animate-spin"/>Loading assigned students...</div>
      : suspended.length === 0 ? <div className="mt-4 rounded-2xl border border-dashed border-slate-200 py-8 text-center"><CheckCircle2 className="mx-auto text-emerald-600" size={26}/><p className="mt-2 text-sm font-bold text-slate-700">No suspended students in your assigned classes</p><p className="mt-1 text-xs text-slate-500">New suspensions will appear here automatically.</p></div>
      : <div className="mt-4 space-y-3">{suspended.map(student => <article key={student.uid} className="rounded-2xl border border-amber-100 bg-amber-50/40 p-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="min-w-0"><p className="font-extrabold text-slate-900">{student.fullName}</p><p className="mt-0.5 text-xs text-slate-500">{student.email || student.username}</p><div className="mt-2 flex flex-wrap gap-2"><span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700">{student.tradeId}</span><span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700">{student.level}</span><span className="rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-bold text-amber-800">{student.unfocusedCount || 0} focus strikes</span></div><p className="mt-2 flex items-start gap-1.5 text-xs text-amber-800"><AlertTriangle size={14} className="mt-0.5 shrink-0"/>{student.suspensionReason || "Account suspended after repeated focus violations."}</p></div>
          <button type="button" disabled={busyUid === student.uid} onClick={() => void approve(student)} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"><CheckCircle2 size={15}/>{busyUid === student.uid ? "Updating..." : "Approve student"}</button>
        </div>
      </article>)}</div>}
    <p className="mt-4 flex items-center gap-2 text-[11px] leading-5 text-slate-500"><Users size={14}/>Approving a student resets their focus strikes and restores their account access. Other classes remain outside your list.</p>
  </section>;
}
