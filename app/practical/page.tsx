"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getAuth } from "firebase/auth";
import { getStoredSession } from "@/lib/auth";
import { Activity, AlertTriangle, BookOpen, CheckCircle2, Monitor, Plus, ShieldCheck, Square, Video } from "lucide-react";

type TradeOption = { id: string; name: string };
type Task = { _id: string; destination?: "examquiz" | "assessment"; durationMinutes?: number; title: string; trade: string; level: string; software: string; instructions: string; markingInstructions?: string; status?: string; aiMarkingGuideStatus?: string; aiMarkingGuide?: any; rules?: string[]; rubric: { criterion: string; points: number }[] };
type Session = { _id: string; taskId?: string; studentEmail?: string; taskTitle: string; status: string; startedAt: string; finalScore?: number; aiAssessment?: any; monitorSource?: "desktop" | "browser"; events?: { type: string; at: string; detail?: string }[]; uploads?: { filename: string; kind: string; fileId: string }[]; teacherFeedback?: string; gradingError?: string };

async function requestHeaders(json = true) {
  const headers: Record<string, string> = {};
  if (json) headers["Content-Type"] = "application/json";
  // Prefer the verified Study Engine student cookie for local student
  // sessions. A persisted Firebase administrator login on a shared device
  // must never be attached to a student's practical requests.
  const studentSession = getStoredSession();
  if (!studentSession?.uid) {
    try {
      const user = getAuth().currentUser;
      if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
    } catch {}
  }
  return headers;
}
async function post(body: unknown) {
  const response = await fetch("/api/practical", { method: "POST", credentials: "include", headers: await requestHeaders(), body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}
function isConfiguredTeacherAccount() {
  try { return getAuth().currentUser?.email?.toLowerCase() === "mugishaaimekevin@gmail.com"; } catch { return false; }
}

export default function PracticalAssessmentPage() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [trades, setTrades] = useState<TradeOption[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [myResults, setMyResults] = useState<Session[]>([]);
  const [teacher, setTeacher] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [active, setActive] = useState<{ id: string; task: Task; deadlineAt: string } | null>(null);
  const activeRef = useRef<{ id: string; task: Task; deadlineAt: string } | null>(null);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const requestedTaskHandled = useRef(false);
  const [rulesAccepted, setRulesAccepted] = useState(false);
  const [recording, setRecording] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [assessment, setAssessment] = useState<any>(null);
  const [geminiStatus, setGeminiStatus] = useState("");
  const snapshotTimer = useRef<number | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const screenRef = useRef<MediaStream | null>(null);
  const recordedChunks = useRef<Blob[]>([]);
  const sessionRef = useRef<string | null>(null);
  const deadlineTimer = useRef<number | null>(null);
  const uploadQueue = useRef<Promise<void>>(Promise.resolve());

  const load = useCallback(async () => {
    try {
      const headers = await requestHeaders(false);
      const studentSession = getStoredSession();

      // Student sessions must not probe teacher-only endpoints. This also
      // prevents a stale Firebase admin token from changing the role view.
      if (studentSession?.uid) {
        setTeacher(false);
        setSessions([]);
        const taskResponse = await fetch("/api/practical", { headers, cache: "no-store", credentials: "include" });
        if (taskResponse.ok) {
          const data = await taskResponse.json();
          const loadedTasks = Array.isArray(data.tasks) ? data.tasks : [];
          setTasks(loadedTasks);
          const requestedTaskId = new URLSearchParams(window.location.search).get("taskId");
          if (requestedTaskId && !requestedTaskHandled.current) {
            requestedTaskHandled.current = true;
            const requestedTask = loadedTasks.find((task: Task) => task._id === requestedTaskId);
            if (requestedTask) setSelectedTask(requestedTask);
            else setMessage("That practical task is not published for your account, trade or level.");
          }
          const resultsResponse = await fetch("/api/practical?view=student-results", { headers, cache: "no-store", credentials: "include" });
          if (resultsResponse.ok) setMyResults((await resultsResponse.json()).sessions || []);
          return;
        }
        const data = await taskResponse.json().catch(() => ({}));
        setTasks([]);
        setMessage(data.error || `Unable to load published practical exams (HTTP ${taskResponse.status}). Sign out and sign in again, then refresh.`);
        return;
      }

      const [taskResponse, sessionResponse] = await Promise.all([
        fetch("/api/practical", { headers, cache: "no-store" }),
        fetch("/api/practical?view=sessions", { headers, cache: "no-store" }),
      ]);
      if (sessionResponse.ok) {
        // The student-facing practical page is not a teacher console.
        // Route staff accounts directly to the dedicated management workspace.
        window.location.replace("/admin/practical");
        return;
        /* Teacher task management is handled only at /admin/practical.
        const [sessionData, teacherTaskResponse, staffResponse] = await Promise.all([
          sessionResponse.json(),
          fetch("/api/practical?view=teacher-tasks", { headers, cache: "no-store" }),
          fetch("/api/staff", { headers, cache: "no-store" }),
        ]);
        if (staffResponse.ok) {
          const staffData = await staffResponse.json();
          setTrades(staffData.teacher?.classOptions || staffData.classOptions || []);
        }
        setSessions(sessionData.sessions || []);
        if (teacherTaskResponse.ok) setTasks((await teacherTaskResponse.json()).tasks || []);
        else setMessage("Teacher task list could not be loaded. Refresh and sign in again if the problem continues.");
        */
      } else {
        setTeacher(false);
        if (taskResponse.ok) {
          const data = await taskResponse.json();
          const loadedTasks = Array.isArray(data.tasks) ? data.tasks : [];
          setTasks(loadedTasks);
          const requestedTaskId = new URLSearchParams(window.location.search).get("taskId");
          if (requestedTaskId && !requestedTaskHandled.current) {
            requestedTaskHandled.current = true;
            const requestedTask = loadedTasks.find((task: Task) => task._id === requestedTaskId);
            if (requestedTask) setSelectedTask(requestedTask);
            else setMessage("That practical task is not published for your account, trade or level.");
          }
          const resultsResponse = await fetch("/api/practical?view=student-results", { headers, cache: "no-store" });
          if (resultsResponse.ok) setMyResults((await resultsResponse.json()).sessions || []);
          if (!requestedTaskId || loadedTasks.some((task: Task) => task._id === requestedTaskId)) setMessage("");
        } else {
          const data = await taskResponse.json().catch(() => ({}));
          setTasks([]);
          setMessage(data.error || `Unable to load published practical exams (HTTP ${taskResponse.status}). Sign out and sign in again, then refresh.`);
        }
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to load practical tasks");
    }
  }, []);

  useEffect(() => {
    const refreshTimer = window.setInterval(() => { void load(); }, 15000);
    const stored = getStoredSession();
    if (stored?.uid && stored.passwordHash) {
      fetch("/api/practical", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "student-unlock", uid: stored.uid, passwordHash: stored.passwordHash }),
      }).then(response => {
        if (!response.ok) throw new Error("Student session verification failed");
      }).then(() => load()).catch(() => load());
    } else void load();
    return () => window.clearInterval(refreshTimer);
  }, [load]);

  useEffect(() => {
    if (!active) { setRemainingSeconds(0); return; }
    const update = () => setRemainingSeconds(Math.max(0, Math.ceil((new Date(active.deadlineAt).getTime() - Date.now()) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [active]);

  const sendEvent = useCallback(async (type: string, detail = "") => {
    if (!sessionRef.current) return;
    try { await post({ action: "event", sessionId: sessionRef.current, event: { type, detail } }); } catch {}
  }, []);

  useEffect(() => {
    if (!recording) return;
    document.documentElement.dataset.examFocusMode = "active";
    const watermark = document.createElement("style");
    watermark.dataset.studyExamFocus = "true";
    watermark.textContent = "html[data-exam-focus-mode=active]::after{content:'STUDY ENGINE  •  EXAM IN PROGRESS';position:fixed;inset:48% auto auto 50%;transform:translate(-50%,-50%) rotate(-24deg);z-index:2147483000;pointer-events:none;white-space:nowrap;font:900 clamp(18px,3vw,42px)/1 system-ui,sans-serif;letter-spacing:.16em;color:rgba(120,190,220,.16);text-shadow:0 1px 1px rgba(0,0,0,.08)}@media print{html[data-exam-focus-mode=active] body{display:none!important}}";
    document.head.appendChild(watermark);
    const onVisibility = () => {
      if (document.hidden) {
        void sendEvent("tab-hidden", "Focus Mode warning: assessment tab became hidden.");
        setMessage("Focus Mode warning: your assessment page is in the background. This has been recorded for your teacher.");
      } else {
        setMessage("Assessment page is visible again. Continue your practical work.");
      }
    };
    const onBlur = () => void sendEvent("window-blur", "Focus Mode warning: assessment window lost focus.");
    const onCopy = (event: ClipboardEvent) => {
      event.preventDefault();
      void sendEvent("copy-attempt", "Clipboard copy was blocked inside the assessment interface.");
      setMessage("Copying assessment-page content is disabled during Focus Mode.");
    };
    const onPaste = (event: ClipboardEvent) => {
      event.preventDefault();
      void sendEvent("paste-attempt", "Clipboard paste was blocked inside the assessment interface.");
      setMessage("Pasting into the assessment interface is disabled during Focus Mode. Use your approved practical tools.");
    };
    const onCut = (event: ClipboardEvent) => { event.preventDefault(); void sendEvent("cut-attempt", "Clipboard cut was blocked inside the assessment interface."); };
    const onContext = (event: MouseEvent) => { event.preventDefault(); void sendEvent("context-menu-attempt", "Context menu blocked inside the assessment interface."); };
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && ["c","x","v","p","s","u"].includes(key)) {
        event.preventDefault();
        void sendEvent("shortcut-blocked", "Blocked keyboard shortcut: "+key);
      }
      if (key === "printscreen") void sendEvent("screenshot-key-attempt", "Print Screen key detected; operating-system screenshots cannot be fully blocked by a web page.");
    };
    const onFullscreen = () => {
      if (!document.fullscreenElement) {
        void sendEvent("fullscreen-exit", "Focus Mode warning: fullscreen was exited.");
        setMessage("Focus Mode warning: fullscreen was exited. This has been recorded for your teacher.");
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    document.addEventListener("copy", onCopy, true);
    document.addEventListener("paste", onPaste, true);
    document.addEventListener("cut", onCut, true);
    document.addEventListener("contextmenu", onContext, true);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      delete document.documentElement.dataset.examFocusMode;
      watermark.remove();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("copy", onCopy, true);
      document.removeEventListener("paste", onPaste, true);
      document.removeEventListener("cut", onCut, true);
      document.removeEventListener("contextmenu", onContext, true);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("fullscreenchange", onFullscreen);
    };
  }, [recording, sendEvent]);

  const uploadScreenRecording = async (blob: Blob) => {
    if (!activeRef.current) throw new Error("Practical session is no longer active.");
    if (blob.size > 80 * 1024 * 1024) throw new Error("Screen recording is larger than 80 MB. Stop and submit a shorter recording.");
    const file = new File([blob], "practical-screen-" + Date.now() + ".webm", { type: blob.type || "video/webm" });
    const form = new FormData();
    form.append("action", "recording-chunk");
    form.append("sessionId", activeRef.current.id);
    form.append("file", file);
    const response = await fetch("/api/practical", { method: "POST", credentials: "include", headers: await requestHeaders(false), body: form });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Screen recording upload failed");
  };

  const start = async (task: Task) => {
    setBusy(true); setMessage("Enabling Focus Mode and requesting permission to record your assessment screen...");
    let stream: MediaStream | null = null;
    try {
      if (document.documentElement.requestFullscreen) {
        try { await document.documentElement.requestFullscreen(); } catch { void sendEvent("fullscreen-unavailable", "Browser did not allow fullscreen mode; assessment continues with focus warnings."); }
      }
      if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === "undefined") throw new Error("This browser does not support screen recording. Use the latest Chrome or Edge browser.");
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 8, max: 12 }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      const started = await post({ action: "start-session", taskId: task._id, rulesAcknowledged: true, monitorSource: "browser-screen-recording" });
      sessionRef.current = started.sessionId;
      const deadlineAt = String(started.deadlineAt || new Date(Date.now() + (Number(task.durationMinutes) || 60) * 60000).toISOString());
      const currentActive = { id: started.sessionId, task: started.task || task, deadlineAt };
      activeRef.current = currentActive; setActive(currentActive); setSelectedTask(null); setRulesAccepted(false);
      screenRef.current = stream;
      recordedChunks.current = [];
      const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9") ? "video/webm;codecs=vp9" : "video/webm";
      const mediaRecorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 180000 });
      recorder.current = mediaRecorder;
      mediaRecorder.ondataavailable = event => { if (event.data && event.data.size) recordedChunks.current.push(event.data); };
      mediaRecorder.onstop = () => {
        const recordingBlob = new Blob(recordedChunks.current, { type: mediaRecorder.mimeType || "video/webm" });
        recordedChunks.current = [];
        if (recordingBlob.size) uploadQueue.current = uploadScreenRecording(recordingBlob);
        stream?.getTracks().forEach(track => track.stop());
        screenRef.current = null;
      };
      mediaRecorder.start(1000);
      setRecording(true);
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (mediaRecorder.state !== "inactive") mediaRecorder.stop();
        setRecording(false);
        setMessage("Screen sharing stopped. Press Stop & submit to send your recording for Gemini marking.");
      }, { once: true });
      const remainingMs = Math.max(0, new Date(deadlineAt).getTime() - Date.now());
      if (deadlineTimer.current !== null) window.clearTimeout(deadlineTimer.current);
      deadlineTimer.current = window.setTimeout(() => { setMessage("Time is up. Your screen recording is being submitted for Gemini marking."); void submit(true); }, remainingMs);
      setMessage(started.resumed ? "Your previous practical session has been restored. Screen sharing is active again; continue your work and submit when finished." : "Screen recording is active. Complete the practical task; your recording will be submitted when you press Stop & submit or time expires.");
    } catch(error) {
      stream?.getTracks().forEach(track => track.stop());
      setMessage(error instanceof Error ? error.message : "Unable to start screen recording");
    } finally { setBusy(false); }
  };

  const retryScreenRecording = async (result: Session) => {
    setBusy(true);
    setMessage("Requesting permission to record your practical work again...");
    let stream: MediaStream | null = null;
    try {
      if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === "undefined") throw new Error("This browser does not support screen recording. Use the latest Chrome or Edge browser.");
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 8, max: 12 }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      const task = tasks.find(item => item._id === result.taskId) || ({ _id: result.taskId || "", title: result.taskTitle, trade: "Practical assessment", level: "", software: "", instructions: "", rubric: [] } as Task);
      const deadlineAt = new Date(Date.now() + (Number(task.durationMinutes) || 60) * 60000).toISOString();
      const currentActive = { id: result._id, task, deadlineAt };
      activeRef.current = currentActive;
      sessionRef.current = result._id;
      setActive(currentActive);
      screenRef.current = stream;
      recordedChunks.current = [];
      const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9") ? "video/webm;codecs=vp9" : "video/webm";
      const mediaRecorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 180000 });
      recorder.current = mediaRecorder;
      mediaRecorder.ondataavailable = event => { if (event.data && event.data.size) recordedChunks.current.push(event.data); };
      mediaRecorder.onstop = () => {
        const recordingBlob = new Blob(recordedChunks.current, { type: mediaRecorder.mimeType || "video/webm" });
        recordedChunks.current = [];
        if (recordingBlob.size) uploadQueue.current = uploadScreenRecording(recordingBlob);
        stream?.getTracks().forEach(track => track.stop());
        screenRef.current = null;
      };
      mediaRecorder.start(1000);
      setRecording(true);
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (mediaRecorder.state !== "inactive") mediaRecorder.stop();
        setRecording(false);
        setMessage("Screen sharing stopped. Press Stop recording & submit to send the recording to Gemini.");
      }, { once: true });
      setMessage("Recording again. Demonstrate your practical work, then press Stop recording & submit.");
    } catch (error) {
      stream?.getTracks().forEach(track => track.stop());
      setMessage(error instanceof Error ? error.message : "Unable to restart screen recording");
    } finally { setBusy(false); }
  };

  const stopRecording = async () => {
    const current = recorder.current;
    if (current && current.state !== "inactive") {
      await new Promise<void>(resolve => {
        current.addEventListener("stop", () => resolve(), { once: true });
        current.stop();
      });
    }
    if (uploadQueue.current) await uploadQueue.current;
    setRecording(false);
    screenRef.current?.getTracks().forEach(track => track.stop());
    screenRef.current = null;
    recorder.current = null;
  };

  const submit = async (timeExpired = false) => {
    const currentActive=activeRef.current; if(!currentActive)return;
    setBusy(true);
    try{
      if(deadlineTimer.current!==null){window.clearTimeout(deadlineTimer.current);deadlineTimer.current=null;}
      await stopRecording();
      const result=await post({action:"submit",sessionId:currentActive.id,note:timeExpired?"Time limit reached; assess the submitted screen recording.":"Student submitted the practical screen recording for automatic Gemini marking."});
      if(result.assessment)setAssessment(result.assessment);
      setActive(null);activeRef.current=null;sessionRef.current=null;
      setMessage(result.gradingStatus==="complete"?`AI marking complete. Your mark: ${result.finalScore ?? result.assessment?.totalScore ?? "—"}/100. The result is published.`:"Submitted successfully. Gemini is marking your work now. Your result will appear automatically when marking finishes.");
      await load();
    }catch(error){setMessage(error instanceof Error?error.message:"Submission failed");}
    finally{setBusy(false);}
  };

  const createTask = async (form: FormData) => {
    setBusy(true);
    try {
      const rubric = String(form.get("rubric") || "").split("\n").map(line => {
        const [criterion, points] = line.split("|");
        return { criterion: criterion?.trim(), points: Number(points) };
      }).filter(item => item.criterion && item.points > 0);
      await post({
        action: "create-task", title: form.get("title"), trade: form.get("trade"), level: form.get("level"),
        software: form.get("software"), instructions: form.get("instructions"), markingInstructions: form.get("markingInstructions"), durationMinutes: Number(form.get("durationMinutes") || 60), dueAt: form.get("dueAt") || null, rubric, aiPolicy: form.get("aiPolicy"), requiredDeliverables: String(form.get("deliverables") || "").split(String.fromCharCode(10)).map(value => value.replace(/\r/g, "").trim()).filter(Boolean), publish: false,
      });
      setMessage("Assessment saved as a draft. Gemini will use your practical instructions, marking instructions, rubric and submitted student work to assess and publish marks automatically.");
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Task creation failed"); }
    finally { setBusy(false); }
  };

  const testGemini = async () => {
    setBusy(true);
    setGeminiStatus("Testing the configured Gemini API key and model...");
    try {
      const response = await fetch("/api/practical/teacher-workspace/test-gemini", { method: "POST", headers: await requestHeaders(), body: JSON.stringify({}) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Gemini test failed");
      setGeminiStatus(`SUCCESS · ${data.provider} · ${data.model} · Valid JSON response received.`);
    } catch (error) {
      setGeminiStatus(`FAILED · ${error instanceof Error ? error.message : "Gemini test failed"}`);
    } finally { setBusy(false); }
  };

  const publishTask = async (taskId: string) => {
    setBusy(true);
    try {
      await post({ action: "publish-task", taskId });
      setMessage("Assessment published. Students can now see it.");
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not publish assessment"); }
    finally { setBusy(false); }
  };

  const unlockTeacher = async () => {
    setBusy(true);
    try {
      await post({ action: "teacher-unlock" });
      setMessage("Teacher verification successful.");
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Teacher verification failed"); }
    finally { setBusy(false); }
  };

  const grade = async (sessionId: string) => {
    setBusy(true);
    try {
      const result = await post({ action: "grade", sessionId });
      setAssessment(result.assessment);
      setMessage(result.gradingStatus === "in-progress" ? "Gemini assessment started in the background. The teacher workspace will refresh when marking is complete." : "Gemini assessment request completed.");
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "AI assessment failed"); }
    finally { setBusy(false); }
  };

  const approve = async (session: Session) => {
    const suggested = Number(session.aiAssessment?.totalScore);
    const value = window.prompt("Teacher-approved mark (0–100):", String(Number.isFinite(suggested) ? suggested : 0));
    if (value === null) return;
    try {
      await post({ action: "approve-mark", sessionId: session._id, score: Number(value), feedback: "Reviewed by teacher." });
      setMessage("Final mark saved.");
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save mark"); }
  };

  const openRecording = async (sessionId: string) => {
    const tab = window.open("about:blank", "_blank");
    try {
      const response = await fetch(`/api/practical/recordings?sessionId=${sessionId}`, { headers: await requestHeaders(false) });
      if (!response.ok) throw new Error("Could not load recording");
      const url = URL.createObjectURL(await response.blob());
      if (tab) tab.location.href = url; else window.open(url, "_blank");
    } catch (error) {
      tab?.close();
      setMessage(error instanceof Error ? error.message : "Recording unavailable");
    }
  };

  const downloadEvidence = async (sessionId: string, fileId: string, filename: string) => {
    try {
      const response = await fetch(`/api/practical/evidence?sessionId=${sessionId}&fileId=${fileId}`, { headers: await requestHeaders(false) });
      if (!response.ok) throw new Error("Could not download evidence");
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Evidence unavailable"); }
  };

  return (
    <main className="st-practical-page min-h-screen bg-[#141416] px-4 py-8 text-[#EAEAE6] md:px-8">
      <div className="mx-auto max-w-6xl space-y-7">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <a href="/" className="text-xs text-[#A5A5A0]">← Back to Study Engine</a>
            <h1 className="mt-2 text-3xl font-bold">Practical Assessment Studio</h1>
            <p className="mt-1 text-sm text-[#A5A5A0]">Rwanda TVET · Accounting · Software Development</p>
          </div>
          <a href="https://github.com/mugisha-kevin-250/study-engine/releases/latest/download/SkillTrack-Rwanda-Desktop-Setup.exe" target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-xl bg-blue-300 px-4 py-3 text-xs font-bold text-slate-950"><ShieldCheck size={15}/> Download Installer</a>
        </header>
        {message && <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-sm">{message}</div>}

        {recording && <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[90] border-[7px] border-blue-500 shadow-[inset_0_0_0_2px_rgba(147,197,253,.8)]" />}
        {active ? (
          <section className="space-y-4 rounded-2xl border border-red-400/30 bg-red-400/5 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-emerald-300">● PRACTICAL ASSESSMENT · SCREEN RECORDING</span><span className="rounded-lg border border-red-300/30 px-3 py-1 font-mono text-lg tabular-nums">{String(Math.floor(remainingSeconds/60)).padStart(2,"0")}:{String(remainingSeconds%60).padStart(2,"0")} remaining</span></div>
            <h2 className="text-xl font-semibold">{active.task.title}</h2>
            <p className="whitespace-pre-wrap text-sm text-[#C4C4BE]">{active.task.instructions}</p>
            <p className="text-xs text-[#A5A5A0]">Your screen is being recorded after you grant browser permission. Gemini will assess the recording against the teacher’s written instructions and rubric. The video is deleted from the database after marking finishes. Time limit: {active.task.durationMinutes || 60} minutes · Deadline: {new Date(active.deadlineAt).toLocaleTimeString()}.</p>
            <div className="flex flex-wrap gap-3">
              {!recording && <button disabled={busy} onClick={() => void start(active.task)} className="inline-flex items-center gap-2 rounded-lg bg-blue-300 px-4 py-3 text-sm font-semibold text-slate-950"><Monitor size={15}/> Resume screen sharing</button>}
              <button disabled={busy} onClick={() => void submit(false)} className="inline-flex items-center gap-2 rounded-lg bg-red-500 px-4 py-3 text-sm font-semibold"><Square size={15}/> Stop recording & submit</button>
            </div>
          </section>
        ) : selectedTask ? (
          <section className="st-practical-read-card space-y-5 rounded-2xl border border-blue-400/30 bg-blue-400/5 p-5 sm:p-7">
            <div><p className="text-xs font-bold uppercase tracking-widest text-blue-300">Read before starting</p><h2 className="mt-2 text-2xl font-bold">{selectedTask.title}</h2><p className="mt-1 text-sm text-[#B8B8B2]">{selectedTask.trade} · {selectedTask.level} · {selectedTask.software}</p><p className="mt-3 rounded-lg border border-amber-300/30 bg-amber-300/10 p-3 text-sm leading-6 text-amber-900 dark:text-amber-100">Your screen will be recorded after you grant permission. Demonstrate the practical steps clearly, then press Stop recording & submit. Gemini will mark the recording automatically.</p></div>
            <div className="st-practical-instructions rounded-xl border p-4 sm:p-5"><h3 className="font-semibold">Teacher instructions</h3><p className="mt-2 whitespace-pre-wrap text-sm leading-7">{selectedTask.instructions}</p></div>
            <div className="st-practical-rules rounded-xl border p-4 sm:p-5"><h3 className="font-semibold">Examination rules</h3><ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6">{(selectedTask.rules?.length ? selectedTask.rules : ["Keep the screen share active throughout the practical task.","Demonstrate each required step clearly on screen.","Submit the recording when you finish so Gemini can assess your work."]).map((rule,i)=><li key={i}>{rule}</li>)}</ul></div>
            <label className="st-practical-consent flex items-start gap-3 text-sm leading-6"><input type="checkbox" checked={rulesAccepted} onChange={e=>setRulesAccepted(e.target.checked)} className="mt-1 h-4 w-4 accent-blue-500"/><span>I have read the teacher’s examination rules and consent to screen recording for automatic Gemini marking. I understand the video is deleted from the database after marking finishes.</span></label>
            <div className="flex flex-wrap gap-3"><button onClick={()=>{setSelectedTask(null);setRulesAccepted(false);}} className="st-practical-back rounded-lg border px-4 py-3 text-sm font-semibold">Back to tasks</button><button disabled={!rulesAccepted||busy} onClick={()=>{const task=selectedTask;void start(task);}} className="rounded-lg bg-blue-400 px-5 py-3 text-sm font-bold text-slate-950 disabled:opacity-40">{busy ? "Starting practical…" : "Accept rules & start practical"}</button></div>
          </section>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1.3fr_.7fr]">
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-lg font-semibold"><BookOpen size={18}/> Published practical tasks</h2><button type="button" onClick={() => void load()} disabled={busy} className="rounded-lg border border-white/15 px-3 py-2 text-xs text-[#EAEAE6] disabled:opacity-40">Refresh exams</button></div>
              {tasks.filter(task => !myResults.some(result => result.taskId === task._id && ["grading","awaiting-teacher-review","marked","submitted","grading-failed"].includes(result.status))).length ? tasks.filter(task => !myResults.some(result => result.taskId === task._id && ["grading","awaiting-teacher-review","marked","submitted","grading-failed"].includes(result.status))).map(task => (
                <article key={task._id} className="space-y-3 rounded-2xl border border-white/10 bg-white/[.035] p-5">
                  <div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">{task.title}</h3><span className="text-xs text-[#A5A5A0]">{trades.find(trade => trade.id === task.trade)?.name || task.trade} · {task.level}</span></div>
                  <p className="text-sm text-[#B8B8B2]">{task.software || "Trade-specific tools"} · {task.durationMinutes || 60} minutes allowed</p>
                  <p className="whitespace-pre-wrap text-sm">{task.instructions}</p>
                  <p className="text-xs text-[#A5A5A0]">Rubric: {task.rubric.map(item => `${item.criterion} (${item.points})`).join(" · ")}</p>
                  <button disabled={busy} onClick={() => { const previous=myResults.find(result=>result.taskId===task._id&&result.status==="recording"); if(previous){void start(task);}else{setSelectedTask(task);setRulesAccepted(false);} }} className="inline-flex items-center gap-2 rounded-lg bg-[#EAEAE6] px-4 py-2.5 text-sm font-semibold text-[#141416]"><Monitor size={16}/>{myResults.some(result=>result.taskId===task._id&&result.status==="recording")?"Resume practical task":"Start practical task"}</button>
                </article>
              )) : <div className="rounded-xl border border-dashed border-white/15 p-8 text-center text-sm text-[#A5A5A0]">{tasks.length ? "You have already attempted all currently published practical tasks. Check My practical assessment results below for marking updates." : "No published practical tasks yet."}</div>}
            {myResults.length > 0 && <section className="mt-6 space-y-3 rounded-2xl border border-emerald-300/20 bg-emerald-300/5 p-5">
              <h2 className="flex items-center gap-2 text-lg font-semibold"><CheckCircle2 size={18}/> My practical assessment results</h2>
              {myResults.map(result => <article key={result._id} className="space-y-2 rounded-xl border border-white/10 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2"><b>{result.taskTitle}</b><span className="text-xs text-[#A5A5A0]">{result.status === "marked" ? "AI-marked and published result" : (result.status === "grading" || result.status === "awaiting-teacher-review") ? "Gemini is marking your submitted work — please wait" : result.status === "grading-failed" ? "Screen recording needed — retry Gemini marking" : "Assessment processing"}</span></div>
                {result.aiAssessment && <><div className="text-2xl font-bold text-emerald-200">{result.aiAssessment.totalScore}/100</div>
                  <p className="text-xs text-[#A5A5A0]">AI confidence: {result.aiAssessment.confidence || "Not provided"}</p>
                  {Array.isArray(result.aiAssessment.criterionScores) && <ul className="space-y-1 text-sm">{result.aiAssessment.criterionScores.map((item:any,index:number)=><li key={index}>{item.criterion}: <b>{item.score}/{item.maxScore}</b> — {item.feedback}</li>)}</ul>}
                  {Array.isArray(result.aiAssessment.strengths) && <p className="text-sm"><b>Strengths:</b> {result.aiAssessment.strengths.join(" · ")}</p>}
                  {Array.isArray(result.aiAssessment.improvements) && <p className="text-sm"><b>Improve:</b> {result.aiAssessment.improvements.join(" · ")}</p>}
                  {result.aiAssessment.evidenceLimitations && <p className="text-xs text-amber-200"><b>Evidence limitations:</b> {Array.isArray(result.aiAssessment.evidenceLimitations)?result.aiAssessment.evidenceLimitations.join(" · "):result.aiAssessment.evidenceLimitations}</p>}
                </>}
                {result.finalScore !== undefined && <p className="text-lg font-semibold text-emerald-200">Published AI mark: {result.finalScore}/100</p>}
                {result.teacherFeedback && <p className="text-sm"><b>Teacher feedback:</b> {result.teacherFeedback}</p>}
                {result.gradingError && <p className="text-xs text-amber-200">{result.gradingError}</p>}{result.status === "grading-failed" && <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300/20 bg-amber-300/5 p-3"><p className="text-xs text-amber-100">Your earlier attempt did not contain a usable screen recording. Record your practical work again; submitting the recording will automatically restart Gemini marking.</p><button disabled={busy} onClick={() => void retryScreenRecording(result)} className="inline-flex items-center gap-2 rounded-lg bg-blue-300 px-3 py-2 text-xs font-semibold text-slate-950"><Video size={15}/>{busy ? "Starting…" : "Record screen & retry Gemini"}</button></div>}
              </article>)}
            </section>}
            </section>
            <aside className="space-y-4">
              <div className="space-y-3 rounded-2xl border border-white/10 p-5">
                <h2 className="flex items-center gap-2 font-semibold"><Monitor size={18}/> How automatic marking works</h2>
                <p className="text-sm text-[#B8B8B2]">Your screen recording is uploaded automatically when you submit. Gemini marks the video against the teacher's instructions and rubric. The video is deleted from the database after marking finishes.</p>
                <ul className="space-y-2 text-xs text-[#A5A5A0]">
                  <li>• Gemini reviews the submitted screen recording automatically.</li>
                  <li>• Focus changes and page copy/paste are logged.</li>
                  <li>• The temporary video is removed from database storage after Gemini finishes marking.</li>
                  <li>• Gemini marks are automatically published when marking finishes.</li>
                </ul>
              </div>

              <div className="flex gap-3 rounded-2xl border border-amber-400/20 bg-amber-400/5 p-4">
                <AlertTriangle size={18} className="shrink-0 text-amber-300"/>
                <p className="text-xs text-[#C9C2AE]">A browser cannot reliably identify every desktop app or prove AI use. Alerts are review signals, never automatic proof or an automatic zero.</p>
              </div>
            </aside>
          </div>
        )}

        {!teacher && !getStoredSession()?.uid && isConfiguredTeacherAccount() && (
          <section className="rounded-2xl border border-emerald-400/20 bg-emerald-400/5 p-5">
            <h2 className="font-semibold">Teacher access</h2>
            <p className="mt-1 text-xs text-[#A5A5A0]">Your signed-in administrator account is verified. Unlock the practical assessment workspace.</p>
            <button type="button" disabled={busy} onClick={unlockTeacher} className="mt-3 rounded-lg bg-emerald-400 px-4 py-3 text-sm font-semibold text-black disabled:opacity-50">{busy ? "Verifying..." : "Open teacher tools"}</button>
          </section>
        )}

        {teacher && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-lg font-semibold"><Activity size={18}/> Teacher workspace</h2>
              <button type="button" disabled={busy} onClick={testGemini} className="rounded-lg border border-blue-300/30 px-3 py-2 text-xs text-blue-100 disabled:opacity-40">Test Gemini connection</button>
            </div>
            {geminiStatus && <p className={`rounded-lg border p-3 text-xs ${geminiStatus.startsWith("SUCCESS") ? "border-emerald-400/30 text-emerald-200" : geminiStatus.startsWith("FAILED") ? "border-red-400/30 text-red-200" : "border-blue-300/20 text-blue-100"}`}>{geminiStatus}</p>}
            <form action={createTask} className="grid gap-3 rounded-2xl border border-white/10 bg-white/[.035] p-5 md:grid-cols-2">
              <h3 className="flex items-center gap-2 font-semibold md:col-span-2"><Plus size={17}/> Create practical task</h3>
              <input name="title" required placeholder="Task title" className="rounded-lg border border-white/10 bg-black/20 p-3 text-sm"/>
              <label className="text-xs text-[#A5A5A0]">TVET trade / programme<input name="trade" list="practical-trade-options" required placeholder="Enter trade or choose an assigned trade" className="mt-1 w-full rounded-lg border border-white/10 bg-black/20 p-3 text-sm"/><datalist id="practical-trade-options">{trades.map(trade => <option key={trade.id} value={trade.id}>{trade.name}</option>)}</datalist><span className="mt-1 block text-[11px]">Supports practical work in any trade. Teachers can create assessments for their assigned trades; administrators can configure the full trade catalogue.</span></label>
              <select name="level" className="rounded-lg border border-white/10 bg-[#202024] p-3 text-sm"><option>Level 1</option><option>Level 2</option><option>Level 3</option><option>Level 4</option><option>Level 5</option></select>
              <input name="software" placeholder="Tools, equipment, materials or software (if applicable)" className="rounded-lg border border-white/10 bg-black/20 p-3 text-sm"/>
              <textarea name="instructions" required rows={5} placeholder="Student task instructions: what must the student do, using which tools/materials, and what result must be produced?" className="rounded-lg border border-white/10 bg-black/20 p-3 text-sm md:col-span-2"/><textarea name="markingInstructions" required rows={5} placeholder="AI marking instructions: exact expected procedure, correct steps, quality standards, tolerances, safety rules, common mistakes, and what Gemini must look for in the student screen evidence." className="rounded-lg border border-blue-300/20 bg-blue-300/5 p-3 text-sm md:col-span-2"/><p className="text-xs text-blue-100 md:col-span-2">These written instructions replace the teacher demonstration video. Gemini uses them with the rubric and submitted screen recording to award criterion-based marks.</p>
              <textarea name="deliverables" rows={3} placeholder="Required saved files / outputs (one per line)" className="rounded-lg border border-white/10 bg-black/20 p-3 text-sm md:col-span-2"/><select name="aiPolicy" className="rounded-lg border border-white/10 bg-[#202024] p-3 text-sm"><option>No AI assistance permitted</option><option>AI assistance permitted with citations</option><option>AI assistance permitted for explanations only</option></select><textarea name="rubric" required rows={4} defaultValue={"Accuracy and quality of finished work|35\nCorrect procedure and use of tools or materials|25\nSafety, hygiene and professional standards|20\nCompletion of deliverables and final verification|20"} className="rounded-lg border border-white/10 bg-black/20 p-3 text-sm md:col-span-2" placeholder="Criterion|Points (one per line)"/>
              <label className="text-xs text-[#A5A5A0]">Exam duration (minutes)<input name="durationMinutes" type="number" min="1" max="480" defaultValue="60" required className="mt-1 w-full rounded-lg border border-white/10 bg-black/20 p-3 text-sm"/></label><input name="dueAt" type="datetime-local" className="rounded-lg border border-white/10 bg-black/20 p-3 text-sm"/>
              <button disabled={busy} className="rounded-lg bg-[#EAEAE6] px-4 py-3 text-sm font-semibold text-[#141416]">Save assessment as draft</button>
            </form>
            <div className="space-y-3">
              <h3 className="font-semibold">Your practical assessments</h3>
              {tasks.length ? tasks.map(task => (
                <article key={task._id} className="space-y-3 rounded-xl border border-white/10 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2"><div className="font-medium">{task.title}</div><span className="rounded-full border border-white/15 px-2 py-1 text-xs">{task.status || "draft"}</span></div>
                  <p className="text-xs text-[#A5A5A0]">{task.trade} · {task.level} · {task.software} · {task.durationMinutes || 60} min</p>
                  <p className="whitespace-pre-wrap text-xs text-[#A5A5A0]"><b>AI marking instructions:</b> {task.markingInstructions || "Use the task instructions and rubric."}</p>
                  <p className="text-xs text-[#A5A5A0]">Marking guide: {task.aiMarkingGuideStatus || "not generated"}</p>
                  {task.aiMarkingGuide && (
                    <details className="rounded-lg border border-blue-300/20 bg-blue-300/5 p-3 text-xs" open>
                      <summary className="cursor-pointer font-semibold text-blue-100">Review Gemini marking guide</summary>
                      <p className="mt-3 whitespace-pre-wrap">{task.aiMarkingGuide.summary || "No summary returned."}</p>
                      {Array.isArray(task.aiMarkingGuide.checkpoints) && <div className="mt-3 space-y-2">
                        <p className="font-semibold">Expected steps and marking checkpoints</p>
                        {task.aiMarkingGuide.checkpoints.map((item: any, index: number) => <div key={index} className="rounded-md border border-white/10 p-2">
                          <p className="font-medium">{item.step || `Step ${index + 1}`} · {item.points ?? 0} points</p>
                          <p className="mt-1">{item.expectedAction}</p>
                          <p className="mt-1 text-[#A5A5A0]">Evidence: {item.visibleEvidence}</p>
                          {item.commonMistakes && <p className="mt-1 text-amber-200">Common mistakes: {Array.isArray(item.commonMistakes) ? item.commonMistakes.join(", ") : item.commonMistakes}</p>}
                        </div>)}
                      </div>}
                      {Array.isArray(task.aiMarkingGuide.deliverables) && <p className="mt-3"><b>Deliverables:</b> {task.aiMarkingGuide.deliverables.join(" · ")}</p>}
                      {Array.isArray(task.aiMarkingGuide.markingNotes) && <p className="mt-2"><b>Marking notes:</b> {task.aiMarkingGuide.markingNotes.join(" · ")}</p>}
                      {Array.isArray(task.aiMarkingGuide.limitations) && <p className="mt-2 text-amber-200"><b>Limitations:</b> {task.aiMarkingGuide.limitations.join(" · ")}</p>}
                      {task.aiMarkingGuide.raw && <pre className="mt-2 whitespace-pre-wrap break-words">{task.aiMarkingGuide.raw}</pre>}
                    </details>
                  )}
                  
                  {task.status !== "published" && <button disabled={busy || !task.rubric?.length} onClick={() => publishTask(task._id)} className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-black disabled:opacity-40">{task.aiMarkingGuide && task.aiMarkingGuideStatus === "awaiting-teacher-approval" ? "Approve guide & publish" : "Teacher approve & publish"}</button>}
                </article>
              )) : <p className="text-sm text-[#A5A5A0]">No practical assessments created yet.</p>}
            </div>
            <div className="space-y-3">
              <h3 className="font-semibold">Student submissions</h3><p className="text-xs text-[#A5A5A0]">Gemini automatically marks each student’s submitted work. While a submission is being marked, its status is shown here. Completed marks and explanations publish to both portals automatically.</p>
              {sessions.length ? sessions.map(session => (
                <article key={session._id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 p-4">
                  <div>
                    <div className="font-medium">{session.taskTitle}</div>
                    <div className="text-xs text-[#A5A5A0]">{session.studentEmail || session._id} · {session.status} · {new Date(session.startedAt).toLocaleString()}</div>
                    <span className="mt-1 inline-flex rounded-full border border-emerald-300/20 bg-emerald-300/10 px-2 py-1 text-[10px] text-emerald-100">Screen recording · temporary video deleted after marking</span>
                    {session.aiAssessment && <div className="mt-2 rounded-lg border border-blue-300/20 bg-blue-300/5 p-3 text-sm text-blue-100"><b>Gemini published mark: {session.finalScore ?? session.aiAssessment.totalScore ?? "—"}/100</b><p className="mt-1 text-xs text-[#A5A5A0]">Confidence: {session.aiAssessment.confidence || "not provided"} · Published automatically to both portals</p>{Array.isArray(session.aiAssessment.criterionScores) && <ul className="mt-2 space-y-1 text-xs">{session.aiAssessment.criterionScores.map((item:any,index:number)=><li key={index}>{item.criterion}: {item.score}/{item.maxScore} — {item.feedback}</li>)}</ul>}{session.aiAssessment.evidenceLimitations && <p className="mt-2 text-xs text-amber-200">{Array.isArray(session.aiAssessment.evidenceLimitations)?session.aiAssessment.evidenceLimitations.join(" · "):session.aiAssessment.evidenceLimitations}</p>}</div>}{session.finalScore !== undefined && <div className="text-sm text-emerald-300">Automatically published mark: {session.finalScore}/100</div>}
                    {session.events?.length ? <details className="mt-2 text-xs text-[#A5A5A0]"><summary className="cursor-pointer">Activity timeline ({session.events.length} events)</summary><ul className="mt-2 space-y-1">{session.events.slice(-8).reverse().map((event, index) => <li key={index}>{new Date(event.at).toLocaleTimeString()} · {event.detail || event.type}</li>)}</ul></details> : null}
                    {session.uploads?.filter(file => file.kind === "evidence").map(file => <button key={file.fileId} onClick={() => downloadEvidence(session._id, file.fileId, file.filename)} className="mr-3 text-xs underline">{file.filename}</button>)}
                  </div>
                  <div className="flex flex-wrap gap-2">
{session.status === "grading" || session.status === "recording" ? <span className="rounded-lg border border-blue-300/30 bg-blue-300/10 px-3 py-2 text-xs font-semibold text-blue-100">Gemini is marking…</span> : session.status === "marked" ? <span className="rounded-lg border border-emerald-300/30 bg-emerald-300/10 px-3 py-2 text-xs font-semibold text-emerald-100">Published automatically</span> : session.status === "grading-failed" ? <span className="rounded-lg border border-amber-300/30 px-3 py-2 text-xs text-amber-100">Marking needs attention</span> : null}
                  </div>
                </article>
              )) : <p className="text-sm text-[#A5A5A0]">No student sessions yet.</p>}
            </div>
          </section>
        )}

        {assessment && <section className="space-y-2 rounded-2xl border border-emerald-400/20 bg-emerald-400/5 p-5"><div className="flex items-center gap-2 font-semibold"><CheckCircle2 size={18}/> Gemini provisional assessment</div><pre className="whitespace-pre-wrap break-words text-xs text-[#C9D7CB]">{JSON.stringify(assessment, null, 2)}</pre></section>}
        <footer className="border-t border-white/10 pt-4 text-xs text-[#777771]">Study Engine Practical Assessment · Screen recordings are assessed automatically; marks publish when Gemini finishes and the temporary video is deleted.</footer>
      </div>
    </main>
  );
}
