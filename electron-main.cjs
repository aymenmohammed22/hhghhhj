// artifacts/pos-system/src/main/main.js
var { app, BrowserWindow, ipcMain, shell, dialog, utilityProcess, session } = require("electron");
var path = require("path");
var fs = require("fs");
var http = require("http");
var net = require("net");
var { spawn, execFileSync } = require("child_process");
var gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.exit(0);
  process.exit(0);
} else {
  let getLogFilePath = function() {
    if (!backendState.logFile && app && typeof app.getPath === "function") {
      try {
        backendState.logFile = path.join(app.getPath("userData"), "omnisystem_backend.log");
      } catch {
      }
    }
    return backendState.logFile;
  }, logBackend = function(line, reset = false) {
    try {
      const logPath = getLogFilePath();
      if (!logPath) return;
      fs.mkdirSync(path.dirname(logPath), { recursive: true });
      const entry = `[${(/* @__PURE__ */ new Date()).toISOString()}] ${line}
`;
      if (reset) {
        fs.writeFileSync(logPath, entry, "utf8");
      } else {
        fs.appendFileSync(logPath, entry, "utf8");
      }
    } catch {
    }
  }, resolvePreloadPath = function() {
    const appRoot = typeof app.getAppPath === "function" ? app.getAppPath() : __dirname;
    const unpackedAppRoot = appRoot.includes(".asar") ? appRoot.replace(/\.asar([\\/]?)/, ".asar.unpacked$1") : appRoot;
    const preloadCandidates = [
      path.join(unpackedAppRoot, "preload.cjs"),
      path.join(__dirname, "preload.cjs"),
      path.join(appRoot, "preload.cjs"),
      path.join(process.resourcesPath || "", "app.asar.unpacked", "preload.cjs"),
      path.join(process.resourcesPath || "", "app", "preload.cjs"),
      path.join(process.resourcesPath || "", "preload.cjs"),
      path.join(process.cwd(), "preload.cjs")
    ];
    return preloadCandidates.find((p) => {
      try {
        return fs.existsSync(p);
      } catch {
        return false;
      }
    }) || path.join(__dirname, "preload.cjs");
  }, resolveAppIcon = function() {
    const appRoot = typeof app.getAppPath === "function" ? app.getAppPath() : __dirname;
    const unpackedAppRoot = appRoot.includes(".asar") ? appRoot.replace(/\.asar([\\/]?)/, ".asar.unpacked$1") : appRoot;
    const iconCandidates = [
      path.join(unpackedAppRoot, "public", "omnisystem-logo.ico"),
      path.join(appRoot, "public", "omnisystem-logo.ico"),
      path.join(process.resourcesPath || "", "app.asar.unpacked", "public", "omnisystem-logo.ico"),
      path.join(process.cwd(), "public", "omnisystem-logo.ico")
    ];
    return iconCandidates.find((p) => {
      try {
        return fs.existsSync(p);
      } catch {
        return false;
      }
    });
  }, terminateBackendSync = function() {
    if (inProcessServerModule && typeof inProcessServerModule.stopServer === "function") {
      try {
        inProcessServerModule.stopServer().catch(() => {
        });
      } catch {
      }
      inProcessServerModule = null;
    }
    const proc = backendProcess;
    backendProcess = null;
    if (!proc) return;
    const pid = proc.pid;
    try {
      if (typeof proc.kill === "function") {
        proc.kill("SIGTERM");
      }
    } catch {
    }
    if (process.platform === "win32" && pid) {
      setTimeout(() => {
        try {
          execFileSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
        } catch {
        }
      }, 350).unref?.();
    }
  }, setupDatabase = function() {
    try {
      const userDataPath = app.getPath("userData");
      const dbDir = path.join(userDataPath, "omnisystem_v2_data");
      const dbPath = path.join(dbDir, "omnisystem_pro_v2.db");
      if (!fs.existsSync(dbDir)) {
        fs.mkdirSync(dbDir, { recursive: true });
      }
      let isFreshInstall = false;
      if (!fs.existsSync(dbPath) || fs.existsSync(dbPath) && fs.statSync(dbPath).size === 0) {
        isFreshInstall = true;
        const appRoot = typeof app.getAppPath === "function" ? app.getAppPath() : __dirname;
        const unpackedAppRoot = appRoot.includes(".asar") ? appRoot.replace(/\.asar([\\/]?)/, ".asar.unpacked$1") : appRoot;
        const resPath = process.resourcesPath || "";
        const execDir = path.dirname(process.execPath || "");
        const seedCandidates = [
          path.join(unpackedAppRoot, "artifacts", "api-server", "data", "omnisystem_pro_v2.db"),
          path.join(appRoot, "artifacts", "api-server", "data", "omnisystem_pro_v2.db"),
          path.join(unpackedAppRoot, "data", "omnisystem_pro_v2.db"),
          path.join(appRoot, "data", "omnisystem_pro_v2.db"),
          path.join(resPath, "app.asar.unpacked", "artifacts", "api-server", "data", "omnisystem_pro_v2.db"),
          path.join(resPath, "artifacts", "api-server", "data", "omnisystem_pro_v2.db"),
          path.join(execDir, "resources", "artifacts", "api-server", "data", "omnisystem_pro_v2.db"),
          path.join(__dirname, "artifacts", "api-server", "data", "omnisystem_pro_v2.db"),
          path.join(__dirname, "data", "omnisystem_pro_v2.db"),
          path.join(process.cwd(), "artifacts", "api-server", "data", "omnisystem_pro_v2.db"),
          path.join(process.cwd(), "data", "omnisystem_pro_v2.db"),
          path.join(unpackedAppRoot, "artifacts", "api-server", "data", "pos.db"),
          path.join(appRoot, "artifacts", "api-server", "data", "pos.db"),
          path.join(unpackedAppRoot, "data", "pos.db"),
          path.join(appRoot, "data", "pos.db"),
          path.join(resPath, "app.asar.unpacked", "artifacts", "api-server", "data", "pos.db"),
          path.join(resPath, "artifacts", "api-server", "data", "pos.db"),
          path.join(process.cwd(), "artifacts", "api-server", "data", "pos.db"),
          path.join(process.cwd(), "data", "pos.db")
        ];
        const seedDbPath = seedCandidates.find((p) => {
          try {
            return fs.existsSync(p) && fs.statSync(p).size > 0;
          } catch {
            return false;
          }
        });
        if (seedDbPath) {
          fs.copyFileSync(seedDbPath, dbPath);
          logBackend(`Database seeded from: ${seedDbPath}`);
        } else {
          logBackend("Seed database not found; fresh database will be initialized.");
        }
      }
      if (isFreshInstall) {
        const legacyCandidates = [
          path.join(userDataPath, "data", "pos.db"),
          path.join(userDataPath, "pos.db"),
          path.join(process.cwd(), "data", "pos.db"),
          path.join(process.cwd(), "pos.db")
        ];
        const legacyDb = legacyCandidates.find((p) => {
          try {
            return fs.existsSync(p) && fs.statSync(p).size > 1e4 && p !== dbPath;
          } catch {
            return false;
          }
        });
        if (legacyDb) {
          logBackend(`[Auto-Migration] Legacy database detected: ${legacyDb}`);
          process.env.LEGACY_MIGRATE_DB_PATH = legacyDb;
        }
      }
      process.env.DB_PATH = dbPath;
      process.env.OMNISYSTEM_DB_PATH = dbPath;
      process.env.OMNI_CLEAN_STALE_LOCK = "1";
    } catch (err) {
      logBackend(`setupDatabase error: ${err?.message || err}`);
    }
  }, findFreePort = function(startPort) {
    return new Promise((resolve) => {
      const srv = net.createServer();
      srv.listen(startPort, "127.0.0.1", () => {
        srv.close(() => resolve(startPort));
      });
      srv.on("error", () => {
        resolve(findFreePort(startPort + 1));
      });
    });
  }, startBackend = function(callback) {
    setupDatabase();
    const appRoot = typeof app.getAppPath === "function" ? app.getAppPath() : __dirname;
    const unpackedAppRoot = appRoot.includes(".asar") ? appRoot.replace(/\.asar([\\/]?)/, ".asar.unpacked$1") : appRoot;
    const resPath = process.resourcesPath || "";
    const execDir = path.dirname(process.execPath || "");
    const serverCandidates = [
      path.join(unpackedAppRoot, "dist", "server.cjs"),
      path.join(resPath, "app.asar.unpacked", "dist", "server.cjs"),
      path.join(execDir, "resources", "app.asar.unpacked", "dist", "server.cjs"),
      path.join(appRoot, "dist", "server.cjs"),
      path.join(__dirname, "dist", "server.cjs"),
      path.join(unpackedAppRoot, "server.cjs"),
      path.join(appRoot, "server.cjs"),
      path.join(__dirname, "server.cjs"),
      path.join(resPath, "app", "dist", "server.cjs"),
      path.join(resPath, "dist", "server.cjs"),
      path.join(execDir, "resources", "app", "dist", "server.cjs"),
      path.join(execDir, "dist", "server.cjs"),
      path.join(process.cwd(), "dist", "server.cjs"),
      path.join(process.cwd(), "server.cjs")
    ];
    const serverScript = serverCandidates.find((p) => {
      try {
        return fs.existsSync(p);
      } catch {
        return false;
      }
    });
    if (!serverScript) {
      const msg = `Could not find dist/server.cjs backend file.

Checked:
${serverCandidates.slice(0, 6).join("\n")}`;
      logBackend(`[CRITICAL] ${msg}`);
      dialog.showErrorBox("Omni System Pro ERP - Critical Error", msg);
      app.exit(1);
      return;
    }
    logBackend(`Resolved serverScript: ${serverScript}`, false);
    findFreePort(3e3).then((freePort) => {
      const nodeModulePaths = [
        path.join(appRoot, "node_modules"),
        path.join(unpackedAppRoot, "node_modules"),
        resPath ? path.join(resPath, "app.asar", "node_modules") : "",
        resPath ? path.join(resPath, "app.asar.unpacked", "node_modules") : "",
        process.env.NODE_PATH || ""
      ].filter(Boolean);
      const baseEnv = {
        ...process.env,
        NODE_ENV: "production",
        APP_ROOT: appRoot,
        NODE_PATH: Array.from(new Set(nodeModulePaths)).join(path.delimiter),
        HOST: process.env.OMNI_LAN_HOST || "0.0.0.0",
        ELECTRON_WORKER_PORT: String(freePort),
        PORT: String(freePort),
        NO_SERVER_AUTOSTART: "false",
        OMNI_CLEAN_STALE_LOCK: "1"
      };
      backendState.exited = false;
      backendState.exitCode = null;
      backendState.lastError = "";
      if (utilityProcess && typeof utilityProcess.fork === "function") {
        try {
          logBackend(`Launching backend via utilityProcess.fork on port ${freePort}`);
          const utilEnv = { ...baseEnv };
          delete utilEnv.ELECTRON_RUN_AS_NODE;
          const utilProc = utilityProcess.fork(serverScript, [], {
            env: utilEnv,
            stdio: "pipe",
            serviceName: "OmniSystem Local API Server"
          });
          backendProcess = utilProc;
          backendState.mode = "utility-process";
          let settled = false;
          if (utilProc.stdout) {
            utilProc.stdout.on("data", (d) => {
              const txt = String(d).trim();
              if (txt) logBackend(`[util stdout] ${txt}`);
            });
          }
          if (utilProc.stderr) {
            utilProc.stderr.on("data", (d) => {
              const txt = String(d).trim();
              if (txt) {
                backendState.lastError = txt.slice(-600);
                logBackend(`[util stderr] ${txt}`);
              }
            });
          }
          utilProc.on("error", (type, location, report) => {
            backendState.lastError = `${type || "Error"}: ${location || ""}`;
            logBackend(`utilityProcess error: ${backendState.lastError} ${report || ""}`);
          });
          utilProc.on("exit", (code) => {
            backendState.exited = true;
            backendState.exitCode = code;
            logBackend(`utilityProcess exited with code ${code}`);
            if (!settled && code !== 0 && !isQuitting) {
              settled = true;
              spawnElectronNodeExeFallback(serverScript, freePort, baseEnv, callback);
            }
          });
          setTimeout(() => {
            if (!settled && !isQuitting) {
              settled = true;
              mainPort = freePort;
              callback(freePort);
            }
          }, 150);
          return;
        } catch (uErr) {
          logBackend(`utilityProcess.fork failed: ${uErr?.message || uErr}`);
        }
      }
      spawnElectronNodeExeFallback(serverScript, freePort, baseEnv, callback);
    }).catch((err) => {
      logBackend(`findFreePort failed: ${err?.message || err}`);
      dialog.showErrorBox("Omni System Pro ERP - Critical Error", `\u0641\u0634\u0644 \u0627\u0644\u0639\u062B\u0648\u0631 \u0639\u0644\u0649 \u0645\u0646\u0641\u0630 \u0634\u0628\u0643\u0629 \u0645\u062A\u0627\u062D:
${err.message}`);
      app.exit(1);
    });
  }, spawnElectronNodeExeFallback = function(serverScript, port, baseEnv, callback) {
    try {
      logBackend(`Launching backend via ELECTRON_RUN_AS_NODE=1 on port ${port}`);
      const execEnv = { ...baseEnv, ELECTRON_RUN_AS_NODE: "1" };
      const proc = spawn(process.execPath, ["--max-old-space-size=384", serverScript], {
        env: execEnv,
        stdio: "pipe",
        windowsHide: true
      });
      backendProcess = proc;
      backendState.mode = "electron-as-node";
      backendState.exited = false;
      backendState.exitCode = null;
      let fallbackTriggered = false;
      if (proc.stdout) {
        proc.stdout.on("data", (d) => {
          const txt = String(d).trim();
          if (txt) logBackend(`[exec stdout] ${txt}`);
        });
      }
      if (proc.stderr) {
        proc.stderr.on("data", (d) => {
          const txt = String(d).trim();
          if (txt) {
            backendState.lastError = txt.slice(-600);
            logBackend(`[exec stderr] ${txt}`);
          }
        });
      }
      proc.on("error", (spawnErr) => {
        backendState.lastError = spawnErr?.message || String(spawnErr);
        logBackend(`ELECTRON_RUN_AS_NODE error: ${backendState.lastError}`);
        if (!fallbackTriggered && !isQuitting) {
          fallbackTriggered = true;
          startInProcessFallback(serverScript, port, callback);
        }
      });
      proc.on("exit", (code) => {
        backendState.exited = true;
        backendState.exitCode = code;
        logBackend(`ELECTRON_RUN_AS_NODE exited with code ${code}`);
        if (!fallbackTriggered && code !== 0 && !isQuitting) {
          fallbackTriggered = true;
          startInProcessFallback(serverScript, port, callback);
        }
      });
      mainPort = port;
      callback(port);
    } catch (err) {
      logBackend(`ELECTRON_RUN_AS_NODE threw: ${err?.message || err}`);
      startInProcessFallback(serverScript, port, callback);
    }
  }, startInProcessFallback = function(serverScript, port, callback) {
    try {
      logBackend(`Falling back to in-process server.cjs on port ${port}`);
      process.env.NODE_ENV = "production";
      process.env.APP_ROOT = typeof app.getAppPath === "function" ? app.getAppPath() : __dirname;
      process.env.HOST = process.env.OMNI_LAN_HOST || "0.0.0.0";
      process.env.ELECTRON_WORKER_PORT = String(port);
      process.env.PORT = String(port);
      process.env.NO_SERVER_AUTOSTART = "true";
      process.env.OMNI_CLEAN_STALE_LOCK = "1";
      const serverModule = require(serverScript);
      if (serverModule && typeof serverModule.startServer === "function") {
        inProcessServerModule = serverModule;
        backendState.mode = "in-process";
        backendState.exited = false;
        backendState.exitCode = null;
        serverModule.startServer(port).then(({ port: boundPort }) => {
          mainPort = boundPort;
          logBackend(`In-process server started on port ${boundPort}`);
          callback(boundPort);
        }).catch((err) => {
          const msg = err?.stack || err?.message || String(err);
          backendState.lastError = msg;
          backendState.exited = true;
          backendState.exitCode = 1;
          logBackend(`In-process startServer failed: ${msg}`);
        });
        return;
      }
    } catch (loadErr) {
      const msg = loadErr?.stack || loadErr?.message || String(loadErr);
      backendState.lastError = msg;
      backendState.exited = true;
      backendState.exitCode = 1;
      logBackend(`In-process require failed: ${msg}`);
    }
  }, checkServerReady = function(url, callback, maxAttempts = 250, onFail = null, attempts = 0, isLocal = true) {
    if (isQuitting) return;
    if (isLocal && backendState.exited && backendState.exitCode !== 0 && attempts >= 5) {
      const details = backendState.lastError ? `

\u062A\u0641\u0627\u0635\u064A\u0644 \u0627\u0644\u062E\u0637\u0623:
${backendState.lastError}` : "";
      const logHint = backendState.logFile ? `

\u0645\u0644\u0641 \u0627\u0644\u0633\u062C\u0644: ${backendState.logFile}` : "";
      dialog.showErrorBox(
        "Omni System Pro ERP - Critical Error",
        `\u062A\u0639\u0630\u0631 \u062A\u0634\u063A\u064A\u0644 \u062E\u0627\u062F\u0645 \u0627\u0644\u0646\u0638\u0627\u0645 \u0627\u0644\u0645\u062D\u0644\u064A (\u062A\u0648\u0642\u0641 \u0628\u0631\u0645\u0632 ${backendState.exitCode}).${details}${logHint}`
      );
      app.exit(1);
      return;
    }
    if (attempts > maxAttempts) {
      if (typeof onFail === "function") {
        onFail();
        return;
      }
      const sec = Math.round(maxAttempts * 100 / 1e3);
      const details = backendState.lastError ? `

Last error:
${backendState.lastError}` : "";
      dialog.showErrorBox(
        "Omni System Pro ERP - Critical Error",
        `The application local backend server took too long to start (timeout after ${sec} seconds).${details}`
      );
      app.exit(1);
      return;
    }
    const req = http.get(url, { timeout: 1500 }, (res) => {
      res.resume();
      if (res.statusCode >= 200 && res.statusCode < 500) {
        callback();
      } else {
        setTimeout(() => checkServerReady(url, callback, maxAttempts, onFail, attempts + 1, isLocal), 100);
      }
    });
    req.on("error", () => {
      setTimeout(() => checkServerReady(url, callback, maxAttempts, onFail, attempts + 1, isLocal), 100);
    });
    req.on("timeout", () => {
      req.destroy();
    });
  }, showWindowImmediately = function(win) {
    if (!win || win.isDestroyed()) return;
    try {
      if (!win.isVisible()) win.show();
      if (!win.isMaximized()) win.maximize();
      win.focus();
    } catch {
    }
  }, createWindow = function() {
    const preloadPath = resolvePreloadPath();
    const iconPath = resolveAppIcon();
    mainWindow = new BrowserWindow({
      width: 1400,
      height: 900,
      minWidth: 1024,
      minHeight: 700,
      backgroundColor: "#090d16",
      icon: iconPath,
      title: "Omni System Pro ERP \u2014 \u0646\u0638\u0627\u0645 \u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u0645\u062E\u0627\u0632\u0646 \u0648\u0627\u0644\u0645\u0628\u064A\u0639\u0627\u062A \u0648\u0627\u0644\u062D\u0633\u0627\u0628\u0627\u062A \u0627\u0644\u0645\u062A\u0643\u0627\u0645\u0644",
      webPreferences: {
        preload: preloadPath,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: false,
        backgroundThrottling: true
      },
      show: true,
      autoHideMenuBar: true
    });
    showWindowImmediately(mainWindow);
    mainWindow.once("ready-to-show", () => {
      showWindowImmediately(mainWindow);
      if (!app.isPackaged) {
        mainWindow.webContents.openDevTools();
      }
    });
    setTimeout(() => {
      showWindowImmediately(mainWindow);
    }, 300).unref?.();
    mainWindow.webContents.on("before-input-event", (event, input) => {
      if (input.key === "F12" || input.control && input.shift && input.key.toLowerCase() === "i") {
        mainWindow.webContents.toggleDevTools();
        event.preventDefault();
      } else if (input.key === "F5" || input.control && input.key.toLowerCase() === "r") {
        mainWindow.webContents.reload();
        event.preventDefault();
      }
    });
    mainWindow.webContents.on("did-fail-load", (event, errorCode, errorDescription, validatedURL) => {
      logBackend(`Page load failed: ${validatedURL} (${errorCode}: ${errorDescription})`);
      if ((errorCode === -102 || errorCode === -105 || errorCode === -106) && validatedURL && !validatedURL.startsWith("data:")) {
        setTimeout(() => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.loadURL(validatedURL);
          }
        }, 700);
      }
    });
    mainWindow.webContents.on("render-process-gone", (event, details) => {
      logBackend(`Renderer process gone: ${details?.reason || "unknown"}`);
      if (!isQuitting && mainWindow && !mainWindow.isDestroyed() && details?.reason !== "clean-exit") {
        setTimeout(() => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.loadURL(`http://127.0.0.1:${mainPort}/login`);
          }
        }, 400);
      }
    });
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (url.includes("127.0.0.1") || url.includes("localhost") || url.startsWith("/") || url.includes("/pos")) {
        mainWindow.webContents.executeJavaScript(`
          localStorage.getItem("pos_token") || sessionStorage.getItem("pos_token") || ""
        `).then((tok) => {
          createPosWindow(tok);
        }).catch(() => {
          createPosWindow("");
        });
        return { action: "deny" };
      }
      shell.openExternal(url);
      return { action: "deny" };
    });
    mainWindow.on("close", () => {
      try {
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
          mainWindow.webContents.executeJavaScript(`
            try {
              sessionStorage.clear();
              localStorage.removeItem("pos_token");
              localStorage.removeItem("token");
            } catch(e) {}
          `).catch(() => {
          });
        }
      } catch {
      }
    });
    mainWindow.on("closed", () => {
      mainWindow = null;
    });
  }, createPosWindow = function(token) {
    const preloadPath = resolvePreloadPath();
    const iconPath = resolveAppIcon();
    const posWin = new BrowserWindow({
      width: 1366,
      height: 768,
      minWidth: 1024,
      minHeight: 700,
      backgroundColor: "#090d16",
      icon: iconPath,
      title: "Omni System Pro ERP \u2014 \u0646\u0642\u0637\u0629 \u0627\u0644\u0628\u064A\u0639 (\u0634\u0627\u0634\u0629 \u0643\u0627\u0634\u064A\u0631 \u0645\u0633\u062A\u0642\u0644\u0629)",
      webPreferences: {
        preload: preloadPath,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: false,
        backgroundThrottling: true
      },
      show: true,
      autoHideMenuBar: true
    });
    childWindows.add(posWin);
    const cleanToken = token ? String(token).trim() : "";
    const targetUrl = cleanToken ? `http://127.0.0.1:${mainPort}/pos?auth_token=${encodeURIComponent(cleanToken)}` : `http://127.0.0.1:${mainPort}/pos`;
    posWin.webContents.on("did-finish-load", () => {
      if (cleanToken && !posWin.isDestroyed()) {
        posWin.webContents.executeJavaScript(`
          try {
            localStorage.setItem("pos_token", ${JSON.stringify(cleanToken)});
            sessionStorage.setItem("pos_token", ${JSON.stringify(cleanToken)});
          } catch(e) {}
        `).catch(() => {
        });
      }
    });
    posWin.once("ready-to-show", () => {
      showWindowImmediately(posWin);
    });
    posWin.webContents.on("before-input-event", (event, input) => {
      if (input.key === "F12" || input.control && input.shift && input.key.toLowerCase() === "i") {
        posWin.webContents.toggleDevTools();
        event.preventDefault();
      } else if (input.key === "F5" || input.control && input.key.toLowerCase() === "r") {
        posWin.webContents.reload();
        event.preventDefault();
      }
    });
    posWin.webContents.setWindowOpenHandler(({ url }) => {
      if (url.includes("127.0.0.1") || url.includes("localhost") || url.startsWith("/") || url.includes("/pos")) {
        createPosWindow(cleanToken);
        return { action: "deny" };
      }
      shell.openExternal(url);
      return { action: "deny" };
    });
    posWin.on("closed", () => {
      childWindows.delete(posWin);
    });
    posWin.loadURL(targetUrl);
    return posWin;
  }, runWebContentsPrint = function(webContents, { silent = false, deviceName = "" } = {}) {
    return new Promise((resolve) => {
      const opts = {
        silent: Boolean(silent),
        printBackground: true,
        margins: { marginType: "none" }
      };
      const cleanName = String(deviceName || "").trim();
      if (cleanName) {
        opts.deviceName = cleanName;
      }
      webContents.print(opts, (success, failureReason) => {
        resolve({ success: Boolean(success), failureReason });
      });
    });
  }, getClientConfig = function() {
    try {
      const configPath = path.join(app.getPath("userData"), "client-config.json");
      if (fs.existsSync(configPath)) {
        return JSON.parse(fs.readFileSync(configPath, "utf8"));
      }
    } catch {
    }
    return null;
  }, saveClientConfig = function(cfg) {
    try {
      const configPath = path.join(app.getPath("userData"), "client-config.json");
      fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2), "utf8");
    } catch {
    }
  }, getOfflineFallbackHtml = function(serverUrl) {
    return `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
  <meta charset="UTF-8">
  <title>\u062A\u0639\u0630\u0631 \u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0628\u062E\u0627\u062F\u0645 OmniSystem Pro ERP</title>
  <style>
    body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; background: #090d16; color: #f8fafc; margin: 0; padding: 20px; display: flex; align-items: center; justify-content: center; min-height: 90vh; }
    .card { background: #0f172a; border: 1px solid #1e293b; border-radius: 20px; padding: 35px 30px; max-width: 520px; width: 100%; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.5); text-align: center; }
    .icon { width: 64px; height: 64px; background: rgba(239, 68, 68, 0.15); color: #ef4444; border-radius: 18px; display: flex; align-items: center; justify-content: center; font-size: 32px; margin: 0 auto 16px; border: 1px solid rgba(239, 68, 68, 0.3); }
    h1 { font-size: 20px; font-weight: 900; margin: 0 0 10px; color: #ffffff; }
    p { font-size: 13px; color: #94a3b8; line-height: 1.6; margin: 0 0 20px; }
    .details { background: #090d16; border: 1px solid #1e293b; border-radius: 12px; padding: 12px 15px; margin-bottom: 20px; text-align: right; font-size: 12px; }
    .row { display: flex; justify-content: space-between; margin-bottom: 6px; }
    .label { color: #64748b; }
    .val { color: #f59e0b; font-family: monospace; font-weight: bold; direction: ltr; }
    .input-box { width: 100%; box-sizing: border-box; background: #090d16; border: 1px solid #334155; border-radius: 10px; padding: 10px 12px; color: white; font-family: monospace; font-size: 13px; margin-bottom: 15px; direction: ltr; text-align: left; }
    .btn { background: #2563eb; color: white; border: none; border-radius: 10px; padding: 12px 20px; font-weight: bold; font-size: 13px; cursor: pointer; width: 100%; transition: background 0.2s; }
    .btn:hover { background: #1d4ed8; }
    .btn-secondary { background: transparent; color: #94a3b8; border: 1px solid #334155; margin-top: 10px; }
    .btn-secondary:hover { background: #1e293b; color: white; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">\u{1F4E1}</div>
    <h1>\u062A\u0639\u0630\u0631 \u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0628\u062E\u0627\u062F\u0645 OmniSystem Pro ERP</h1>
    <p>\u064A\u0631\u062C\u0649 \u0627\u0644\u062A\u0623\u0643\u062F \u0645\u0646 \u062A\u0634\u063A\u064A\u0644 \u0627\u0644\u062C\u0647\u0627\u0632 \u0627\u0644\u0631\u0626\u064A\u0633\u064A \u0648\u0623\u0646 \u062E\u062F\u0645\u0629 \u0627\u0644\u0646\u0638\u0627\u0645 \u062A\u0639\u0645\u0644\u060C \u0648\u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 \u0627\u062A\u0635\u0627\u0644 \u0627\u0644\u062C\u0647\u0627\u0632\u064A\u0646 \u0628\u0627\u0644\u0634\u0628\u0643\u0629 \u0627\u0644\u0645\u062D\u0644\u064A\u0629 (LAN).</p>
    <div class="details">
      <div class="row"><span class="label">\u0639\u0646\u0648\u0627\u0646 \u0627\u0644\u062E\u0627\u062F\u0645 \u0627\u0644\u062D\u0627\u0644\u064A:</span><span class="val">${serverUrl}</span></div>
      <div class="row"><span class="label">\u062D\u0627\u0644\u0629 \u0627\u0644\u0627\u062A\u0635\u0627\u0644:</span><span style="color:#ef4444;font-weight:bold;">\u0627\u0644\u062E\u0627\u062F\u0645 \u0645\u062A\u0648\u0642\u0641 \u0623\u0648 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D</span></div>
      <div class="row"><span class="label">\u0648\u0636\u0639 \u0627\u0644\u062A\u0634\u063A\u064A\u0644:</span><span style="color:#38bdf8;">\u062C\u0647\u0627\u0632 \u0641\u0631\u0639\u064A (Client Terminal)</span></div>
    </div>
    <input type="text" id="serverInput" class="input-box" value="${serverUrl}" placeholder="http://192.168.1.50:3000">
    <button class="btn" onclick="retry()">\u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629 \u0648\u0627\u0644\u0641\u062D\u0635</button>
    <button class="btn btn-secondary" onclick="saveIp()">\u062D\u0641\u0638 \u0639\u0646\u0648\u0627\u0646 \u0627\u0644\u062E\u0627\u062F\u0645 \u0648\u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u062A\u0634\u063A\u064A\u0644</button>
  </div>
  <script>
    function retry() {
      const url = document.getElementById('serverInput').value.trim();
      location.href = url + '/login?mode=client';
    }
    function saveIp() {
      const url = document.getElementById('serverInput').value.trim();
      if (window.electronAPI && window.electronAPI.saveLanConfig) {
        window.electronAPI.saveLanConfig({ isClient: true, serverUrl: url });
      }
      location.href = url + '/login?mode=client';
    }
  </script>
</body>
</html>`;
  }, runApp = function() {
    app.whenReady().then(() => {
      logBackend("Electron app ready. Opening main window immediately...", true);
      try {
        if (session && session.defaultSession) {
          session.defaultSession.clearStorageData({
            storages: ["cookies"]
          }).catch(() => {
          });
        }
      } catch {
      }
      createWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
  <meta charset="UTF-8">
  <title>OmniSystem Pro ERP</title>
  <style>
    body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; background: #090d16; color: #f8fafc; margin: 0; display: flex; align-items: center; justify-content: center; height: 100vh; overflow: hidden; }
    .loader-card { text-align: center; }
    .spinner { width: 48px; height: 48px; border: 4px solid rgba(59, 130, 246, 0.2); border-top-color: #3b82f6; border-radius: 50%; animation: spin 0.75s linear infinite; margin: 0 auto 18px; }
    @keyframes spin { to { transform: rotate(360deg); } }
    h2 { font-size: 18px; font-weight: 700; margin: 0 0 8px; color: #ffffff; letter-spacing: 0.3px; }
    p { font-size: 12px; color: #94a3b8; margin: 0; }
  </style>
</head>
<body>
  <div class="loader-card">
    <div class="spinner"></div>
    <h2>\u062C\u0627\u0631\u064A \u062A\u0634\u063A\u064A\u0644 \u0646\u0638\u0627\u0645 OmniSystem Pro ERP...</h2>
    <p>\u062A\u0647\u064A\u0626\u0629 \u0627\u0644\u062E\u0627\u062F\u0645 \u0627\u0644\u0645\u062D\u0644\u064A \u0648\u0642\u0627\u0639\u062F\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0628\u0633\u0631\u0639\u0629 \u0639\u0627\u0644\u064A\u0629</p>
  </div>
</body>
</html>`)}`);
      }
      const cfg = getClientConfig() || {};
      const serverArg = process.argv.find((a) => a.startsWith("--server="));
      const specifiedServer = serverArg ? serverArg.split("=")[1] : null;
      const isClient = process.argv.includes("--client") || process.env.OMNI_MODE === "client" || cfg.isClient === true || Boolean(specifiedServer);
      const targetServerUrl = (specifiedServer || cfg.serverUrl || process.env.OMNI_SERVER_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");
      if (isClient) {
        logBackend(`Client Terminal mode -> ${targetServerUrl}`);
        checkServerReady(`${targetServerUrl}/api/health`, () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.loadURL(`${targetServerUrl}/login?mode=client`);
          }
        }, 25, () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(getOfflineFallbackHtml(targetServerUrl))}`);
          }
        }, 0, false);
        return;
      }
      logBackend("Main Server mode -> starting local backend...");
      startBackend((port) => {
        checkServerReady(`http://127.0.0.1:${port}/api/health`, () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.loadURL(`http://127.0.0.1:${port}/login`);
          }
        }, 250, () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.loadURL(`http://127.0.0.1:${port}/login`);
          }
        }, 0, true);
      });
      app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) {
          createWindow();
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.loadURL(`http://127.0.0.1:${mainPort}/login`);
          }
        }
      });
    });
    app.on("window-all-closed", () => {
      if (process.platform !== "darwin") {
        isQuitting = true;
        terminateBackendSync();
        app.quit();
      }
    });
  };
  try {
    app.commandLine.appendSwitch("disable-gpu-sandbox");
    app.commandLine.appendSwitch("disable-background-networking");
    app.commandLine.appendSwitch("disable-default-apps");
    app.commandLine.appendSwitch("no-pings");
    app.commandLine.appendSwitch("js-flags", "--max-old-space-size=512");
  } catch {
  }
  let mainWindow = null;
  let mainPort = 3e3;
  let backendProcess = null;
  let inProcessServerModule = null;
  let isQuitting = false;
  const childWindows = /* @__PURE__ */ new Set();
  const backendState = {
    mode: "none",
    exited: false,
    exitCode: null,
    lastError: "",
    logFile: ""
  };
  app.on("before-quit", () => {
    isQuitting = true;
    try {
      if (app.isReady() && session && session.defaultSession) {
        session.defaultSession.clearStorageData({
          storages: ["cookies", "sessionstorage"]
        }).catch(() => {
        });
      }
    } catch {
    }
    terminateBackendSync();
  });
  app.on("will-quit", () => {
    terminateBackendSync();
  });
  process.on("uncaughtException", (err) => {
    const msg = err?.stack || err?.message || String(err);
    console.error("Uncaught Exception in Electron Main:", msg);
    logBackend(`[FATAL uncaughtException] ${msg}`);
    if (!mainWindow || mainWindow.isDestroyed()) {
      try {
        dialog.showErrorBox(
          "Omni System Pro ERP - Startup Error",
          `\u062D\u062F\u062B \u062E\u0637\u0623 \u063A\u064A\u0631 \u0645\u062A\u0648\u0642\u0639 \u0623\u062B\u0646\u0627\u0621 \u062A\u0634\u063A\u064A\u0644 \u0627\u0644\u0646\u0638\u0627\u0645:
${err?.message || msg}`
        );
      } catch {
      }
      terminateBackendSync();
      app.exit(1);
    }
  });
  process.on("unhandledRejection", (reason) => {
    const msg = reason instanceof Error ? reason.stack || reason.message : String(reason);
    console.warn("Unhandled Rejection in Electron Main:", msg);
    logBackend(`[WARN unhandledRejection] ${msg}`);
  });
  app.on("second-instance", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (!mainWindow.isVisible()) mainWindow.show();
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    } else if (app.isReady()) {
      createWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadURL(`http://127.0.0.1:${mainPort}/login`);
      }
    }
  });
  ipcMain.handle("open-pos-window", async (event, { token } = {}) => {
    try {
      const activeToken = token || (mainWindow && !mainWindow.isDestroyed() ? await mainWindow.webContents.executeJavaScript(`localStorage.getItem("pos_token") || sessionStorage.getItem("pos_token") || ""`).catch(() => "") : "");
      createPosWindow(activeToken);
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });
  ipcMain.handle("open-window", async (event, { url, title, token } = {}) => {
    try {
      const activeToken = (token || (mainWindow && !mainWindow.isDestroyed() ? await mainWindow.webContents.executeJavaScript(`sessionStorage.getItem("pos_token") || localStorage.getItem("pos_token") || ""`).catch(() => "") : "") || "").trim();
      if (!url || url.includes("pos")) {
        createPosWindow(activeToken);
        return { success: true };
      }
      const baseFullUrl = url.startsWith("http") ? url : `http://127.0.0.1:${mainPort}${url.startsWith("/") ? "" : "/"}${url}`;
      const targetUrl = activeToken ? `${baseFullUrl}${baseFullUrl.includes("?") ? "&" : "?"}auth_token=${encodeURIComponent(activeToken)}` : baseFullUrl;
      const win = new BrowserWindow({
        width: 1280,
        height: 800,
        backgroundColor: "#090d16",
        icon: resolveAppIcon(),
        title: title || "Omni System Pro ERP",
        autoHideMenuBar: true,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: false,
          preload: resolvePreloadPath()
        }
      });
      childWindows.add(win);
      if (activeToken) {
        win.webContents.on("did-finish-load", () => {
          if (!win.isDestroyed()) {
            win.webContents.executeJavaScript(`try {
              localStorage.setItem("pos_token", ${JSON.stringify(activeToken)});
              sessionStorage.setItem("pos_token", ${JSON.stringify(activeToken)});
            } catch(e) {}`).catch(() => {
            });
          }
        });
      }
      win.loadURL(targetUrl);
      win.on("closed", () => childWindows.delete(win));
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });
  ipcMain.handle("save-pdf", async (event, { html, title, defaultFileName, pageSize = "A4", landscape = false }) => {
    try {
      const parentWin = BrowserWindow.fromWebContents(event.sender) || mainWindow;
      const cleanDefaultName = (defaultFileName || title || "OmniSystem_Document").replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, "_") + ".pdf";
      const defaultDir = app.getPath("documents") || app.getPath("downloads");
      const { canceled, filePath } = await dialog.showSaveDialog(parentWin, {
        title: "\u062D\u0641\u0638 \u0645\u0633\u062A\u0646\u062F PDF - \u062A\u062D\u062F\u064A\u062F \u0645\u0633\u0627\u0631 \u0648\u0627\u0633\u0645 \u0627\u0644\u0645\u0644\u0641",
        defaultPath: path.join(defaultDir, cleanDefaultName),
        filters: [
          { name: "\u0645\u0644\u0641\u0627\u062A PDF (*.pdf)", extensions: ["pdf"] },
          { name: "\u062C\u0645\u064A\u0639 \u0627\u0644\u0645\u0644\u0641\u0627\u062A (*.*)", extensions: ["*"] }
        ],
        properties: ["showOverwriteConfirmation", "createDirectory"]
      });
      if (canceled || !filePath) {
        return { canceled: true };
      }
      const targetFilePath = filePath.toLowerCase().endsWith(".pdf") ? filePath : `${filePath}.pdf`;
      const printWin = new BrowserWindow({
        show: false,
        width: 1200,
        height: 900,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true
        }
      });
      const fullHtml = html.includes("<!DOCTYPE html>") ? html : `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
  <meta charset="UTF-8">
  <title>${title || "\u0645\u0633\u062A\u0646\u062F PDF"}</title>
  <style>
    @page {
      size: ${pageSize} ${landscape ? "landscape" : "portrait"};
      margin: 10mm;
    }
    * { box-sizing: border-box; }
    body {
      font-family: 'Tajawal', 'Cairo', 'Segoe UI', Tahoma, sans-serif;
      color: #0f172a;
      background: #ffffff !important;
      margin: 0;
      padding: 10px;
      font-size: 10pt;
      line-height: 1.4;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .no-print { display: none !important; }
    table { width: 100%; border-collapse: collapse; margin: 8px 0; }
    th, td { border: 1px solid #94a3b8 !important; padding: 6px 8px !important; text-align: right !important; }
    th { background-color: #f1f5f9 !important; font-weight: bold !important; color: #0f172a !important; }
  </style>
</head>
<body>
  ${html}
</body>
</html>`;
      await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(fullHtml)}`);
      await new Promise((r) => setTimeout(r, 350));
      const pdfData = await printWin.webContents.printToPDF({
        pageSize,
        landscape,
        printBackground: true,
        margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 }
      });
      fs.writeFileSync(targetFilePath, pdfData);
      printWin.close();
      return {
        success: true,
        filePath: targetFilePath,
        fileName: path.basename(targetFilePath)
      };
    } catch (err) {
      return {
        success: false,
        error: err.message || "\u0641\u0634\u0644 \u062D\u0641\u0638 \u0645\u0644\u0641 \u0627\u0644\u0640 PDF"
      };
    }
  });
  async function resolveElectronPrinter(webContents, requestedName) {
    try {
      const printers = typeof webContents.getPrintersAsync === "function" ? await webContents.getPrintersAsync() : typeof webContents.getPrinters === "function" ? webContents.getPrinters() : [];
      const list = Array.isArray(printers) ? printers : [];
      const req = String(requestedName || "").trim();
      if (req && req !== "__window__") {
        const exact = list.find((p) => p.name === req);
        if (exact?.name) return exact.name;
        const lower = req.toLowerCase();
        const ci = list.find((p) => String(p.name || "").trim().toLowerCase() === lower);
        if (ci?.name) return ci.name;
        const partial = list.find((p) => String(p.name || "").toLowerCase().includes(lower));
        if (partial?.name) return partial.name;
      }
      const def = list.find((p) => p.isDefault);
      if (def?.name) return def.name;
      if (list.length > 0 && list[0]?.name) return list[0].name;
    } catch {
    }
    return "";
  }
  async function executeElectronPrint(webContents, { silent = false, requestedPrinter = "" } = {}) {
    const resolvedName = await resolveElectronPrinter(webContents, requestedPrinter);
    const firstAttempt = await runWebContentsPrint(webContents, { silent, deviceName: resolvedName });
    if (firstAttempt.success || !silent) {
      return firstAttempt;
    }
    const defaultName = await resolveElectronPrinter(webContents, "");
    if (defaultName && defaultName !== resolvedName) {
      const retryDefault = await runWebContentsPrint(webContents, { silent: true, deviceName: defaultName });
      if (retryDefault.success) return retryDefault;
    }
    if (resolvedName) {
      const retryOmitted = await runWebContentsPrint(webContents, { silent: true, deviceName: "" });
      if (retryOmitted.success) return retryOmitted;
    }
    return firstAttempt;
  }
  ipcMain.handle("print-html", async (event, { html, title = "\u0637\u0628\u0627\u0639\u0629 \u0645\u0633\u062A\u0646\u062F", silent = false, printerName = "", deviceName = "" } = {}) => {
    let printWin = null;
    try {
      if (!html) return { success: false, failureReason: "\u0644\u0627 \u064A\u0648\u062C\u062F \u0645\u062D\u062A\u0648\u0649 \u0644\u0644\u0637\u0628\u0627\u0639\u0629" };
      const targetPrinter = String(printerName || deviceName || "").trim();
      printWin = new BrowserWindow({
        show: false,
        width: 900,
        height: 900,
        backgroundColor: "#ffffff",
        webPreferences: { nodeIntegration: false, contextIsolation: true }
      });
      await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(String(html || ""))}`);
      try {
        await printWin.webContents.executeJavaScript(`
          (async () => {
            try {
              if (document.fonts && document.fonts.ready) {
                await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 250))]);
              }
              const imgs = Array.from(document.querySelectorAll('img'));
              if (imgs.length > 0) {
                await Promise.race([
                  Promise.all(imgs.map(img => img.complete ? Promise.resolve() : new Promise(r => { img.onload = r; img.onerror = r; }))),
                  new Promise(r => setTimeout(r, 350))
                ]);
              }
              await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
            } catch {}
          })();
        `);
      } catch {
      }
      if (!printWin || printWin.isDestroyed()) {
        return { success: false, failureReason: "\u062A\u0645 \u0625\u063A\u0644\u0627\u0642 \u0646\u0627\u0641\u0630\u0629 \u0627\u0644\u0637\u0628\u0627\u0639\u0629" };
      }
      const res = await executeElectronPrint(printWin.webContents, {
        silent: Boolean(silent),
        requestedPrinter: targetPrinter
      });
      try {
        if (printWin && !printWin.isDestroyed()) printWin.close();
      } catch {
      }
      return res;
    } catch (err) {
      try {
        if (printWin && !printWin.isDestroyed()) printWin.close();
      } catch {
      }
      return { success: false, failureReason: err.message };
    }
  });
  ipcMain.handle("open-path", async (event, targetPath) => {
    if (!targetPath) return { success: false, error: "\u0627\u0644\u0645\u0633\u0627\u0631 \u063A\u064A\u0631 \u0645\u062D\u062F\u062F" };
    try {
      const res = await shell.openPath(targetPath);
      return { success: !res, error: res };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });
  ipcMain.handle("show-item-in-folder", async (event, targetPath) => {
    if (!targetPath) return { success: false };
    try {
      shell.showItemInFolder(targetPath);
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });
  ipcMain.handle("open-external", async (event, url) => {
    if (!url) return { success: false };
    try {
      await shell.openExternal(url);
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });
  ipcMain.handle("print-silent", async (event, printerName) => {
    return executeElectronPrint(event.sender, {
      silent: true,
      requestedPrinter: printerName ? String(printerName).trim() : ""
    });
  });
  ipcMain.handle("set-auto-start", (event, enabled) => {
    try {
      const openAtLogin = typeof enabled === "object" ? Boolean(enabled?.enabled) : Boolean(enabled);
      app.setLoginItemSettings({ openAtLogin });
      return { success: true, openAtLogin };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });
  ipcMain.handle("get-auto-start", () => {
    try {
      const settings = app.getLoginItemSettings();
      return { openAtLogin: Boolean(settings?.openAtLogin) };
    } catch {
      return { openAtLogin: false };
    }
  });
  ipcMain.handle("create-desktop-shortcut", (event, { name, mode, serverUrl } = {}) => {
    try {
      if (process.platform !== "win32") {
        return { ok: false, error: "Supported on Windows only" };
      }
      const desktopDir = app.getPath("desktop");
      const shortcutName = String(name || "OmniSystem Pro ERP").replace(/[\\/:*?"<>|]/g, "_");
      const lnkPath = path.join(desktopDir, `${shortcutName}.lnk`);
      const args = mode === "client" && serverUrl ? `--client --server=${serverUrl}` : "";
      const psScript = `
        $WshShell = New-Object -comObject WScript.Shell;
        $Shortcut = $WshShell.CreateShortcut("${lnkPath.replace(/"/g, '`"')}");
        $Shortcut.TargetPath = "${process.execPath.replace(/"/g, '`"')}";
        $Shortcut.Arguments = "${args.replace(/"/g, '`"')}";
        $Shortcut.WorkingDirectory = "${path.dirname(process.execPath).replace(/"/g, '`"')}";
        $Shortcut.Save();
      `;
      execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", psScript], {
        stdio: "ignore",
        windowsHide: true
      });
      return { ok: true, path: lnkPath };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
  ipcMain.handle("quit-master-server", () => {
    isQuitting = true;
    terminateBackendSync();
    app.quit();
    return { success: true };
  });
  ipcMain.handle("show-master-window", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      showWindowImmediately(mainWindow);
    } else if (app.isReady()) {
      createWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadURL(`http://127.0.0.1:${mainPort}/login`);
      }
    }
    return { success: true };
  });
  ipcMain.handle("get-lan-config", () => {
    const cfg = getClientConfig() || {};
    const isClient = process.argv.includes("--client") || process.env.OMNI_MODE === "client" || cfg.isClient === true;
    return {
      isClient,
      serverUrl: cfg.serverUrl || process.env.OMNI_SERVER_URL || "http://127.0.0.1:3000"
    };
  });
  ipcMain.handle("save-lan-config", (event, { isClient, serverUrl }) => {
    saveClientConfig({ isClient, serverUrl });
    return { success: true };
  });
  runApp();
}
