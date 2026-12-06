"use strict";
const path = require("node:path");

function workspacePaths(platform, appPath, resourcesPath, executable, documents) {
  const p = platform === "win32" ? path.win32 : path;
  // Do not use Electron's binary folder when running from the development tree.
  const installed = platform === "win32" && resourcesPath &&
    p.resolve(appPath).toLowerCase() === p.resolve(resourcesPath, "app").toLowerCase() &&
    ["notthis.exe","markupnote.exe"].includes(p.basename(executable).toLowerCase());
  const root = installed ? p.dirname(executable) : p.join(documents, "NotThis");
  return { samples: p.join(root, "samples"), feedback: p.join(root, "feedback") };
}

module.exports = { workspacePaths };
