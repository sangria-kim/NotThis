"use strict";
const path = require("node:path");
const { isUtf8 } = require("node:buffer");
const fs = require("node:fs/promises");
const { readLimited } = require("./model");
const {localizeCharts, chartBytes} = require("./offline-charts");
const types = {
  ".html": "text/html",
  ".htm": "text/html",
  ".css": "text/css",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".ico": "image/x-icon",
  ".avif": "image/avif",
};
const csp =
  "default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'";
const dynamicTypes = {
  ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json",
  ".csv": "text/csv",
};
const dynamicCsp = csp.replace("script-src 'none'", "script-src 'self' 'unsafe-inline'")
  + "; connect-src 'self' data:; worker-src 'none'; sandbox allow-scripts allow-same-origin";
// Run before document code. These socket and cross-context APIs are not needed
// for local charts, and some are not covered by the ordinary request filter.
const previewGuard = Buffer.from("<script>(()=>{for(const k of ['RTCPeerConnection','webkitRTCPeerConnection'," +
  "'WebTransport','WebSocket','Worker','SharedWorker','BroadcastChannel','PresentationRequest']){" +
  "Object.defineProperty(globalThis,k,{value:undefined,configurable:false,writable:false});}})();</script>");
function guardedHtml(bytes) {
  bytes = Buffer.from(localizeCharts(bytes.toString("utf8")));
  const prefix = /^(?:\xef\xbb\xbf)?[ \r\n\t]*(?:<!doctype[^>]*>)?/i.exec(bytes.subarray(0, 1024).toString("latin1"))[0];
  return Buffer.concat([bytes.subarray(0, prefix.length), previewGuard, bytes.subarray(prefix.length)]);
}
function inside(root, file) {
  const rel = path.relative(root, file);
  return (
    rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel)
  );
}
async function resolveAsset(root, address, dynamic = false) {
  const u = new URL(address);
  if (
    u.protocol !== "af-local:" ||
    u.host !== "preview" ||
    u.username ||
    u.password
  )
    return null;
  const rel = decodeURIComponent(u.pathname).slice(1);
  if (
    !rel ||
    /[\\:\0]/.test(rel) ||
    rel.split("/").some((part) => part === ".." || part === ".")
  )
    return null;
  // Check each component before resolving it, including Windows junctions.
  let file = root;
  for (const part of rel.split("/")) {
    file = path.join(file, part);
    if ((await fs.lstat(file)).isSymbolicLink()) return null;
  }
  const real = await fs.realpath(file);
  const ext = path.extname(real).toLowerCase();
  const mime = types[ext] || (dynamic && dynamicTypes[ext]);
  return inside(root, real) && mime ? { file: real, mime } : null;
}
async function serve(root, request, dynamic = false, onRead) {
  try {
    if (request.method !== "GET") return new Response(null, {status:403});
    const chart = dynamic && await chartBytes(request.url);
    if (chart) return new Response(chart, {headers:{"Content-Type":"text/javascript","Cache-Control":"no-store"}});
    const asset = await resolveAsset(root, request.url, dynamic);
    if (asset) {
      const bytes = await readLimited(asset.file, 64 * 1024 * 1024);
      if (asset.mime === "text/html") {
        // The guard must be parsed before any document script. Keep legacy encodings static.
        dynamic = dynamic && isUtf8(bytes);
        onRead?.(asset.file, bytes, dynamic);
      }
      const html = dynamic && asset.mime === "text/html";
      return new Response(html ? guardedHtml(bytes) : bytes, {
        headers: {
          "Content-Type": html ? "text/html; charset=utf-8" : asset.mime,
          "Content-Security-Policy": dynamic ? dynamicCsp : csp,
          "X-DNS-Prefetch-Control": "off",
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store",
        },
      });
    }
  } catch {}
  return new Response(null, { status: 403 });
}
module.exports = { resolveAsset, serve };
