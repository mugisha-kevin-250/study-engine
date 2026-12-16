const { app, BrowserWindow, ipcMain, desktopCapturer, session, shell } = require("electron");
const path = require("node:path");
const { execFile } = require("node:child_process");

const API_BASE = "https://study-engine-w4fq.onrender.com";
let mainWindow;
let selectedScreenId = "";
let sessionCookie = "";

function apiUrl(route) {
  if (!route.startsWith("/api/practical")) throw new Error("Only Study Engine practical API routes are allowed.");
  return API_BASE + route;
}
async function apiRequest(route, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (sessionCookie) headers.Cookie = sessionCookie;
  const response = await fetch(apiUrl(route), {
    method: options.method || "GET", headers, body: options.body,
    redirect: "error", cache: "no-store"
  });
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) sessionCookie = setCookie.split(";")[0];
  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await response.json() : { error: await response.text() };
  if (!response.ok) throw new Error(data.error || ("Study Engine returned HTTP " + response.status));
  return data;
}
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1050, height: 760, minWidth: 760, minHeight: 620,
    title: "Study Engine PC Monitor", backgroundColor: "#10151f",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));
}
app.whenReady().then(() => {
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } });
      const source = sources.find(item => item.id === selectedScreenId);
      callback(source ? { video: source } : {});
    } catch { callback({}); }
  });
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => {
  sessionCookie = "";
  if (process.platform !== "darwin") app.quit();
});

ipcMain.handle("monitor:login", async (_event, credentials) => {
  sessionCookie = "";
  return apiRequest("/api/practical/desktop", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "login", identifier: credentials.identifier, password: credentials.password })
  });
});
ipcMain.handle("monitor:api", async (_event, request) => {
  const method = request.method || "GET";
  return apiRequest(request.path, {
    method,
    headers: method === "POST" ? { "Content-Type": "application/json" } : {},
    body: method === "POST" ? JSON.stringify(request.body || {}) : undefined
  });
});
ipcMain.handle("monitor:screens", async () => {
  const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 240, height: 140 } });
  return sources.map(source => ({ id: source.id, name: source.name, thumbnail: source.thumbnail.toDataURL() }));
});
ipcMain.handle("monitor:select-screen", async (_event, id) => {
  const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } });
  if (!sources.some(source => source.id === id)) throw new Error("The selected screen is no longer available.");
  selectedScreenId = id;
  return true;
});
ipcMain.handle("monitor:upload", async (_event, payload) => {
  if (!sessionCookie) throw new Error("Your desktop session has expired. Sign in again.");
  const form = new FormData();
  form.append("action", payload.action);
  form.append("sessionId", payload.sessionId);
  const bytes = Buffer.from(payload.bytes);
  form.append("file", new Blob([bytes], { type: payload.contentType || "application/octet-stream" }), payload.filename);
  return apiRequest("/api/practical", { method: "POST", body: form });
});
function runCommand(command, args, timeout = 5000) {
  return new Promise(resolve => execFile(command, args, { timeout, windowsHide: true, maxBuffer: 4096 }, (_error, stdout) => resolve(String(stdout || "").trim())));
}
ipcMain.handle("monitor:active-app", async () => {
  try {
    let name = "Unknown", processName = "unknown";
    if (process.platform === "win32") {
      const signature = '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);';
      const script = [
        "$sig = '" + signature + "'"
        "Add-Type -MemberDefinition $sig -Name Native -Namespace StudyEngine",
        "Add-Type -MemberDefinition $sig -Name Native -Namespace StudyEngine",
        "$hwnd = [StudyEngine.Native]::GetForegroundWindow()",
        "[uint32]$processId = 0",
        "[void][StudyEngine.Native]::GetWindowThreadProcessId($hwnd, [ref]$processId)",
        "$proc = Get-Process -Id $processId -ErrorAction SilentlyContinue",
        "if ($proc) { $proc.ProcessName }"
      ].join("; ");
      name = await runCommand("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script]);
      processName = name;
    } else if (process.platform === "darwin") {
      name = await runCommand("osascript", ["-e", 'tell application "System Events" to get name of first application process whose frontmost is true']);
      processName = name;
    } else if (process.platform === "linux") {
      const activeWindow = await runCommand("xprop", ["-root", "_NET_ACTIVE_WINDOW"]);
      const windowId = activeWindow.match(/0x[0-9a-f]+/i)?.[0] || "";
      if (windowId && windowId !== "0x0") {
        const windowInfo = await runCommand("xprop", ["-id", windowId, "_NET_WM_PID"]);
        const pid = Number(windowInfo.match(/=\\s*(\\d+)/)?.[1] || 0);
        if (Number.isInteger(pid) && pid > 0) {
          name = await runCommand("ps", ["-p", String(pid), "-o", "comm="]);
          processName = name;
        }
      }
    }
    name = String(name || "Unknown").split(/[\\/]/).pop().slice(0, 80);
    processName = String(processName || name || "unknown").split(/[\\/]/).pop().slice(0, 80);
    return { name, process: processName, platform: process.platform };
  } catch {
    return { name: "Unknown", process: "unknown", platform: process.platform };
  }
});
ipcMain.handle("monitor:logout", async () => { sessionCookie = ""; selectedScreenId = ""; return true; });
ipcMain.handle("monitor:open-external", async (_event, url) => {
  if (typeof url !== "string" || !/^https:\/\//i.test(url)) throw new Error("Only secure web links can be opened.");
  await shell.openExternal(url);
  return true;
});