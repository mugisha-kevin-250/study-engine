"use client";

import { useEffect, useState } from "react";
import { getStoredSession } from "@/lib/auth";
import { ArrowRight, Monitor, RefreshCw } from "lucide-react";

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

export default function StudentPracticalTasks({ destination }: { destination: "examquiz" | "assessment" }) {
  const [tasks, setTasks] = useState<PracticalTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const stored = getStoredSession();
      if (stored?.uid && stored.passwordHash) {
        const unlock = await fetch("/api/practical", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "student-unlock", uid: stored.uid, passwordHash: stored.passwordHash }),
          cache: "no-store",
        });
        if (!unlock.ok) throw new Error("Please sign out and sign in again to load practical tasks.");
      }
      const response = await fetch("/api/practical", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load practical tasks.");
      setTasks((Array.isArray(data.tasks) ? data.tasks : []).filter((task: PracticalTask) =>
        (task.destination || "examquiz") === destination && (!task.status || task.status.toLowerCase() === "published")
      ));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load practical tasks.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, [destination]);

  if (loading) return <section className="mt-6 rounded-2xl border border-white/10 bg-white/[.035] p-5 text-sm text-[#A5A5A0]">Loading practical tasks…</section>;
  return (
    <section className="mt-6 space-y-3 rounded-2xl border border-cyan-300/20 bg-cyan-300/[.04] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-[#EAEAE6]"><Monitor size={18}/> Practical tasks</h2>
          <p className="mt-1 text-xs text-[#A5A5A0]">Teacher-published practical work for your trade and level.</p>
        </div>
        <button type="button" onClick={() => void load()} className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-xs"><RefreshCw size={14}/> Refresh</button>
      </div>
      {error ? <p className="rounded-xl border border-amber-300/20 bg-amber-300/5 p-3 text-sm text-amber-100">{error}</p> :
        tasks.length ? tasks.map(task => (
          <article key={task._id} className="rounded-xl border border-white/10 bg-black/20 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-[#EAEAE6]">{task.title}</h3>
              <span className="text-xs text-[#A5A5A0]">{task.trade} · {task.level}</span>
            </div>
            <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-sm text-[#C8C8C2]">{task.instructions}</p>
            <p className="mt-2 text-xs text-[#A5A5A0]">{task.software || "Trade equipment"} · {task.durationMinutes || 60} minutes</p>
            <a href={`/practical?taskId=${encodeURIComponent(task._id)}`} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-cyan-300 px-4 py-2.5 text-sm font-bold text-slate-950">
              Read instructions &amp; start <ArrowRight size={16}/>
            </a>
          </article>
        )) : <p className="rounded-xl border border-dashed border-white/15 p-5 text-center text-sm text-[#A5A5A0]">No practical tasks have been published in this section yet.</p>}
    </section>
  );
}
