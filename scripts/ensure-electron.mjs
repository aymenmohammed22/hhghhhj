import { createHash } from "node:crypto";
import {
  appendFileSync,
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { execFileSync, execSync } from "node:child_process";

const rootDir = process.cwd();
const electronDir = path.join(rootDir, "node_modules", "electron");
const installScript = path.join(electronDir, "install.js");
const pathTxt = path.join(electronDir, "path.txt");
const cacheDir = path.join(rootDir, ".electron-cache");

function getWantedElectronSpec() {
  try {
    const pkg = JSON.parse(readFileSync(path.join(rootDir, "package.json"), "utf8"));
    return pkg?.optionalDependencies?.electron || pkg?.devDependencies?.electron || "^33.2.1";
  } catch {
    return "^33.2.1";
  }
}

function getMajorVersion(verSpec) {
  const m = String(verSpec).match(/(\d+)/);
  return m ? m[1] : "33";
}

function getPlatformPath(platform) {
  switch (platform) {
    case "mas":
    case "darwin":
      return "Electron.app/Contents/MacOS/Electron";
    case "freebsd":
    case "openbsd":
    case "linux":
      return "electron";
    case "win32":
      return "electron.exe";
    default:
      throw new Error(`Electron builds are not available on platform: ${platform}`);
  }
}

function isElectronReady(wantedMajor) {
  if (!existsSync(pathTxt)) return false;
  try {
    const pkg = JSON.parse(readFileSync(path.join(electronDir, "package.json"), "utf8"));
    if (wantedMajor && getMajorVersion(pkg?.version) !== wantedMajor) {
      return false;
    }
    const rel = readFileSync(pathTxt, "utf8").trim();
    return Boolean(rel && existsSync(path.join(electronDir, "dist", rel)));
  } catch {
    return false;
  }
}

function getSystemElectronCacheDirs() {
  const dirs = [cacheDir];
  const home = os.homedir();
  if (process.platform === "win32") {
    if (process.env.LOCALAPPDATA) {
      dirs.push(path.join(process.env.LOCALAPPDATA, "electron", "Cache"));
    }
    if (process.env.APPDATA) {
      dirs.push(path.join(process.env.APPDATA, "electron", "Cache"));
    }
    dirs.push(path.join(home, "AppData", "Local", "electron", "Cache"));
  } else if (process.platform === "darwin") {
    dirs.push(path.join(home, "Library", "Caches", "electron"));
  } else {
    if (process.env.XDG_CACHE_HOME) {
      dirs.push(path.join(process.env.XDG_CACHE_HOME, "electron"));
    }
    dirs.push(path.join(home, ".cache", "electron"));
  }
  if (process.env.electron_config_cache) {
    dirs.unshift(process.env.electron_config_cache);
  }
  return Array.from(new Set(dirs.filter(Boolean)));
}

function findCachedZipRecursive(dir, exactName, majorPrefix, suffix, depth = 0) {
  if (depth > 3 || !existsSync(dir)) return null;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    if (entry.isFile() && entry.name === exactName) {
      const full = path.join(dir, entry.name);
      if (statSync(full).size > 30 * 1024 * 1024) return full;
    }
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      const found = findCachedZipRecursive(path.join(dir, entry.name), exactName, majorPrefix, suffix, depth + 1);
      if (found) return found;
    }
  }
  for (const entry of entries) {
    if (entry.isFile() && entry.name.startsWith(majorPrefix) && entry.name.endsWith(suffix)) {
      const full = path.join(dir, entry.name);
      if (statSync(full).size > 30 * 1024 * 1024) return full;
    }
  }
  return null;
}

function findExistingLocalZip(version, platform, arch) {
  const exactName = `electron-v${version}-${platform}-${arch}.zip`;
  const major = String(version).split(".")[0];
  const majorPrefix = `electron-v${major}.`;
  const suffix = `-${platform}-${arch}.zip`;
  for (const dir of getSystemElectronCacheDirs()) {
    const found = findCachedZipRecursive(dir, exactName, majorPrefix, suffix, 0);
    if (found) return found;
  }
  return null;
}

async function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

async function fetchWithTimeout(url, headers = {}, timeoutMs = 45000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      headers: {
        "User-Agent": "OmniSystem-Pro-Electron-Downloader/1.0",
        "Connection": "close",
        ...headers,
      },
      redirect: "follow",
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function probeRemoteFile(url) {
  try {
    const res = await fetchWithTimeout(url, { Range: "bytes=0-0" }, 30000);
    const contentRange = res.headers.get("content-range");
    if (res.status === 206 && contentRange) {
      const m = contentRange.match(/bytes\s+0-0\/(\d+)/i);
      if (m) {
        await res.body?.cancel();
        return { totalBytes: Number(m[1]), supportsRange: true };
      }
    }
    const len = Number(res.headers.get("content-length") || 0);
    await res.body?.cancel();
    if (res.ok && len > 0) {
      return { totalBytes: len, supportsRange: res.headers.get("accept-ranges") === "bytes" };
    }
  } catch {}
  return null;
}

async function downloadResumableZip(zipName, expectedSha256, version, destZipPath) {
  mkdirSync(cacheDir, { recursive: true });
  const partPath = `${destZipPath}.part`;

  if (existsSync(destZipPath)) {
    if (!expectedSha256 || (await sha256File(destZipPath)) === expectedSha256) {
      console.log(`[Electron] Using verified cached archive: ${destZipPath}`);
      return destZipPath;
    }
    rmSync(destZipPath, { force: true });
  }

  const urls = [
    `https://github.com/electron/electron/releases/download/v${version}/${zipName}`,
    `https://cdn.npmmirror.com/binaries/electron/${version}/${zipName}`,
    `https://npmmirror.com/mirrors/electron/${version}/${zipName}`,
  ];

  const CHUNK_SIZE = 512 * 1024; // 512 KB per request to avoid keep-alive/socket resets on slow lines
  let activeUrlIndex = 0;
  let totalBytes = 0;
  let consecutiveFailures = 0;
  let lastLoggedPct = -5;

  for (let attempt = 0; attempt < 800; attempt++) {
    const url = urls[activeUrlIndex % urls.length];

    if (!totalBytes) {
      console.log(`[Electron] Connecting to ${new URL(url).hostname} for ${zipName}...`);
      const probe = await probeRemoteFile(url);
      if (probe && probe.totalBytes > 0) {
        totalBytes = probe.totalBytes;
        console.log(
          `[Electron] Archive size: ${(totalBytes / (1024 * 1024)).toFixed(1)} MB (resumable 512KB chunks enabled)`
        );
      } else {
        activeUrlIndex++;
        continue;
      }
    }

    const currentSize = existsSync(partPath) ? statSync(partPath).size : 0;
    if (currentSize >= totalBytes) {
      break;
    }

    const endByte = Math.min(currentSize + CHUNK_SIZE - 1, totalBytes - 1);
    try {
      const res = await fetchWithTimeout(
        url,
        { Range: `bytes=${currentSize}-${endByte}` },
        60000
      );

      if (res.status !== 206 && !(res.status === 200 && currentSize === 0)) {
        await res.body?.cancel();
        throw new Error(`Unexpected HTTP status ${res.status}`);
      }

      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length === 0) {
        throw new Error("Empty chunk received");
      }

      if (res.status === 200 && currentSize === 0) {
        writeFileSync(partPath, buf);
      } else {
        appendFileSync(partPath, buf);
      }

      consecutiveFailures = 0;
      const newSize = statSync(partPath).size;
      const pct = Math.floor((newSize / totalBytes) * 100);
      if (pct >= lastLoggedPct + 5 || newSize >= totalBytes) {
        lastLoggedPct = pct;
        console.log(
          `[Electron] Downloading ${zipName}: ${pct}% (${(newSize / (1024 * 1024)).toFixed(1)} / ${(totalBytes / (1024 * 1024)).toFixed(1)} MB)`
        );
      }

      if (newSize >= totalBytes) {
        break;
      }
    } catch (err) {
      consecutiveFailures++;
      console.warn(
        `[Electron] Chunk paused at ${(currentSize / (1024 * 1024)).toFixed(1)} MB (${err?.message || "connection reset"}), resuming...`
      );
      if (consecutiveFailures >= 3) {
        activeUrlIndex++;
        consecutiveFailures = 0;
      }
      await new Promise((r) => setTimeout(r, 1200));
    }
  }

  if (!existsSync(partPath) || statSync(partPath).size < totalBytes) {
    throw new Error(`Incomplete download for ${zipName}`);
  }

  if (expectedSha256) {
    console.log("[Electron] Verifying SHA-256 checksum...");
    const actualHash = await sha256File(partPath);
    if (actualHash !== expectedSha256) {
      rmSync(partPath, { force: true });
      throw new Error(`Checksum mismatch (${actualHash} !== ${expectedSha256})`);
    }
  }

  renameSync(partPath, destZipPath);
  return destZipPath;
}

async function extractElectronZip(zipPath, platform) {
  const localRequire = createRequire(import.meta.url);
  let extract;
  try {
    extract = localRequire(localRequire.resolve("extract-zip", { paths: [rootDir, electronDir] }));
  } catch {
    throw new Error("extract-zip module not found");
  }

  const distPath = path.join(electronDir, "dist");
  rmSync(distPath, { recursive: true, force: true });
  mkdirSync(distPath, { recursive: true });

  console.log(`[Electron] Extracting runtime archive from ${zipPath}...`);
  await extract(zipPath, { dir: distPath });

  const srcTypeDef = path.join(distPath, "electron.d.ts");
  const targetTypeDef = path.join(electronDir, "electron.d.ts");
  if (existsSync(srcTypeDef)) {
    renameSync(srcTypeDef, targetTypeDef);
  }

  const platformPath = getPlatformPath(platform);
  writeFileSync(pathTxt, platformPath);
  console.log("[Electron] Desktop runtime extracted and verified successfully.");
}

async function main() {
  const wantedSpec = getWantedElectronSpec();
  const wantedMajor = getMajorVersion(wantedSpec);

  if (isElectronReady(wantedMajor)) {
    console.log("[Electron] Desktop runtime binary is already ready.");
    return;
  }

  let installedMajor = null;
  if (existsSync(path.join(electronDir, "package.json"))) {
    try {
      const installedPkg = JSON.parse(readFileSync(path.join(electronDir, "package.json"), "utf8"));
      installedMajor = getMajorVersion(installedPkg?.version);
    } catch {}
  }

  if (!existsSync(installScript) || (installedMajor && installedMajor !== wantedMajor)) {
    console.log(`[Electron] Aligning electron package metadata to ${wantedSpec}...`);
    try {
      const npmExec = process.env.npm_execpath;
      if (npmExec && /\.(c|m)?js$/i.test(npmExec) && existsSync(npmExec)) {
        execFileSync(
          process.execPath,
          [
            "--dns-result-order=ipv4first",
            npmExec,
            "install",
            "--no-save",
            "--ignore-scripts",
            "--no-audit",
            "--no-fund",
            `electron@${wantedSpec}`,
          ],
          { cwd: rootDir, stdio: "inherit" }
        );
      } else {
        execSync(`npm install --no-save --ignore-scripts --no-audit --no-fund "electron@${wantedSpec}"`, {
          cwd: rootDir,
          stdio: "inherit",
          env: {
            ...process.env,
            NODE_OPTIONS: `${process.env.NODE_OPTIONS || ""} --dns-result-order=ipv4first`.trim(),
          },
        });
      }
    } catch (err) {
      console.error("[Electron] Failed to fetch electron package:", err?.message || err);
      process.exit(1);
    }
  }

  const pkg = JSON.parse(readFileSync(path.join(electronDir, "package.json"), "utf8"));
  const version = pkg.version;
  const platform = process.env.npm_config_platform || os.platform();
  const arch = process.env.npm_config_arch || os.arch();
  const zipName = `electron-v${version}-${platform}-${arch}.zip`;
  const destZipPath = path.join(cacheDir, zipName);

  const localZip = findExistingLocalZip(version, platform, arch);
  if (localZip) {
    console.log(`[Electron] Found local Electron archive on disk: ${localZip}`);
    mkdirSync(cacheDir, { recursive: true });
    const targetCacheZip = path.join(cacheDir, path.basename(localZip));
    if (path.resolve(localZip) !== path.resolve(targetCacheZip) && !existsSync(targetCacheZip)) {
      copyFileSync(localZip, targetCacheZip);
    }
    await extractElectronZip(localZip, platform);
    return;
  }

  let expectedSha256 = null;
  try {
    const checksums = JSON.parse(readFileSync(path.join(electronDir, "checksums.json"), "utf8"));
    expectedSha256 = checksums[zipName] || null;
  } catch {}

  try {
    await downloadResumableZip(zipName, expectedSha256, version, destZipPath);
    await extractElectronZip(destZipPath, platform);
  } catch (err) {
    console.error("[Electron] Resumable download failed:", err?.message || err);
    process.exit(1);
  }
}

main();
