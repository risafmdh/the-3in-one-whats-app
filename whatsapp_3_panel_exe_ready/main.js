const { app, BrowserWindow, BrowserView, Menu, ipcMain, shell } = require("electron");
const fs = require("fs");
const path = require("path");

let mainWindow;
let views = [];
let borderViews = [];
let currentMode = "home";
let isUnlocked = false;

const WHATSAPP_URL = "https://web.whatsapp.com/";
const CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
  "AppleWebKit/537.36 (KHTML, like Gecko) " +
  "Chrome/126.0.0.0 Safari/537.36";

const PANEL_COLORS = ["#25d366", "#3b82f6", "#f59e0b"];
const PANEL_NAMES = ["WhatsApp 1", "WhatsApp 2", "WhatsApp 3"];

let logDir;
let logFile;

app.commandLine.appendSwitch("disable-features", "UserAgentClientHint");

function getAppBasePath() {
  if (app.isPackaged) {
    return path.dirname(app.getPath("exe"));
  }
  return __dirname;
}

function getConfigPath() {
  return path.join(getAppBasePath(), "config.json");
}

function readConfig() {
  const configPath = getConfigPath();

  try {
    if (!fs.existsSync(configPath)) {
      fs.writeFileSync(configPath, JSON.stringify({ appPassword: "riasf" }, null, 2), "utf8");
    }

    const raw = fs.readFileSync(configPath, "utf8");
    return JSON.parse(raw);
  } catch (err) {
    return { appPassword: "riasf" };
  }
}

function setupLogs() {
  logDir = path.join(getAppBasePath(), "logs");
  logFile = path.join(logDir, "app.log");

  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }

  logEvent("APP_START", "Application started");
}

function logEvent(type, message) {
  try {
    const line = `[${new Date().toISOString()}] ${type}: ${message}\n`;
    fs.appendFileSync(logFile, line, "utf8");
    console.log(line.trim());
  } catch (err) {
    console.error("Could not write log:", err);
  }
}

function createView(sessionName, panelIndex) {
  const view = new BrowserView({
    webPreferences: {
      partition: `persist:${sessionName}`,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true
    }
  });

  view.webContents.setUserAgent(CHROME_UA);

  view.webContents.setWindowOpenHandler(({ url }) => {
    logEvent("OPEN_EXTERNAL", `${PANEL_NAMES[panelIndex]} opened external URL: ${url}`);
    shell.openExternal(url);
    return { action: "deny" };
  });

  view.webContents.on("did-start-loading", () => {
    logEvent("PANEL_LOADING", `${PANEL_NAMES[panelIndex]} started loading`);
  });

  view.webContents.on("did-finish-load", () => {
    logEvent("PANEL_LOADED", `${PANEL_NAMES[panelIndex]} loaded`);
  });

  view.webContents.on("did-fail-load", (event, errorCode, errorDescription) => {
    logEvent("PANEL_LOAD_FAILED", `${PANEL_NAMES[panelIndex]} failed: ${errorCode} ${errorDescription}`);
  });

  view.webContents.loadURL(WHATSAPP_URL, { userAgent: CHROME_UA });
  return view;
}

function createBorderView(panelIndex) {
  const border = new BrowserView({
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  const html = `
    <!DOCTYPE html>
    <html>
      <body style="margin:0;background:${PANEL_COLORS[panelIndex]};overflow:hidden;"></body>
    </html>
  `;

  border.webContents.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
  return border;
}

function createWhatsAppPanels() {
  if (views.length === 3) return;

  views = [
    createView("whatsapp_panel_1_riasf", 0),
    createView("whatsapp_panel_2_riasf", 1),
    createView("whatsapp_panel_3_riasf", 2)
  ];

  borderViews = [
    createBorderView(0),
    createBorderView(1),
    createBorderView(2)
  ];

  for (let i = 0; i < 3; i++) {
    mainWindow.addBrowserView(borderViews[i]);
    mainWindow.addBrowserView(views[i]);
  }

  setTimeout(() => {
    layoutViews();
    sendModeToToolbar();
  }, 500);
}

function removeWhatsAppPanels() {
  for (const view of views) {
    try { mainWindow.removeBrowserView(view); } catch (err) {}
  }

  for (const border of borderViews) {
    try { mainWindow.removeBrowserView(border); } catch (err) {}
  }

  views = [];
  borderViews = [];
}

function setPanelBounds(view, border, bounds) {
  const borderSize = 5;

  border.setBounds({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height
  });

  view.setBounds({
    x: bounds.x + borderSize,
    y: bounds.y + borderSize,
    width: Math.max(0, bounds.width - borderSize * 2),
    height: Math.max(0, bounds.height - borderSize * 2)
  });
}

function setBoundsForHome(width, height, toolbarHeight) {
  const panelWidth = Math.floor(width / 3);

  const bounds = [
    { x: 0, y: toolbarHeight, width: panelWidth, height },
    { x: panelWidth, y: toolbarHeight, width: panelWidth, height },
    { x: panelWidth * 2, y: toolbarHeight, width: width - panelWidth * 2, height }
  ];

  for (let i = 0; i < 3; i++) {
    setPanelBounds(views[i], borderViews[i], bounds[i]);
  }
}

function setBoundsForFocus(focusIndex, width, height, toolbarHeight) {
  const bigWidth = Math.floor(width * 0.8);
  const smallTotal = width - bigWidth;
  const smallWidth = Math.floor(smallTotal / 2);

  let bounds;

  if (focusIndex === 0) {
    bounds = [
      { x: 0, y: toolbarHeight, width: bigWidth, height },
      { x: bigWidth, y: toolbarHeight, width: smallWidth, height },
      { x: bigWidth + smallWidth, y: toolbarHeight, width: width - bigWidth - smallWidth, height }
    ];
  }

  if (focusIndex === 1) {
    bounds = [
      { x: 0, y: toolbarHeight, width: smallWidth, height },
      { x: smallWidth, y: toolbarHeight, width: bigWidth, height },
      { x: smallWidth + bigWidth, y: toolbarHeight, width: width - smallWidth - bigWidth, height }
    ];
  }

  if (focusIndex === 2) {
    bounds = [
      { x: 0, y: toolbarHeight, width: smallWidth, height },
      { x: smallWidth, y: toolbarHeight, width: width - smallWidth - bigWidth, height },
      { x: width - bigWidth, y: toolbarHeight, width: bigWidth, height }
    ];
  }

  for (let i = 0; i < 3; i++) {
    setPanelBounds(views[i], borderViews[i], bounds[i]);
  }
}

function layoutViews() {
  if (!isUnlocked) return;
  if (!mainWindow || views.length !== 3 || borderViews.length !== 3) return;

  const bounds = mainWindow.getContentBounds();
  const toolbarHeight = 64;
  const width = bounds.width;
  const height = bounds.height - toolbarHeight;

  if (currentMode === "home") setBoundsForHome(width, height, toolbarHeight);
  if (currentMode === "focus1") setBoundsForFocus(0, width, height, toolbarHeight);
  if (currentMode === "focus2") setBoundsForFocus(1, width, height, toolbarHeight);
  if (currentMode === "focus3") setBoundsForFocus(2, width, height, toolbarHeight);
}

function sendModeToToolbar() {
  if (mainWindow) {
    mainWindow.webContents.send("mode-changed", currentMode);
  }
}

function setMode(mode) {
  if (!isUnlocked) return;
  if (!["home", "focus1", "focus2", "focus3"].includes(mode)) return;

  currentMode = mode;
  layoutViews();
  sendModeToToolbar();
  logEvent("LAYOUT_CHANGE", `Changed layout to ${mode}`);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    title: "WhatsApp 3 Panel Viewer",
    backgroundColor: "#0b141a",
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, "lock.html"));

  mainWindow.on("resize", layoutViews);
  mainWindow.on("maximize", layoutViews);
  mainWindow.on("restore", layoutViews);
  mainWindow.on("close", () => logEvent("APP_CLOSE", "Application closed"));

  const menu = Menu.buildFromTemplate([
    {
      label: "Layout",
      submenu: [
        { label: "Home", click: () => setMode("home") },
        { label: "WhatsApp 1", click: () => setMode("focus1") },
        { label: "WhatsApp 2", click: () => setMode("focus2") },
        { label: "WhatsApp 3", click: () => setMode("focus3") }
      ]
    },
    {
      label: "App",
      submenu: [
        {
          label: "Lock App",
          click: () => {
            logEvent("APP_LOCKED", "User locked the app");
            isUnlocked = false;
            removeWhatsAppPanels();
            mainWindow.loadFile(path.join(__dirname, "lock.html"));
          }
        },
        {
          label: "Reload All",
          click: () => {
            if (!isUnlocked) return;
            logEvent("RELOAD_ALL", "Reload all panels");
            views.forEach(v => v.webContents.reloadIgnoringCache());
          }
        },
        {
          label: "Open Logs",
          click: () => {
            logEvent("OPEN_LOGS", "User opened logs folder");
            shell.openPath(logDir);
          }
        },
        { type: "separator" },
        { label: "Quit", click: () => app.quit() }
      ]
    }
  ]);

  Menu.setApplicationMenu(menu);
}

ipcMain.handle("check-password", async (event, password) => {
  const config = readConfig();
  const correctPassword = String(config.appPassword || "riasf");

  if (String(password) === correctPassword) {
    isUnlocked = true;
    logEvent("LOGIN_SUCCESS", "App unlocked successfully");

    await mainWindow.loadFile(path.join(__dirname, "toolbar.html"));
    createWhatsAppPanels();

    return { ok: true };
  }

  logEvent("LOGIN_FAILED", "Wrong password entered");
  return { ok: false, error: "Wrong password" };
});

ipcMain.on("set-mode", (event, mode) => setMode(mode));

ipcMain.on("open-logs", () => {
  logEvent("OPEN_LOGS", "User opened logs folder");
  shell.openPath(logDir);
});

ipcMain.on("lock-app", () => {
  logEvent("APP_LOCKED", "User locked the app");
  isUnlocked = false;
  removeWhatsAppPanels();
  mainWindow.loadFile(path.join(__dirname, "lock.html"));
});

app.whenReady().then(() => {
  setupLogs();
  createWindow();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
