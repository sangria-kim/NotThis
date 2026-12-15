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
    args: [root, "--force-device-scale-factor=2", "--user-data-dir=" + path.join(temp, "profile")],
    timeout: 30000,
  });
  try {
    const page = await app.firstWindow();
    assert.equal(await page.title(),"이거 아니야");
    if (process.platform === "win32" && process.env.CI === "true") {
      const hwnd = await app.evaluate(({BrowserWindow}) =>
        BrowserWindow.getAllWindows()[0].getNativeWindowHandle().readBigUInt64LE().toString());
      require("node:child_process").execFileSync("powershell.exe", [
        "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname,"windows-window-icon.ps1"), "-Handle", hwnd,
      ], {stdio:"inherit",timeout:15000});
      console.log("PASS Windows 창의 작은·큰 작업 표시줄 아이콘에서 왼쪽 위 배지 확인");
    }
    page.setDefaultTimeout(10000);
    const pageErrors = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));
    page.on("dialog", (d) => d.accept());
    const buttonNames = await page.locator("header button").allTextContents();
    assert.deepEqual(buttonNames,["파일 열기","파일 저장"]);
    const filePathBox=await page.locator("#filePath").boundingBox();
    const saveBox=await page.locator("#save").boundingBox();
    const headerBox=await page.locator("header").boundingBox();
    assert.ok(saveBox.x > filePathBox.x+filePathBox.width,"Save must sit to the right of file path.");
    assert.ok(headerBox.x+headerBox.width-(saveBox.x+saveBox.width)<32,"Save must stay at the right edge.");

    const nativeClipboard = process.platform === "win32" && process.env.CI === "true";
    await app.evaluate(({clipboard}, native) => {
      const write = clipboard.writeText.bind(clipboard);
      globalThis.testClipboard = { writes:[], fail:false };
      clipboard.writeText = (value) => {
        if (globalThis.testClipboard.fail) throw new Error("Clipboard failure fixture");
        if (native) write(value);
        globalThis.testClipboard.writes.push(value);
      };
    },nativeClipboard);
    let destination=temp;
    async function open(file) {
      await app.evaluate(({dialog}, f) => {dialog.showOpenDialog=async()=>({canceled:false,filePaths:[f]});},file);
      await page.locator("#choose").click();
      await page.locator("#busy").waitFor({state:"hidden"});
    }
    let saveCount=0;
    async function save(name="시험 "+(++saveCount), testInvalid=false) {
      await app.evaluate(({dialog}, f) => {dialog.showOpenDialog=async()=>({canceled:false,filePaths:[f]});},destination);
      await page.locator("#save").click();
      await page.locator("#saveDialog").waitFor({state:"visible"});
      await page.locator("#saveWhere").click();
      await page.locator("#saveName").fill(testInvalid?"../bad":name);
      await page.locator("#saveName").press("Enter");
      if(testInvalid){
        await page.locator("#saveError").waitFor({state:"visible"});
        assert.match(await page.locator("#saveError").textContent(),/이 이름/);
        assert.deepEqual(await app.evaluate(() => globalThis.testClipboard.writes),[]);
        await page.locator("#saveName").fill(name);
        await page.locator("#saveName").press("Enter");
      }
      await page.locator("#saveDialog").waitFor({state:"hidden"});
      const dir=path.join(destination,name);
      const file=path.join(dir,"project.afreview");
      return {dir,file,project:JSON.parse(await fs.readFile(file,"utf8"))};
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
    await page.evaluate(() => {
      const original = Image.prototype.decode;
      window.decodeProbe = { calls: 0, reject: false, original };
      Image.prototype.decode = function () {
        window.decodeProbe.calls++;
        if (window.decodeProbe.reject) return Promise.reject(new Error("이미지 디코딩 시험"));
        return original.call(this);
      };
    });
    try {
      await drop(input);
      assert.equal(await page.evaluate(() => window.decodeProbe.calls), 1);
      await page.evaluate(() => { window.decodeProbe.reject = true; });
      await drop(jpg);
      assert.match(await button("toastText").textContent(), /이미지 디코딩 시험/);
      assert.equal(await button("fileName").textContent(), "sample.png");
      assert.ok(await button("workspace").isVisible());
    } finally {
      await page.evaluate(() => {
        Image.prototype.decode = window.decodeProbe.original;
        delete window.decodeProbe;
      });
    }
    const headings=await page.locator(".workgrid .panel-head").evaluateAll(nodes=>nodes.map(el=>{
      const h=el.querySelector("h2"), text=getComputedStyle(h), panel=getComputedStyle(el);
      return {
        text:h.firstChild.textContent.trim(),
        font:[text.fontFamily,text.fontSize,text.fontWeight,text.lineHeight,text.color],
        padding:[panel.paddingLeft,panel.paddingTop,panel.paddingBottom],
        top:el.getBoundingClientRect().top,height:el.getBoundingClientRect().height,
        titleCenter:(h.getBoundingClientRect().top+h.getBoundingClientRect().bottom)/2,
      };
    }));
    assert.deepEqual(headings.map(h=>h.text),["화면","메모"]);
    assert.deepEqual(headings[0].font,headings[1].font);
    assert.deepEqual(headings[0].padding,headings[1].padding);
    for(const key of ["top","height","titleCenter"]) assert.ok(Math.abs(headings[0][key]-headings[1][key])<1,key);
    assert.equal(await button("count").textContent(),"0");
    console.log("PASS 화면·메모 제목 글꼴과 헤더 높이·정렬 일치");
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
    const viewport = button("viewport"), zoom = button("zoom");
    const sample = await at(.5,.5);
    const zoomState = () => viewport.evaluate(el => ({x:el.scrollLeft,y:el.scrollTop}));
    const center = () => at(.5,.5);
    await page.mouse.move(sample.x,sample.y);
    await page.keyboard.down("Control");
    for (const target of ["1.3","1.6","1.9"]) {
      await page.mouse.wheel(0,-120);
      await page.waitForFunction(value => document.getElementById("zoom").value === value,target);
    }
    await page.keyboard.up("Control");
    const enlarged = await center();
    assert.ok(Math.abs(enlarged.x-sample.x)<4&&Math.abs(enlarged.y-sample.y)<4,"Wheel zoom must keep the cursor over the same image point.");
    const beforePan = await zoomState();
    assert.ok(beforePan.x>0&&beforePan.y>0,"At this zoom both axes must be scrollable.");
    await page.mouse.wheel(0,80);
    await page.waitForFunction(y=>document.getElementById("viewport").scrollTop>y,beforePan.y);
    assert.equal(await zoom.inputValue(),"1.9","Plain wheel must scroll without changing scale.");
    await viewport.evaluate((el,p)=>el.scrollTo(p.x,p.y),beforePan);
    await can.focus();
    await page.keyboard.down("Space");
    assert.equal(await can.evaluate(el=>getComputedStyle(el).cursor),"grab");
    await page.mouse.down();
    assert.equal(await can.evaluate(el=>getComputedStyle(el).cursor),"grabbing");
    await page.mouse.move(sample.x-60,sample.y-45,{steps:6});
    const panned = await zoomState();
    assert.ok(Math.abs(panned.x-beforePan.x-60)<=2&&Math.abs(panned.y-beforePan.y-45)<=2,"Space drag must pan both axes.");
    await page.keyboard.up("Space");
    await page.mouse.move(sample.x-90,sample.y-70);
    await page.mouse.up();
    assert.deepEqual(await zoomState(),panned,"Releasing Space ends the pan immediately.");
    assert.equal(await button("count").textContent(),"0");
    assert.equal(await button("stateLabel").textContent(),"");
    await page.keyboard.down("Control");
    for(const target of ["1.6","1.3","1"]){
      await page.mouse.wheel(0,120);
      await page.waitForFunction(value => document.getElementById("zoom").value === value,target);
    }
    await page.keyboard.up("Control");
    assert.equal(await zoom.inputValue(),"1");
    await click(.23,.3);
    const firstMemo = page.getByLabel("1번 메모");
    await firstMemo.press("Space");
    assert.equal(await firstMemo.inputValue()," ","Space must still enter text inside a memo.");
    assert.notEqual(await can.evaluate(el=>getComputedStyle(el).cursor),"grab");
    console.log("PASS 일반 휠 스크롤, Ctrl+휠 커서 기준 확대·축소, 스페이스 드래그, 메모 입력");
    assert.equal(await page.locator("#notes input").count(),0);
    const aNote=page.locator("#notes .card").first();
    assert.equal(await aNote.locator("textarea").count(),1);
    const badgeBox=await aNote.locator(".badge").boundingBox();
    const memoBox=await firstMemo.boundingBox();
    assert.ok(memoBox.x-(badgeBox.x+badgeBox.width)>=8,"The number badge must have a separate column.");
    assert.ok(Math.abs(badgeBox.y-memoBox.y)<5,"Align the badge near the top of the memo.");
    console.log("PASS 메모만 입력하고 번호 배지와 메모 상자가 겹치지 않음");
    await page.getByLabel("1번 메모").fill("색상을 조정해 주세요.");
    await click(.55,.55);
    await page.getByLabel("2번 메모").fill("삭제 테스트");
    await drag(.23,.3,.32,.41);
    const right=await at(.55,.55);
    await page.mouse.click(right.x,right.y,{button:"right"});
    assert.equal(await page.getByLabel("2번 메모").count(),0);
    const {dir:out,file:saved,project}=await save("한글 피드백",true);
    const toast = button("toast");
    await toast.waitFor({state:"visible"});
    assert.equal(await button("toastText").textContent(), "저장 완료 · 폴더 경로 복사됨 · " + out);
    assert.deepEqual(await app.evaluate(() => globalThis.testClipboard.writes),[out]);
    if (nativeClipboard) assert.equal(await app.evaluate(({clipboard}) => clipboard.readText()),out);
    await page.waitForTimeout(700);
    assert.ok(await toast.isVisible(), "The save location must remain briefly readable.");
    await toast.waitFor({state:"hidden",timeout:2000});
    const pin=project.screens[0].annotations[0];
    assert.equal(pin.number,1);
    assert.equal(pin.memo,"색상을 조정해 주세요.");
    assert.equal(project.screens[0].annotations.length,1);
    assert.ok(Math.abs(pin.point.x-.32)<.01&&Math.abs(pin.point.y-.41)<.01);
    const handoff=await fs.readFile(path.join(out,"feedback.md"),"utf8");
    assert.match(handoff,/변경 요청: 색상을 조정/);
    assert.doesNotMatch(handoff,/수정 대상:/);
    assert.equal(pin.target,undefined);
    assert.match(handoff,/위치: 점 \(x=\d+, y=\d+\)/);
    assert.deepEqual(await fs.readFile(path.join(out,"original-001.png")),Buffer.from(project.screens[0].png.split(",")[1],"base64"));
    assert.notDeepEqual(await fs.readFile(path.join(out,"screen-001.png")),await fs.readFile(path.join(out,"original-001.png")));
    await app.evaluate(() => { globalThis.testClipboard.fail=true; });
    const copyFailed=await save("복사 실패 테스트");
    assert.equal(copyFailed.project.screens[0].annotations[0].memo,pin.memo);
    assert.equal(await button("toastText").textContent(),"저장 완료 · 폴더 경로를 복사하지 못했습니다 · "+copyFailed.dir);
    assert.deepEqual(await app.evaluate(() => globalThis.testClipboard.writes),[out]);
    await app.evaluate(() => { globalThis.testClipboard.fail=false; });
    console.log("PASS 저장 실패 시 클립보드 미변경, 저장 시 한글 폴더 경로 복사, 복사 실패 시 결과 보존");
    const ink=await app.evaluate(({nativeImage},{input,png,point})=>{
      const a=nativeImage.createFromPath(input),b=nativeImage.createFromPath(png);
      const {width,height}=a.getSize(),original=a.toBitmap(),annotated=b.toBitmap();
      const x=Math.round(point.x*width),y=Math.round(point.y*height);let changed=0;
      for(let j=y-5;j<=y+5;j++)for(let i=x-5;i<=x+5;i++){
        const k=(j*width+i)*4;
        if(!original.subarray(k,k+4).equals(annotated.subarray(k,k+4)))changed++;
      }
      return changed;
    },{input,png:path.join(out,"screen-001.png"),point:pin.point});
    assert.ok(ink>15);
    assert.deepEqual(await Promise.all([input,jpg].map(sha)),before);
    await open(saved);
    assert.equal(await page.getByLabel("1번 메모").inputValue(),"색상을 조정해 주세요.");
    assert.equal(await page.locator("#notes input").count(),0);
    const scale=await can.evaluate(el=>({ratio:devicePixelRatio,pixels:el.width,display:el.getBoundingClientRect().width}));
    assert.ok(scale.ratio>=2&&Math.abs(scale.pixels-scale.display*scale.ratio)<=2,JSON.stringify(scale));
    const previewBefore=await can.evaluate(el=>el.toDataURL());
    const from=await at(.8,.72),to=await at(.56,.52);
    await page.mouse.move(from.x,from.y); await page.mouse.down();
    await page.mouse.move(to.x,to.y,{steps:8});
    assert.notEqual(await can.evaluate(el=>el.toDataURL()),previewBefore);
    assert.equal(await page.getByLabel("3번 메모").count(),0);
    await page.mouse.up();
    await page.getByLabel("3번 메모").fill("이 영역 확인");
    const regionShift = 20/(await can.boundingBox()).height;
    await drag(.56,.52-regionShift,.61,.58-regionShift);
    const areaSave=await save("영역 메모");
    const area=areaSave.project.screens[0].annotations.find(a=>a.number===3);
    assert.equal(area.type,"region"); assert.equal(area.memo,"이 영역 확인");
    assert.match(await fs.readFile(path.join(areaSave.dir,"feedback.md"),"utf8"),/위치: 영역 \(x=\d+~\d+, y=\d+~\d+\)/);
    assert.ok(Math.abs(area.points[0].x-.61)<.01&&Math.abs(area.points[0].y-.58)<.01);
    assert.ok(Math.abs(area.points[1].x-.85)<.01&&Math.abs(area.points[1].y-.78)<.01);
    const outlineInk=await app.evaluate(({nativeImage},{input,a,b})=>{
      const src=nativeImage.createFromPath(input),out=nativeImage.createFromPath(a),{width,height}=out.getSize(),original=src.toBitmap(),marked=out.toBitmap();
      const x=Math.round((b[0].x+b[1].x)/2*width),y=Math.round(b[1].y*height);let changed=0;
      for(let j=y-4;j<=y+4;j++)for(let i=x-10;i<=x+10;i++){
        const k=(j*width+i)*4;if(!original.subarray(k,k+4).equals(marked.subarray(k,k+4)))changed++;
      }
      return changed;
    },{input,a:path.join(areaSave.dir,"screen-001.png"),b:area.points});
    assert.ok(outlineInk>50);
    const exportedBadge = await app.evaluate(({nativeImage},{file,point})=>{
      const image=nativeImage.createFromPath(file), {width,height}=image.getSize();
      const radius=Math.max(12,Math.min(38,Math.round(Math.min(width,height)*.025)));
      const x=Math.round(point.x*width-radius*.55), y=Math.round(point.y*height-radius*.55-4);
      const offset=(y*width+x)*4;
      return [...image.toBitmap().subarray(offset,offset+3)].reverse();
    },{file:path.join(areaSave.dir,"screen-001.png"),point:area.points[0]});
    assert.ok([212,71,47].every((value,i)=>Math.abs(value-exportedBadge[i])<=8),"The saved image contains the same top-left coral badge.");
    const badgeTheme = await page.evaluate(({points}) => {
      const can=document.getElementById("canvas"), head=document.querySelector(".panel-head");
      const palette=getComputedStyle(document.documentElement);
      const ratioX=can.width/can.getBoundingClientRect().width, ratioY=can.height/can.getBoundingClientRect().height;
      const ctx=can.getContext("2d");
      const badgePixel=[...ctx.getImageData(Math.round(points[0].x*can.width-8*ratioX),Math.round(points[0].y*can.height-12*ratioY),1,1).data];
      return {badgePixel, badgeCss:getComputedStyle(document.querySelector("#notes .card .badge")).backgroundColor,
        gradient:getComputedStyle(document.getElementById("save")).backgroundImage,
        blue:palette.getPropertyValue("--blue").trim(), text:getComputedStyle(head).color};
    },area);
    assert.deepEqual(badgeTheme.badgePixel,[212,71,47,255],"The mark near the top-left uses a coral badge.");
    assert.equal(badgeTheme.badgeCss,"rgb(212, 71, 47)");
    assert.match(badgeTheme.gradient,/linear-gradient/);
    assert.equal(badgeTheme.blue,"#3848c7");
    console.log("PASS 블루·보라 테마, 선택 영역 왼쪽 위 번호 배지 색·이동·저장");
    await open(areaSave.file);
    assert.equal(await page.getByLabel("3번 메모").inputValue(),"이 영역 확인");
    const areaBadge=await at(.61,.58-regionShift);
    await page.mouse.click(areaBadge.x,areaBadge.y,{button:"right"});
    assert.equal(await page.getByLabel("3번 메모").count(),0);
    const pptx = path.join(dir, "sample.pptx"), pptxHash = await sha(pptx);
    const priorName = await button("fileName").textContent();
    await open(pptx);
    if (await button("fileName").textContent() === "sample.pptx") {
      const pages = page.getByRole("navigation", {name:"PowerPoint 슬라이드"});
      assert.equal(await pages.getByRole("button").count(), 2);
      const firstSlide = await can.evaluate((node) => node.toDataURL());
      await pages.getByRole("button", {name:"슬라이드 2"}).click();
      await button("busy").waitFor({state:"hidden"});
      assert.equal(await pages.getByRole("button", {name:"슬라이드 2"}).getAttribute("aria-current"),"page");
      assert.notEqual(await can.evaluate((node) => node.toDataURL()),firstSlide);
      console.log("PASS 실제 PowerPoint에서 2장 이미지 변환과 이동");
    } else {
      assert.notEqual(process.env.AF_TEST_POWERPOINT, "1", "PowerPoint 동작 시험을 요청했지만 PPTX 열기에 실패했습니다.");
      assert.match(await button("toastText").textContent(),/Microsoft PowerPoint|사내 실행 정책/);
      assert.equal(await button("fileName").textContent(),priorName);
      console.log("SKIP PowerPoint 실변환: 성공한 Office 실행 환경이 아님. 기존 문서 보존 확인.");
    }
    assert.equal(await sha(pptx), pptxHash);
    await open(jpg);
    assert.equal(await button("fileName").textContent(),"sample.jpg");
    await page.getByLabel("파일 경로",{exact:true}).fill('"'+path.join(dir,"sample.md")+'"');
    await page.getByLabel("파일 경로",{exact:true}).press("Enter");
    await button("busy").waitFor({state:"hidden"});
    assert.equal(await button("kind").textContent(),"Markdown");
    const encodedName = path.join(dir, "한글 100%.md");
    await fs.copyFile(path.join(dir, "sample.md"), encodedName);
    const pathBox = page.getByLabel("파일 경로",{exact:true});
    for (const address of [
      require("node:url").pathToFileURL(encodedName).href,
      path.join(dir, encodeURIComponent(path.basename(encodedName))),
    ]) {
      await pathBox.fill(address);
      await pathBox.press("Enter");
      await button("busy").waitFor({state:"hidden"});
      assert.equal(await button("fileName").textContent(),"한글 100%.md");
    }
    await click(.5,.4);
    await page.getByLabel("1번 메모").fill("마크다운 메모");
    const md=await save();
    assert.equal(md.project.source.kind,"markdown");
    console.log("PASS 버튼 2개, 2배율 배지, 점·영역 드래그 미리보기·이동·삭제, 저장 PNG·AI용 원본과 위치 메모·원본 해시·번호 유지, JPG·Markdown");
    async function htmlCapture(scroll, full = false) {
      const previousCanvas=await can.evaluate(el=>el.toDataURL());
      const newWindow = app.waitForEvent("window", (p) => p !== page);
      await open(html);
      const popup = await newWindow;
      await popup.waitForLoadState();
      if (full) {
        await popup.getByRole("button", {name:"축소",exact:true}).click();
        await popup.waitForFunction(() => document.getElementById("zoomValue").textContent === "90%");
        await popup.getByRole("button", {name:"확대",exact:true}).click();
        await popup.getByRole("button", {name:"확대",exact:true}).click();
        await popup.waitForFunction(() => document.getElementById("zoomValue").textContent === "110%");
        await popup.locator("#zoomReset").click();
        await popup.waitForFunction(() => document.getElementById("zoomValue").textContent === "100%");
        await popup.getByRole("button", {name:"확대",exact:true}).click();
        await popup.waitForFunction(() => document.getElementById("zoomValue").textContent === "110%");
      }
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
      if (full) assert.ok(info.y > 0, "Full capture must start from a scrolled preview.");
      await popup.getByRole("button",{name:full?"전체 화면 캡처":"현재 화면 캡처",exact:true}).click();
      await page.waitForFunction(previous=>document.getElementById("busy").hidden
        && document.getElementById("kind").textContent==="HTML 캡처"
        && document.getElementById("canvas").toDataURL()!==previous,previousCanvas);
      await click(.4,.4);
      await page.getByLabel("1번 메모").fill("HTML 메모");
      return (await save()).project.screens[0];
    }
    const top = await htmlCapture(0),
      bottom = await htmlCapture(1300);
    assert.ok(bottom.capture.y > top.capture.y);
    assert.notEqual(top.png, bottom.png);
    const full = await htmlCapture(1000, true);
    assert.equal(full.label, "전체 화면");
    assert.equal(full.capture.y, 0);
    assert.ok(full.capture.height > top.capture.height * 1.8);
    assert.ok(Math.abs(full.width / full.height - full.capture.width / full.capture.height) < .02);
    const colors = await app.evaluate(({nativeImage}, png) => {
      const img = nativeImage.createFromDataURL(png), pixels = img.toBitmap();
      const {width,height} = img.getSize();
      const rgb = (row) => [...pixels.subarray((row*width+5)*4,(row*width+5)*4+3)].reverse();
      return [rgb(Math.floor(height*.1)), rgb(Math.floor(height*.8))];
    }, full.png);
    // Native image decoding can convert color profiles on different hosts.
    assert.ok([[218,233,205],[233,201,170]].every((color, i) =>
      color.every((component, j) => Math.abs(component - colors[i][j]) <= 8)
    ), "Full capture must include visible content from both sections: " + JSON.stringify(colors));
    console.log("PASS 저장 경로 알림 자동 닫기, HTML 배율 변경·초기화, 스크롤 밖의 전체 HTML 캡처 픽셀");
    assert.equal(requests, 0);
    assert.equal(await sha(html), htmlHash);
    console.log(
      "PASS HTML 로컬 CSS·이미지·글꼴, 스크립트 및 외부 요청 차단, 스크롤 전후 캡처, 원본 해시",
    );
    const dynamic = path.join(dir, "dynamic.html");
    await fs.writeFile(path.join(dir, "metrics.json"), JSON.stringify({count:137}));
    await fs.writeFile(path.join(dir, "metrics.js"), [
      'fetch("./metrics.json").then(r=>r.json()).then(d=>document.querySelector("#total").textContent=d.count);',
      'fetch("' + host + '/api").catch(()=>document.body.dataset.remote="blocked");',
      'document.body.dataset.features=[typeof RTCPeerConnection,typeof WebSocket,typeof require,typeof window.af].join(",");',
    ].join("\n"));
    await fs.writeFile(dynamic, '<!doctype html><meta charset="utf-8"><p id="total">불러오는 중</p><script src="./metrics.js"></script>'
      + '<script>document.body.dataset.inline="ok"</script>');
    const newDynamicWindow = app.waitForEvent("window", (p) => p !== page);
    await open(dynamic);
    const dynamicPopup = await newDynamicWindow;
    const dynamicView = async (js) => app.evaluate(async ({webContents}, source) => {
      const wc = webContents.getAllWebContents().find(w=>w.getURL().startsWith("af-local:"));
      return wc.executeJavaScript(source);
    },js);
    assert.equal(await dynamicView('document.querySelector("#total").textContent'),"불러오는 중");
    dynamicPopup.once("dialog", d=>d.dismiss());
    await dynamicPopup.getByRole("button",{name:"로컬 스크립트 실행"}).click();
    assert.equal(await dynamicView('document.body.dataset.inline ?? null'),null);
    dynamicPopup.once("dialog", d=>d.accept());
    await dynamicPopup.getByRole("button",{name:"로컬 스크립트 실행"}).click();
    await dynamicPopup.getByText("로컬 동적 미리보기",{exact:true}).waitFor();
    const metrics = await dynamicView(`(async()=>{for(let i=0;i<100 && !/^137$/.test(document.querySelector("#total").textContent);i++){
      await new Promise(r=>setTimeout(r,20));
    } return [document.querySelector("#total").textContent,document.body.dataset.inline,
      document.body.dataset.remote,document.body.dataset.features];})()`);
    assert.deepEqual(metrics,["137","ok","blocked","undefined,undefined,undefined,undefined"]);
    assert.equal(requests, 0);
    await dynamicPopup.getByRole("button",{name:"현재 화면 캡처",exact:true}).click();
    await page.waitForFunction(()=>document.getElementById("fileName").textContent === "dynamic.html");
    console.log("PASS 기본 스크립트 차단, 확인한 로컬 JS·JSON 실제 수치 표시, 외부 요청·Node·IPC·소켓 차단");
    const multi=structuredClone(project);
    multi.source={kind:"pptx",name:"가상 슬라이드.pptx"};
    const first=multi.screens[0];
    first.slide=1;
    first.label="슬라이드 1";
    first.annotations[0].target="이전 저장본의 수정 대상";
    multi.screens.push({...structuredClone(first),id:"slide-2",slide:2,label:"슬라이드 2",annotations:[],nextNumber:1});
    const legacy=path.join(temp,"slides.afreview");
    await fs.writeFile(legacy,JSON.stringify(multi));
    await open(legacy);
    const simulatedPages = page.getByRole("navigation", {name:"PowerPoint 슬라이드"});
    assert.equal(await simulatedPages.locator("img").count(),2);
    assert.equal(await simulatedPages.getByRole("button",{name:"슬라이드 1"}).getAttribute("aria-current"),"page");
    await simulatedPages.getByRole("button",{name:"슬라이드 2"}).click();
    await button("busy").waitFor({state:"hidden"});await click(.5,.5);
    await page.getByLabel("1번 메모").fill("두 번째 화면");
    const result=(await save()).project;
    assert.equal(result.screens[0].annotations.length,1);
    assert.equal(result.screens[0].annotations[0].target,"이전 저장본의 수정 대상");
    assert.equal(result.screens[1].annotations[0].memo,"두 번째 화면");
    assert.equal(result.activeId,"slide-2");
    assert.deepEqual(pageErrors,[]);
    console.log("PASS 기존 다중 화면 저장본 유지");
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
