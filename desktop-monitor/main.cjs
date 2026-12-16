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
ipcMain.handle("monitor:active-app", async () => {
  if (process.platform !== "win32") return { name: "Unknown", process: "unknown" };
  const script = [
    "$sig = '[DllImport(\"user32.dll\")] public static extern IntPtr GetForegroundWindow(); [DllImport(\"user32.dll\", CharSet=CharSet.Auto)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder text, int count); [DllImport(\"user32.dll\")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);'",
    "Add-Type -MemberDefinition $sig -Name Native -Namespace StudyEngine",
    "$hwnd = [StudyEngine.Native]::GetForegroundWindow()",
    "$title = New-Object System.Text.StringBuilder 512",
    "[void][StudyEngine.Native]::GetWindowText($hwnd, $title, $title.Capacity)",
    "[uint32]$pid = 0",
    "[void][StudyEngine.Native]::GetWindowThreadProcessId($hwnd, [ref]$pid)",
    "$proc = Get-Process -Id $pid -ErrorAction SilentlyContinue",
    "[pscustomobject]@{ name = $proc.ProcessName; process = $proc.ProcessName; title = $title.ToString() } | ConvertTo-Json -Compress"
  ].join("; ");
  return new Promise(resolve => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      timeout: 5000, windowsHide: true, maxBuffer: 4096
    }, (_error, stdout) => {
      try {
        const result = JSON.parse(stdout.trim());
        resolve({
          name: String(result.name || "Unknown").slice(0, 80),
          process: String(result.process || "unknown").slice(0, 80),
          title: String(result.title || "").slice(0, 120)
        });
      } catch { resolve({ name: "Unknown", process: "unknown", title: "" }); }
    });
  });
});
ipcMain.handle("monitor:logout", async () => { sessionCookie = ""; selectedScreenId = ""; return true; });
ipcMain.handle("monitor:open-external", async (_event, url) => {
  if (typeof url !== "string" || !/^https:\/\//i.test(url)) throw new Error("Only secure web links can be opened.");
  await shell.openExternal(url);
  return true;
});