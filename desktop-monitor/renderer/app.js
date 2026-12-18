const API = "/api/practical";
const $ = id => document.getElementById(id);
const panels = ["loginPanel","tasksPanel","consentPanel","screenPanel","activePanel","donePanel"];
let tasks = [], chosenTask = null, sessionId = null, stream = null, recorder = null;
let selectedScreen = null, snapshotTimer = null, appTimer = null, startedAt = 0, deadlineAt = 0, clockTimer = null;
let pendingUploads = Promise.resolve(), snapshotCount = 0, lastApp = "", stopping = false;

function show(panel) { panels.forEach(id => $(id).classList.toggle("hidden", id !== panel)); }
function message(text, error = true) { $("message").textContent = text || ""; $("message").style.color = error ? "#ffcf8c" : "#8cf0bd"; }
function api(path, method = "GET", body) { return window.studyMonitor.api({ path, method, body }); }
function formatTime(ms) { const seconds = Math.floor(ms / 1000); return String(Math.floor(seconds / 60)).padStart(2,"0") + ":" + String(seconds % 60).padStart(2,"0"); }

async function loadTasks() {
  const data = await api(API); tasks = data.tasks || []; $("taskList").replaceChildren();
  if (!tasks.length) { const empty = document.createElement("div"); empty.className = "task"; empty.textContent = "No published practical tasks yet."; $("taskList").append(empty); return; }
  tasks.forEach(task => {
    const card = document.createElement("article"); card.className = "task";
    const title = document.createElement("h3"); title.textContent = task.title;
    const meta = document.createElement("small"); meta.textContent = [task.trade,task.level,task.software].filter(Boolean).join(" · ");
    const instructions = document.createElement("p"); instructions.textContent = task.instructions;
    const button = document.createElement("button"); button.className = "primary"; button.textContent = "Review rules & start";
    button.addEventListener("click", () => { chosenTask = task; $("examTitle").textContent = task.title; $("examInstructions").textContent = task.instructions; const rules = Array.isArray(task.rules) && task.rules.length ? task.rules : ["Keep screen sharing active throughout the assessment.","Submit all required work before finishing.","Monitoring records only the screen you explicitly choose to share."]; $("rulesList").replaceChildren(); rules.forEach(rule => { const item = document.createElement("li"); item.textContent = rule; $("rulesList").append(item); }); $("consentCheck").checked = false; $("continueScreens").disabled = true; show("consentPanel"); message(""); });
    card.append(title,meta,instructions,button); $("taskList").append(card);
  });
}
$("loginForm").addEventListener("submit", async event => {
  event.preventDefault(); message("");
  const button = $("loginButton"); button.disabled = true; button.textContent = "Signing in…";
  try {
    const result = await window.studyMonitor.login({ identifier: $("identifier").value.trim(), password: $("password").value });
    $("password").value = ""; $("studentName").textContent = result.student.fullName || "Your practical tasks";
    $("connection").textContent = "Connected securely"; show("tasksPanel"); await loadTasks();
  } catch (error) { message(error.message || "Sign-in failed."); }
  finally { button.disabled = false; button.textContent = "Sign in"; }
});
$("consentCheck").addEventListener("change", () => { $("continueScreens").disabled = !$("consentCheck").checked; });
$("continueScreens").addEventListener("click", async () => {
  try {
    const screens = await window.studyMonitor.screens(); $("screenList").replaceChildren(); selectedScreen = null; $("startMonitoring").disabled = true;
    if (!screens.length) throw new Error("No display was detected. Connect a monitor and try again.");
    screens.forEach(screen => {
      const option = document.createElement("button"); option.type = "button"; option.className = "screen-option";
      const img = document.createElement("img"); img.src = screen.thumbnail; img.alt = "Display preview";
      const name = document.createElement("strong"); name.textContent = screen.name; option.append(img,name);
      option.addEventListener("click", () => {
        document.querySelectorAll(".screen-option").forEach(node => node.classList.remove("selected"));
        option.classList.add("selected"); selectedScreen = screen; $("startMonitoring").disabled = false;
      });
      $("screenList").append(option);
    });
    show("screenPanel"); message("");
  } catch (error) { message(error.message); }
});
$("backTasks").addEventListener("click", () => show("tasksPanel"));
$("backConsent").addEventListener("click", () => show("consentPanel"));
async function upload(action, blob, filename) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return window.studyMonitor.upload({ action, sessionId, filename, contentType: blob.type || "application/octet-stream", bytes });
}
function queueUpload(action, blob, filename) {
  pendingUploads = pendingUploads.catch(() => {}).then(async () => {
    let waitMs = 1500;
    while (sessionId) {
      try {
        await upload(action, blob, filename);
        if (action === "screen-snapshot") { snapshotCount++; $("segmentCount").textContent = String(snapshotCount); }
        $("uploadNotice").textContent = "Student screen recording is uploaded for teacher playback; Gemini uses timestamped screenshots and the teacher’s written marking instructions.";
        return;
      } catch (error) {
        $("uploadNotice").textContent = "Upload interrupted: " + error.message + ". Retrying automatically; keep the app open and connected.";
        await new Promise(resolve => setTimeout(resolve, waitMs));
        waitMs = Math.min(waitMs * 2, 15000);
      }
    }
    throw new Error("The exam session ended before this evidence segment uploaded.");
  });
  return pendingUploads;
}
$("startMonitoring").addEventListener("click", async () => {
  const button = $("startMonitoring"); button.disabled = true; button.textContent = "Starting…";
  try {
    await window.studyMonitor.selectScreen(selectedScreen.id);
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 12 }, audio: false });
    const started = await api(API, "POST", { action: "start-session", taskId: chosenTask._id, rulesAcknowledged: true, monitorSource: "desktop", monitorPlatform: window.studyMonitor.platform });
    sessionId = started.sessionId;
    deadlineAt = new Date(started.deadlineAt).getTime();
    const recorderMime = ["video/webm;codecs=vp9","video/webm;codecs=vp8","video/webm"].find(type => MediaRecorder.isTypeSupported(type));
    recorder = recorderMime ? new MediaRecorder(stream, { mimeType: recorderMime, videoBitsPerSecond: 1200000 }) : new MediaRecorder(stream, { videoBitsPerSecond: 1200000 });
    recorder.addEventListener("dataavailable", event => { if (event.data.size && sessionId) void queueUpload("recording-chunk",event.data,"student-screen-recording.webm"); });
    recorder.start(10000);
    const preview = document.createElement("video"); preview.muted = true; preview.srcObject = stream; await preview.play();
    const snapshot = () => {
      if (!preview.videoWidth || !sessionId) return;
      const canvas = document.createElement("canvas"); const scale = Math.min(1,1920 / preview.videoWidth); canvas.width = Math.round(preview.videoWidth * scale); canvas.height = Math.round(preview.videoHeight * scale);
      const context = canvas.getContext("2d"); if (!context) return;
      context.drawImage(preview,0,0,canvas.width,canvas.height);
      canvas.toBlob(blob => { if (blob) void queueUpload("screen-snapshot",blob,"desktop-snapshot.jpg"); },"image/jpeg",0.55);
    };
    snapshot(); const snapshotIntervalMs = Math.max(15000,Math.ceil((Number(chosenTask.durationMinutes)||60)*60000/120)); snapshotTimer = setInterval(snapshot,snapshotIntervalMs);
    stream.getVideoTracks()[0].addEventListener("ended", () => { if (!stopping) { message("Screen sharing stopped. Submit your work or restart monitoring with teacher assistance."); void stopAndSubmit(true); } });
    startedAt = Date.now(); snapshotCount = 0; $("segmentCount").textContent = "0"; $("recordStatus").textContent = "Screen monitoring";
    $("activeTitle").textContent = chosenTask.title; show("activePanel");
    clockTimer = setInterval(() => { const remaining=Math.max(0,deadlineAt-Date.now()); $("timer").textContent=formatTime(remaining); if(remaining<=0&&!stopping) void stopAndSubmit(false,true); },1000);
    $("timer").textContent = formatTime(Math.max(0,deadlineAt-Date.now()));
    appTimer = setInterval(async () => {
      try {
        const active = await window.studyMonitor.activeApp(); $("activeApplication").textContent = active.name || "Unknown";
        const signature = String(active.process || active.name || "unknown");
        if (signature && signature !== lastApp) {
          lastApp = signature;
          await api(API,"POST",{action:"event",sessionId,event:{type:"active-application",detail:"Foreground application process: "+active.name}});
        }
      } catch {}
    },5000);
    await api(API,"POST",{action:"event",sessionId,event:{type:"desktop-monitor-started",detail:"Student consented and selected entire screen in Study Engine PC Monitor on "+window.studyMonitor.platform+"."}});
    $("connection").textContent = "Exam monitoring"; message("Screen monitoring and automatic student screen recording are active. Gemini assesses periodic screenshots against the teacher’s written marking instructions; the recording is retained for teacher playback. No teacher demonstration video is required.",false);
  } catch (error) {
    if (recorder && recorder.state !== "inactive") recorder.stop();
    if (stream) stream.getTracks().forEach(track=>track.stop());
    if (sessionId) { try { await api(API,"POST",{action:"event",sessionId,event:{type:"desktop-monitor-start-failed",detail:String(error.message||error).slice(0,180)}}); } catch {} }
    sessionId = null; message(error.message || "Could not start monitoring."); button.disabled = false;
  } finally { button.textContent = "Start monitoring"; }
});
async function stopAndSubmit(screenEnded = false, timeExpired = false) {
  if (stopping || !sessionId) return; stopping = true;
  $("submitExam").disabled = true; $("submitExam").textContent = "Submitting screen evidence…";
  try {
    if (snapshotTimer) clearInterval(snapshotTimer); if (appTimer) clearInterval(appTimer); if (clockTimer) clearInterval(clockTimer);
    if (recorder && recorder.state !== "inactive") await new Promise(resolve => { recorder.addEventListener("stop",resolve,{once:true}); recorder.stop(); });
    if (stream) stream.getTracks().forEach(track=>track.stop());
    await pendingUploads;
    await api(API,"POST",{action:"event",sessionId,event:{type:screenEnded?"desktop-screen-share-ended":"desktop-monitor-stopped",detail:timeExpired?"Teacher-set time limit reached; timestamped screen evidence finalized automatically.":"Student stopped desktop monitoring and submitted with screen recording and timestamped screenshots."}});
    const result=await api(API,"POST",{action:"submit",sessionId,note:timeExpired?"Teacher-set time limit reached. Automatically submitted with timestamped screen snapshots and activity evidence.":"Submitted from Study Engine PC Monitor with student screen recording, timestamped screenshots and foreground application events."});
    sessionId = null; $("connection").textContent = "Submission complete"; show("donePanel"); message(result.gradingStatus==="complete"?"Your work was submitted and Gemini completed a provisional mark. Your teacher must approve the final result.":result.gradingStatus==="failed"?"Your work was submitted, but Gemini marking needs a teacher retry: "+(result.gradingError||"unknown error"):result.gradingStatus==="in-progress"?"Your work was submitted. Gemini is marking in the background; your teacher will see the result when ready.":"Your practical work has been submitted.",false);
  } catch (error) {
    message("Submission is not confirmed: "+error.message+". Keep this app open and retry.");
    $("submitExam").disabled = false; $("submitExam").textContent = "Retry submission"; stopping = false;
  }
}
$("submitExam").addEventListener("click",()=>void stopAndSubmit(false));
$("evidenceFile").addEventListener("change",async event=>{
  const file=event.target.files?.[0]; if(!file||!sessionId)return;
  if(file.size>20*1024*1024){message("Maximum evidence file size is 20 MB.");return;}
  try { await upload("evidence-file",file,file.name); message("Uploaded "+file.name,false); }
  catch(error){message(error.message);}
  event.target.value="";
});
$("backHome").addEventListener("click",async()=>{stopping=false;chosenTask=null;show("tasksPanel");await loadTasks();});
$("viewResults").addEventListener("click",()=>void window.studyMonitor.openExternal("https://study-engine-w4fq.onrender.com/practical"));
$("logoutButton").addEventListener("click",async()=>{await window.studyMonitor.logout();sessionId=null;show("loginPanel");$("connection").textContent="Not connected";message("Signed out.",false);});
$("websiteLink").addEventListener("click",event=>{event.preventDefault();void window.studyMonitor.openExternal("https://mugisha-aime-kevin.web.app/");});