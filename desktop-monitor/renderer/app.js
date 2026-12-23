const API = "/api/practical";
const $ = id => document.getElementById(id);
const panels = ["loginPanel","tasksPanel","consentPanel","screenPanel","activePanel","donePanel"];
let tasks = [], chosenTask = null, sessionId = null, stream = null;
let selectedScreen = null, snapshotTimer = null, appTimer = null, startedAt = 0, deadlineAt = 0, clockTimer = null;
let liveFrameBusy = false, snapshotCount = 0, lastApp = "", stopping = false, busyCount = 0;
function beginBusy(title = "Please wait…", detail = "Working securely") { busyCount++; $("appBusyTitle").textContent = title; $("appBusyDetail").textContent = detail; $("appBusy").classList.remove("hidden"); }
function endBusy() { busyCount = Math.max(0, busyCount - 1); if (!busyCount) $("appBusy").classList.add("hidden"); }

function show(panel) { panels.forEach(id => $(id).classList.toggle("hidden", id !== panel)); }
function message(text, error = true) { $("message").textContent = text || ""; $("message").style.color = error ? "#ffcf8c" : "#8cf0bd"; }
async function api(path, method = "GET", body) { beginBusy("Connecting…", "Loading secure assessment data"); try { return await window.studyMonitor.api({ path, method, body }); } finally { endBusy(); } }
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
  beginBusy("Signing in…", "Verifying your student account");
  const button = $("loginButton"); button.disabled = true; button.textContent = "Signing in…";
  try {
    const result = await window.studyMonitor.login({ identifier: $("identifier").value.trim(), password: $("password").value });
    $("password").value = ""; $("studentName").textContent = result.student.fullName || "Your practical tasks";
    $("connection").textContent = "Connected securely"; show("tasksPanel"); await loadTasks();
  } catch (error) { message(error.message || "Sign-in failed."); }
  finally { button.disabled = false; button.textContent = "Sign in"; endBusy(); }
});
$("consentCheck").addEventListener("change", () => { $("continueScreens").disabled = !$("consentCheck").checked; });
$("continueScreens").addEventListener("click", async () => {
  beginBusy("Finding displays…", "Preparing secure screen selection");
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
  finally { endBusy(); }
});
$("backTasks").addEventListener("click", () => show("tasksPanel"));
$("backConsent").addEventListener("click", () => show("consentPanel"));
async function sendLiveFrame(preview) {
  if (!preview.videoWidth || !sessionId || liveFrameBusy || stopping) return;
  liveFrameBusy = true;
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1600 / preview.videoWidth);
    canvas.width = Math.round(preview.videoWidth * scale);
    canvas.height = Math.round(preview.videoHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Screen frame could not be prepared.");
    context.drawImage(preview, 0, 0, canvas.width, canvas.height);
    const frame = canvas.toDataURL("image/jpeg", 0.48);
    const result = await api("/api/practical/live", "POST", { action: "frame", sessionId, frame });
    snapshotCount++;
    $("segmentCount").textContent = String(snapshotCount);
    $("uploadNotice").textContent = "Gemini is observing your live screen. Current provisional mark: " + Number(result.score).toFixed(1) + "/100. " + (result.progress || "");
    $("recordStatus").textContent = "Gemini live assessment";
  } catch (error) {
    $("uploadNotice").textContent = "Live assessment connection interrupted: " + error.message + ". Monitoring will retry on the next live frame.";
  } finally {
    liveFrameBusy = false;
  }
}
$("startMonitoring").addEventListener("click", async () => {
  const button = $("startMonitoring"); button.disabled = true; button.textContent = "Starting…"; beginBusy("Starting monitoring…", "Requesting screen permission and connecting to Gemini");
  try {
    await window.studyMonitor.selectScreen(selectedScreen.id);
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 12 }, audio: false });
    const started = await api(API, "POST", { action: "start-session", taskId: chosenTask._id, rulesAcknowledged: true, monitorSource: "desktop", monitorPlatform: window.studyMonitor.platform });
    sessionId = started.sessionId;
    deadlineAt = new Date(started.deadlineAt).getTime();
    const preview = document.createElement("video"); preview.muted = true; preview.srcObject = stream; await preview.play();
    const snapshot = () => { void sendLiveFrame(preview); };
    snapshot();
    snapshotTimer = setInterval(snapshot, 10000);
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
    await window.studyMonitor.showOverlay();
    $("connection").textContent = "Exam monitoring"; message("Live screen monitoring is active. Visual frames are sent transiently to Gemini for ongoing assessment; no screenshot or screen video files are saved.",false);
  } catch (error) {
    if (stream) stream.getTracks().forEach(track=>track.stop());
    if (sessionId) { try { await api(API,"POST",{action:"event",sessionId,event:{type:"desktop-monitor-start-failed",detail:String(error.message||error).slice(0,180)}}); } catch {} }
    sessionId = null; message(error.message || "Could not start monitoring."); button.disabled = false;
  } finally { button.textContent = "Start monitoring"; endBusy(); }
});
async function stopAndSubmit(screenEnded = false, timeExpired = false) {
  if (stopping || !sessionId) return; stopping = true;
  $("submitExam").disabled = true; $("submitExam").textContent = "Finalizing Gemini mark…"; beginBusy("Finalizing assessment…", "Waiting for Gemini to calculate your final mark");
  try {
    if (snapshotTimer) clearInterval(snapshotTimer); if (appTimer) clearInterval(appTimer); if (clockTimer) clearInterval(clockTimer);
    if (stream) stream.getTracks().forEach(track=>track.stop());
    await api(API,"POST",{action:"event",sessionId,event:{type:screenEnded?"desktop-screen-share-ended":"desktop-monitor-stopped",detail:timeExpired?"Teacher-set time limit reached; Gemini live assessment finalized automatically.":"Student stopped live screen monitoring after Gemini had assessed the work."}});
    if (liveFrameBusy) await new Promise(resolve => { const wait = setInterval(() => { if (!liveFrameBusy) { clearInterval(wait); resolve(); } }, 200); });
    const result=await api("/api/practical/live","POST",{action:"finish",sessionId});
    sessionId = null; await window.studyMonitor.hideOverlay(); $("connection").textContent = "Assessment marked"; show("donePanel");
    $("donePanel").querySelector("p").textContent = "Gemini completed the automatic live assessment. Your provisional final score is " + Number(result.score).toFixed(1) + "/100. Your teacher can review the assessment feedback."; 
    message("Gemini completed your automatic assessment: " + Number(result.score).toFixed(1) + "/100.",false);
  } catch (error) {
    message("Submission is not confirmed: "+error.message+". Keep this app open and retry.");
    $("submitExam").disabled = false; $("submitExam").textContent = "Retry submission"; stopping = false;
  } finally { endBusy(); }
}
$("submitExam").addEventListener("click",()=>void stopAndSubmit(false));
window.studyMonitor.onStopSubmit(() => { void stopAndSubmit(false); });
$("evidenceFile").addEventListener("change",async event=>{
  const file=event.target.files?.[0]; if(!file||!sessionId)return;
  if(file.size>20*1024*1024){message("Maximum evidence file size is 20 MB.");return;}
  beginBusy("Uploading evidence…", "Sending the file securely");
  try { await window.studyMonitor.upload({ action:"evidence-file", sessionId, filename:file.name, contentType:file.type, bytes:new Uint8Array(await file.arrayBuffer()) }); message("Uploaded "+file.name,false); }
  catch(error){message(error.message);}
  finally { endBusy(); }
  event.target.value="";
});
$("backHome").addEventListener("click",async()=>{stopping=false;chosenTask=null;show("tasksPanel");await loadTasks();});
$("viewResults").addEventListener("click",()=>void window.studyMonitor.openExternal("https://study-engine-w4fq.onrender.com/practical"));
$("logoutButton").addEventListener("click",async()=>{beginBusy("Signing out…","Closing your student session");try{await window.studyMonitor.logout();sessionId=null;show("loginPanel");$("connection").textContent="Not connected";message("Signed out.",false);}catch(error){message(error.message||"Could not sign out.");}finally{endBusy();}});
$("websiteLink").addEventListener("click",event=>{event.preventDefault();void window.studyMonitor.openExternal("https://mugisha-aime-kevin.web.app/");});