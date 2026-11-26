"use strict";
const path = require("node:path");
const { spawn } = require("node:child_process");
async function copyMemo(text, clipboard) {
  if (process.platform !== "win32") {
    clipboard.writeText(text);
    return true;
  }
  const exe = path.join(
    process.env.SystemRoot,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  return new Promise((resolve, reject) => {
    const proc = spawn(
      exe,
      [
        "-NoProfile",
        "-STA",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        path.join(__dirname, "../native/copy-memo.ps1"),
      ],
      {
        windowsHide: true,
        stdio: ["pipe", "ignore", "ignore"],
        timeout: 15000,
      },
    );
    const fail = () =>
      reject(new Error("클립보드에 복사하지 못했습니다. 다시 시도해 주세요."));
    proc.on("error", fail);
    proc.stdin.on("error", fail);
    proc.on("exit", (code) => (code === 0 ? resolve(true) : fail()));
    proc.stdin.end(text, "utf8");
  });
}
module.exports = { copyMemo };
