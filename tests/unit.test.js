"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const {
  jpegSize,
  validate,
  readLimited,
  writeAtomic,
  MAX_BYTES,
} = require("../desktop/model");
const { resolveAsset, serve } = require("../desktop/local-html");
const fixtures = path.join(__dirname, "fixtures");
async function project() {
  const png = await fs.readFile(path.join(fixtures, "sample.png"));
  return {
    version: 1,
    source: { name: "샘플.png", kind: "image" },
    activeId: "s",
    screens: [
      {
        id: "s",
        label: "샘플",
        width: 640,
        height: 400,
        png: "data:image/png;base64," + png.toString("base64"),
        annotations: [
          {
            type: "pin",
            id: "a",
            number: 1,
            memo: "왼쪽",
            point: { x: 0.1, y: 0.9 },
          },
          {
            type: "stroke",
            id: "b",
            number: 2,
            memo: "확인",
            points: [
              { x: 0, y: 0 },
              { x: 1, y: 1 },
            ],
          },
        ],
      },
    ],
  };
}
test("프로젝트 저장 형식과 핀·자유선 좌표", async () => {
  const p = await project();
  assert.deepEqual(validate(JSON.parse(JSON.stringify(p))), p);
});
test("버전, 크기, 빈 화면, 잘못된 번호·좌표·중복 ID·손상된 이미지 거부", async () => {
  const edits = [
    (p) => (p.version = 2),
    (p) => (p.screens = []),
    (p) => (p.activeId = "x"),
    (p) => (p.screens[0].width = 1e5),
    (p) => (p.screens[0].png += "ABCD"),
    (p) => (p.screens[0].annotations[1].id = "a"),
    (p) => (p.screens[0].annotations[1].number = 1),
    (p) => (p.screens[0].annotations[1].points = []),
    (p) => (p.screens[0].annotations[0].point.x = NaN),
    (p) => (p.screens[0].annotations[0].point.y = 1.01),
    (p) => (p.screens[0].annotations[0].memo = null),
  ];
  for (const edit of edits) {
    const p = await project();
    edit(p);
    assert.throws(() => validate(p));
  }
});
test("원본 및 하드링크 보호, 기존 프로젝트의 원자적 교체", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "af-unit-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const source = path.join(dir, "한글 원본.png"),
    alias = path.join(dir, "copy.png"),
    target = path.join(dir, "메모.afreview");
  await fs.writeFile(source, "original");
  await fs.link(source, alias);
  for (const name of [source, alias])
    await assert.rejects(writeAtomic(name, "bad", [source]));
  await writeAtomic(target, "1", [source]);
  await writeAtomic(target, "2", [source]);
  assert.equal(await fs.readFile(target, "utf8"), "2");
  assert.equal(await fs.readFile(source, "utf8"), "original");
  assert.deepEqual((await fs.readdir(dir)).sort(), [
    "copy.png",
    "메모.afreview",
    "한글 원본.png",
  ]);
});
test("HTML 로컬 파일 경계 및 읽기 제한", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "af-local-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.mkdir(path.join(dir, "root"));
  const root = await fs.realpath(path.join(dir, "root"));
  await fs.copyFile(
    path.join(fixtures, "sample.css"),
    path.join(root, "sample.css"),
  );
  await fs.writeFile(path.join(dir, "outside.png"), "outside");
  await fs.symlink(path.join(dir, "outside.png"), path.join(root, "link.png"));
  const a = await resolveAsset(root, "af-local://preview/sample.css");
  assert.equal(a.mime, "text/css");
  for (const url of [
    "file:///outside.png",
    "https://example.invalid/x",
    "af-local://bad/sample.css",
    "af-local://preview/link.png",
    "af-local://preview/%2E%2E%2Foutside.png",
    "af-local://preview/missing.png",
  ]) {
    assert.equal((await serve(root, { url, method: "GET" })).status, 403);
  }
  assert.equal(
    (
      await serve(root, {
        url: "af-local://preview/sample.css",
        method: "POST",
      })
    ).status,
    403,
  );
  assert.equal(
    (await serve(root, { url: "af-local://preview/sample.css", method: "GET" }))
      .status,
    200,
  );
  await assert.rejects(readLimited(a.file, 1));
  await assert.rejects(readLimited(root, MAX_BYTES));
});

test("JPG 디코딩 전 크기와 손상 검증", async () => {
  const bytes = await fs.readFile(path.join(fixtures, "sample.jpg"));
  jpegSize(bytes);
  assert.throws(() => jpegSize(bytes.subarray(0, 12)));
  const huge = Buffer.from([
    255, 216, 255, 192, 0, 8, 8, 255, 255, 255, 255, 0,
  ]);
  assert.throws(() => jpegSize(huge));
});
