"use strict";
const { randomUUID } = require("node:crypto");
const path = require("node:path");
const fs = require("node:fs/promises");
const { fileURLToPath } = require("node:url");
const { isSlideDeck } = require("../renderer/feedback");
const { fits, MAX_BYTES, MAX_SCREENS, MAX_ANNOTATIONS } = require("../renderer/limits");
const PREFIX = "data:image/png;base64,";
function check(ok, message) {
  if (!ok) throw new Error(message);
}
function size(width, height) {
  check(
    fits(width, height),
    "지원하는 이미지 크기를 초과했거나 이미지가 손상되었습니다.",
  );
}
function string(s, max = 256) {
  return typeof s === "string" && s.length > 0 && s.length <= max;
}
function point(p) {
  return p && [p.x, p.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1);
}
// Only for PNG output from Electron. Imported projects still go through pngData.
function pngScreen(bytes, label) {
  check(bytes.length >= 24, "PNG 스냅샷을 읽을 수 없습니다.");
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  size(width, height);
  return {
    id: randomUUID(), label, width, height,
    png: PREFIX + bytes.toString("base64"),
    annotations: [],
  };
}
function pngData(data, width, height) {
  check(
    typeof data === "string" &&
      data.startsWith(PREFIX) &&
      data.length <= MAX_BYTES &&
      data.length > PREFIX.length,
    "PNG 스냅샷을 읽을 수 없습니다.",
  );
  const bytes = Buffer.from(data.slice(PREFIX.length), "base64");
  check(
    bytes.toString("base64") === data.slice(PREFIX.length) &&
      bytes.length >= 45 &&
      bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) &&
      bytes.toString("ascii", 12, 16) === "IHDR" &&
      bytes.readUInt32BE(16) === width &&
      bytes.readUInt32BE(20) === height &&
      bytes.toString("ascii", bytes.length - 8, bytes.length - 4) === "IEND",
    "PNG 스냅샷의 내용과 화면 크기가 일치하지 않습니다.",
  );
  return bytes;
}
function validate(project, decode) {
  check(
    project && project.version === 1,
    "지원하지 않는 프로젝트 형식 또는 버전입니다.",
  );
  check(project.overall === undefined || (typeof project.overall === "string" && project.overall.length <= 20000),
    "전체 지시는 20,000자 이내로 입력해 주세요.");
  const src = project.source;
  check(
    src &&
      string(src.name, 1024) &&
      (["image", "html", "markdown"].includes(src.kind) || isSlideDeck(src.kind)) &&
      (src.address === undefined || (string(src.address, 32767) && !/[\r\n\0]/.test(src.address))) &&
      (src.originalPath === undefined || string(src.originalPath, 32767)),
    "원본 정보가 올바르지 않습니다.",
  );
  check(
    Array.isArray(project.screens) &&
      project.screens.length > 0 &&
      project.screens.length <= MAX_SCREENS,
    "프로젝트 화면 목록이 올바르지 않습니다.",
  );
  const slides = new Set();
  const ids = new Set();
  const addId = (id) => {
    check(
      string(id) && !ids.has(id),
      "중복되었거나 올바르지 않은 식별자가 있습니다.",
    );
    ids.add(id);
  };
  let total = 0;
  for (const s of project.screens) {
    check(s && string(s.label, 1024), "화면 이름을 확인해 주세요.");
    addId(s.id);
    size(s.width, s.height);
    if (isSlideDeck(src.kind)) {
      check(
        Number.isSafeInteger(s.slide) && s.slide > 0 && !slides.has(s.slide),
        "슬라이드 번호가 올바르지 않습니다.",
      );
      slides.add(s.slide);
    }
    if (src.kind === "html" || src.kind === "html-slides")
      check(
        s.capture &&
          [s.capture.x, s.capture.y].every(Number.isFinite) &&
          [s.capture.width, s.capture.height].every(
            (n) => Number.isFinite(n) && n > 0,
          ),
        "HTML 캡처 정보가 올바르지 않습니다.",
      );
    const bytes = pngData(s.png, s.width, s.height);
    total += s.png.length;
    check(total < MAX_BYTES, "프로젝트 용량이 200MB를 초과했습니다.");
    if (decode) decode(bytes, s.width, s.height);
    check(
      Array.isArray(s.annotations) && s.annotations.length <= MAX_ANNOTATIONS,
      "주석 목록이 올바르지 않습니다.",
    );
    const numbers = new Set();
    check(s.nextNumber === undefined || (Number.isSafeInteger(s.nextNumber) && s.nextNumber > 0
      && s.annotations.every((a) => a && a.number < s.nextNumber)), "다음 메모 번호가 올바르지 않습니다.");
    for (const a of s.annotations) {
      check(
        a && ["pin", "stroke", "region"].includes(a.type),
        "주석 종류가 올바르지 않습니다.",
      );
      addId(a.id);
      check(
        Number.isSafeInteger(a.number) &&
          a.number > 0 &&
          !numbers.has(a.number),
        "주석 번호가 올바르지 않습니다.",
      );
      numbers.add(a.number);
      check(
        typeof a.memo === "string" && a.memo.length <= 20000,
        "메모는 20,000자 이내로 입력해 주세요.",
      );
      check(a.target === undefined || (typeof a.target === "string" && a.target.length <= 300),
        "수정 대상은 300자 이내로 입력해 주세요.");

      check(
        a.type === "pin"
          ? point(a.point)
          : Array.isArray(a.points) &&
              a.points.length >= 2 &&
              a.points.length <= 10000 &&
              a.points.every(point) &&
              (a.type !== "region" ||
                (a.points.length===2 && a.points[0].x<a.points[1].x && a.points[0].y<a.points[1].y)),
        "주석 좌표가 올바르지 않습니다.",
      );
    }
  }
  check(
    project.screens.some((s) => s.id === project.activeId),
    "선택한 화면을 찾지 못했습니다.",
  );
  return project;
}
function jpegSize(bytes) {
  let off = 2;
  while (off + 4 <= bytes.length && bytes[off] === 0xff) {
    while (bytes[off] === 0xff) off++;
    const marker = bytes[off++];
    if (marker === 0xda || marker === 0xd9 || off + 2 > bytes.length) break;
    const len = bytes.readUInt16BE(off);
    if (len < 2 || off + len > bytes.length) break;
    if (
      [
        0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce,
        0xcf,
      ].includes(marker) &&
      len >= 8
    ) {
      const width = bytes.readUInt16BE(off + 5), height = bytes.readUInt16BE(off + 3);
      size(width, height);
      return { width, height };
    }
    off += len;
  }
  throw new Error("JPG 이미지의 크기를 확인할 수 없습니다.");
}
function jpegData(image) {
  const prefix = "data:image/jpeg;base64,";
  check(image && typeof image.data === "string" && image.data.startsWith(prefix)
    && image.data.length > prefix.length && image.data.length <= MAX_BYTES,
    "피드백 JPG를 읽을 수 없습니다.");
  size(image.width, image.height);
  const encoded = image.data.slice(prefix.length), bytes = Buffer.from(encoded, "base64");
  check(bytes.toString("base64") === encoded && bytes.length >= 4
    && bytes.readUInt16BE(0) === 0xffd8 && bytes.readUInt16BE(bytes.length - 2) === 0xffd9,
    "피드백 JPG가 손상되었습니다.");
  const dimensions = jpegSize(bytes);
  check(dimensions.width === image.width && dimensions.height === image.height,
    "피드백 JPG의 내용과 크기가 일치하지 않습니다.");
  return bytes;
}
async function readLimited(file, max = MAX_BYTES) {
  const h = await fs.open(file, "r");
  try {
    const st = await h.stat();
    check(
      st.isFile() && st.size > 0 && st.size <= max,
      "빈 파일이거나 지원 용량을 초과했습니다.",
    );
    return await h.readFile();
  } finally {
    await h.close();
  }
}
function localPath(file) {
  return (
    typeof file === "string" &&
    path.isAbsolute(file) &&
    !/^(?:\\\\|\/\/)/.test(file)
  );
}
async function resolveInputPath(input) {
  check(typeof input === "string" && input.trim() && !input.includes("\0"),
    "파일 한 개의 경로를 입력해 주세요.");
  let requested = input.trim().replace(/^"(.+)"$/, "$1");
  const isFileUrl = /^file:/i.test(requested);
  const asLocal = (file) => {
    check(!file.includes("\0") && path.isAbsolute(file), "전체 파일 경로를 입력해 주세요.");
    check(localPath(file), "로컬 디스크에 저장된 파일을 선택해 주세요.");
    return file;
  };
  if (isFileUrl) {
    let address;
    try {
      const u = new URL(requested);
      if (u.hostname || u.search || u.hash) throw new Error("Not a local file address");
      address = fileURLToPath(u);
    } catch {
      throw new Error("로컬 파일 주소를 확인해 주세요.");
    }
    requested = address;
  }
  asLocal(requested);
  let real;
  try {
    real = await fs.realpath(requested);
  } catch (err) {
    // Prefer a real path containing literal percent signs. Only a missing
    // path may use a one-time percent decoding fallback, never a remote URL.
    if (isFileUrl || err.code !== "ENOENT" || !/%[A-Fa-f0-9]{2}/.test(requested)) throw err;
    let decoded;
    try { decoded = decodeURIComponent(requested); } catch { throw err; }
    real = await fs.realpath(asLocal(decoded));
  }
  return asLocal(real);
}
module.exports = {
  localPath,
  resolveInputPath,
  jpegSize,
  jpegData,
  validate,
  size,
  pngData,
  pngScreen,
  readLimited,
  check,
  MAX_BYTES,
  MAX_SCREENS,
};
