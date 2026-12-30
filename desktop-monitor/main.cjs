const { app, BrowserWindow, ipcMain, desktopCapturer, session, shell, Menu, dialog, screen, Notification } = require("electron");
const path = require("node:path");
const { execFile } = require("node:child_process");

const API_BASE = "https://study-engine-w4fq.onrender.com";
const WEBSITE_URL = "https://study-engine-w4fq.onrender.com/";
let mainWindow;
let monitorWindow;
let selectedScreenId = "";
let selectedDisplayId = "";
let overlayFrameWindow = null;
let overlayControlWindow = null;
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
function closeMonitorOverlay() {
  for (const win of [overlayFrameWindow, overlayControlWindow]) {
    if (win && !win.isDestroyed()) win.close();
  }
  overlayFrameWindow = null;
  overlayControlWindow = null;
}

function showMonitorOverlay() {
  closeMonitorOverlay();
  const display = screen.getAllDisplays().find(item => String(item.id) === String(selectedDisplayId)) || screen.getPrimaryDisplay();
  const { x, y, width, height } = display.bounds;
  overlayFrameWindow = new BrowserWindow({
    x, y, width, height, frame: false, transparent: true, backgroundColor: "#00000000",
    alwaysOnTop: true, skipTaskbar: true, focusable: false, resizable: false,
    movable: false, hasShadow: false, fullscreenable: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  overlayFrameWindow.setIgnoreMouseEvents(true, { forward: true });
  overlayFrameWindow.setAlwaysOnTop(true, "screen-saver");
  overlayFrameWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayFrameWindow.loadFile(path.join(__dirname, "renderer", "overlay-frame.html"));
  overlayFrameWindow.once("ready-to-show", () => overlayFrameWindow?.showInactive());

  const controlWidth = 310, controlHeight = 76, margin = 22;
  overlayControlWindow = new BrowserWindow({
    x: Math.max(x + margin, x + width - controlWidth - margin),
    y: Math.max(y + margin, y + height - controlHeight - margin),
    width: controlWidth, height: controlHeight, frame: false, transparent: true,
    backgroundColor: "#00000000", alwaysOnTop: true, skipTaskbar: true,
    resizable: false, movable: false, hasShadow: false, fullscreenable: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  overlayControlWindow.setAlwaysOnTop(true, "screen-saver");
  overlayControlWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayControlWindow.loadFile(path.join(__dirname, "renderer", "overlay-control.html"));
  overlayControlWindow.once("ready-to-show", () => overlayControlWindow?.showInactive());
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440, height: 920, minWidth: 900, minHeight: 650,
    title: "SkillTrack Rwanda · Study Engine", backgroundColor: "#141416",
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  // Keep secure public websites (including RTB) inside the desktop app so
  // students can complete browser-navigation practical tasks without being
  // forced into a separate browser window. Electron runs remote pages with
  // sandboxing, context isolation and Node integration disabled.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) {
      mainWindow?.loadURL(url).catch(error => console.warn("[desktop] external page load failed", error.message));
    }
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!/^https:\/\//i.test(url)) {
      event.preventDefault();
      return;
    }
    // Allow the Study Engine site and secure public task destinations such as
    // https://www.rtb.gov.rw to load in the same app window.
  });
  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, _validatedURL, isMainFrame) => {
    if (isMainFrame && errorCode !== -3 && mainWindow && !mainWindow.isDestroyed()) {
      console.warn("[desktop] website could not be loaded", errorCode, errorDescription);
      mainWindow.loadFile(path.join(__dirname, "renderer", "offline.html")).catch(() => {});
    }
  });
  mainWindow.loadURL(WEBSITE_URL).catch((error) => {
    console.warn("[desktop] initial website load failed", error.message);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.loadFile(path.join(__dirname, "renderer", "offline.html")).catch(() => {});
  });
  mainWindow.on("closed", () => { mainWindow = null; });
}

function createMonitorWindow() {
  if (monitorWindow && !monitorWindow.isDestroyed()) {
    monitorWindow.show();
    monitorWindow.focus();
    return;
  }
  monitorWindow = new BrowserWindow({
    width: 1050, height: 820, minWidth: 760, minHeight: 620,
    title: "Study Engine · Practical Assessment Monitor", backgroundColor: "#10151f",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  monitorWindow.loadFile(path.join(__dirname, "renderer", "index.html"));
  monitorWindow.on("closed", () => { monitorWindow = null; });
}

function installApplicationMenu() {
  const template = [
    { label: "Study Engine", submenu: [
      { label: "Open Study Engine Home", click: () => mainWindow?.loadURL(WEBSITE_URL) },
      { label: "Practical Assessment Monitor", accelerator: "Ctrl+Shift+M", click: createMonitorWindow },
      { type: "separator" },
      { role: "quit" }
    ]},
    { label: "View", submenu: [
      { role: "reload" }, { role: "forceReload" }, { role: "toggleDevTools" },
      { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" },
      { type: "separator" }, { role: "togglefullscreen" }
    ]}
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
app.whenReady().then(() => {
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: { width: 0, height: 0 }
      });
      if (!sources.length) return callback(null);

      // The native monitor companion has its own explicit display-selection
      // screen. Keep using that exact selection for its recording workflow.
      if (request.frame?.url?.startsWith("file://")) {
        const selected = sources.find(item => item.id === selectedScreenId);
        return callback(selected ? { video: selected } : null);
      }

      // The live website runs inside this Electron app too. Do not silently
      // deny its getDisplayMedia() request: show a native, explicit screen
      // picker so browser-based practical exams can record the chosen display.
      const buttons = [...sources.map(source => source.name), "Cancel"];
      const choice = await dialog.showMessageBox(mainWindow, {
        type: "question",
        title: "Study Engine · Choose screen to share",
        message: "Choose the entire screen for this practical examination.",
        detail: "Screen recording starts only after you choose a display. Select Cancel to return without recording.",
        buttons,
        cancelId: buttons.length - 1,
        defaultId: 0,
        noLink: true
      });
      if (choice.response < sources.length) {
        return callback({ video: sources[choice.response] });
      }
      return callback(null);
    } catch {
      callback(null);
    }
  });
  app.setName("SkillTrack Rwanda");
  installApplicationMenu();
  createWindow();
  app.on("activate", () => { if (!mainWindow || mainWindow.isDestroyed()) createWindow(); });
});
app.on("before-quit", closeMonitorOverlay);
app.on("window-all-closed", () => {
  sessionCookie = "";
  if (process.platform !== "darwin") app.quit();
});

ipcMain.handle("monitor:notify", async (_event, payload) => {
  const title = String(payload?.title || "Study Engine").slice(0, 120);
  const body = String(payload?.body || "You have a new update.").slice(0, 500);
  if (!Notification.isSupported()) return false;
  const notification = new Notification({ title, body, silent: false });
  notification.on("click", () => { if (mainWindow && !mainWindow.isDestroyed()) { mainWindow.show(); mainWindow.focus(); } });
  notification.show();
  return true;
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
  const selected = sources.find(source => source.id === id);
  if (!selected) throw new Error("The selected screen is no longer available.");
  selectedScreenId = id;
  selectedDisplayId = String(selected.display_id || "");
  return true;
});
ipcMain.handle("monitor:overlay-show", async () => {
  if (!selectedScreenId) throw new Error("Select the screen to monitor before starting the exam.");
  showMonitorOverlay();
  return true;
});
ipcMain.handle("monitor:overlay-hide", async () => {
  closeMonitorOverlay();
  return true;
});
ipcMain.on("monitor:overlay-stop-submit", () => {
  if (monitorWindow && !monitorWindow.isDestroyed()) monitorWindow.webContents.send("monitor:stop-submit");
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
        "$sig = '" + signature + "'",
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
ipcMain.handle("monitor:logout", async () => { sessionCookie = ""; selectedScreenId = ""; selectedDisplayId = ""; closeMonitorOverlay(); return true; });
ipcMain.handle("monitor:open-external", async (_event, url) => {
  if (typeof url !== "string" || !/^https:\/\//i.test(url)) throw new Error("Only secure web links can be opened.");
  await shell.openExternal(url);
  return true;
});