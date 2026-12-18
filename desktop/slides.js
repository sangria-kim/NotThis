"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);
const { check, readLimited, resolveInputPath, MAX_BYTES } = require("./model");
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
    let result;
    try {
      const exe = path.join(
        process.env.SystemRoot,
        "System32",
        "WindowsPowerShell",
        "v1.0",
        "powershell.exe",
      );
      result = await run(
        exe,
        [
          "-NoProfile",
          "-NonInteractive",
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
            "PowerPoint에서 파일과 사내 실행 정책을 확인해 주세요. 이미지 내보내기가 허용되면 슬라이드를 PNG나 JPG로 저장한 뒤 여러 장을 함께 열 수 있습니다.",
      );
    }
    const files = slideFiles(await fs.readdir(dir), result.stdout);
    const screens = [];
    for (const [i, file] of files.entries())
      screens.push({
        ...makeScreen(
          await readLimited(path.join(dir, file)),
          "슬라이드 " + (i + 1),
        ),
        slide: i + 1,
      });
    return screens;
  } finally {
    await fs
      .rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
      .catch(() => {});
  }
}
function slideFiles(entries, message) {
  const count = Number(/^OK ([1-9]\d{0,2})$/.exec(String(message).trim())?.[1]);
  const files = entries.filter((file) => /^slide-\d{4}\.png$/.test(file)).sort();
  check(count > 0 && count <= 500 && files.length === count &&
    files.every((file, i) => file === "slide-" + String(i + 1).padStart(4, "0") + ".png"),
  "일부 슬라이드 이미지를 읽지 못했습니다. 원본을 확인해 주세요.");
  return files;
}

async function readSlideImages(inputs, makeScreen) {
  check(inputs.length >= 2 && inputs.length <= 500, "이미지는 한 번에 2~500장까지 함께 열 수 있습니다.");
  const files = [];
  const seen = new Set();
  for (const input of inputs) {
    const file = await resolveInputPath(input);
    const name = path.basename(file).normalize("NFC");
    check(/\.(png|jpe?g)$/i.test(name), "여러 파일을 열 때는 PNG·JPG·JPEG 이미지만 선택해 주세요.");
    check(!seen.has(file), "같은 이미지가 여러 번 선택되었습니다.");
    seen.add(file);
    const match = /^(?:슬라이드|slide)[ _-]*(\d{1,6})\.(?:png|jpe?g)$/i.exec(name);
    files.push({ file, name, number: match ? Number(match[1]) : 0 });
  }
  // Preserve gaps in a PowerPoint export only when every page number is unambiguous.
  const numbers = new Set(files.map(f => f.number));
  const numbered = !numbers.has(0) && numbers.size === files.length;
  const collator = new Intl.Collator("ko", { numeric: true, sensitivity: "base" });
  files.sort((a, b) => numbered ? a.number - b.number : collator.compare(a.name, b.name));

  const screens = [];
  let total = 0;
  for (const { file, name, number } of files) {
    let screen;
    try {
      screen = makeScreen(await readLimited(file), name);
    } catch (error) {
      if (error.code) throw error;
      throw new Error(name + " · " + error.message);
    }
    total += screen.png.length;
    check(total < MAX_BYTES, "프로젝트 용량이 200MB를 초과했습니다. 이미지를 나누어 열어 주세요.");
    screen.slide = numbered ? number : screens.length + 1;
    screens.push(screen);
  }
  return screens;
}
module.exports = { readSlides, slideFiles, readSlideImages };
