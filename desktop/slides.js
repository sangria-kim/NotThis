"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);
const { check, readLimited } = require("./model");
const messages = {
  EXTERNAL:
    "외부 연결 또는 포함된 개체가 있는 PPTX입니다. 연결과 개체를 제거한 사본을 열어 주세요.",
  LIMIT: "프레젠테이션이 지원 용량 또는 슬라이드 수를 초과합니다.",
  NO_POWERPOINT: "Microsoft PowerPoint를 설치한 후 다시 열어 주세요.",
};
async function readSlides(bytes, makeScreen) {
  check(
    process.platform === "win32",
    "PPTX 미리보기에는 Windows용 Microsoft PowerPoint가 필요합니다.",
  );
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "af-slides-"));
  try {
    await fs.writeFile(path.join(dir, "source.pptx"), bytes, { flag: "wx" });
    try {
      const exe = path.join(
        process.env.SystemRoot,
        "System32",
        "WindowsPowerShell",
        "v1.0",
        "powershell.exe",
      );
      await run(
        exe,
        [
          "-NoProfile",
          "-NonInteractive",
          "-ExecutionPolicy",
          "Bypass",
          "-File",
          path.join(__dirname, "../native/render-slides.ps1"),
        ],
        {
          windowsHide: true,
          timeout: 120000,
          maxBuffer: 16384,
          env: { ...process.env, AF_SLIDE_FOLDER: dir },
        },
      );
    } catch (err) {
      throw new Error(
        err.killed
          ? "슬라이드 읽기 시간이 초과되었습니다. PowerPoint의 대화 상자를 확인해 주세요."
          : messages[String(err.stdout).trim()] ||
            "슬라이드를 열 수 없습니다. PowerPoint에서 파일을 확인해 주세요.",
      );
    }
    const files = (await fs.readdir(dir))
      .filter((f) => /^slide-\d{4}\.png$/.test(f))
      .sort();
    check(files.length > 0, "프레젠테이션에 슬라이드가 없습니다.");
    const result = [];
    for (const [i, file] of files.entries())
      result.push({
        ...makeScreen(
          await readLimited(path.join(dir, file)),
          "슬라이드 " + (i + 1),
        ),
        slide: i + 1,
      });
    return result;
  } finally {
    await fs
      .rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
      .catch(() => {});
  }
}
module.exports = { readSlides };
