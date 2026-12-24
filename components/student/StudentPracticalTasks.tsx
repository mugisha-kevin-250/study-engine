"use client";

import { useCallback, useEffect, useState } from "react";
import { getStoredSession } from "@/lib/auth";
import { ArrowRight, CheckCircle2, Clock3, Monitor, RefreshCw } from "lucide-react";

type PracticalTask = {
  _id: string;
  title: string;
  trade: string;
  level: string;
  software?: string;
  instructions: string;
  durationMinutes?: number;
  destination?: "examquiz" | "assessment";
  status?: string;
};
type PracticalResult = {
  _id: string;
  taskId?: string;
  taskTitle: string;
  trade?: string;
  destination?: "examquiz" | "assessment";
  status: string;
  startedAt: string;
  aiAssessment?: {
    totalScore?: number;
    confidence?: string;
    strengths?: string[];
    improvements?: string[];
  } | null;
  finalScore?: number;
  teacherFeedback?: string;
  gradingError?: string | null;
};

function resultStatus(status: string) {
  if (status === "marked") return "Final mark approved by teacher";
  if (status === "awaiting-teacher-review") return "Provisional AI mark · awaiting teacher approval";
  if (status === "grading") return "Submitted · Gemini is marking";
  if (status === "grading-failed") return "Submitted · marking needs teacher retry";
  if (status === "recording") return "In progress";
  return "Submitted · awaiting assessment";
}

export default function StudentPracticalTasks({ destination }: { destination: "examquiz" | "assessment" }) {
  const [tasks, setTasks] = useState<PracticalTask[]>([]);
  const [results, setResults] = useState<PracticalResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError("");
    try {
      const stored = getStoredSession();
      if (!stored?.uid || stored.role !== "student") {
        throw new Error("Sign in with your approved student account to view practical assessments and marks.");
      }
      // Student login already creates the secure HttpOnly practical session cookie.
      // The public dashboard profile intentionally omits passwordHash, so do not
      // attempt a second unlock using localStorage credentials.
      const [taskResponse, resultResponse] = await Promise.all([
        fetch("/api/practical", { cache: "no-store" }),
        fetch("/api/practical?view=student-results", { cache: "no-store" }),
      ]);
      const taskData = await taskResponse.json();
      const resultData = await resultResponse.json();
      if (!taskResponse.ok) throw new Error(taskData.error || "Unable to load practical tasks.");
      if (!resultResponse.ok) throw new Error(resultData.error || "Unable to load your practical marks.");
      setTasks((Array.isArray(taskData.tasks) ? taskData.tasks : []).filter((task: PracticalTask) =>
        (task.destination || "examquiz") === destination && (!task.status || task.status.toLowerCase() === "published")
      ));
      // Keep every verified attempt for one-attempt enforcement, even when
      // an older task's destination metadata cannot be resolved. Only marks
      // displayed below are filtered to this section.
      setResults(Array.isArray(resultData.sessions) ? resultData.sessions : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load practical assessments.");
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [destination]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(true); }, 15000);
    return () => window.clearInterval(timer);
  }, [load]);

  const visibleResults = results.filter(result => (result.destination || "examquiz") === destination);
  const hasAttempt = (task: PracticalTask) => results.some(result => String(result.taskId || "") === String(task._id));

  if (loading) return <section className="mt-6 rounded-2xl border border-white/10 bg-white/[.035] p-5 text-sm text-[#A5A5A0]">Loading practical assessments and your marks…</section>;
  return (
    <section className="mt-6 space-y-4 rounded-2xl border border-cyan-300/20 bg-cyan-300/[.04] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-[#EAEAE6]"><Monitor size={18}/> Practical assessments</h2>
          <p className="mt-1 text-xs text-[#A5A5A0]">Practical assessments are included in this assessment section. Open them to complete the monitored practical task; your marks will appear here.</p>
        </div>
        <button type="button" onClick={() => void load()} className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-xs"><RefreshCw size={14}/> Refresh</button>
      </div>
      {error && <p className="rounded-xl border border-amber-300/20 bg-amber-300/5 p-3 text-sm text-amber-100">{error}</p>}

      {visibleResults.length > 0 && (
        <div className="space-y-3">
          <h3 className="flex items-center gap-2 font-semibold text-[#EAEAE6]"><CheckCircle2 size={16}/> My practical assessment marks</h3>
          {visibleResults.map(result => (
            <article key={result._id} className="space-y-2 rounded-xl border border-emerald-300/20 bg-black/20 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-semibold text-[#EAEAE6]">{result.taskTitle}</h4>
                  <p className="mt-1 text-[11px] text-[#A5A5A0]">{result.trade || "Practical assessment"} · {new Date(result.startedAt).toLocaleDateString()}</p>
                </div>
                <span className="rounded-full border border-cyan-300/30 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-cyan-100">Practical assessment</span>
              </div>
              <p className="flex items-center gap-2 text-xs text-[#C8C8C2]"><Clock3 size={14}/>{resultStatus(result.status)}</p>
              {result.finalScore !== undefined && result.finalScore !== null ? (
                <p className="text-2xl font-extrabold text-emerald-200">Final mark: {result.finalScore}/100</p>
              ) : result.aiAssessment?.totalScore !== undefined ? (
                <p className="text-xl font-bold text-amber-100">Provisional AI mark: {result.aiAssessment.totalScore}/100</p>
              ) : result.status === "grading" ? (
                <p className="text-sm text-[#C8C8C2]">Your submission is saved. Your mark will appear here when marking is complete.</p>
              ) : null}
              {result.aiAssessment?.confidence && <p className="text-xs text-[#A5A5A0]">AI confidence: {result.aiAssessment.confidence}</p>}
              {result.teacherFeedback && <p className="text-sm text-[#D8D8D2]"><b>Teacher feedback:</b> {result.teacherFeedback}</p>}
              {result.gradingError && <p className="text-xs text-amber-200">{result.gradingError}</p>}
              {result.status !== "marked" && <p className="text-[11px] text-[#A5A5A0]">This is a practical assessment, not a written quiz. Check this section again for your approved mark.</p>}
            </article>
          ))}
        </div>
      )}

      <div className="space-y-3">
        <h3 className="font-semibold text-[#EAEAE6]">Available practical tasks</h3>
        {tasks.filter(task => !hasAttempt(task)).length ? tasks.filter(task => !hasAttempt(task)).map(task => (
          <article key={task._id} className="rounded-xl border border-white/10 bg-black/20 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-semibold text-[#EAEAE6]">{task.title}</h4>
              <span className="text-xs text-[#A5A5A0]">{task.trade} · {task.level}</span>
            </div>
            <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-sm text-[#C8C8C2]">{task.instructions}</p>
            <p className="mt-2 text-xs text-[#A5A5A0]">{task.software || "Trade equipment"} · {task.durationMinutes || 60} minutes</p>
            <a href={`/practical?taskId=${encodeURIComponent(task._id)}`} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-cyan-300 px-4 py-2.5 text-sm font-bold text-slate-950">
              Read instructions &amp; start <ArrowRight size={16}/>
            </a>
          </article>
        )) : <p className="rounded-xl border border-dashed border-white/15 p-5 text-center text-sm text-[#A5A5A0]">{tasks.length ? "You have already attempted all available practical tasks. Check your results above for submission and approval updates." : "No practical tasks have been published in this section yet."}</p>}
      </div>
    </section>
  );
}
