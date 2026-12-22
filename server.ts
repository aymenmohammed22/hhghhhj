import app from "./artifacts/api-server/src/app";
import { db, closeDatabase } from "./artifacts/api-server/src/lib/sqlite";
import { stopWhatsAppScheduler } from "./artifacts/api-server/src/whatsapp-service";
import express from "express";
import path from "node:path";
import fs from "node:fs";

const _dirname = typeof __dirname !== "undefined" ? __dirname : process.cwd();
const isBundledServer = typeof __filename !== "undefined" && __filename.endsWith("server.cjs");

const DEFAULT_PORT = process.env.PORT
  ? parseInt(process.env.PORT, 10)
  : (process.env.ELECTRON_WORKER_PORT
    ? parseInt(process.env.ELECTRON_WORKER_PORT, 10)
    : 3000);

let staticMounted = false;

export async function startServer(portOverride?: number) {
  const PORT = portOverride || DEFAULT_PORT;
  const isProd = process.env.NODE_ENV === "production" || (isBundledServer && process.env.NODE_ENV !== "development");

  if (!isProd) {
    if (!staticMounted) {
      staticMounted = true;
      const { createServer: createViteServer } = await import("vite");
      const vite = await createViteServer({
        server: { middlewareMode: true, hmr: false },
        appType: "spa",
        configFile: path.resolve(process.cwd(), "vite.config.ts")
      });
      app.use(vite.middlewares);
    }
  } else if (!staticMounted) {
    staticMounted = true;
    const unpackedRoot = process.env.APP_ROOT && process.env.APP_ROOT.includes(".asar")
      ? process.env.APP_ROOT.replace(/\.asar([\\/]?)/, ".asar.unpacked$1")
      : "";
    const candidates = [
      unpackedRoot ? path.resolve(unpackedRoot, "dist", "public") : "",
      unpackedRoot ? path.resolve(unpackedRoot, "dist") : "",
      (process as any).resourcesPath ? path.join((process as any).resourcesPath, "app.asar.unpacked", "dist", "public") : "",
      (process as any).resourcesPath ? path.join((process as any).resourcesPath, "app.asar.unpacked", "dist") : "",
      process.env.APP_ROOT ? path.resolve(process.env.APP_ROOT, "dist", "public") : "",
      process.env.APP_ROOT ? path.resolve(process.env.APP_ROOT, "dist") : "",
      process.env.APP_ROOT ? path.resolve(process.env.APP_ROOT, "artifacts/pos-system/dist/public") : "",
      process.env.APP_ROOT ? path.resolve(process.env.APP_ROOT, "artifacts/pos-system/dist") : "",
      (process as any).resourcesPath ? path.join((process as any).resourcesPath, "app", "dist", "public") : "",
      (process as any).resourcesPath ? path.join((process as any).resourcesPath, "app", "dist") : "",
      (process as any).resourcesPath ? path.join((process as any).resourcesPath, "dist", "public") : "",
      (process as any).resourcesPath ? path.join((process as any).resourcesPath, "dist") : "",
      path.resolve(_dirname, "public"),
      path.resolve(_dirname), // في حال تشغيل dist/server.cjs يكون _dirname هو مجلد dist نفسه
      path.resolve(_dirname, "dist", "public"),
      path.resolve(_dirname, "dist"),
      path.resolve(_dirname, "../dist/public"),
      path.resolve(_dirname, "../dist"),
      path.resolve(_dirname, "../../dist/public"),
      path.resolve(_dirname, "../../dist"),
      path.resolve(process.cwd(), "dist/public"),
      path.resolve(process.cwd(), "dist"),
      path.resolve(process.cwd(), "artifacts/pos-system/dist/public"),
      path.resolve(process.cwd(), "artifacts/pos-system/dist")
    ].filter(Boolean) as string[];
    
    const distPath = candidates.find((p) => fs.existsSync(path.join(p, "index.html"))) || candidates[0];
    process.env.FRONTEND_DIST = distPath;
    
    console.log(`✅ Frontend static files served from: ${distPath}`);
    
    app.use(express.static(distPath, { maxAge: "1h" }));
    const publicCandidates = [
      unpackedRoot ? path.resolve(unpackedRoot, "public") : "",
      process.env.APP_ROOT ? path.resolve(process.env.APP_ROOT, "public") : "",
      path.resolve(_dirname, "../public"),
      path.resolve(process.cwd(), "public"),
    ].filter(Boolean) as string[];
    for (const pubDir of publicCandidates) {
      if (fs.existsSync(pubDir)) {
        app.use(express.static(pubDir, { maxAge: "1h" }));
        break;
      }
    }
    
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api")) {
        res.status(404).json({ error: `API route not found: ${req.path}` });
        return;
      }
      const indexPath = path.join(distPath, "index.html");
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath, (err) => {
          if (err) next(err);
        });
      } else {
        res.send(`<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
  <meta charset="UTF-8">
  <title>OmniSystem Pro ERP</title>
  <style>
    body { font-family: Tahoma, sans-serif; background: #f8fafc; color: #1e293b; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
    .card { background: white; padding: 40px; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,0,0,0.1); text-align: center; max-width: 500px; }
    h1 { color: #2563eb; margin-bottom: 15px; }
    p { color: #64748b; line-height: 1.6; }
    .btn { display: inline-block; margin-top: 20px; background: #2563eb; color: white; padding: 10px 20px; border-radius: 6px; text-decoration: none; font-weight: bold; }
  </style>
</head>
<body>
  <div class="card">
    <h1>OmniSystem Pro ERP</h1>
    <p>جاري تشغيل النظام... إذا ظهرت هذه الرسالة، يرجى التأكد من تشغيل أمر بناء الواجهة (npm run build) أو تشغيل وضع التطوير.</p>
    <a href="/login" class="btn">الانتقال لتسجيل الدخول</a>
  </div>
</body>
</html>`);
      }
    });
  }

  return new Promise((resolve, reject) => {
    const requestedHost = process.env.HOST || "0.0.0.0";
    let triedLoopbackFallback = false;
    let activeServer: any = null;

    const attachHandlers = (srv: any, bindHost: string) => {
      activeServer = srv;
      srv.on("error", (err: any) => {
        if (!triedLoopbackFallback && bindHost === "0.0.0.0" && (err?.code === "EACCES" || err?.code === "EPERM")) {
          triedLoopbackFallback = true;
          console.warn(`⚠️ Binding ${bindHost}:${PORT} blocked (${err.code}); retrying 127.0.0.1...`);
          const fallbackSrv = app.listen(PORT, "127.0.0.1", () => {
            const actualPort = typeof fallbackSrv.address() === "object" && fallbackSrv.address() !== null ? (fallbackSrv.address() as any).port : PORT;
            console.log(`🚀 Omni System Pro ERP Server running on http://127.0.0.1:${actualPort}`);
            resolve({ server: fallbackSrv, port: actualPort });
          });
          attachHandlers(fallbackSrv, "127.0.0.1");
          return;
        }
        console.error(`Failed to start server on ${bindHost}:${PORT}:`, err);
        reject(err);
      });
    };

    const server = app.listen(PORT, requestedHost, () => {
      const actualPort = typeof server.address() === "object" && server.address() !== null ? (server.address() as any).port : PORT;
      console.log(`🚀 Omni System Pro ERP Server running on http://${requestedHost}:${actualPort}`);
      resolve({ server, port: actualPort });
    });
    attachHandlers(server, requestedHost);

    const gracefulShutdown = () => {
      console.log("Received kill signal, shutting down gracefully");
      stopWhatsAppScheduler();
      closeDatabase();
      if (activeServer) {
        if (typeof activeServer.closeAllConnections === "function") {
          try { activeServer.closeAllConnections(); } catch {}
        }
        activeServer.close(() => {
          console.log("Closed out remaining connections");
          process.exit(0);
        });
      }
      setTimeout(() => {
        console.error("Could not close connections in time, forcefully shutting down");
        process.exit(1);
      }, 3000).unref();
    };

    process.on("SIGTERM", gracefulShutdown);
    process.on("SIGINT", gracefulShutdown);
    activeHttpServerRef = activeServer;
  });
}

let activeHttpServerRef: any = null;

export function stopServer(): Promise<void> {
  return new Promise((resolve) => {
    stopWhatsAppScheduler();
    closeDatabase();
    if (activeHttpServerRef && typeof activeHttpServerRef.close === "function") {
      try {
        activeHttpServerRef.close(() => resolve());
        if (typeof activeHttpServerRef.closeAllConnections === "function") {
          activeHttpServerRef.closeAllConnections();
        }
        setTimeout(resolve, 1500).unref();
      } catch {
        resolve();
      }
    } else {
      resolve();
    }
  });
}

if (process.env.NO_SERVER_AUTOSTART !== "true") {
  startServer().catch((err) => {
    console.error("Failed to start server:", err);
    process.exit(1);
  });
}

export default app;