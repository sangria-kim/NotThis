"use strict";

const path = require("node:path");
const fs = require("node:fs/promises");
const prefix = "af-local://preview/.notthis-libs/";
const libraries = {
  "chart.js": ["dist/chart.umd.min.js", "LICENSE.md"],
  echarts: ["dist/echarts.min.js", "LICENSE", "NOTICE", "licenses"],
};
const modules = path.resolve(__dirname, "../node_modules");

function chartLibrary(src) {
  if (!URL.canParse(src)) return null;
  const url = new URL(src);
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  let spec = url.pathname;
  if (url.hostname === "cdn.jsdelivr.net" && spec.startsWith("/npm/")) spec = spec.slice(5);
  else if (url.hostname === "unpkg.com") spec = spec.slice(1);
  else if (url.hostname === "cdnjs.cloudflare.com")
    spec = spec.replace(/^\/ajax\/libs\/(chart\.js|echarts)\//i,"$1@");
  else return null;
  if (/^chart\.js(?:@4(?:\.\d+){0,2})?(?:\/(?:dist\/)?chart(?:\.umd)?(?:\.min)?\.js)?$/i.test(spec))
    return "chart.js";
  if (/^echarts(?:@5(?:\.\d+){0,2})?(?:\/(?:dist\/)?echarts(?:\.min)?\.js)?$/i.test(spec))
    return "echarts";
  return null;
}

// Only rewrite compatible classic script references in the preview copy.
// Never download CDN code or strip integrity checks from a pinned script.
function localizeCharts(html) {
  return html.replace(/<script\b[^>]*>/gi, tag => {
    if (/\s(?:integrity\s*=|type\s*=\s*["']?module\b)/i.test(tag)) return tag;
    return tag.replace(/(\ssrc\s*=\s*)(["'])([^"']+)\2/i, (attr, key, quote, src) => {
      const library = chartLibrary(src);
      return library ? key + quote + prefix + library + quote : attr;
    });
  });
}

async function chartBytes(url) {
  const key = url.slice(prefix.length);
  if (!url.startsWith(prefix) || !Object.hasOwn(libraries,key)) return null;
  return fs.readFile(path.join(modules,key,libraries[key][0]));
}
module.exports = {libraries, localizeCharts, chartBytes};
