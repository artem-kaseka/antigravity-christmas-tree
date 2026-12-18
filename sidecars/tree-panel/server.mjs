/**
 * Lightweight zero-dependency static HTTP server for the Antigravity sidecar panel.
 * Serves the prebuilt Vite bundle from ./dist on ANTIGRAVITY_SIDECAR_WEB_PORT.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { basename, dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const distDir = resolve(__dirname, "dist");
const distPrefix = distDir.endsWith(sep) ? distDir : `${distDir}${sep}`;
const port = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || 0);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".wav": "audio/wav",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Cross-Origin-Resource-Policy": "cross-origin",
};

function cacheHeaderFor(filePath, ext) {
  if (ext === ".html") return "no-store";
  if (ext === ".js" && /^app-[A-Za-z0-9_-]+\.js$/.test(basename(filePath))) {
    return "public, max-age=31536000, immutable";
  }
  return "public, max-age=3600";
}

const server = createServer((req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1");

  if (req.method === "OPTIONS" || url.pathname === "/favicon.ico") {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  if (url.pathname === "/healthz") {
    res.writeHead(200, {
      ...CORS_HEADERS,
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end("ok");
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { ...CORS_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method Not Allowed");
    return;
  }

  let relPath = "index.html";
  if (url.pathname !== "/") {
    try {
      relPath = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    } catch {
      res.writeHead(400, { ...CORS_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
      res.end("Bad Request");
      return;
    }
  }

  const fullPath = resolve(distDir, relPath);
  if (!fullPath.startsWith(distPrefix) || !existsSync(fullPath) || !statSync(fullPath).isFile()) {
    res.writeHead(404, { ...CORS_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }

  const ext = extname(fullPath).toLowerCase();
  const body = readFileSync(fullPath);

  res.writeHead(200, {
    ...CORS_HEADERS,
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Content-Length": String(body.byteLength),
    "Cache-Control": cacheHeaderFor(fullPath, ext),
    "X-Content-Type-Options": "nosniff",
  });

  if (req.method === "HEAD") {
    res.end();
    return;
  }
  res.end(body);
});

server.on("error", (error) => {
  console.error(`Christmas Tree sidecar failed to start on port ${port}: ${error.message}`);
  process.exit(1);
});

server.listen(port, "127.0.0.1", () => {
  const addr = server.address();
  const boundPort = typeof addr === "object" && addr ? addr.port : port;
  console.error(`Christmas Tree sidecar listening on http://127.0.0.1:${boundPort}`);
});

function shutdown() {
  server.close(() => process.exit(0));
  server.closeAllConnections?.();
  setTimeout(() => process.exit(0), 2000).unref();
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, shutdown);
}
