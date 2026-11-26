"use strict";
const path = require("node:path");
const fs = require("node:fs/promises");
const { readLimited } = require("./model");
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
function inside(root, file) {
  const rel = path.relative(root, file);
  return (
    rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel)
  );
}
async function resolveAsset(root, address) {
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
  const mime = types[path.extname(real).toLowerCase()];
  return inside(root, real) && mime ? { file: real, mime } : null;
}
async function serve(root, request) {
  try {
    const asset =
      request.method === "GET" && (await resolveAsset(root, request.url));
    if (asset)
      return new Response(await readLimited(asset.file, 64 * 1024 * 1024), {
        headers: {
          "Content-Type": asset.mime,
          "Content-Security-Policy": csp,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store",
        },
      });
  } catch {}
  return new Response(null, { status: 403 });
}
module.exports = { resolveAsset, serve };
