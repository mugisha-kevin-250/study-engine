"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import SiteFooter from "@/components/common/SiteFooter";
import { getAllTrades, saveTrade } from "@/lib/db";
import { Edit3, Trash2, X, Briefcase } from "lucide-react";
import { ArrowLeft, BookOpen, CheckCircle2, CircleAlert, Plus, ShieldCheck, Sparkles, UploadCloud, Video } from "lucide-react";

type RubricRow = { criterion: string; points: number };
type Exam = { _id: string; title: string; trade: string; level: string; software: string; status: string; rules?: string[]; rubric?: RubricRow[]; teacherDemo?: { filename: string }; aiMarkingGuide?: any; aiMarkingGuideStatus?: string; generatedByAI?: boolean; generatedFromTopic?: string; creationSource?: string };
type Session = { _id: string; taskId?: string; taskTitle: string; studentEmail?: string; status: string; startedAt: string; submittedAt?: string | null; markedAt?: string | null; teacherFeedback?: string; monitorSource?: "desktop" | "browser"; monitorPlatform?: "win32" | "darwin" | "linux" | null; events?: { type: string; at: string; detail?: string }[]; finalScore?: number; aiAssessment?: any; gradingError?: string | null };
type TradeOption = { id: string; name: string; description?: string };
type CourseOption = { id:string; courseCode:string; title:string; tradeId:string; level:string };

function formatPracticalDate(value: string | Date | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kigali" }).format(date);
}

function AiMarkingFeedback({ assessment, sessionId }: { assessment: any; sessionId: string }) {
  if (!assessment) return null;
  const hasFeedback = Boolean(Array.isArray(assessment.criterionScores) && assessment.criterionScores.length || Array.isArray(assessment.strengths) && assessment.strengths.length || Array.isArray(assessment.improvements) && assessment.improvements.length || Array.isArray(assessment.mistakes) && assessment.mistakes.length || Array.isArray(assessment.nextSteps) && assessment.nextSteps.length || Array.isArray(assessment.markingConsiderations) && assessment.markingConsiderations.length || Array.isArray(assessment.evidenceLimitations) && assessment.evidenceLimitations.length || Boolean(assessment.collaborativeReview));
  if (!hasFeedback) return <p className="mt-2 text-xs text-slate-500">No detailed AI feedback is stored for this older assessment. New AI markings include student learning guidance.</p>;
  return <details className="mt-3 rounded-xl border border-violet-100 bg-violet-50 p-3">
    <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-bold text-violet-800">View marking feedback</summary>
    <div className="mt-3 space-y-3 text-sm text-slate-700">
      {assessment.collaborativeReview ? <section className="rounded-xl border border-cyan-200 bg-cyan-50 p-3"><b className="text-cyan-900">Collaborative AI review</b><p className="mt-1 text-xs text-cyan-900">{(assessment.collaborativeReview.providers||[]).join(" · ")||"No provider completed a secondary review"} · {assessment.collaborativeReview.consensus?"Consensus review completed":"No multi-provider consensus"}</p><p className="mt-1 text-xs text-cyan-900">{assessment.collaborativeReview.disputed?"Reviewers disagreed. The primary score remains provisional; teacher review is required.":"The collaborative review checked the primary assessment against the rubric and extracted work evidence."}</p>{Array.isArray(assessment.collaborativeReview.reviews)&&assessment.collaborativeReview.reviews.length?<ul className="mt-2 space-y-2">{assessment.collaborativeReview.reviews.map((review:any,index:number)=><li key={index} className="rounded-lg border border-cyan-100 bg-white p-2"><b>{review.provider}: {review.score}/100</b><p className="text-xs">{review.reasoning}</p>{review.evidenceConcerns?.length?<p className="mt-1 text-xs text-amber-800">Evidence concerns: {review.evidenceConcerns.join(" · ")}</p>:null}</li>)}</ul>:null}<p className="mt-2 text-[11px] text-cyan-900">Important: Gemini is the multimodal reviewer of the recording. Other providers review its written assessment and extracted files; they do not independently watch the video.</p></section> : null}
      {Array.isArray(assessment.markingConsiderations) && assessment.markingConsiderations.length ? <div><b className="text-violet-800">What AI considered</b><ul className="mt-1 list-disc space-y-1 pl-5">{(Array.isArray(assessment.markingConsiderations) ? assessment.markingConsiderations : []).map((item:string,i:number)=><li key={i}>{item}</li>)}</ul></div> : null}
      {Array.isArray(assessment.criterionScores) && assessment.criterionScores.length ? <div><b className="text-violet-800">Criterion-by-criterion marking</b><div className="mt-2 space-y-2">{(Array.isArray(assessment.criterionScores) ? assessment.criterionScores : []).map((item:any,i:number)=><div key={i} className="rounded-lg border border-slate-200 bg-slate-50 p-3"><div className="flex flex-wrap justify-between gap-2"><b>{item.criterion || `Criterion ${i+1}`}</b><span className="font-bold text-blue-800">{item.score ?? "—"} / {item.maxScore ?? "—"}</span></div>{item.reasoning && <p className="mt-1">{item.reasoning}</p>}{item.feedback && <p className="mt-1">{item.feedback}</p>}{item.evidence && <p className="mt-1 text-xs text-slate-500">Evidence: {item.evidence}</p>}</div>)}</div></div> : null}
      {Array.isArray(assessment.mistakes) && assessment.mistakes.length ? <div><b className="text-rose-700">Mistakes to correct</b><div className="mt-2 space-y-2">{(Array.isArray(assessment.mistakes) ? assessment.mistakes : []).map((item:any,i:number)=><div key={i} className="rounded-lg border border-rose-300/15 bg-rose-300/[.04] p-3"><b>{item.mistake || `Improvement ${i+1}`}</b>{item.whyItMatters && <p className="mt-1">{item.whyItMatters}</p>}{item.evidence && <p className="mt-1 text-xs text-slate-500">Evidence: {item.evidence}</p>}{item.howToCorrect && <p className="mt-2 text-emerald-800"><b>How to correct it:</b> {item.howToCorrect}</p>}</div>)}</div></div> : null}
      {Array.isArray(assessment.strengths) && assessment.strengths.length ? <div><b className="text-emerald-700">What the student did well</b><ul className="mt-1 list-disc space-y-1 pl-5">{(Array.isArray(assessment.strengths) ? assessment.strengths : []).map((item:string,i:number)=><li key={i}>{item}</li>)}</ul></div> : null}
      {Array.isArray(assessment.improvements) && assessment.improvements.length ? <div><b className="text-amber-800">Areas to improve</b><ul className="mt-1 list-disc space-y-1 pl-5">{(Array.isArray(assessment.improvements) ? assessment.improvements : []).map((item:string,i:number)=><li key={i}>{item}</li>)}</ul></div> : null}
      {Array.isArray(assessment.nextSteps) && assessment.nextSteps.length ? <div><b className="text-blue-800">Practice next</b><ol className="mt-1 list-decimal space-y-1 pl-5">{(Array.isArray(assessment.nextSteps) ? assessment.nextSteps : []).map((item:string,i:number)=><li key={i}>{item}</li>)}</ol></div> : null}
      {Array.isArray(assessment.evidenceLimitations) && assessment.evidenceLimitations.length ? <div><b className="text-amber-800">Evidence limitations</b><ul className="mt-1 list-disc space-y-1 pl-5">{(Array.isArray(assessment.evidenceLimitations) ? assessment.evidenceLimitations : []).map((item:string,i:number)=><li key={i}>{item}</li>)}</ul></div> : null}
    </div>
  </details>;
}

async function authHeaders(json = true) {
  const headers: Record<string, string> = {};
  if (json) headers["Content-Type"] = "application/json";
  // Teacher authentication is issued and verified by MongoDB Atlas. The
  // HttpOnly teacher cookie is sent by fetch(credentials: include); do not
  // depend on Firebase state when switching between teacher accounts.
  return headers;
}
async function send(body: unknown) {
  const controller = new AbortController();
  let timeoutId: number | undefined;
  // Keep the AI draft request alive long enough for Study Engine AI's occasional slow responses.
  // The server route allows up to 300 seconds; leave a small margin below that limit.
  const isAiDraft = Boolean(body && typeof body === "object" && (body as any).action === "generate-task-draft");
  const timeoutMs = isAiDraft ? 240000 : 30000;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = window.setTimeout(() => {
      controller.abort();
      reject(new Error(isAiDraft
        ? "AI is taking longer than 4 minutes. Your topic and form data are safe. Study Engine AI may be temporarily slow; please try again shortly."
        : "The request timed out after 30 seconds. Check the MongoDB Atlas connection and sign-in status; your form data has been kept."));
    }, timeoutMs);
  });
  const request = (async () => {
    const headers = await authHeaders();
    const response = await fetch("/api/practical", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
      cache: "no-store",
      credentials: "include",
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
  const [aiTopic, setAiTopic] = useState("");
  const [aiGenerating, setAiGenerating] = useState(false);
  const [generatedTopic, setGeneratedTopic] = useState("");
  const [title, setTitle] = useState("");
  const [trade, setTrade] = useState("Accounting");
  const [trades, setTrades] = useState<TradeOption[]>([]);
  const [newTradeName, setNewTradeName] = useState("");
  const [addingTrade, setAddingTrade] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [level, setLevel] = useState("Level 4");
  const [courseId, setCourseId] = useState("");
  const [courseOptions, setCourseOptions] = useState<CourseOption[]>([]);
  const [software, setSoftware] = useState("Sage 50");
  const [destination, setDestination] = useState<"examquiz" | "assessment">("examquiz");
  const [instructions, setInstructions] = useState("");
  const [markingInstructions, setMarkingInstructions] = useState("");
  const [rulesText, setRulesText] = useState("Do not use unauthorized help or communication.\nKeep the examination screen visible and screen sharing active.\nSave your work and submit all required files before the deadline.");
  const [deliverables, setDeliverables] = useState("Final Sage company file\nTrial balance export\nProfit and loss report");
  const [rubricText, setRubricText] = useState("Create company and configure settings|15\nEnter transactions accurately|35\nProduce required financial reports|30\nSave and submit complete evidence|20");

  const [exams, setExams] = useState<Exam[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [expandedResultsTaskId, setExpandedResultsTaskId] = useState<string | null>(null);
  const [adminDiagnostics, setAdminDiagnostics] = useState(false);
  const [studyEngineAI, setStudyEngineAI] = useState<{configured:boolean;model:string;provider:string}|null>(null);
  const [storage, setStorage] = useState<{configured:boolean;connected?:boolean;databaseName?:string;error?:string;provider:string}|null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [guide, setGuide] = useState<any>(null);

  const refresh = useCallback(async () => {
    await send({ action: "teacher-unlock" });
    const headers = await authHeaders(false);
    const statusRes = await fetch("/api/practical/teacher-workspace", { headers, credentials: "include", cache: "no-store" });
    const status = await statusRes.json();
    if (!statusRes.ok) throw new Error(status.error || "Teacher access is required.");
    setAdminDiagnostics(status.adminDiagnostics === true);
    if (status.adminDiagnostics === true) { setStudyEngineAI(status.studyEngineAI); setStorage(status.storage); }
    else { setStudyEngineAI(null); setStorage(null); }
    const staffRes = await fetch("/api/staff", { headers, credentials: "include", cache: "no-store" });
    if (staffRes.ok) {
      const staffData = await staffRes.json();
      const assignedTrades: TradeOption[] = (Array.isArray(staffData.teacher?.classOptions) ? staffData.teacher.classOptions : []).map((item: any) => ({ id: String(item.id), name: String(item.name || item.id), description: item.description || "" }));
      const assignedCourses: CourseOption[] = Array.isArray(staffData.teacher?.courseOptions) ? staffData.teacher.courseOptions : [];
      setTrades(assignedTrades);
      setCourseOptions(assignedCourses);
      setTrade(current => assignedTrades.some(item => item.id === current || item.name === current) ? current : (assignedTrades[0]?.id || ""));
      setLevel(current => { const assignedLevels: string[] = (Array.isArray(staffData.teacher?.assignments) ? staffData.teacher.assignments : []).map((item: any) => String(item.level || "")); return assignedLevels.includes(current) ? current : (assignedLevels[0] || current); });
      setCourseId(current => assignedCourses.some(course => course.id === current) ? current : (assignedCourses[0]?.id || ""));
    }
    const [tasksRes, sessionsRes] = await Promise.all([
      fetch("/api/practical?view=teacher-tasks", { headers }),
      fetch("/api/practical?view=sessions", { headers }),
    ]);
    if (tasksRes.ok) {
      const tasksData = await tasksRes.json();
      setExams(Array.isArray(tasksData.tasks) ? tasksData.tasks : []);
    }
    if (sessionsRes.ok) {
      const sessionsData = await sessionsRes.json();
      setSessions(Array.isArray(sessionsData.sessions) ? sessionsData.sessions : []);
    }
  }, []);

  useEffect(() => {
    refresh().catch(e => setMessage(e.message));
    const timer = window.setInterval(() => { refresh().catch(() => {}); }, 12000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const resetForm = () => {
    setTitle(""); setTrade("Accounting"); setLevel("Level 4"); setCourseId(courseOptions[0]?.id || ""); setSoftware("Sage 50"); setDestination("examquiz");
    setInstructions(""); setMarkingInstructions(""); setEditingId(null); setGuide(null); setAiTopic(""); setGeneratedTopic("");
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
    setEditingId(exam._id); setTitle(exam.title); setTrade(trades.find(item => item.name === exam.trade || item.id === exam.trade)?.id || exam.trade || "");
    setLevel(exam.level || "Level 4"); setCourseId((exam as any).syllabusId || ""); setSoftware(exam.software || "Any"); setDestination((exam as any).destination === "assessment" ? "assessment" : "examquiz");
    setInstructions((exam as any).instructions || "");
    setMarkingInstructions((exam as any).markingInstructions || (exam as any).instructions || "");
    setRulesText((exam.rules || []).join("\n"));
    setDeliverables(((exam as any).requiredDeliverables || []).join("\n"));
    setRubricText((exam.rubric || []).map(row => `${row.criterion}|${row.points}`).join("\n"));
    setGuide(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const generateDraftWithAI = async () => {
    if (!aiTopic.trim() || !trade || !courseId) { setMessage("Enter a topic and select your assigned trade, level and course first."); return; }
    setAiGenerating(true); setMessage("");
    try {
      const result = await send({ action: "generate-task-draft", topic: aiTopic.trim(), trade: trades.find(item => item.id === trade || item.name === trade)?.name || trade, level, courseId });
      const draft = result.draft;
      setTitle(draft.title || "");
      setSoftware(draft.software || "Any");
      setInstructions(draft.instructions || "");
      setMarkingInstructions(draft.markingInstructions || "");
      setRulesText((draft.rules || []).join("\n"));
      setDeliverables((draft.requiredDeliverables || []).join("\n"));
      setRubricText((draft.rubric || []).map((item: RubricRow) => `${item.criterion}|${item.points}`).join("\n"));
      setGeneratedTopic(aiTopic.trim());
      setMessage("AI draft created. Review and edit every field before saving or publishing.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "AI could not generate this assessment."); }
    finally { setAiGenerating(false); }
  };

  const saveExam = async () => {
    setBusy(true); setMessage(""); setGuide(null);
    try {
      const rubric = rubricText.split("\n").map(line => {
        const [criterion, points] = line.split("|");
        return { criterion: criterion?.trim(), points: Number(points) };
      }).filter(row => row.criterion && Number.isFinite(row.points) && row.points > 0);
      if (!rubric.length) throw new Error("Add at least one valid marking criterion.");
      const selectedTrade = trades.find(item => item.id === trade || item.name === trade);
      if (!selectedTrade) throw new Error("Select one of your assigned trades.");
      if (!courseOptions.some(course => course.id === courseId && course.tradeId === selectedTrade.id && course.level === level)) throw new Error("Select a course assigned to you for this trade and level.");
      const payload = {
        title, trade: selectedTrade.name, level, courseId, software, destination, instructions, markingInstructions: markingInstructions.trim() || instructions,
        rules: rulesText.split("\n").map(x => x.trim()).filter(Boolean),
        requiredDeliverables: deliverables.split("\n").map(x => x.trim()).filter(Boolean),
        rubric, generatedByAI: Boolean(generatedTopic), generatedFromTopic: generatedTopic, publish: false,
      };
      const result = editingId
        ? await send({ action: "update-task", taskId: editingId, ...payload })
        : await send({ action: "create-task", ...payload });
      const taskId = editingId || result.task?._id;
      const successMessage = (editingId ? "Examination updated." : "Examination draft saved.") + " Study Engine AI will assess the student's screen recording against the written instructions and rubric, then delete the video after marking.";
      setMessage(successMessage);
      resetForm();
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
    try { const result = await send({ action: "grade", sessionId: session._id }); setGuide(result.assessment || null); setMessage(result.gradingStatus === "in-progress" ? "Study Engine AI marking has started in the background. This submission will update automatically when the assessment is ready." : "Study Engine AI marking request completed. Review the provisional result before approving."); await refresh(); }
    catch (e) { setMessage(e instanceof Error ? e.message : "AI marking failed"); }
    finally { setBusy(false); }
  };

  const bulkApprove = async () => {
    const count = sessions.filter(session => session.status !== "marked" && typeof session.aiAssessment?.totalScore === "number").length;
    if (!count) return;
    if (!window.confirm(`Approve and save the ${count} available provisional marks? Approved marks will be locked and cannot be approved again.`)) return;
    setBusy(true); setMessage("");
    try {
      const result = await send({ action: "bulk-approve-marks" });
      setMessage(`${result.approved || 0} marks saved and approved. ${result.skipped || 0} were already approved or changed. Approved marks are now locked.`);
      await refresh();
    } catch (e) { setMessage(e instanceof Error ? e.message : "Bulk approval could not be completed."); }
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

  return <main className="min-h-screen bg-[#f7faff] text-slate-900">
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between px-4 py-4">
        <div className="flex items-center gap-3"><Link href="/teacher" className="rounded-full border border-slate-200 bg-white p-2 text-blue-700 shadow-sm hover:bg-blue-50" title="Back to teacher welcome page"><ArrowLeft size={18}/></Link><div><p className="text-xs uppercase tracking-[.2em] text-blue-700">Study Engine</p><h1 className="text-lg font-bold">Practical Examination Workspace</h1></div></div>
        <div className="flex items-center gap-2"><a href="https://github.com/mugisha-kevin-250/study-engine/releases/latest/download/SkillTrack-Rwanda-Desktop-Setup.exe" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-full bg-emerald-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 shadow-sm hover:bg-emerald-400"><UploadCloud size={14}/> Download Installer</a><span className="hidden sm:flex items-center gap-2 rounded-full border border-blue-100 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800"><ShieldCheck size={14}/> Teacher workspace</span></div>
      </div>
    </header>
    <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-7">
      {adminDiagnostics && (
      <section className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-[26px] border border-blue-100 bg-white p-5 shadow-sm"><div className="flex items-center gap-2 text-blue-700"><Sparkles size={18}/><b>Study Engine AI service</b></div><p className="mt-2 text-sm font-semibold text-slate-800">{studyEngineAI?.configured ? "API key detected — AI-assisted assessment and provisional marking are enabled." : "No AI provider is configured. Add at least one provider key in Render environment variables."}</p><p className="mt-1 text-xs text-slate-500">{studyEngineAI?.provider || "Study Engine AI"} · {studyEngineAI?.model || "Checking model…"}</p></div>
        <div className="rounded-[26px] border border-emerald-100 bg-white p-5 shadow-sm"><div className="flex items-center gap-2 text-emerald-800"><CheckCircle2 size={18}/><b>Evidence storage</b></div><p className="mt-2 text-sm">{storage?.connected ? "MongoDB Atlas connection verified successfully. Practical examinations can be saved." : storage?.configured ? "MongoDB URI exists, but Atlas connection failed. Saving practical examinations will not work until this is corrected." : "MongoDB connection is not configured."}</p>{storage?.error && <p className="mt-2 break-words text-xs text-rose-700">{storage.error}</p>}<p className="mt-1 text-xs text-slate-500">{storage?.databaseName || "study_engine"} · Student screen evidence is processed for assessment; teacher reference videos are not required.</p></div>
      </section>
      )}
      {message && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{message}</div>}
      <section className="rounded-[28px] border border-blue-100 bg-white p-5 shadow-sm sm:p-7">
        <div className="mb-5 flex items-center gap-3"><div className="rounded-xl bg-cyan-400/10 p-3 text-blue-700"><Plus/></div><div><h2 className="text-xl font-bold">{editingId ? "Edit practical examination" : "Create practical examination"}</h2><p className="text-sm text-slate-500">Describe the practical task and how it should be marked. Study Engine AI uses these written instructions and the student's temporary screen recording. The video is deleted after marking finishes.</p></div></div>
        <div className="mb-5 rounded-2xl border border-violet-200 bg-violet-50 p-4">
          <div className="flex items-center gap-2 text-violet-900"><Sparkles size={18}/><b>AI assessment assistant</b></div>
          <p className="mt-1 text-sm text-violet-800">Enter a topic. Study Engine AI will prepare the title, student instructions, marking instructions, rules, deliverables and 100-point rubric using the selected trade, level and course. You remain in control of every field.</p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input value={aiTopic} onChange={e=>setAiTopic(e.target.value)} placeholder="Example: Prepare a monthly payroll using the correct accounting procedures" className="min-w-0 flex-1 rounded-xl border border-violet-200 bg-white p-3 text-sm text-slate-900 placeholder:text-slate-500"/>
            <button type="button" disabled={aiGenerating || busy || !aiTopic.trim() || !trade || !courseId} onClick={generateDraftWithAI} className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-700 px-4 py-3 text-sm font-bold text-white hover:bg-violet-800 disabled:opacity-50"><Sparkles size={16}/>{aiGenerating ? "Generating draft…" : "Generate fields with AI"}</button>
          </div>
          {generatedTopic && <p className="mt-2 text-xs font-semibold text-violet-800">Generated from: {generatedTopic} · Edit the fields below before saving.</p>}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="text-sm">Examination title<input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Prepare monthly accounts in Sage" className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-slate-900 placeholder:text-slate-500 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-100"/></label>
          <div className="space-y-2"><label className="text-sm">Trade<select value={trade} onChange={e=>{setTrade(e.target.value);setCourseId("");}} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3"><option value="">Select an assigned trade</option>{trades.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="text-sm">Assigned course<select value={courseId} onChange={e=>setCourseId(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3"><option value="">Select assigned course</option>{courseOptions.filter(course=>course.tradeId===trade && course.level===level).map(course=><option key={course.id} value={course.id}>{course.title} · {course.courseCode}</option>)}</select>{courseOptions.filter(course=>course.tradeId===trade&&course.level===level).length===0&&<span className="mt-1 block text-xs text-amber-700">No course is assigned to you for this trade and level. Ask the administrator to assign one in Teacher Management.</span>}</label></div>
          <label className="text-sm">TVET level<select value={level} onChange={e=>{setLevel(e.target.value);setCourseId("");}} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-slate-900">{["Level 1","Level 2","Level 3","Level 4","Level 5"].map(x=><option key={x}>{x}</option>)}</select></label>
          <label className="text-sm">Software / equipment<input value={software} onChange={e=>setSoftware(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-100 p-3"/></label>
          <label className="text-sm">Student portal destination<select value={destination} onChange={e=>setDestination(e.target.value as "examquiz" | "assessment")} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3"><option value="examquiz">Exams &amp; Quizzes</option><option value="assessment">Assignments / Assessments</option></select><span className="mt-1 block text-xs text-slate-500">Published practical tasks appear in the selected student portal section.</span></label>
          <label className="text-sm md:col-span-2">Student task instructions<textarea value={instructions} onChange={e=>setInstructions(e.target.value)} rows={4} placeholder="Describe the practical task and expected workflow…" className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3"/></label>
          <label className="text-sm md:col-span-2">AI marking instructions<textarea value={markingInstructions} onChange={e=>setMarkingInstructions(e.target.value)} rows={4} placeholder="Explain exactly what Study Engine AI should look for, the required workflow, quality standards, expected results and how each rubric criterion should be judged…" className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3"/><span className="mt-1 block text-xs text-slate-500">Study Engine AI grades the submitted files against these written instructions and the rubric. Work that cannot be demonstrated in a submitted file is clearly identified as not verifiable.</span></label>
          <label className="text-sm md:col-span-2">Examination rules (one per line)<textarea value={rulesText} onChange={e=>setRulesText(e.target.value)} rows={4} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3"/></label>
          <label className="text-sm md:col-span-2">Required deliverables (one per line)<textarea value={deliverables} onChange={e=>setDeliverables(e.target.value)} rows={3} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3"/></label>
          <label className="text-sm md:col-span-2">Marking rubric — one criterion|points per line<textarea value={rubricText} onChange={e=>setRubricText(e.target.value)} rows={4} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-900"/><span className="mt-1 block text-xs text-slate-500">Example: Produce trial balance|20. Total points should equal 100.</span></label>
        </div>
        <div className="mt-5 flex flex-wrap gap-2"><button disabled={busy || !title.trim() || !trade.trim() || !instructions.trim()} onClick={saveExam} className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"><UploadCloud size={17}/>{busy ? "Saving…" : editingId ? "Save changes" : "Save examination draft"}</button>{editingId && <button type="button" disabled={busy} onClick={resetForm} className="inline-flex items-center gap-2 rounded-full border border-slate-200 px-4 py-3 text-sm text-slate-700 hover:bg-slate-50"><X size={16}/>Cancel edit</button>}</div>
      </section>
      {guide && <section className="rounded-[28px] border border-violet-100 bg-white p-5 shadow-sm"><h2 className="flex items-center gap-2 font-bold text-violet-800"><Sparkles/> Study Engine AI draft marking guide</h2><p className="mt-2 text-xs text-emerald-700">Study Engine AI automatically marks submitted work and publishes the result to both portals when finished.</p><pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-xs text-slate-700">{JSON.stringify(guide,null,2)}</pre></section>}
      <section className="rounded-3xl border border-slate-200 bg-white text-slate-900 p-5 shadow-sm sm:p-7">
        <h2 className="mb-4 flex items-center gap-2 text-xl font-bold"><BookOpen/> Examinations and marking guides</h2>
        <div className="grid gap-3 md:grid-cols-2">{exams.map(exam=><article key={exam._id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4"><div className="flex items-start justify-between gap-2"><div><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{exam.title}</h3>{exam.generatedByAI && <span className="inline-flex items-center gap-1 rounded-full border border-violet-300/30 bg-violet-300/10 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-violet-800"><Sparkles size={11}/> AI created</span>}</div><p className="mt-1 text-xs text-slate-500">{exam.trade} · {exam.level} · {exam.software}</p>{exam.generatedFromTopic && <p className="mt-1 text-[11px] text-violet-700">Generated from: {exam.generatedFromTopic}</p>}</div><span className="rounded-full bg-white/10 px-2 py-1 text-[10px] uppercase">{exam.status}</span></div><p className="mt-3 text-xs text-slate-600">AI marking: {exam.aiMarkingGuideStatus || "Uses teacher instructions and rubric"} · Reference video: not required</p>{exam.aiMarkingGuide && <details className="mt-3 text-xs"><summary className="cursor-pointer text-violet-700">View AI marking guide</summary><pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap">{JSON.stringify(exam.aiMarkingGuide,null,2)}</pre></details>}<div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={()=>setExpandedResultsTaskId(current=>current===exam._id?null:exam._id)} className="rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-bold text-violet-800">{expandedResultsTaskId===exam._id?"Hide student results":"Explore student results"} ({sessions.filter(session=>String(session.taskId||"")===exam._id).length})</button><button disabled={busy} onClick={()=>editExam(exam)} className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 disabled:opacity-40"><Edit3 size={13}/>Edit</button><button disabled={busy} onClick={()=>deleteExam(exam)} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 disabled:opacity-40"><Trash2 size={13}/>Delete</button><button disabled={busy || !exam.rubric?.length} onClick={()=>publish(exam)} className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40">{exam.aiMarkingGuide && exam.aiMarkingGuideStatus === "awaiting-teacher-approval" ? "Publish assessment" : "Publish assessment"}</button></div>{expandedResultsTaskId===exam._id && <div className="mt-4 space-y-3 rounded-xl border border-violet-200 bg-white p-3"><h4 className="font-bold text-sm text-violet-900">Student results for this assessment</h4>{sessions.filter(session=>String(session.taskId||"")===exam._id).length ? sessions.filter(session=>String(session.taskId||"")===exam._id).map(session=><div key={session._id} className="rounded-lg border border-slate-200 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><b className="text-sm text-slate-900">{session.studentEmail||"Student"}</b><p className="text-xs text-slate-500">{session.status} · Submitted {formatPracticalDate(session.startedAt)}</p></div><b className="text-xl text-emerald-800">{typeof session.finalScore==="number"?session.finalScore:session.aiAssessment?.totalScore??"Marking…"}/100</b></div>{session.aiAssessment && <AiMarkingFeedback assessment={session.aiAssessment} sessionId={session._id}/>} {session.gradingError && <p className="mt-2 text-xs text-rose-700">Automatic marking issue: {session.gradingError}</p>}</div>) : <p className="text-xs text-slate-500">No students have submitted this assessment yet.</p>}</div>}</article>)}</div>
        {!exams.length && <p className="text-sm text-slate-500">No practical examinations yet.</p>}
      </section>
      <section className="rounded-3xl border border-slate-200 bg-white text-slate-900 p-5 shadow-sm sm:p-7"><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-xl font-bold"><Video/> Student submissions</h2><span className="rounded-full bg-emerald-300/10 px-3 py-2 text-xs font-bold text-emerald-800">Automatic marking enabled</span></div><p className="mb-4 text-xs text-slate-500">Each submitted work file is automatically assessed by Study Engine AI. Students see a marking-in-progress message, then the score and detailed explanation are published to both portals.</p><div className="space-y-3">{sessions.map(session=><article key={session._id} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between"><div><b className="text-sm">{session.taskTitle}</b><p className="text-xs text-slate-500">{session.studentEmail || "Student"} · {session.status} · {formatPracticalDate(session.startedAt)}</p><span className="mt-1 inline-flex rounded-full border border-emerald-300/20 bg-emerald-300/10 px-2 py-1 text-[10px] text-emerald-800">Screen recording · deleted after Study Engine AI marking</span>{session.aiAssessment && <p className="mt-1 text-xs text-emerald-700">Automatically published AI mark: {session.finalScore ?? session.aiAssessment.totalScore ?? "—"} / 100</p>}{session.aiAssessment && <AiMarkingFeedback assessment={session.aiAssessment} sessionId={session._id}/>}</div><div className="flex flex-wrap gap-2">{session.status === "grading" || session.status === "recording" ? <span className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800">Study Engine AI is marking…</span> : session.status === "marked" ? <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800"><CheckCircle2 size={13}/>Published automatically</span> : session.status === "grading-failed" ? <span className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">Marking needs attention</span> : null}</div></article>)}</div>{!sessions.length && <p className="text-sm text-slate-500">No submissions have arrived.</p>}</section>
      <section className="rounded-[28px] border border-emerald-100 bg-white p-5 shadow-sm sm:p-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 text-xl font-bold text-emerald-800"><CheckCircle2/> Published marks</h2><p className="mt-1 text-xs text-slate-500">These are the permanent AI-published marks visible to students in their practical results.</p></div><span className="rounded-full border border-emerald-200 bg-emerald-300/10 px-3 py-1 text-xs font-bold text-emerald-800">{sessions.filter(session => session.status === "marked").length} published</span></div>
        <div className="space-y-3">{sessions.filter(session => session.status === "marked").map(session=><article key={session._id} className="flex flex-col gap-2 rounded-2xl border border-emerald-100 bg-emerald-50 p-4 sm:flex-row sm:items-center sm:justify-between"><div><b className="text-sm">{session.taskTitle}</b><p className="text-xs text-slate-500">{session.studentEmail || "Student"} · Approved {session.markedAt ? formatPracticalDate(session.markedAt) : "—"}</p>{session.teacherFeedback && <p className="mt-1 text-xs text-slate-700">Feedback: {session.teacherFeedback}</p>}{session.aiAssessment && <AiMarkingFeedback assessment={session.aiAssessment} sessionId={session._id}/>}</div><div className="text-right"><p className="text-2xl font-bold text-emerald-800">{typeof session.finalScore === "number" ? session.finalScore : "—"}<span className="text-sm font-normal text-slate-500"> / 100</span></p><span className="text-[10px] font-bold uppercase tracking-wide text-emerald-800">Published to student</span></div></article>)}</div>
        {!sessions.some(session => session.status === "marked") && <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-500">No AI marks have been published yet. Results will appear automatically when marking finishes.</p>}
      </section>
      <p className="flex items-start gap-2 text-xs text-slate-500"><CircleAlert size={15} className="shrink-0"/> Study Engine AI assesses only the files and written work submitted by the student. No screen recordings or snapshots are stored. If a practical criterion cannot be verified from submitted files, the AI explains that limitation rather than guessing.</p>
    </div>
      <SiteFooter />
  </main>;
}
