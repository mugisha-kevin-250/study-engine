"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { getAuth } from "firebase/auth";
import { getAllTrades, saveTrade } from "@/lib/db";
import { Edit3, Trash2, X, Briefcase } from "lucide-react";
import { ArrowLeft, BookOpen, CheckCircle2, CircleAlert, FileVideo, Loader2, Plus, ShieldCheck, Sparkles, UploadCloud, Video } from "lucide-react";

type RubricRow = { criterion: string; points: number };
type Exam = { _id: string; title: string; trade: string; level: string; software: string; status: string; rules?: string[]; rubric?: RubricRow[]; teacherDemo?: { filename: string }; aiMarkingGuide?: any; aiMarkingGuideStatus?: string };
type Session = { _id: string; taskTitle: string; studentEmail?: string; status: string; startedAt: string; monitorSource?: "desktop" | "browser"; monitorPlatform?: "win32" | "darwin" | "linux" | null; events?: { type: string; at: string; detail?: string }[]; finalScore?: number; aiAssessment?: any };
type TradeOption = { id: string; name: string; description?: string };

async function authHeaders(json = true) {
  const headers: Record<string, string> = {};
  if (json) headers["Content-Type"] = "application/json";
  const auth = getAuth();
  let timer: number | undefined;
  try {
    await Promise.race([
      auth.authStateReady(),
      new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(new Error("Teacher sign-in is taking too long. Refresh the page and sign in again.")), 10000); })
    ]);
  } finally { if (timer !== undefined) window.clearTimeout(timer); }
  const user = auth.currentUser;
  if (!user) throw new Error("Teacher sign-in has expired. Sign in again before saving a practical examination.");
  let tokenTimer: number | undefined;
  try {
    const token = await Promise.race([
      user.getIdToken(),
      new Promise<never>((_, reject) => { tokenTimer = window.setTimeout(() => reject(new Error("Could not refresh your teacher sign-in. Check your connection and sign in again.")), 10000); })
    ]);
    headers.Authorization = `Bearer ${token}`;
  } finally { if (tokenTimer !== undefined) window.clearTimeout(tokenTimer); }
  return headers;
}
async function send(body: unknown) {
  const controller = new AbortController();
  let timeoutId: number | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = window.setTimeout(() => {
      controller.abort();
      reject(new Error("The request timed out after 30 seconds. Check the MongoDB Atlas connection and sign-in status; your form data has been kept."));
    }, 30000);
  });
  const request = (async () => {
    const headers = await authHeaders();
    const response = await fetch("/api/practical", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
      cache: "no-store",
    });
    const responseText = await response.text();
    let data: any = {};
    try { data = responseText ? JSON.parse(responseText) : {}; }
    catch { throw new Error(responseText.slice(0, 240) || `Server returned an invalid response (HTTP ${response.status}).`); }
    if (!response.ok) throw new Error(data.error || `Request failed (HTTP ${response.status}).`);
    return data;
  })();
  try {
    return await Promise.race([request, timeout]);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("The request was interrupted. Check your connection and try again; your form data has been kept.");
    }
    throw error;
  } finally {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  }
}

export default function PracticalWorkspacePage() {
  const [title, setTitle] = useState("");
  const [trade, setTrade] = useState("Accounting");
  const [trades, setTrades] = useState<TradeOption[]>([]);
  const [newTradeName, setNewTradeName] = useState("");
  const [addingTrade, setAddingTrade] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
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
  const [storage, setStorage] = useState<{configured:boolean;connected?:boolean;databaseName?:string;error?:string;provider:string}|null>(null);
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

  useEffect(() => { refresh().catch(e => setMessage(e.message)); getAllTrades().then(list => setTrades(list as TradeOption[])).catch(() => setTrades([])); }, [refresh]);

  const resetForm = () => {
    setTitle(""); setTrade("Accounting"); setLevel("Level 4"); setSoftware("Sage 50");
    setInstructions(""); setVideo(null); setEditingId(null); setGuide(null);
    setRulesText("Do not use unauthorized help or communication.\nKeep the examination screen visible and screen sharing active.\nSave your work and submit all required files before the deadline.");
    setDeliverables("Final Sage company file\nTrial balance export\nProfit and loss report");
    setRubricText("Create company and configure settings|15\nEnter transactions accurately|35\nProduce required financial reports|30\nSave and submit complete evidence|20");
  };

  const addTrade = async () => {
    const name = newTradeName.trim();
    if (!name) return;
    setAddingTrade(true); setMessage("");
    try {
      const created: TradeOption = { id: `trade-${Date.now()}`, name, description: "" };
      await saveTrade({ ...created, createdAt: new Date().toISOString() } as any);
      const list = await getAllTrades();
      setTrades(list as TradeOption[]);
      setTrade(name); setNewTradeName("");
      setMessage(`Trade "${name}" added and selected.`);
    } catch (e) { setMessage(e instanceof Error ? e.message : "Unable to add trade"); }
    finally { setAddingTrade(false); }
  };

  const editExam = (exam: Exam) => {
    setEditingId(exam._id); setTitle(exam.title); setTrade(exam.trade || "Accounting");
    setLevel(exam.level || "Level 4"); setSoftware(exam.software || "Any");
    setInstructions((exam as any).instructions || "");
    setRulesText((exam.rules || []).join("\n"));
    setDeliverables(((exam as any).requiredDeliverables || []).join("\n"));
    setRubricText((exam.rubric || []).map(row => `${row.criterion}|${row.points}`).join("\n"));
    setVideo(null); setGuide(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const saveExam = async () => {
    setBusy(true); setMessage(""); setGuide(null);
    try {
      const rubric = rubricText.split("\n").map(line => {
        const [criterion, points] = line.split("|");
        return { criterion: criterion?.trim(), points: Number(points) };
      }).filter(row => row.criterion && Number.isFinite(row.points) && row.points > 0);
      if (!rubric.length) throw new Error("Add at least one valid marking criterion.");
      const payload = {
        title, trade, level, software, instructions,
        rules: rulesText.split("\n").map(x => x.trim()).filter(Boolean),
        requiredDeliverables: deliverables.split("\n").map(x => x.trim()).filter(Boolean),
        rubric, publish: false,
      };
      const result = editingId
        ? await send({ action: "update-task", taskId: editingId, ...payload })
        : await send({ action: "create-task", ...payload });
      const taskId = editingId || result.task?._id;
      let uploadMessage = "";
      let generatedGuide: any = null;
      if (video && taskId) {
        const form = new FormData(); form.append("taskId", taskId); form.append("file", video);
        const response = await fetch("/api/practical/teacher-workspace", { method: "POST", headers: await authHeaders(false), body: form });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Examination saved, but demonstration upload failed. Edit the draft and retry.");
        generatedGuide = data.guide;
        uploadMessage = data.guideStatus === "awaiting-teacher-approval"
          ? " Gemini analysed the demonstration. Review the marking guide before publishing."
          : " Video saved, but Gemini analysis needs attention; check the guide status.";
      } else if (result.requiresNewGuide) {
        uploadMessage = " The changes were saved as a draft. Upload a new teacher demonstration to regenerate the marking guide.";
      } else if (!editingId) {
        uploadMessage = " Draft saved. You can upload the teacher demonstration later.";
      }
      const successMessage = (editingId ? "Examination updated." : "Examination draft saved.") + uploadMessage;
      setMessage(successMessage);
      resetForm();
      if (generatedGuide) setGuide(generatedGuide);
      // The database write is complete. Do not keep the Save button spinning
      // while the independent dashboard refresh is loading.
      setBusy(false);
      try {
        await refresh();
      } catch (refreshError) {
        const detail = refreshError instanceof Error ? refreshError.message : "Unknown refresh error";
        setMessage(`${successMessage} The record was saved, but the list could not refresh: ${detail}. Reload the page to see it.`);
      }
    } catch (e) { setMessage(e instanceof Error ? e.message : "Unable to save examination"); }
    finally { setBusy(false); }
  };

  const deleteExam = async (exam: Exam) => {
    if (!window.confirm(`Delete "${exam.title}"? Exams with student attempts are protected so their assessment records are not lost.`)) return;
    setBusy(true); setMessage("");
    try {
      await send({ action: "delete-task", taskId: exam._id });
      setExams(current => current.filter(item => item._id !== exam._id));
      setMessage("Examination deleted.");
      if (editingId === exam._id) resetForm();
    } catch (e) { setMessage(e instanceof Error ? e.message : "Unable to delete examination"); }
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
        <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/10 p-4"><div className="flex items-center gap-2 text-emerald-200"><CheckCircle2 size={18}/><b>Evidence storage</b></div><p className="mt-2 text-sm">{storage?.connected ? "MongoDB Atlas connection verified successfully. Practical examinations can be saved." : storage?.configured ? "MongoDB URI exists, but Atlas connection failed. Saving practical examinations will not work until this is corrected." : "MongoDB connection is not configured."}</p>{storage?.error && <p className="mt-2 break-words text-xs text-rose-200">{storage.error}</p>}<p className="mt-1 text-xs text-slate-400">{storage?.databaseName || "study_engine"} · Videos, snapshots and student evidence remain in private storage.</p></div>
      </section>
      {message && <div className="rounded-xl border border-amber-300/20 bg-amber-300/10 p-3 text-sm text-amber-100">{message}</div>}
      <section className="rounded-3xl border border-white/10 bg-[#1a1e27] p-5 sm:p-7">
        <div className="mb-5 flex items-center gap-3"><div className="rounded-xl bg-cyan-400/10 p-3 text-cyan-200"><Plus/></div><div><h2 className="text-xl font-bold">{editingId ? "Edit practical examination" : "Create practical examination"}</h2><p className="text-sm text-slate-400">Save a draft first, then upload a demonstration whenever it is ready. Gemini drafts the marking guide.</p></div></div>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="text-sm">Examination title<input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Prepare monthly accounts in Sage" className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 p-3"/></label>
          <div className="space-y-2"><label className="text-sm">Trade<select value={trade} onChange={e=>setTrade(e.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 p-3"><option value="">Select a trade</option>{Array.from(new Set([...trades.map(t=>t.name),trade].filter(Boolean))).map(name=><option key={name} value={name}>{name}</option>)}</select></label><div className="flex gap-2"><input value={newTradeName} onChange={e=>setNewTradeName(e.target.value)} placeholder="Add a new trade" className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/20 p-2 text-sm"/><button type="button" disabled={addingTrade||!newTradeName.trim()} onClick={addTrade} className="inline-flex items-center gap-1 rounded-lg border border-cyan-300/30 px-3 py-2 text-xs font-semibold text-cyan-100 disabled:opacity-40"><Briefcase size={14}/>{addingTrade?"Adding…":"Add trade"}</button></div></div>
          <label className="text-sm">TVET level<select value={level} onChange={e=>setLevel(e.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 p-3">{["Level 1","Level 2","Level 3","Level 4","Level 5"].map(x=><option key={x}>{x}</option>)}</select></label>
          <label className="text-sm">Software / equipment<input value={software} onChange={e=>setSoftware(e.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 p-3"/></label>
          <label className="text-sm md:col-span-2">Student task instructions<textarea value={instructions} onChange={e=>setInstructions(e.target.value)} rows={4} placeholder="Describe the practical task and expected workflow…" className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 p-3"/></label>
          <label className="text-sm md:col-span-2">Examination rules (one per line)<textarea value={rulesText} onChange={e=>setRulesText(e.target.value)} rows={4} className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 p-3"/></label>
          <label className="text-sm md:col-span-2">Required deliverables (one per line)<textarea value={deliverables} onChange={e=>setDeliverables(e.target.value)} rows={3} className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 p-3"/></label>
          <label className="text-sm md:col-span-2">Marking rubric — one criterion|points per line<textarea value={rubricText} onChange={e=>setRubricText(e.target.value)} rows={4} className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 p-3 font-mono text-xs"/><span className="mt-1 block text-xs text-slate-400">Example: Produce trial balance|20. Total points should equal 100.</span></label>
          <label className="md:col-span-2 flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-violet-300/40 bg-violet-300/5 p-6 text-center"><FileVideo className="mb-2 text-violet-200" size={28}/><b className="text-sm">Teacher demonstration screen recording</b><span className="mt-1 text-xs text-slate-400">Optional when saving a draft. Upload now or edit the examination later (maximum 20 MB for inline Gemini analysis).</span><input type="file" accept="video/*" className="mt-3 block max-w-full text-xs" onChange={e=>setVideo(e.target.files?.[0]||null)}/>{video && <span className="mt-2 text-xs text-emerald-300">{video.name}</span>}</label>
        </div>
        <div className="mt-5 flex flex-wrap gap-2"><button disabled={busy || !title.trim() || !trade.trim() || !instructions.trim()} onClick={saveExam} className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-5 py-3 text-sm font-bold text-slate-950 disabled:opacity-40"><UploadCloud size={17}/>{busy ? "Saving…" : editingId ? "Save changes" : "Save examination draft"}</button>{editingId && <button type="button" disabled={busy} onClick={resetForm} className="inline-flex items-center gap-2 rounded-xl border border-white/15 px-4 py-3 text-sm"><X size={16}/>Cancel edit</button>}</div>
      </section>
      {guide && <section className="rounded-3xl border border-violet-300/20 bg-violet-300/5 p-5"><h2 className="flex items-center gap-2 font-bold text-violet-100"><Sparkles/> Gemini draft marking guide</h2><p className="mt-2 text-xs text-amber-200">Teacher approval required. AI marks are recommendations, not final grades.</p><pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap rounded-xl bg-black/30 p-4 text-xs text-slate-200">{JSON.stringify(guide,null,2)}</pre></section>}
      <section className="rounded-3xl border border-white/10 bg-[#1a1e27] p-5 sm:p-7">
        <h2 className="mb-4 flex items-center gap-2 text-xl font-bold"><BookOpen/> Examinations and marking guides</h2>
        <div className="grid gap-3 md:grid-cols-2">{exams.map(exam=><article key={exam._id} className="rounded-2xl border border-white/10 bg-black/15 p-4"><div className="flex items-start justify-between gap-2"><div><h3 className="font-semibold">{exam.title}</h3><p className="mt-1 text-xs text-slate-400">{exam.trade} · {exam.level} · {exam.software}</p></div><span className="rounded-full bg-white/10 px-2 py-1 text-[10px] uppercase">{exam.status}</span></div><p className="mt-3 text-xs text-slate-300">Teacher demo: {exam.teacherDemo?.filename || "Not uploaded"} · AI guide: {exam.aiMarkingGuideStatus || "Not generated"}</p>{exam.teacherDemo && <video controls preload="metadata" className="mt-3 max-h-64 w-full rounded-xl bg-black" src={`/api/practical/teacher-demo?taskId=${exam._id}`} />}{exam.aiMarkingGuide && <details className="mt-3 text-xs"><summary className="cursor-pointer text-violet-200">View AI marking guide</summary><pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap">{JSON.stringify(exam.aiMarkingGuide,null,2)}</pre></details>}<div className="mt-3 flex flex-wrap gap-2"><button disabled={busy} onClick={()=>editExam(exam)} className="inline-flex items-center gap-1 rounded-lg border border-cyan-300/30 px-3 py-2 text-xs text-cyan-100 disabled:opacity-40"><Edit3 size={13}/>Edit</button><button disabled={busy} onClick={()=>deleteExam(exam)} className="inline-flex items-center gap-1 rounded-lg border border-rose-300/30 px-3 py-2 text-xs text-rose-200 disabled:opacity-40"><Trash2 size={13}/>Delete</button><button disabled={busy || !exam.rubric?.length} onClick={()=>publish(exam)} className="rounded-lg bg-emerald-300 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-40">{exam.aiMarkingGuide && exam.aiMarkingGuideStatus === "awaiting-teacher-approval" ? "Approve guide & publish" : "Teacher approve & publish"}</button></div></article>)}</div>
        {!exams.length && <p className="text-sm text-slate-400">No practical examinations yet.</p>}
      </section>
      <section className="rounded-3xl border border-white/10 bg-[#1a1e27] p-5 sm:p-7"><h2 className="mb-4 flex items-center gap-2 text-xl font-bold"><Video/> Student submissions</h2><div className="space-y-3">{sessions.map(session=><article key={session._id} className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-black/15 p-4 sm:flex-row sm:items-center sm:justify-between"><div><b className="text-sm">{session.taskTitle}</b><p className="text-xs text-slate-400">{session.studentEmail || "Student"} · {session.status} · {new Date(session.startedAt).toLocaleString()}</p><span className="mt-1 inline-flex rounded-full border border-blue-300/20 bg-blue-300/10 px-2 py-1 text-[10px] text-blue-100">{session.monitorSource === "desktop" ? `PC Monitor · ${session.monitorPlatform === "darwin" ? "macOS" : session.monitorPlatform === "linux" ? "Linux" : session.monitorPlatform === "win32" ? "Windows" : "Desktop"}` : "Browser recording"}</span>{session.aiAssessment && <p className="mt-1 text-xs text-violet-200">Gemini provisional score: {session.aiAssessment.totalScore ?? "Review required"} / {session.aiAssessment.maxScore ?? 100}</p>}{session.events?.length ? <details className="mt-2 text-xs text-slate-400"><summary className="cursor-pointer">Activity timeline ({session.events.length} events)</summary><ul className="mt-2 space-y-1">{session.events.slice(-10).reverse().map((event,index)=><li key={index}>{new Date(event.at).toLocaleTimeString()} · {event.detail || event.type}</li>)}</ul></details> : null}</div><div className="flex flex-wrap gap-2"><button disabled={busy || session.status==="recording"} onClick={()=>grade(session)} className="rounded-lg border border-violet-300/30 px-3 py-2 text-xs text-violet-100 disabled:opacity-40">Run Gemini marking</button>{session.aiAssessment && <button disabled={busy} onClick={()=>approve(session)} className="rounded-lg bg-emerald-300 px-3 py-2 text-xs font-bold text-slate-950">Approve mark</button>}</div></article>)}</div>{!sessions.length && <p className="text-sm text-slate-400">No submissions have arrived.</p>}</section>
      <p className="flex items-start gap-2 text-xs text-slate-500"><CircleAlert size={15} className="shrink-0"/> Browser recording remains available as a fallback. Windows PC Monitor records the student-selected entire desktop and foreground application process during consented sessions. Neither method proves AI use or misconduct; alerts are review signals only. Gemini marks remain provisional until teacher approval.</p>
    </div>
  </main>;
}
