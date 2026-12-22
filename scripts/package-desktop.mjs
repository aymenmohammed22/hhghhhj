import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const mode = process.argv[2] || "packager";
const rootDir = process.cwd();
const require = createRequire(import.meta.url);

function prepareSeedDatabaseForDesktop() {
  const seedDb = path.join(rootDir, "artifacts", "api-server", "data", "omnisystem_pro_v2.db");
  if (!existsSync(seedDb)) return;
  try {
    const { DatabaseSync } = require("node:sqlite");
    const d = new DatabaseSync(seedDb);
    d.exec("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE;");
    d.close();
    [`${seedDb}-wal`, `${seedDb}-shm`, `${seedDb}.lock`].forEach((sidecar) => {
      try { rmSync(sidecar, { recursive: true, force: true }); } catch {}
    });
    console.log("[Desktop] Prepared seed database cleanly (WAL checkpointed & DELETE journal mode).");
    return;
  } catch {}
  try {
    const raw = readFileSync(seedDb);
    if (raw.length >= 24 && raw.subarray(0, 15).toString("ascii") === "SQLite format 3" && (raw[18] === 2 || raw[19] === 2)) {
      raw[18] = 1;
      raw[19] = 1;
      writeFileSync(seedDb, raw);
      console.log("[Desktop] Normalized seed database header for desktop WASM runtime.");
    }
  } catch (err) {
    console.warn("[Desktop] Seed DB pre-package notice:", err?.message || err);
  }
}

function safeRemoveDir(dirPath) {
  if (!existsSync(dirPath)) return;
  try {
    rmSync(dirPath, { recursive: true, force: true });
  } catch (err) {
    if (err && (err.code === "EBUSY" || err.code === "EPERM")) {
      console.log("[Desktop] Output directory is locked (EBUSY). Terminating any running OmniSystem_Pro_ERP instances...");
      try {
        if (process.platform === "win32") {
          execFileSync("taskkill", ["/f", "/im", "OmniSystem_Pro_ERP.exe"], { stdio: "ignore" });
        } else {
          execFileSync("pkill", ["-f", "OmniSystem_Pro_ERP"], { stdio: "ignore" });
        }
      } catch {}
      try {
        execFileSync(process.execPath, ["-e", "Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500)"], { stdio: "ignore" });
      } catch {}
      try {
        rmSync(dirPath, { recursive: true, force: true });
      } catch {
        try {
          const backup = dirPath + "_old_" + Date.now();
          require("node:fs").renameSync(dirPath, backup);
          rmSync(backup, { recursive: true, force: true });
        } catch {}
      }
    }
  }
}

const packagerBin = path.join(rootDir, "node_modules", "@electron", "packager", "bin", "electron-packager.mjs");
const builderBin = path.join(rootDir, "node_modules", "electron-builder", "cli.js");
const cacheDir = path.join(rootDir, ".electron-cache");
const electronDistDir = path.join(rootDir, "node_modules", "electron", "dist");

function resolveElectronVersion() {
  try {
    const installedPkg = JSON.parse(readFileSync(path.join(rootDir, "node_modules", "electron", "package.json"), "utf8"));
    if (installedPkg?.version) return installedPkg.version;
  } catch {}
  try {
    const rootPkg = JSON.parse(readFileSync(path.join(rootDir, "package.json"), "utf8"));
    const spec = rootPkg?.optionalDependencies?.electron || rootPkg?.devDependencies?.electron || "33.2.1";
    return String(spec).replace(/^[^\d]*/, "");
  } catch {}
  return "33.2.1";
}

function findLocalElectronZip(version) {
  const exactName = `electron-v${version}-win32-x64.zip`;
  const major = String(version).split(".")[0];
  const majorPrefix = `electron-v${major}.`;
  const candidates = [cacheDir];
  const home = os.homedir();
  if (process.env.LOCALAPPDATA) candidates.push(path.join(process.env.LOCALAPPDATA, "electron", "Cache"));
  if (process.env.APPDATA) candidates.push(path.join(process.env.APPDATA, "electron", "Cache"));
  candidates.push(path.join(home, "AppData", "Local", "electron", "Cache"));
  candidates.push(path.join(home, ".cache", "electron"));

  const walk = (dir, depth = 0) => {
    if (depth > 3 || !existsSync(dir)) return null;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return null;
    }
    for (const e of entries) {
      if (e.isFile() && e.name === exactName) {
        const p = path.join(dir, e.name);
        if (statSync(p).size > 30 * 1024 * 1024) return { dir, version };
      }
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        const res = walk(path.join(dir, e.name), depth + 1);
        if (res) return res;
      }
    }
    for (const e of entries) {
      if (e.isFile() && e.name.startsWith(majorPrefix) && e.name.endsWith("-win32-x64.zip")) {
        const p = path.join(dir, e.name);
        if (statSync(p).size > 30 * 1024 * 1024) {
          const m = e.name.match(/^electron-v(.+)-win32-x64\.zip$/);
          return { dir, version: m ? m[1] : version };
        }
      }
    }
    return null;
  };

  for (const dir of candidates) {
    const found = walk(dir, 0);
    if (found) return found;
  }
  return null;
}

const electronVersion = resolveElectronVersion();

const mirrorStrategies = [
  { label: "GitHub Official", env: {} },
  {
    label: "NPMMirror Electron CDN",
    env: {
      ELECTRON_MIRROR: "https://cdn.npmmirror.com/binaries/electron/",
      ELECTRON_CUSTOM_DIR: "{{ version }}",
    },
  },
  {
    label: "NPMMirror Mirrors",
    env: {
      ELECTRON_MIRROR: "https://npmmirror.com/mirrors/electron/",
      ELECTRON_CUSTOM_DIR: "{{ version }}",
    },
  },
];

if (mode === "packager") {
  if (!existsSync(packagerBin)) {
    console.error("[Desktop] @electron/packager is not installed. Run npm install first.");
    process.exit(1);
  }
  prepareSeedDatabaseForDesktop();
  safeRemoveDir(path.join(rootDir, "dist-desktop", "OmniSystem_Pro_ERP-win32-x64"));
  const ignorePatterns = [
    "^/\\.git",
    "^/\\.gitignore",
    "^/\\.npmignore",
    "^/\\.aistudio",
    "^/\\.cache",
    "^/\\.electron-cache",
    "^/dist-desktop",
    "^/dist/.*\\.map$",
    "^/src($|/)",
    "^/artifacts/pos-system($|/)",
    "^/artifacts/mockup-sandbox($|/)",
    "^/artifacts/api-server/src($|/)",
    "^/artifacts/api-server/data/.*\\.(corrupt\\..*|wal|shm|lock)$",
    "^/(fix_.*|test[-_].*|patch_.*|rewrite_.*|update-.*|find_.*|add-user|alter-db|check_db)\\.(mjs|js|ts)$",
    "^/[^/]+\\.(md|bat|log|txt)$",
    "^/(electron-main\\.ts|preload\\.ts|server\\.ts|server-runner\\.ts|vite\\.config\\.ts|tsconfig.*\\.json|Dockerfile|render\\.yaml|bun\\.lock|pnpm-workspace\\.yaml|package-lock\\.json|firebase-applet-config\\.json)$"
  ].join("|");

  const args = [
    "--dns-result-order=ipv4first",
    packagerBin,
    ".",
    "OmniSystem_Pro_ERP",
    "--overwrite",
    "--out=dist-desktop",
    "--platform=win32",
    "--arch=x64",
    "--icon=public/omnisystem-logo.ico",
    "--app-copyright=Copyright © 2026 اتقان سوفت",
    "--win32metadata.CompanyName=اتقان سوفت",
    "--win32metadata.ProductName=OmniSystem Pro ERP",
    "--win32metadata.FileDescription=OmniSystem Pro ERP",
    "--asar.unpack=**/*.{node,wasm}",
    "--asar.unpackDir={artifacts/api-server/data,node_modules/node-sqlite3-wasm}",
    `--ignore=(${ignorePatterns})`,
  ];

  const cachedZipInfo = findLocalElectronZip(electronVersion);
  if (cachedZipInfo) {
    console.log(`[Desktop] Packaging offline with local Electron v${cachedZipInfo.version} from ${cachedZipInfo.dir}`);
    console.log("[Desktop] Copying runtime files, pruning devDependencies, and packing app.asar (please wait 1-2 minutes)...");
    args.push(`--electron-zip-dir=${cachedZipInfo.dir}`);
    args.push(`--electron-version=${cachedZipInfo.version}`);
    execFileSync(process.execPath, args, {
      cwd: rootDir,
      stdio: "inherit",
    });
    console.log("[Desktop] Desktop package created successfully in dist-desktop\\OmniSystem_Pro_ERP-win32-x64");
    process.exit(0);
  }

  for (const strategy of mirrorStrategies) {
    console.log(`[Desktop] Packaging with @electron/packager (${strategy.label})...`);
    console.log("[Desktop] Copying runtime files and packing app.asar (please wait 1-2 minutes)...");
    try {
      execFileSync(process.execPath, args, {
        cwd: rootDir,
        stdio: "inherit",
        env: { ...process.env, ...strategy.env },
      });
      console.log("[Desktop] Desktop package created successfully in dist-desktop\\OmniSystem_Pro_ERP-win32-x64");
      process.exit(0);
    } catch {
      console.warn(`[Desktop] Packaging attempt (${strategy.label}) failed, trying next mirror...`);
    }
  }
  process.exit(1);
}

if (mode === "builder") {
  if (!existsSync(builderBin)) {
    console.error("[Desktop] electron-builder is not installed. Run npm install first.");
    process.exit(1);
  }
  prepareSeedDatabaseForDesktop();
  safeRemoveDir(path.join(rootDir, "dist-desktop", "win-unpacked"));
  const args = ["--dns-result-order=ipv4first", builderBin, "--win", "--x64"];
  if (existsSync(path.join(electronDistDir, "electron.exe"))) {
    args.push(`--config.electronDist=${electronDistDir}`);
    args.push(`--config.electronVersion=${electronVersion}`);
  }

  for (const strategy of mirrorStrategies) {
    console.log(`[Desktop] Building portable/installer with electron-builder (${strategy.label})...`);
    try {
      execFileSync(process.execPath, args, {
        cwd: rootDir,
        stdio: "inherit",
        env: { ...process.env, ...strategy.env },
      });
      [
        "dist-desktop/win-unpacked",
        "dist-desktop/win-unpacked.tmp",
        "dist-desktop/builder-effective-config.yaml",
      ].forEach((p) => {
        try {
          rmSync(path.join(rootDir, p), { recursive: true, force: true });
        } catch {}
      });
      process.exit(0);
    } catch {
      console.warn(`[Desktop] Builder attempt (${strategy.label}) failed, trying next mirror...`);
    }
  }
  process.exit(1);
}

console.error(`Unknown mode: ${mode}`);
process.exit(1);
