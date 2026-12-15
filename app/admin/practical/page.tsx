"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { getAuth } from "firebase/auth";
import { ArrowLeft, BookOpen, CheckCircle2, CircleAlert, FileVideo, Loader2, Plus, ShieldCheck, Sparkles, UploadCloud, Video } from "lucide-react";

type RubricRow = { criterion: string; points: number };
type Exam = { _id: string; title: string; trade: string; level: string; software: string; status: string; rules?: string[]; rubric?: RubricRow[]; teacherDemo?: { filename: string }; aiMarkingGuide?: any; aiMarkingGuideStatus?: string };
type Session = { _id: string; taskTitle: string; studentEmail?: string; status: string; startedAt: string; finalScore?: number; aiAssessment?: any };

async function authHeaders(json = true) {
  const headers: Record<string, string> = {};
  if (json) headers["Content-Type"] = "application/json";
  const auth = getAuth();
  await auth.authStateReady();
  const user = auth.currentUser;
  if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
  return headers;
}
async function send(body: unknown) {
  const response = await fetch("/api/practical", { method: "POST", headers: await authHeaders(), body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

export default function PracticalWorkspacePage() {
  const [title, setTitle] = useState("");
  const [trade, setTrade] = useState("Accounting");
  const [level, setLevel] = useState("Level 4");
  const [software, setSoftware] = useState("Sage 50");
  const [instructions, setInstructions] = useState("");
  const [rulesText, setRulesText] = useState("Do not use unauthorized help or communication.\nKeep the examination screen visible and screen sharing active.\nSave your work and submit all required files before the deadline.");
  const [deliverables, setDeliverables] = useState("Final Sage company file\nTrial balance export\nProfit and loss report");
  const [rubricText, setRubricText] = useState("Create company and configure settings|15\nEnter transactions accurately|35\nProduce required financial reports|30\nSave and submit complete evidence|20");
  const [video, setVideo] = useState<File | null>(null);
  const [exams, setExams] = useState<Exam[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [gemini, setGemini] = useState<{configured:boolean;model:string;provider:string}|null>(null);
  const [storage, setStorage] = useState<{configured:boolean;provider:string}|null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [guide, setGuide] = useState<any>(null);

  const refresh = useCallback(async () => {
    await send({ action: "teacher-unlock" });
    const headers = await authHeaders(false);
    const statusRes = await fetch("/api/practical/teacher-workspace", { headers });
    const status = await statusRes.json();
    if (!statusRes.ok) throw new Error(status.error || "Teacher access is required.");
    setGemini(status.gemini); setStorage(status.storage);
    const [tasksRes, sessionsRes] = await Promise.all([
      fetch("/api/practical?view=teacher-tasks", { headers }),
      fetch("/api/practical?view=sessions", { headers }),
    ]);
    if (tasksRes.ok) setExams((await tasksRes.json()).tasks || []);
    if (sessionsRes.ok) setSessions((await sessionsRes.json()).sessions || []);
  }, []);

  useEffect(() => { refresh().catch(e => setMessage(e.message)); }, [refresh]);

  const create = async () => {
    setBusy(true); setMessage(""); setGuide(null);
    try {
      const rubric = rubricText.split("\n").map(line => {
        const [criterion, points] = line.split("|");
        return { criterion: criterion?.trim(), points: Number(points) };
      }).filter(row => row.criterion && Number.isFinite(row.points) && row.points > 0);
      const result = await send({
        action: "create-task", title, trade, level, software, instructions,
        rules: rulesText.split("\n").map(x => x.trim()).filter(Boolean),
        requiredDeliverables: deliverables.split("\n").map(x => x.trim()).filter(Boolean),
        rubric, publish: false,
      });
      if (video) {
        const form = new FormData(); form.append("taskId", result.task._id); form.append("file", video);
        const response = await fetch("/api/practical/teacher-workspace", { method: "POST", headers: await authHeaders(false), body: form });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Demonstration upload failed");
        setGuide(data.guide);
        setMessage(data.guideStatus === "awaiting-teacher-approval" ? "Examination saved. Gemini analysed the teacher demonstration; review and approve the guide before publishing." : "Examination saved and video stored. Check Gemini configuration or retry the analysis.");
      } else setMessage("Draft saved. Upload a teacher demonstration before publishing the marking guide.");
      setTitle(""); setInstructions(""); setVideo(null);
      await refresh();
    } catch (e) { setMessage(e instanceof Error ? e.message : "Unable to save examination"); }
    finally { setBusy(false); }
  };

  const publish = async (exam: Exam) => {
    setBusy(true);
    try { await send({ action: "publish-task", taskId: exam._id }); await refresh(); setMessage("Examination published for students."); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Unable to publish"); }
    finally { setBusy(false); }
  };

  const grade = async (session: Session) => {
    setBusy(true);
    try { const result = await send({ action: "grade", sessionId: session._id }); setGuide(result.assessment); setMessage("Gemini produced a provisional assessment. A teacher must review and approve the final mark."); await refresh(); }
    catch (e) { setMessage(e instanceof Error ? e.message : "AI marking failed"); }
    finally { setBusy(false); }
  };

  const approve = async (session: Session) => {
    const proposed = Number(session.aiAssessment?.totalScore);
    if (!Number.isFinite(proposed)) { setMessage("This submission has no valid AI score. Inspect it manually."); return; }
    setBusy(true);
    try { await send({ action: "approve-mark", sessionId: session._id, score: Math.max(0, Math.min(100, proposed)), feedback: "Reviewed and approved by teacher." }); await refresh(); setMessage("Final mark approved and saved."); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Unable to approve mark"); }
    finally { setBusy(false); }
  };

  return <main className="min-h-screen bg-[#111318] text-slate-100">
    <header className="sticky top-0 z-20 border-b border-white/10 bg-[#171a21]/95 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4">
        <div className="flex items-center gap-3"><Link href="/admin" className="rounded-xl border border-white/10 p-2 hover:bg-white/5"><ArrowLeft size={18}/></Link><div><p className="text-xs uppercase tracking-[.2em] text-cyan-300">Study Engine</p><h1 className="text-lg font-bold">Practical Examination Workspace</h1></div></div>
        <span className="hidden sm:flex items-center gap-2 rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-2 text-xs text-cyan-200"><ShieldCheck size={14}/> Teacher workspace</span>
      </div>
    </header>
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-7">
      <section className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-violet-400/25 bg-violet-400/10 p-4"><div className="flex items-center gap-2 text-violet-200"><Sparkles size={18}/><b>Gemini AI service</b></div><p className="mt-2 text-sm">{gemini?.configured ? "API key detected — AI demonstration analysis and provisional marking are enabled." : "Not configured — add GEMINI_API_KEY in Render environment variables."}</p><p className="mt-1 text-xs text-slate-400">{gemini?.provider || "Google Gemini"} · {gemini?.model || "Checking model…"}</p></div>
        <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/10 p-4"><div className="flex items-center gap-2 text-emerald-200"><CheckCircle2 size={18}/><b>Evidence storage</b></div><p className="mt-2 text-sm">{storage?.configured ? "MongoDB Atlas and GridFS are configured for examination data and recordings." : "MongoDB connection is not configured."}</p><p className="mt-1 text-xs text-slate-400">Videos, snapshots and student evidence remain in private storage.</p></div>
      </section>
      {message && <div className="rounded-xl border border-amber-300/20 bg-amber-300/10 p-3 text-sm text-amber-100">{message}</div>}
      <section className="rounded-3xl border border-white/10 bg-[#1a1e27] p-5 sm:p-7">
        <div className="mb-5 flex items-center gap-3"><div className="rounded-xl bg-cyan-400/10 p-3 text-cyan-200"><Plus/></div><div><h2 className="text-xl font-bold">Create practical examination</h2><p className="text-sm text-slate-400">Record your own demonstration, then let Gemini draft a criterion-by-criterion marking guide.</p></div></div>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="text-sm">Examination title<input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Prepare monthly accounts in Sage" className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 p-3"/></label>
          <label className="text-sm">Trade<input value={trade} onChange={e=>setTrade(e.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 p-3"/></label>
          <label className="text-sm">TVET level<select value={level} onChange={e=>setLevel(e.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 p-3">{["Level 1","Level 2","Level 3","Level 4","Level 5"].map(x=><option key={x}>{x}</option>)}</select></label>
          <label className="text-sm">Software / equipment<input value={software} onChange={e=>setSoftware(e.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 p-3"/></label>
          <label className="text-sm md:col-span-2">Student task instructions<textarea value={instructions} onChange={e=>setInstructions(e.target.value)} rows={4} placeholder="Describe the practical task and expected workflow…" className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 p-3"/></label>
          <label className="text-sm md:col-span-2">Examination rules (one per line)<textarea value={rulesText} onChange={e=>setRulesText(e.target.value)} rows={4} className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 p-3"/></label>
          <label className="text-sm md:col-span-2">Required deliverables (one per line)<textarea value={deliverables} onChange={e=>setDeliverables(e.target.value)} rows={3} className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 p-3"/></label>
          <label className="text-sm md:col-span-2">Marking rubric — one criterion|points per line<textarea value={rubricText} onChange={e=>setRubricText(e.target.value)} rows={4} className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 p-3 font-mono text-xs"/><span className="mt-1 block text-xs text-slate-400">Example: Produce trial balance|20. Total points should equal 100.</span></label>
          <label className="md:col-span-2 flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-violet-300/40 bg-violet-300/5 p-6 text-center"><FileVideo className="mb-2 text-violet-200" size={28}/><b className="text-sm">Teacher demonstration screen recording</b><span className="mt-1 text-xs text-slate-400">Upload a video showing the correct workflow in Sage or another application (maximum 20 MB for inline Gemini analysis).</span><input type="file" accept="video/*" className="mt-3 block max-w-full text-xs" onChange={e=>setVideo(e.target.files?.[0]||null)}/>{video && <span className="mt-2 text-xs text-emerald-300">{video.name}</span>}</label>
        </div>
        <button disabled={busy || !title.trim() || !instructions.trim() || !video} onClick={create} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-5 py-3 text-sm font-bold text-slate-950 disabled:opacity-40"><UploadCloud size={17}/>{busy ? "Saving and analysing…" : "Save draft + analyse demonstration"}</button>
      </section>
      {guide && <section className="rounded-3xl border border-violet-300/20 bg-violet-300/5 p-5"><h2 className="flex items-center gap-2 font-bold text-violet-100"><Sparkles/> Gemini draft marking guide</h2><p className="mt-2 text-xs text-amber-200">Teacher approval required. AI marks are recommendations, not final grades.</p><pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap rounded-xl bg-black/30 p-4 text-xs text-slate-200">{JSON.stringify(guide,null,2)}</pre></section>}
      <section className="rounded-3xl border border-white/10 bg-[#1a1e27] p-5 sm:p-7">
        <h2 className="mb-4 flex items-center gap-2 text-xl font-bold"><BookOpen/> Examinations and marking guides</h2>
        <div className="grid gap-3 md:grid-cols-2">{exams.map(exam=><article key={exam._id} className="rounded-2xl border border-white/10 bg-black/15 p-4"><div className="flex items-start justify-between gap-2"><div><h3 className="font-semibold">{exam.title}</h3><p className="mt-1 text-xs text-slate-400">{exam.trade} · {exam.level} · {exam.software}</p></div><span className="rounded-full bg-white/10 px-2 py-1 text-[10px] uppercase">{exam.status}</span></div><p className="mt-3 text-xs text-slate-300">Teacher demo: {exam.teacherDemo?.filename || "Not uploaded"} · AI guide: {exam.aiMarkingGuideStatus || "Not generated"}</p>{exam.teacherDemo && <video controls preload="metadata" className="mt-3 max-h-64 w-full rounded-xl bg-black" src={`/api/practical/teacher-demo?taskId=${exam._id}`} />}{exam.aiMarkingGuide && <details className="mt-3 text-xs"><summary className="cursor-pointer text-violet-200">View AI marking guide</summary><pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap">{JSON.stringify(exam.aiMarkingGuide,null,2)}</pre></details>}<button disabled={busy || !exam.teacherDemo || !exam.aiMarkingGuide || exam.aiMarkingGuideStatus !== "awaiting-teacher-approval"} onClick={()=>publish(exam)} className="mt-3 rounded-lg bg-emerald-300 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-40">Approve guide & publish</button></article>)}</div>
        {!exams.length && <p className="text-sm text-slate-400">No practical examinations yet.</p>}
      </section>
      <section className="rounded-3xl border border-white/10 bg-[#1a1e27] p-5 sm:p-7"><h2 className="mb-4 flex items-center gap-2 text-xl font-bold"><Video/> Student submissions</h2><div className="space-y-3">{sessions.map(session=><article key={session._id} className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-black/15 p-4 sm:flex-row sm:items-center sm:justify-between"><div><b className="text-sm">{session.taskTitle}</b><p className="text-xs text-slate-400">{session.studentEmail || "Student"} · {session.status} · {new Date(session.startedAt).toLocaleString()}</p>{session.aiAssessment && <p className="mt-1 text-xs text-violet-200">Gemini provisional score: {session.aiAssessment.totalScore ?? "Review required"} / {session.aiAssessment.maxScore ?? 100}</p>}</div><div className="flex flex-wrap gap-2"><button disabled={busy || session.status==="recording"} onClick={()=>grade(session)} className="rounded-lg border border-violet-300/30 px-3 py-2 text-xs text-violet-100 disabled:opacity-40">Run Gemini marking</button>{session.aiAssessment && <button disabled={busy} onClick={()=>approve(session)} className="rounded-lg bg-emerald-300 px-3 py-2 text-xs font-bold text-slate-950">Approve mark</button>}</div></article>)}</div>{!sessions.length && <p className="text-sm text-slate-400">No submissions have arrived.</p>}</section>
      <p className="flex items-start gap-2 text-xs text-slate-500"><CircleAlert size={15} className="shrink-0"/> Browser-based monitoring records only the screen the student explicitly shares. It cannot lock or monitor every application on the entire device; use supervised lab/kiosk mode for stronger controls. AI grades remain provisional until teacher approval.</p>
    </div>
  </main>;
}
