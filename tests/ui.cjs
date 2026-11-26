"use strict";
const { _electron: electron } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const crypto = require("node:crypto");
const root = path.resolve(__dirname, "..");
const fixtures = path.join(__dirname, "fixtures");
const sha = async (f) =>
  crypto
    .createHash("sha256")
    .update(await fs.readFile(f))
    .digest("hex");
async function run() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "af-ui-"));
  const dir = path.join(temp, "한글 샘플");
  await fs.cp(fixtures, dir, { recursive: true });
  const input = path.join(dir, "sample.png"),
    jpg = path.join(dir, "sample.jpg"),
    html = path.join(dir, "sample.html");
  const before = await Promise.all([input, jpg].map(sha));
  let requests = 0;
  const server = http.createServer((req, res) => {
    requests++;
    res.end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const host = "http://127.0.0.1:" + server.address().port;
  await fs.appendFile(
    html,
    '<img id="remote" src="' + host + '/external.png">',
  );
  // Copy a local OS font only into the temporary test folder.
  const font =
    process.platform === "darwin"
      ? "/System/Library/Fonts/Supplemental/Arial.ttf"
      : process.env.AF_TEST_FONT;
  if (font) {
    await fs.copyFile(font, path.join(dir, "local.ttf"));
    await fs.appendFile(
      path.join(dir, "sample.css"),
      "@font-face{font-family:LocalSample;src:url('local.ttf')}h1{font-family:LocalSample}",
    );
  }
  const htmlHash = await sha(html);
  const app = await electron.launch({
    executablePath: process.env.ELECTRON_EXECUTABLE || undefined,
    args: [root, "--user-data-dir=" + path.join(temp, "profile")],
    timeout: 30000,
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(10000);
    const pageErrors = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));
    page.on("dialog", (d) => d.accept());
    const saved = path.join(temp, "기획 메모.afreview"),
      out = path.join(temp, "공유.png");
    async function destination(f) {
      await app.evaluate(({ dialog }, file) => {
        dialog.showSaveDialog = async () => ({
          canceled: false,
          filePath: file,
        });
      }, f);
    }
    async function open(f) {
      if (!(await page.locator("#home").isVisible()))
        await page.locator("#homeBtn").click();
      await page.locator("#path").fill(f);
      await page.locator("#pathForm button").click();
      await page.locator("#busy").waitFor({ state: "hidden" });
    }
    const button = (id) => page.locator("#" + id);
    async function drop(f) {
      const inputElem = await page.evaluateHandle(() => {
        const el = document.createElement("input");
        el.type = "file";
        document.body.append(el);
        return el;
      });
      await inputElem.asElement().setInputFiles(f);
      await page.evaluate((el) => {
        const dt = new DataTransfer();
        for (const file of el.files) dt.items.add(file);
        el.remove();
        document.dispatchEvent(
          new DragEvent("drop", {
            dataTransfer: dt,
            bubbles: true,
            cancelable: true,
          }),
        );
      }, inputElem);
      await button("busy").waitFor({ state: "hidden" });
    }
    await drop(input);
    await button("edit").click();
    const can = button("canvas");
    const at = async (x, y) => {
      const r = await can.boundingBox();
      return { x: r.x + r.width * x, y: r.y + r.height * y };
    };
    const click = async (x, y) => {
      const p = await at(x, y);
      await page.mouse.click(p.x, p.y);
    };
    const drag = async (x, y, x2, y2) => {
      const p = await at(x, y),
        q = await at(x2, y2);
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      await page.mouse.move(q.x, q.y, { steps: 8 });
      await page.mouse.up();
    };
    await click(0.23, 0.3);
    await page.getByLabel("1번 메모").fill("색상을 조정해 주세요.");
    await page.locator("[data-tool=stroke]").click();
    await drag(0.4, 0.55, 0.65, 0.68);
    await page.getByLabel("2번 메모").fill("카드 사이 간격");
    await page.getByRole("button", { name: "다시 그리기" }).click();
    await drag(0.44, 0.58, 0.7, 0.76);
    await page.locator("[data-tool=select]").click();
    await drag(0.23, 0.3, 0.3, 0.39);
    await button("plus").click();
    await button("fit").click();
    await page.locator("[data-tool=pin]").click();
    await click(0.8, 0.2);
    await page.getByLabel("3번 삭제").click();
    await button("copy").click();
    await button("busy").waitFor({ state: "hidden" });
    assert.equal(
      await app.evaluate(({ clipboard }) => clipboard.readText()),
      "[1] 색상을 조정해 주세요.\n[2] 카드 사이 간격",
    );
    await destination(saved);
    await button("save").click();
    await button("busy").waitFor({ state: "hidden" });
    let project = JSON.parse(await fs.readFile(saved));
    const s = project.screens[0];
    assert.equal(s.annotations.length, 2);
    assert.ok(Math.abs(s.annotations[0].point.x - 0.3) < 0.01);
    assert.ok(Math.abs(s.annotations[1].points[0].x - 0.44) < 0.01);
    await destination(input);
    await button("export").click();
    await page
      .getByText("원본과 다른 위치 또는 이름으로 저장해 주세요.")
      .waitFor();
    await destination(out);
    await button("export").click();
    await button("busy").waitFor({ state: "hidden" });
    assert.ok((await button("toastText").textContent()).includes(out));
    const diff = await app.evaluate(
      ({ nativeImage }, { source, file, points }) => {
        const a = nativeImage.createFromPath(source),
          b = nativeImage.createFromPath(file),
          { width, height } = a.getSize();
        const arr = a.toBitmap(),
          res = b.toBitmap();
        return points.map((p) => {
          let changed = 0,
            white = 0;
          const x0 = Math.round(p.x * width),
            y0 = Math.round(p.y * height);
          for (let y = y0 - 6; y <= y0 + 6; y++)
            for (let x = x0 - 6; x <= x0 + 6; x++) {
              const i = (x + y * width) * 4;
              if (!arr.subarray(i, i + 4).equals(res.subarray(i, i + 4)))
                changed++;
              if (res[i] > 248 && res[i + 1] > 248 && res[i + 2] > 248) white++;
            }
          return changed > 15 && white > 0;
        });
      },
      {
        source: input,
        file: out,
        points: [s.annotations[0].point, s.annotations[1].points[0]],
      },
    );
    assert.deepEqual(diff, [true, true]);
    assert.deepEqual(await Promise.all([input, jpg].map(sha)), before);
    await fs.rename(input, path.join(dir, "moved.png"));
    await open(saved);
    assert.equal(
      await page.getByLabel("2번 메모").inputValue(),
      "카드 사이 간격",
    );
    await page.getByLabel("1번 메모").fill("재편집");
    await button("save").click();
    await button("busy").waitFor({ state: "hidden" });
    project = JSON.parse(await fs.readFile(saved));
    assert.equal(project.screens[0].annotations[0].memo, "재편집");
    const broken = path.join(dir, "broken.png");
    await fs.writeFile(broken, "bad");
    await open(broken);
    assert.match(await button("toastText").textContent(), /이미지 형식/);
    await open(path.join(dir, "sample.css"));
    assert.match(await button("toastText").textContent(), /지원하지 않는/);
    await button("resume").click();
    assert.equal(await page.getByLabel("1번 메모").inputValue(), "재편집");
    await open(jpg);
    await button("edit").waitFor();
    console.log(
      "PASS 이미지 드롭·경로, 핀/획 수정·삭제, 원본 보호, PNG 번호 픽셀, 메모 복사, 저장 후 원본 이동·재편집, 오류 복구",
    );
    await fs.copyFile(path.join(dir, "moved.png"), input);
    async function htmlCapture(scroll) {
      const newWindow = app.waitForEvent("window", (p) => p !== page);
      await open(html);
      const popup = await newWindow;
      await popup.waitForLoadState();
      const info = await app.evaluate(async ({ webContents }, scroll) => {
        const wc = webContents
          .getAllWebContents()
          .find((w) => w.getURL().startsWith("af-local:"));
        if (!wc) throw new Error("HTML content view missing");
        const state = await wc.executeJavaScript(
          "({title:document.title,state:document.readyState,images:document.images.length,fonts:!!document.fonts,body:document.body?.innerText.slice(0,180)})",
        );
        if (!state.images) throw new Error(JSON.stringify(state));
        return wc.executeJavaScript(
          "(async()=>{await document.fonts.ready;window.scrollTo(0," +
            scroll +
            ');return {title:document.title,css:getComputedStyle(document.querySelector("section")).backgroundColor,image:document.images[0].naturalWidth,remote:document.getElementById("remote")?.naturalWidth,font:document.fonts.check("20px LocalSample"),y:scrollY};})()',
        );
      }, scroll);
      assert.equal(info.title, "검토용 시안");
      assert.equal(info.css, "rgb(218, 233, 205)");
      assert.equal(info.image, 640);
      assert.equal(info.remote, 0);
      if (font) assert.ok(info.font);
      await popup.locator("#capture").click();
      await button("edit").waitFor();
      await button("edit").click();
      const file = path.join(temp, "scroll-" + scroll + ".afreview");
      await destination(file);
      await button("save").click();
      await button("busy").waitFor({ state: "hidden" });
      return JSON.parse(await fs.readFile(file)).screens[0];
    }
    const top = await htmlCapture(0),
      bottom = await htmlCapture(1300);
    assert.ok(bottom.capture.y > top.capture.y);
    assert.notEqual(top.png, bottom.png);
    assert.equal(requests, 0);
    assert.equal(await sha(html), htmlHash);
    console.log(
      "PASS HTML 로컬 CSS·이미지·글꼴, 스크립트 및 외부 요청 차단, 스크롤 전후 캡처, 원본 해시",
    );
    if (process.platform !== "win32") {
      await open(path.join(dir, "sample.pptx"));
      assert.match(await button("toastText").textContent(), /PowerPoint/);
    }
    const multi = structuredClone(project);
    multi.source = { kind: "pptx", name: "가상 슬라이드.pptx" };
    multi.screens[0].slide = 1;
    multi.screens[0].label = "슬라이드 1";
    multi.screens.push({
      ...structuredClone(multi.screens[0]),
      id: "slide-2",
      slide: 2,
      label: "슬라이드 2",
      annotations: [],
    });
    const file = path.join(temp, "slides.afreview");
    await fs.writeFile(file, JSON.stringify(multi));
    await open(file);
    await button("screenSelect").selectOption("slide-2");
    await page.locator("[data-tool=pin]").click();
    await click(0.5, 0.5);
    await page.getByLabel("1번 메모").fill("두 번째 슬라이드");
    await button("save").click();
    await button("busy").waitFor({ state: "hidden" });
    const result = JSON.parse(await fs.readFile(file));
    assert.equal(result.screens[0].annotations.length, 2);
    assert.equal(result.screens[1].annotations[0].memo, "두 번째 슬라이드");
    assert.equal(result.activeId, "slide-2");
    assert.deepEqual(pageErrors, []);
    console.log(
      "PASS 다중 슬라이드 프로젝트 선택·주석·저장 (가상 스냅샷), 렌더러 오류 없음",
    );
  } finally {
    await app.close();
    await new Promise((r) => server.close(r));
    await fs.rm(temp, { recursive: true, force: true });
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
