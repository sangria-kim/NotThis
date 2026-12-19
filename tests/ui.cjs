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
  const remoteImage = await fs.readFile(input);
  const wikiTitle = encodeURIComponent("한글") + "+" + encodeURIComponent("매출");
  const wikiPath = "/display/TEAM/" + wikiTitle + "?key=a%2Fb";
  const visited = [];
  const server = http.createServer((req, res) => {
    visited.push(req.url);
    if (req.url === "/x/short") {
      res.writeHead(302,{Location:wikiPath});
      return res.end();
    }
    if (req.url === wikiPath) {
      res.setHeader("content-type","text/html; charset=utf-8");
      return res.end("<title>한글 매출</title><h1>12,345</h1>");
    }
    if (req.url === "/image.png") {
      res.setHeader("content-type", "image/png");
      return res.end(remoteImage);
    }
    requests++;
    res.setHeader("content-type", "text/html");
    res.end("<html><body>Web preview<script>fetch('/should-not-run')</script></body></html>");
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
    app.on("console", msg => { if (msg.type() === "error") console.error(msg.text()); });
    app.on("window", w => {
      w.setDefaultTimeout(10000);
      w.on("dialog", d => { if (d.type() === "alert") {console.error(d.message());return d.dismiss();} });
      w.on("pageerror", err=>console.error(err));
    });
    if (process.env.AF_TEST_NARROW === "1") {
      await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(640,570));
      await page.waitForFunction(() => innerWidth <= 640);
    }
    console.log("Editor viewport", await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]));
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
    let cancelReplace = false;
    page.on("dialog", d => {
      if (cancelReplace && d.type() === "confirm") {
        cancelReplace = false;
        return d.dismiss();
      }
      return d.accept();
    });
    assert.deepEqual((await page.locator("header button").allTextContents()).map(t => t.trim()),
      ["파일 열기","열기","−","+"]);
    assert.ok(await page.locator("#save").isHidden());
    const nativeClipboard = process.platform === "win32" && process.env.CI === "true";
    await app.evaluate(({clipboard}, native) => {
      const write = clipboard.writeText.bind(clipboard);
      globalThis.testClipboard = { writes:[], fail:false };
      clipboard.writeText = async (value) => {
        if (globalThis.testClipboard.fail) throw new Error("Clipboard failure fixture");
        if (native) await write(value);
        globalThis.testClipboard.writes.push(value);
      };
    },nativeClipboard);
    let destination=temp;
    async function open(file) {
      await app.evaluate(({dialog}, f) => {
        dialog.showOpenDialog = async (_, options) => {
          globalThis.openFilters = options.filters;
          if (Array.isArray(f) && !options.properties.includes("multiSelections")) throw new Error("다중 선택 불가");
          return { canceled:false, filePaths:Array.isArray(f) ? f : [f] };
        };
      },file);
      await page.locator("#choose").click();
      await page.locator("#busy").waitFor({state:"hidden"});
    }
    let saveCount=0;
    async function prepareSave(name) {
      await app.evaluate(({dialog}, f) => {dialog.showOpenDialog=async()=>({canceled:false,filePaths:[f]});},destination);
      await page.locator("#save").click();
      await page.locator("#saveDialog").waitFor({state:"visible"});
      await page.locator("#saveWhere").click();
      await page.locator("#saveName").fill(name);
    }
    async function save(name="시험 "+(++saveCount), testInvalid=false) {
      await prepareSave(testInvalid?"../bad":name);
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
      const project=JSON.parse(await fs.readFile(file,"utf8"));
      const screens=require("../renderer/feedback").exportScreens(project);
      const slides=["pptx","slide-images","html-slides"].includes(project.source.kind);
      const expected=screens.map((s,i)=>slides
        ? "feedback-slide-"+String(s.slide).padStart(2,"0")+".jpg" : "feedback-"+String(i+1).padStart(3,"0")+".jpg");
      assert.deepEqual((await fs.readdir(dir)).filter(f=>f.endsWith(".jpg")).sort(),expected.slice().sort());
      for (const [i,s] of screens.entries()) {
        const layout=await page.evaluate(({project,id})=>{
          const c=document.createElement("canvas").getContext("2d");
          return window.feedbackJpg.layout(project,project.screens.find(s=>s.id===id),(text,font)=>{
            c.font=font;return c.measureText(text).width;
          });
        },{project,id:s.id});
        const jpgPath=path.join(dir,expected[i]),bytes=await fs.readFile(jpgPath);
        require("../desktop/model").jpegData({data:"data:image/jpeg;base64,"+bytes.toString("base64"),width:layout.width,height:layout.height});
        const pngPath=path.join(dir,slides?"slide-"+String(s.slide).padStart(2,"0")+".png":"screen-"+String(i+1).padStart(3,"0")+".png");
        const pixels=await app.evaluate(({nativeImage},{jpgPath,pngPath,layout,screen})=>{
          const jpg=nativeImage.createFromPath(jpgPath),png=nativeImage.createFromPath(pngPath);
          const bitmap=jpg.toBitmap(),original=png.toBitmap(),{width,height}=jpg.getSize(),source=png.getSize();
          let error=0,samples=0;
          for(let y=0;y<source.height;y+=Math.max(1,Math.floor(source.height/20)))
            for(let x=0;x<source.width;x+=Math.max(1,Math.floor(source.width/20))){
              const a=(y*source.width+x)*4,b=((y+layout.original.y)*width+x+layout.original.x)*4;
              if(original[a+3]!==0&&original[a+3]!==255)continue;
              for(let channel=0;channel<3;channel++){
                error+=Math.abs(bitmap[b+channel]-(original[a+3]===0?255:original[a+channel]));samples++;
              }
            }
          const ink=layout.lines.filter(l=>l.text.trim()).map(line=>{
            let count=0;
            for(let y=line.y;y<line.y+line.height;y++)for(let x=line.x;x<Math.ceil(line.x+line.width);x++){
              const off=(y*width+x)*4;
              if(bitmap[off]+bitmap[off+1]+bitmap[off+2]<460)count++;
            }
            return {text:line.text,count};
          });
          const unmarked=nativeImage.createFromDataURL(screen.png).toBitmap();
          const marks=screen.annotations.map(a=>{
            const p=a.type==="pin"?a.point:a.points[0];
            let matched=0;
            for(let y=Math.max(0,Math.floor(p.y*source.height)-80);y<Math.min(source.height,p.y*source.height+80);y++)
              for(let x=Math.max(0,Math.floor(p.x*source.width)-80);x<Math.min(source.width,p.x*source.width+80);x++){
                const before=(y*source.width+x)*4,after=((y+layout.original.y)*width+x+layout.original.x)*4;
                if(original[before+3]!==255)continue;
                let change=0,difference=0;
                for(let channel=0;channel<3;channel++){
                  change+=Math.abs(original[before+channel]-(unmarked[before+3]===0?255:unmarked[before+channel]));
                  difference+=Math.abs(original[before+channel]-bitmap[after+channel]);
                }
                if(change>100&&difference<100)matched++;
              }
            return {number:a.number,matched};
          });
          return {width,height,empty:jpg.isEmpty(),error:error/samples,ink,marks};
        },{jpgPath,pngPath,layout,screen:s});
        assert.equal(pixels.empty,false);
        assert.deepEqual([pixels.width,pixels.height],[layout.width,layout.height]);
        assert.ok(pixels.error<18,`원본·마크 JPEG 픽셀 오차: ${pixels.error}`);
        for(const line of pixels.ink)assert.ok(line.count>0,`JPG에 그려지지 않은 행: ${line.text}`);
        for(const mark of pixels.marks)assert.ok(mark.matched>5,`JPG에서 누락된 마크: #${mark.number}`);
        if(process.env.AF_SHOTS){
          await fs.mkdir(process.env.AF_SHOTS,{recursive:true});
          await fs.copyFile(jpgPath,path.join(process.env.AF_SHOTS,name+"-"+expected[i]));
        }
      }
      return {dir,file,project};
    }
    const button = (id) => page.locator("#" + id);
    async function drop(f) {
      const inputElem = await page.evaluateHandle(() => {
        const el = document.createElement("input");
        el.type = "file";
        el.multiple = true;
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
    async function pasteImage() {
      await page.keyboard.press("Control+v");
      await button("busy").waitFor({state:"hidden"});
    }
    async function undoEdit() {
      await page.keyboard.press("Control+z");
      await button("busy").waitFor({state:"hidden"});
    }
    // Only use the system clipboard in the disposable Windows CI environment.
    async function setClipboardImage() {
      await app.evaluate(async ({clipboard,ClipboardItem,nativeImage}, {native,input}) => {
        if (typeof clipboard.read !== "function" || typeof clipboard.write !== "function")
          throw new Error("Electron clipboard API unavailable");
        const bytes = nativeImage.createFromPath(input).toPNG();
        const item = new ClipboardItem({"image/png":new Blob([bytes], {type:"image/png"})});
        if (native) await clipboard.write([item]);
        else clipboard.read = async () => [item];
      }, {native:nativeClipboard,input});
    }
    await setClipboardImage();
    await pasteImage();
    assert.equal(await button("fileName").textContent(),"클립보드.png");
    assert.equal(await button("fileMeta").textContent(),"640 × 400");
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
    assert.equal(await button("sideTitle").textContent(),"피드백");
    assert.equal(await button("count").textContent(),"0");
    assert.equal(await button("notes").textContent(),"");
    assert.equal((await button("save").textContent()).trim(),"저장");
    const saveBox = await button("save").boundingBox();
    const overallBox = await button("overall").boundingBox();
    assert.ok(saveBox.y >= overallBox.y + overallBox.height && saveBox.width === overallBox.width);
    assert.ok(await page.evaluate(() => document.fonts.check('800 15px "Pretendard Variable"')));
    await button("zoomIn").click();
    assert.equal(await button("zoomVal").textContent(),"110%");
    await button("zoomOut").click();
    console.log("PASS 주소창, 확대·축소, 피드백 패널과 저장 버튼");
    const can = button("canvas");
    assert.equal(await can.evaluate(el=>getComputedStyle(el).cursor),"default");
    const at = async (x, y) => {
      // At 2× scale a Windows runner may start in the stacked layout.
      // Focusing a memo scrolls the canvas away. Bring the panel back before measuring.
      await button("viewport").evaluate(el => {
        if (matchMedia("(max-width:920px)").matches)
          el.scrollIntoView({block:"center",container:"nearest"});
      });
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
    const viewport = button("viewport"), zoom = button("zoomVal");
    await can.focus();
    const sample = await at(.5,.5);
    const zoomState = () => viewport.evaluate(el => ({x:el.scrollLeft,y:el.scrollTop}));
    const center = () => at(.5,.5);
    await page.mouse.move(sample.x,sample.y);
    await page.keyboard.down("Control");
    for (const target of ["1.3","1.6","1.9"]) {
      await page.mouse.wheel(0,-120);
      await page.waitForFunction(value => document.getElementById("zoomVal").value === Math.round(value * 100)+"%",target);
    }
    await page.keyboard.up("Control");
    const enlarged = await center();
    assert.ok(Math.abs(enlarged.x-sample.x)<4&&Math.abs(enlarged.y-sample.y)<4,"Wheel zoom must keep the cursor over the same image point.");
    const beforePan = await zoomState();
    assert.ok(beforePan.x>0&&beforePan.y>0,"At this zoom both axes must be scrollable.");
    await page.mouse.wheel(0,80);
    await page.waitForFunction(y=>document.getElementById("viewport").scrollTop>y,beforePan.y);
    assert.equal(await zoom.textContent(),"190%","Plain wheel must scroll without changing scale.");
    await viewport.evaluate((el,p)=>el.scrollTo(p.x,p.y),beforePan);
    await page.keyboard.down("Space");
    assert.equal(await can.evaluate(el=>getComputedStyle(el).cursor),"grab");
    await page.mouse.down();
    assert.equal(await can.evaluate(el=>getComputedStyle(el).cursor),"grabbing");
    await page.mouse.move(sample.x-60,sample.y-45,{steps:6});
    await page.waitForFunction(start => {
      const el = document.getElementById("viewport");
      return Math.abs(el.scrollLeft - start.x - 60) <= 2 && Math.abs(el.scrollTop - start.y - 45) <= 2;
    },beforePan,{timeout:2500});
    const panned = await zoomState();
    await page.keyboard.up("Space");
    await page.mouse.move(sample.x-90,sample.y-70);
    await page.mouse.up();
    assert.deepEqual(await zoomState(),panned,"Releasing Space ends the pan immediately.");
    assert.equal(await button("count").textContent(),"0");
    await page.keyboard.down("Control");
    for(const target of ["1.6","1.3","1"]){
      await page.mouse.wheel(0,120);
      await page.waitForFunction(value => document.getElementById("zoomVal").value === Math.round(value * 100)+"%",target);
    }
    await page.keyboard.up("Control");
    assert.equal(await zoom.textContent(),"100%");
    await click(.23,.3);
    const firstMemo = page.getByLabel("1번 메모");
    await firstMemo.press("Space");
    assert.equal(await firstMemo.inputValue()," ","Space must still enter text inside a memo.");
    assert.equal(await can.evaluate(el=>getComputedStyle(el).cursor),"default");
    console.log("PASS 일반 휠 스크롤, Ctrl+휠 커서 기준 확대·축소, 스페이스 드래그, 메모 입력");
    assert.equal(await page.locator("#notes input").count(),0);
    const aNote=page.locator("#notes .item").first();
    assert.equal(await aNote.locator("textarea").count(),1);
    assert.equal(await aNote.locator(".coord").textContent(),"23%, 30% · 핀");
    assert.equal(await aNote.locator(".num").textContent(),"1");
    await button("overall").fill("전체 톤 유지");
    await page.getByLabel("1번 메모").fill("색상을 조정해 주세요.");
    await click(.55,.55);
    await page.getByLabel("2번 메모").fill("삭제 테스트");
    await aNote.locator(".num").click();
    assert.equal(await page.locator(".item.sel .num").textContent(), "1");
    await click(.55,.55);
    assert.equal(await page.locator(".item.sel .num").textContent(), "2");
    await drag(.23,.3,.32,.41);
    assert.equal(await aNote.locator(".coord").textContent(),"32%, 41% · 핀");
    if (process.env.AF_SHOTS) await page.screenshot({path:path.join(process.env.AF_SHOTS,"editor.png"),scale:"css"});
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
    assert.match(handoff,/## 전체 지시\n\n전체 톤 유지/);
    assert.match(handoff,/32%, 41%/);
    assert.doesNotMatch(handoff,/출처 주소/);
    assert.equal(await sha(path.join(out,"original","sample.png")),before[0]);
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
    assert.equal(await button("overall").inputValue(),"전체 톤 유지");
    assert.equal(await page.getByLabel("1번 메모").inputValue(),"색상을 조정해 주세요.");
    assert.equal(await page.locator("#notes input").count(),0);
    const scale=await can.evaluate(el=>({ratio:devicePixelRatio,pixels:el.width,display:el.getBoundingClientRect().width}));
    assert.ok(scale.ratio>=2&&Math.abs(scale.pixels-scale.display*scale.ratio)<=2,JSON.stringify(scale));
    const previewBefore=await can.evaluate(el=>el.toDataURL());
    const from=await at(.8,.72),to=await at(.56,.52);
    await page.mouse.move(from.x,from.y); await page.mouse.down();
    await page.mouse.move(to.x,to.y,{steps:8});
    assert.notEqual(await can.evaluate(el=>el.toDataURL()),previewBefore);
    assert.equal(await page.getByLabel("2번 메모").count(),0);
    await page.mouse.up();
    await page.getByLabel("2번 메모").fill("이 영역 확인");
    await drag(.56,.52,.61,.58);
    const areaSave=await save("영역 메모");
    const area=areaSave.project.screens[0].annotations.find(a=>a.number===2);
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
      const x=Math.round(point.x*width-radius*.45), y=Math.round(point.y*height-radius*.42);
      const offset=(y*width+x)*4;
      return [...image.toBitmap().subarray(offset,offset+3)].reverse();
    },{file:path.join(areaSave.dir,"screen-001.png"),point:area.points[0]});
    const violet = ([r,g,b]) => b > 210 && r > 65 && r < 140 && g < 100;
    assert.ok(violet(exportedBadge),JSON.stringify(exportedBadge));
    const badgePixel = await can.evaluate((el, point) => {
      const scale = el.width/el.getBoundingClientRect().width;
      return [...el.getContext("2d").getImageData(point.x*el.width-7*scale,point.y*el.height-6*scale,1,1).data];
    },area.points[0]);
    assert.ok(violet(badgePixel),JSON.stringify(badgePixel));
    for(const el of [button("save"), aNote.locator(".num")])
      assert.match(await el.evaluate(el => getComputedStyle(el).backgroundImage),/linear-gradient.*79, 70, 229.*124, 58, 237/);
    console.log("PASS 블루·보라 테마, 선택 영역 왼쪽 위 번호 배지 색·이동·저장");
    await open(areaSave.file);
    const [allFiles, ...groups] = await app.evaluate(() => globalThis.openFilters);
    assert.deepEqual(allFiles.extensions, ["png","jpg","jpeg","html","htm","md","pptx","ppt","afreview"]);
    assert.deepEqual(groups.flatMap(group => group.extensions), allFiles.extensions);
    assert.equal(await page.getByLabel("2번 메모").inputValue(),"이 영역 확인");
    const areaBadge=await at(.61,.58);
    await page.mouse.click(areaBadge.x,areaBadge.y,{button:"right"});
    assert.equal(await page.getByLabel("2번 메모").count(),0);
    await click(.5,.5);
    assert.match(await page.locator(".item.sel .coord").textContent(),/ · 핀$/);
    await page.getByLabel("2번 메모").fill("번호 재정렬");
    await page.getByLabel("1번 피드백 삭제").click();
    assert.equal(await page.getByLabel("1번 메모").inputValue(), "번호 재정렬");
    await undoEdit();
    assert.equal(await page.getByLabel("1번 메모").inputValue(), pin.memo);
    assert.equal(await page.getByLabel("2번 메모").inputValue(), "번호 재정렬");
    await undoEdit();
    assert.equal(await page.getByLabel("2번 메모").inputValue(), "");
    await undoEdit();
    assert.equal(await button("count").textContent(), "1");
    await undoEdit();
    assert.equal(await page.getByLabel("2번 메모").inputValue(), "이 영역 확인");
    const regionBefore = await page.locator(".coord").last().textContent();
    await drag(.65,.64,.7,.73);
    assert.notEqual(await page.locator(".coord").last().textContent(), regionBefore);
    await undoEdit();
    assert.equal(await page.locator(".coord").last().textContent(), regionBefore);
    await click(.5,.5);
    assert.equal(await button("count").textContent(),"3");
    await undoEdit();
    assert.equal(await button("count").textContent(),"2");
    await drag(.1,.1,.2,.2);
    await undoEdit();
    assert.equal(await button("count").textContent(),"2");
    await button("overall").fill("임시 지시");
    await can.focus();
    cancelReplace = true;
    await pasteImage();
    assert.equal(cancelReplace,false);
    assert.equal(await button("overall").inputValue(),"임시 지시");
    await undoEdit();
    assert.equal(await button("overall").inputValue(),"전체 톤 유지");
    await app.evaluate(async ({clipboard,ClipboardItem},native) => {
      if (native) await clipboard.writeText("text only");
      else clipboard.read = async () => [new ClipboardItem({"text/plain":"text only"})];
    },nativeClipboard);
    await pasteImage();
    assert.match(await button("toastText").textContent(), /클립보드에 이미지가 없습니다/);
    assert.equal(await page.getByLabel("2번 메모").inputValue(), "이 영역 확인");
    await setClipboardImage();
    await button("overall").fill("이전 작업");
    await can.focus();
    await pasteImage();
    assert.equal(await button("fileName").textContent(),"클립보드.png");
    await undoEdit();
    assert.equal(await button("overall").inputValue(),"");
    assert.equal(await button("count").textContent(),"0");
    await click(.3,.4);
    await page.getByLabel("1번 메모").fill("붙여넣은 이미지");
    for (const field of [button("filePath"), button("overall"), page.getByLabel("1번 메모")]) {
      await field.focus();
      assert.ok(await field.evaluate(el=>["KeyV","KeyZ"].every(code=>el.dispatchEvent(
        new KeyboardEvent("keydown",{ctrlKey:true,code,key:code.at(-1).toLowerCase(),bubbles:true,cancelable:true})))));
    }
    const pasted = await save("클립보드 저장");
    assert.equal(pasted.project.screens[0].annotations[0].memo,"붙여넣은 이미지");
    assert.deepEqual(await fs.readFile(path.join(pasted.dir,"original","클립보드.png")),
      Buffer.from(pasted.project.screens[0].png.split(",")[1],"base64"));
    assert.ok(await app.evaluate(({nativeImage}, {input, png}) =>
      nativeImage.createFromPath(input).toBitmap().equals(nativeImage.createFromDataURL(png).toBitmap()),
      {input, png:pasted.project.screens[0].png}), "Clipboard image pixels must match the copied image");
    console.log("PASS Ctrl+V 이미지 열기·취소·원본 저장, Ctrl+Z 추가·이동·삭제·메모와 번호 복원, 입력란 보호");
    // Replacing an edited project must prompt until undo returns to the saved revision.
    await click(.7,.6);
    cancelReplace = true;
    await open(jpg);
    assert.equal(cancelReplace, false);
    assert.equal(await button("count").textContent(), "2");
    await can.focus();
    await undoEdit();
    assert.equal(await button("count").textContent(), "1");
    cancelReplace = true;
    await open(pasted.file);
    assert.equal(cancelReplace, true);
    cancelReplace = false;
    assert.equal(await page.getByLabel("1번 메모").inputValue(), "붙여넣은 이미지");
    assert.equal(await button("toast").isHidden(), true);
    console.log("PASS 저장 후 추가 편집 시 교체 확인, 취소 후 작업 보존, 실행 취소로 저장 시점 복원");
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
      await click(.3,.25);
      assert.match(await page.locator(".item.sel .coord").textContent(),/ · 핀$/);
      await page.getByLabel("1번 메모",{exact:true}).fill("두 번째 페이지 검토");
      const converted=await save("PowerPoint 실제 변환");
      assert.deepEqual((await fs.readdir(converted.dir)).filter(f=>f.endsWith(".jpg")),["feedback-slide-02.jpg"]);
      console.log("PASS 실제 PowerPoint에서 2장 변환 후 메모가 있는 2쪽만 JPG 저장");
    } else {
      assert.notEqual(process.env.AF_TEST_POWERPOINT, "1", "PowerPoint 동작 시험을 요청했지만 PPTX 열기에 실패했습니다.");
      assert.match(await button("toastText").textContent(),/Microsoft PowerPoint|사내 실행 정책/);
      assert.equal(await button("fileName").textContent(),priorName);
      console.log("SKIP PowerPoint 실변환: 성공한 Office 실행 환경이 아님. 기존 문서 보존 확인.");
    }
    assert.equal(await sha(pptx), pptxHash);
    await open(jpg);
    assert.equal(await button("fileName").textContent(),"sample.jpg");
    const jpgInput=await save("JPG 원본");
    assert.equal(await sha(path.join(jpgInput.dir,"original","sample.jpg")),before[1]);
    await button("viewport").evaluate(el => {
      for (let i=0; i<11; i++) el.dispatchEvent(new WheelEvent("wheel", {ctrlKey:true,deltaY:-160,cancelable:true}));
    });
    assert.equal(await zoom.textContent(),"500%");
    assert.ok(await button("zoomIn").isDisabled());
    await button("zoomOut").click();
    assert.equal(await zoom.textContent(),"490%");
    await button("zoomIn").click();
    assert.equal(await zoom.textContent(),"500%");
    await viewport.evaluate(el => {
      for (let i=0; i<13; i++) el.dispatchEvent(new WheelEvent("wheel", {ctrlKey:true,deltaY:160,cancelable:true}));
    });
    assert.equal(await zoom.textContent(), "50%");
    assert.ok(await button("zoomOut").isDisabled());
    await button("zoomIn").click();
    assert.equal(await zoom.textContent(), "60%");
    const slideNames = ["슬라이드1.PNG", "슬라이드2.jpeg", "슬라이드10.png"];
    const [one, two, ten] = slideNames.map(name => path.join(dir, name));
    await fs.copyFile(input, one);
    await fs.copyFile(jpg, two);
    await fs.copyFile(input, ten);
    await open([ten, one, two]);
    assert.equal(await zoom.textContent(), "100%");
    const rail = page.getByRole("navigation", {name:"슬라이드 이미지"});
    assert.deepEqual(await rail.locator(".page-title").allTextContents(), slideNames);
    async function checkSlideKey(key, expected) {
      await page.keyboard.press(key);
      await button("busy").waitFor({state:"hidden"});
      assert.equal(await page.locator("#slidePages [aria-current=page] .page-no").textContent(), String(expected));
      assert.equal(await button("sideTitle").textContent(), "피드백 · " + expected + "페이지");
    }
    await checkSlideKey("ArrowUp", 1);
    await checkSlideKey("ArrowDown", 2);
    await checkSlideKey("Shift+ArrowDown", 2);
    await checkSlideKey("ArrowDown", 10);
    await checkSlideKey("ArrowDown", 10);
    await checkSlideKey("ArrowUp", 2);
    await rail.getByRole("button", {name:slideNames[2]}).click();
    await button("busy").waitFor({state:"hidden"});
    await rail.getByRole("button", {name:slideNames[2]}).focus();
    await checkSlideKey("ArrowUp", 2);
    assert.equal(await rail.locator("button:focus").getAttribute("aria-current"), "page");
    await checkSlideKey("ArrowDown", 10);
    assert.equal(await button("sideTitle").textContent(), "피드백 · 10페이지");
    await click(.5,.5);
    const note = page.getByLabel("1번 메모", {exact:true});
    await note.fill("열 번째 슬라이드 검토");
    await checkSlideKey("ArrowUp", 10);
    await button("overall").focus();
    await checkSlideKey("ArrowUp", 10);
    await button("filePath").focus();
    await checkSlideKey("ArrowUp", 10);
    await button("save").click();
    await button("saveCancel").focus();
    await checkSlideKey("ArrowUp", 10);
    await button("saveCancel").click();
    await can.focus();
    await checkSlideKey("ArrowUp", 2);
    await checkSlideKey("ArrowDown", 10);
    assert.equal(await note.inputValue(), "열 번째 슬라이드 검토");
    await page.getByLabel("1번 피드백 삭제").click();
    await checkSlideKey("ArrowUp", 2);
    // A failed page change must not pop the undo entry or change the active slide.
    await page.evaluate(() => {
      const decode = Image.prototype.decode;
      Image.prototype.decode = function () {
        Image.prototype.decode = decode;
        return Promise.reject(new Error("슬라이드 로딩 실패 시험"));
      };
    });
    await undoEdit();
    assert.match(await button("toastText").textContent(), /슬라이드 로딩 실패 시험/);
    assert.equal(await rail.locator("[aria-current=page] .page-no").textContent(), "2");
    assert.equal(await button("totalCount").textContent(), "전체 0개");
    await undoEdit();
    assert.equal(await note.inputValue(), "열 번째 슬라이드 검토");
    assert.equal(await button("totalCount").textContent(), "전체 1개");
    assert.equal(await rail.locator("[aria-current=page] .pin-badge").textContent(),"1");
    await drop([one, html]);
    assert.match(await button("toastText").textContent(), /이미지만/);
    const broken = path.join(dir, "슬라이드11.png");
    await fs.writeFile(broken, "bad image");
    await open([one, broken]);
    assert.match(await button("toastText").textContent(), /슬라이드11\.png.*이미지 형식/);
    assert.equal(await note.inputValue(), "열 번째 슬라이드 검토");
    const deck = await save("슬라이드 이미지");
    assert.equal(deck.project.source.kind, "slide-images");
    assert.deepEqual(deck.project.screens.map(s => s.slide), [1,2,10]);
    assert.deepEqual((await fs.readdir(deck.dir)).sort(), ["feedback-slide-10.jpg", "feedback.md",
      "original-slide-10.png", "project.afreview", "slide-10.png"]);
    assert.match(await fs.readFile(path.join(deck.dir,"feedback.md"), "utf8"), /10페이지 · 슬라이드10/);
    await drop([ten, two]);
    assert.deepEqual(await rail.locator(".page-no").allTextContents(), ["2","10"]);
    for (const file of [one, two, ten]) await fs.rename(file, file + ".moved");
    await open(deck.file);
    assert.deepEqual(await rail.locator(".page-title").allTextContents(), slideNames);
    assert.equal(await note.inputValue(), "열 번째 슬라이드 검토");
    console.log("PASS 슬라이드 이미지 다중 선택·드롭, 번호 유지, 실패 시 메모 보존, 선택 페이지 저장·재열기");
    await page.getByLabel("URL 또는 파일 경로",{exact:true}).fill('"'+path.join(dir,"sample.md")+'"');
    await page.getByLabel("URL 또는 파일 경로",{exact:true}).press("Enter");
    await button("busy").waitFor({state:"hidden"});
    assert.equal(await button("fileName").textContent(),"sample.md");
    const encodedName = path.join(dir, "한글 100%.md");
    await fs.copyFile(path.join(dir, "sample.md"), encodedName);
    const pathBox = page.getByLabel("URL 또는 파일 경로",{exact:true});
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
    assert.ok((await fs.readFile(path.join(md.dir,"feedback.md"),"utf8")).includes(md.project.source.address));
    console.log("PASS 주소 입력, 2배율 배지, 점·영역 드래그 미리보기·이동·삭제, 저장 PNG·AI용 원본과 위치 메모·원본 해시·번호 유지, JPG·Markdown");
    await app.evaluate(({dialog}) => {
      globalThis.previewPrompts = [];
      dialog.showMessageBox = async (...args) => {
        globalThis.previewPrompts.push(args.at(-1).message);
        return {response:1};
      };
    });
    async function htmlCapture(scroll, full = false) {
      const previousCanvas=await can.evaluate(el=>el.toDataURL());
      const newWindow = app.waitForEvent("window", (p) => p !== page);
      await open(html);
      const popup = await newWindow;
      await popup.waitForLoadState();
      if (full) {
        await popup.getByRole("button", {name:"축소",exact:true}).click();
        await popup.waitForFunction(() => document.getElementById("zoomValue").textContent === "90%");
        for (let i=0; i<3; i++) await popup.locator("#zoomOut").click();
        await popup.waitForFunction(() => document.getElementById("zoomValue").textContent === "50%");
        assert.ok(await popup.locator("#zoomOut").isDisabled());
        await popup.locator("#zoomReset").click();
        await popup.waitForFunction(() => document.getElementById("zoomValue").textContent === "100%");
        await popup.locator("#zoomOut").click();
        await popup.locator("#zoomIn").click();
        await popup.waitForFunction(() => document.getElementById("zoomValue").textContent === "100%");
        await popup.getByRole("button", {name:"확대",exact:true}).click();
        await popup.waitForFunction(() => document.getElementById("zoomValue").textContent === "110%");
        for (let i=0; i<10; i++) await popup.locator("#zoomIn").click();
        await popup.waitForFunction(() => document.getElementById("zoomValue").textContent === "500%");
        assert.ok(await popup.locator("#zoomIn").isDisabled());
        assert.equal(await popup.locator("#zoomValue").textContent(), "500%");
        const factor = await app.evaluate(({webContents}) =>
          webContents.getAllWebContents().find(w=>w.getURL().startsWith("af-local:")).getZoomFactor());
        assert.equal(Math.round(factor * 100),500);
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
      assert.equal(info.title, "스크립트 실행됨");
      assert.equal(info.css, "rgb(218, 233, 205)");
      assert.equal(info.image, 640);
      assert.equal(info.remote, 0);
      if (font) assert.ok(info.font);
      if (full) assert.ok(info.y > 0, "Full capture must start from a scrolled preview.");
      await popup.getByRole("button",{name:full?"전체 화면 캡처":"현재 화면 캡처",exact:true}).click();
      await page.waitForFunction(previous=>document.getElementById("busy").hidden
        && document.getElementById("fileName").textContent==="sample.html"
        && document.getElementById("canvas").toDataURL()!==previous,previousCanvas);
      await click(.4,.4);
      await page.getByLabel("1번 메모").fill("HTML 메모");
      const capture = await save();
      assert.equal(await sha(path.join(capture.dir,"original","sample.html")),htmlHash);
      return capture.project.screens[0];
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
      "PASS HTML 로컬 CSS·이미지·글꼴·스크립트, 외부 요청 차단, 스크롤 전후 캡처, 원본 해시",
    );
    const dynamic = path.join(dir, "dynamic.htm");
    await fs.writeFile(path.join(dir, "metrics.json"), JSON.stringify({count:137}));
    await fs.writeFile(path.join(dir, "metrics.js"), [
      'fetch("./metrics.json").then(r=>r.json()).then(d=>document.querySelector("#total").textContent=d.count);',
      'fetch("' + host + '/api").catch(()=>document.body.dataset.remote="blocked");',
      'document.body.dataset.features=[typeof RTCPeerConnection,typeof WebSocket,typeof require,typeof window.af].join(",");',
    ].join("\n"));
    await fs.writeFile(dynamic, '<!doctype html><meta charset="utf-8"><p id="total">불러오는 중</p><script src="./metrics.js"></script>'
      + '<script>document.body.dataset.inline="ok"</script>');
    const newDynamicWindow = app.waitForEvent("window", (p) => p !== page);
    await drop(dynamic);
    const dynamicPopup = await newDynamicWindow;
    const dynamicView = async (js) => app.evaluate(async ({webContents}, source) => {
      const wc = webContents.getAllWebContents().find(w=>w.getURL().startsWith("af-local:"));
      return wc.executeJavaScript(source);
    },js);
    assert.equal(await dynamicPopup.locator("#localScripts").count(),0);
    await dynamicPopup.getByText("외부 스크립트·데이터 차단",{exact:true}).waitFor();
    const metrics = await dynamicView(`(async()=>{for(let i=0;i<100 && !/^137$/.test(document.querySelector("#total").textContent);i++){
      await new Promise(r=>setTimeout(r,20));
    } return [document.querySelector("#total").textContent,document.body.dataset.inline,
      document.body.dataset.remote,document.body.dataset.features];})()`);
    assert.deepEqual(metrics,["137","ok","blocked","undefined,undefined,undefined,undefined"]);
    assert.equal(requests, 0);
    const noDeck = await dynamicPopup.evaluate(() => window.af.capture("slides"));
    assert.equal(noDeck.ok,false);
    assert.match(noDeck.error,/이동 버튼/);
    await dynamicPopup.getByRole("button",{name:"현재 화면 캡처",exact:true}).click();
    await page.waitForFunction(()=>document.getElementById("fileName").textContent === "dynamic.htm");
    console.log("PASS 로컬 JS·JSON 수치 자동 표시, 외부 요청·Node·IPC·소켓 차단");
    const dashboard = path.join(dir,"한글 보고서.html");
    await fs.writeFile(path.join(dir,"수량.csv"),"value\n421");
    await fs.writeFile(dashboard, String.raw`<!doctype html><meta charset="utf-8">
      <style>body{margin:0}section{height:1800px}p{margin:0;height:180px}</style>
      <section><strong id="metric">—</strong>
        <canvas id="bars" width="250" height="180"></canvas>
        <div id="line" style="width:250px;height:180px"></div>
      </section><p id="bottom">—</p>
      <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
      <script src="https://cdn.jsdelivr.net/npm/echarts@5/dist/echarts.min.js"></script>
      <script type="module">
        const rows = await (await fetch("./수량.csv")).text();
        document.querySelector("#metric").textContent = rows.split("\n")[1];
        window.barsChart = new Chart(document.getElementById("bars"), {
          type:"bar", data:{labels:["수량"], datasets:[{data:[421]}]}, options:{animation:false,responsive:false}
        });
        window.lineChart = echarts.init(document.getElementById("line"));
        window.lineChart.setOption({animation:false,xAxis:{type:"category",data:["월","화"]},
          yAxis:{type:"value"},series:[{type:"line",data:[77,89]}]});
        new IntersectionObserver(entries => {
          if(entries[0].isIntersecting) setTimeout(()=>{
            const p = document.querySelector("#bottom");
            p.textContent = "9,876"; p.style.background = "#137a52";
          }, 180);
        }).observe(document.querySelector("#bottom"));
      </script>`);
    const dashboardWindow = app.waitForEvent("window", p => p !== page);
    await pathBox.fill(dashboard);
    await pathBox.press("Enter");
    await button("busy").waitFor({state:"hidden"});
    const chartPopup = await dashboardWindow;
    await chartPopup.getByText("수치·차트 자동 표시").waitFor();
    assert.deepEqual(await app.evaluate(() => globalThis.previewPrompts),[]);
    await dynamicView(`(async()=>{for(let i=0;i<100 && !window.lineChart;i++) await new Promise(r=>setTimeout(r,20));})()`);
    assert.equal(await dynamicView('document.querySelector("#metric").textContent'), "421");
    assert.deepEqual(await dynamicView('[window.barsChart.data.datasets[0].data[0], ...window.lineChart.getOption().series[0].data]'),[421,77,89]);
    assert.equal(await dynamicView('document.querySelector("#bottom").textContent'), "—");
    await chartPopup.locator("#captureFull").click();
    await page.waitForFunction(()=>document.getElementById("fileName").textContent==="한글 보고서.html");
    const report = await save();
    const green = await app.evaluate(({nativeImage}, data) => {
      const image = nativeImage.createFromDataURL(data);
      const {width,height} = image.getSize();
      const offset = ((height-40)*width+100)*4;
      return [...image.toBitmap().subarray(offset,offset+3)].reverse();
    }, report.project.screens[0].png);
    assert.ok([19,122,82].every((n,i)=>Math.abs(n-green[i])<10), JSON.stringify(green));
    assert.equal(await sha(dashboard), await sha(path.join(report.dir,"original","한글 보고서.html")));
    assert.equal(requests, 0);
    console.log("PASS 확인 없이 CSV 수치와 차트 자동 표시, 스크롤 아래 늦게 나타나는 수치의 전체 캡처");

    const deckFile = path.join(dir,"발표 자료.html");
    await fs.writeFile(deckFile, `<!doctype html><meta charset="utf-8"><style>
      body { margin:0 } .slide {display:none;height:100vh} .active {display:block}
      nav {position:fixed;bottom:5px}</style>
      <section class="slide" style="background:#ff0000">1</section>
      <section class="slide" style="background:#00ff00">2</section>
      <section class="slide" style="background:#0000ff">3</section>
      <nav><button onclick="go(-1)">‹ 이전</button><button onclick="go(1)">다음 ›</button></nav>
      <script>let i=1; function go(n){i=(i+n+3)%3;
        document.querySelectorAll('.slide').forEach((s,j)=>s.classList.toggle('active',i===j))} go(0);</script>`);
    async function previewDeck(file) {
      const opened = app.waitForEvent("window",p=>p!==page);
      await open(file);
      const win = await opened;
      await win.locator("#captureSlides").click();
      return win;
    }
    const deckPopup = await previewDeck(deckFile);
    await deckPopup.waitForEvent("close",{timeout:25000});
    const htmlRail = page.getByRole("navigation", {name:"HTML 슬라이드"});
    await htmlRail.waitFor();
    assert.deepEqual(await htmlRail.locator(".page-no").allTextContents(),["1","2","3"]);
    await checkSlideKey("ArrowDown", 2);
    await click(.5,.5);
    await page.getByLabel("1번 메모").fill("HTML 두 번째 장");
    const htmlDeck = await save("HTML 슬라이드");
    assert.equal(htmlDeck.project.source.kind, "html-slides");
    assert.equal(await sha(path.join(htmlDeck.dir,"original",path.basename(deckFile))),await sha(deckFile));
    assert.deepEqual((await fs.readdir(htmlDeck.dir)).filter(f=>f.endsWith(".jpg")),["feedback-slide-02.jpg"]);
    const pixels = await app.evaluate(({nativeImage}, screens) => screens.map(s => {
      const img=nativeImage.createFromDataURL(s.png);
      return [...img.toBitmap().subarray(0,3)].reverse().map(n=>n>128?1:0);
    }),htmlDeck.project.screens);
    assert.deepEqual(pixels,[[1,0,0],[0,1,0],[0,0,1]]);
    await open(htmlDeck.file);
    assert.equal(await page.getByLabel("1번 메모").inputValue(),"HTML 두 번째 장");
    await checkSlideKey("ArrowDown", 3);
    console.log("PASS 500% 확대, HTML 중간 페이지에서 첫 장으로 이동, 모든 장의 색상·메모·원본·저장본 검증");
    const numbered = path.join(dir,"페이지 번호.htm");
    await fs.writeFile(numbered, `<!doctype html><meta charset="utf-8">
      <form><button onclick="document.body.textContent='wrong'">다음</button></form>
      <h1 id="visible">시작</h1>
      <nav><button onclick="show(1)">1</button><button onclick="show(2)">2</button></nav>
      <script>function show(i){setTimeout(()=>document.querySelector('h1').textContent='페이지 '+i,200)}</script>`);
    const numberedPopup = await previewDeck(numbered);
    await numberedPopup.locator("#captureSlides").click();
    await numberedPopup.getByRole("button",{name:"슬라이드로 열기"}).waitFor();
    assert.equal(await button("fileName").textContent(), "발표 자료.html");
    await numberedPopup.locator("#captureSlides").click();
    await numberedPopup.waitForEvent("close",{timeout:20000});
    await page.waitForFunction(()=>document.getElementById("fileName").textContent === "페이지 번호.htm");
    assert.deepEqual(await htmlRail.locator(".page-no").allTextContents(),["1","2"]);
    await checkSlideKey("ArrowDown", 2);
    const loop = path.join(dir,"순환.html");
    await fs.writeFile(loop, `<!doctype html><meta charset="utf-8">
      <style>body{margin:0;overflow:hidden}main{width:200vw;height:100vh;background:linear-gradient(90deg,red 50%,blue 50%)}
      .blue main{transform:translateX(-100vw)}button{position:fixed;bottom:10px}</style>
      <main></main><button aria-label="Next slide" onclick="document.body.classList.toggle('blue')">→</button>`);
    const loopPopup = await previewDeck(loop);
    await loopPopup.waitForEvent("close",{timeout:20000});
    await page.waitForFunction(()=>document.getElementById("fileName").textContent === "순환.html");
    assert.deepEqual(await htmlRail.locator(".page-no").allTextContents(),["1","2"]);
    const widths = await htmlRail.locator("img").evaluateAll(imgs=>imgs.map(img=>img.naturalWidth));
    assert.equal(widths[0],widths[1]);
    assert.ok(widths[0] > 0 && widths[0] <= 1000);
    console.log("PASS HTML 슬라이드 취소·재시도, 번호 버튼, 페이지 수 없는 순환 문서 중복 방지");

    const webWindow = app.waitForEvent("window", p => p !== page);
    await pathBox.fill(host + "/review");
    await page.locator(".btn-go").click();
    const web = await webWindow;
    await web.waitForLoadState();
    await button("busy").waitFor({state:"hidden"});
    assert.equal(await web.locator("#scriptStatus").textContent(),"웹 미리보기 · 스크립트 차단");
    assert.ok(await web.locator("#captureSlides").isHidden());
    assert.equal(await web.evaluate(async () => (await window.af.capture("slides")).ok),false);
    await web.locator("#capture").click();
    await page.waitForFunction(() => document.getElementById("fileName").textContent === "127.0.0.1");
    assert.equal(requests,1,"Web previews must not execute page scripts.");
    await button("overall").fill("웹 페이지 확인");
    const website = await save();
    assert.equal(website.project.source.address,host + "/review");
    assert.ok((await fs.readFile(path.join(website.dir,"feedback.md"),"utf8")).includes(host + "/review"));
    console.log("PASS URL 열기, 웹 미리보기와 출처 주소 저장");
    await pathBox.fill(host + "/image.png");
    await pathBox.press("Enter");
    await button("busy").waitFor({state:"hidden"});
    assert.equal(await button("fileName").textContent(),"image.png");
    assert.ok((await button("fileMeta").textContent()).includes(host + "/image.png"));
    const webImage = await save();
    assert.equal(webImage.project.screens[0].width,640);
    assert.equal(await sha(path.join(webImage.dir,"original","image.png")),before[0]);
    for (const input of [encodeURIComponent(host + wikiPath), host + "/x/short", host + "/display/TEAM/" + encodeURIComponent(wikiTitle).replace("%2B","+") + "?key=a%2Fb"]) {
      const next = app.waitForEvent("window", p=>p!==page);
      await pathBox.fill(input);
      await pathBox.press("Enter");
      const popup = await next;
      await button("busy").waitFor({state:"hidden"});
      assert.equal(visited.at(-1),wikiPath);
      assert.equal(await app.evaluate(({webContents}) =>
        webContents.getAllWebContents().find(w=>w.getURL().includes("/display/TEAM/"))?.getTitle()), "한글 매출");
      const expected = input.includes("/x/short") ? input : host + "/display/TEAM/한글+매출?key=a%2Fb";
      await Promise.all([popup.waitForEvent("close"), popup.locator("#capture").click()]);
      await page.waitForFunction(value => document.getElementById("busy").hidden &&
        document.getElementById("fileChip").title === value, expected);
      assert.equal(await pathBox.inputValue(),expected);
    }
    console.log("PASS 인코딩된 한글 링크 및 같은 사이트의 짧은 주소 이동");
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
    await checkSlideKey("ArrowDown", 2);
    await checkSlideKey("ArrowUp", 1);
    console.log("PASS 이미지·PowerPoint 슬라이드 ↑↓ 이동, 첫 장·마지막 장, 입력란과 저장 창 보호");
    await simulatedPages.getByRole("button",{name:"슬라이드 2"}).click();
    await button("busy").waitFor({state:"hidden"});await click(.5,.5);
    await page.getByLabel("1번 메모").fill("두 번째 화면");
    assert.equal(await button("totalCount").textContent(),"전체 2개");
    assert.equal(await button("overall").inputValue(),"전체 톤 유지");
    assert.deepEqual(await page.locator(".pin-badge").allTextContents(),["1","1"]);
    await button("prev").click();
    await button("busy").waitFor({state:"hidden"});
    assert.equal(await page.getByLabel("1번 메모").inputValue(),pin.memo);
    await button("next").click();
    await button("busy").waitFor({state:"hidden"});
    if (process.env.AF_SHOTS) await page.screenshot({path:path.join(process.env.AF_SHOTS,"slides.png"),scale:"css"});
    const slides = await save();
    const result=slides.project;
    if (process.env.AF_SHOTS) await toast.waitFor({state:"hidden"});
    await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(760,760));
    await page.waitForFunction(() => innerWidth <= 920);
    assert.equal(await page.locator(".page-list").evaluate(el=>getComputedStyle(el).flexDirection),"row");
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth &&
      document.querySelector(".side").getBoundingClientRect().top >= document.querySelector("#viewport").getBoundingClientRect().bottom));
    if (process.env.AF_SHOTS) await page.screenshot({path:path.join(process.env.AF_SHOTS,"narrow.png"),scale:"css"});

    assert.equal(result.screens[0].annotations.length,1);
    assert.equal(result.screens[0].annotations[0].target,"이전 저장본의 수정 대상");
    assert.equal(result.screens[1].annotations[0].memo,"두 번째 화면");
    assert.equal(result.activeId,"slide-2");
    // Synthetic reopened projects cover PowerPoint export even without Windows/Office.
    const rich=await page.evaluate(()=>{
      const screens=[[1000,500],[320,1000],[400,2400],[16000,80]].map(([width,height],i)=>{
        const c=document.createElement("canvas");c.width=width;c.height=height;
        const ctx=c.getContext("2d");
        ctx.fillStyle="#e2edd8";ctx.fillRect(16,16,width-32,height-32);
        ctx.fillStyle="#137a52";ctx.fillRect(width-40,height-40,20,20);
        const png=c.toDataURL();c.width=c.height=1;
        return {id:"rich-"+i,label:"경로와 좌표를 제목에 넣지 않음",slide:i+1,width,height,png,annotations:[]};
      });
      screens[0].annotations=Array.from({length:20},(_,i)=>({id:"rich-note-"+i,type:"pin",number:i+1,
        point:{x:i/19,y:i%2},memo:i===1?"":"한글 메모 "+(i+1)+"\n"+(i===19?"마지막메모끝":"줄바꿈 확인")}));
      screens[0].annotations[0].target="수정대상시작"+"대상".repeat(100)+"수정대상끝";
      screens[0].annotations[0].memo="메모시작\n\n"+"긴한글ABC".repeat(80)+"메모끝";
      screens[2].annotations=[
        {id:"rich-stroke",type:"stroke",number:98,memo:"자유선 전체 보존",points:[{x:0,y:0},{x:1,y:1}]},
        {id:"rich-region",type:"region",number:99,memo:"모서리 영역",points:[{x:.7,y:.85},{x:1,y:1}]},
        {id:"rich-pin",type:"pin",number:100,memo:"세 자리 번호",point:{x:1,y:0}},
      ];
      return {version:1,source:{kind:"pptx",name:"합성.pptx",address:"C:\\private\\source.pptx"},activeId:screens[0].id,
        overall:"전체지시시작\n"+"한글전체지시".repeat(30)+"전체지시끝",screens};
    });
    const richPath=path.join(temp,"rich.afreview");
    await fs.writeFile(richPath,JSON.stringify(rich));
    await open(richPath);
    const richSlides=await save("합성 PPTX 1과 3");
    assert.deepEqual((await fs.readdir(richSlides.dir)).filter(f=>f.endsWith(".jpg")),["feedback-slide-01.jpg","feedback-slide-03.jpg"]);
    assert.deepEqual(richSlides.project.screens[2].annotations,rich.screens[2].annotations);
    assert.equal(richSlides.project.screens[0].annotations[0].target,rich.screens[0].annotations[0].target);
    await open(richSlides.file);
    await button("zoomIn").click();
    await button("zoomIn").click();
    await viewport.evaluate(el=>el.scrollTo(123,456));
    await page.getByLabel("20번 메모").focus();
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1100,800));
    const viewChanged=await save("보기 변경");
    for(const filename of ["feedback-slide-01.jpg","feedback-slide-03.jpg"])
      assert.equal(await sha(path.join(viewChanged.dir,filename)),await sha(path.join(richSlides.dir,filename)),"확대·스크롤·선택·창 크기와 무관한 JPG");
    rich.source={kind:"image",name:"합성 화면.png"};
    await fs.writeFile(richPath,JSON.stringify(rich));
    await open(richPath);
    const allScreens=await save("가로 세로 긴 화면 투명 배경");
    assert.equal((await fs.readdir(allScreens.dir)).filter(f=>f.endsWith(".jpg")).length,4);
    console.log("PASS 실제 JPG 디코딩·원본 크기와 픽셀·모든 텍스트 행, 한글·긴 문자열·빈 메모·수정 대상·전체 지시, 모서리 마크·세 자리 번호, PPTX 1·3, 투명·가로·세로·긴 화면·아래 배치, 보기 상태 독립성");

    const savedHash=await sha(path.join(allScreens.dir,"feedback-001.jpg"));
    // Failure of a required PNG must still block the save and allow retry.
    const clipboardBefore=await app.evaluate(()=>globalThis.testClipboard.writes);
    const filesBefore=(await fs.readdir(destination)).sort();
    await prepareSave("실패 후 재시도");
    await page.evaluate(()=>{
      const original=Image.prototype.decode;
      Image.prototype.decode=async()=>{throw new Error("원본 디코딩 시험");};
      window.restoreDecode=()=>{Image.prototype.decode=original;};
    });
    await button("saveConfirm").click();
    await button("saveError").waitFor({state:"visible"});
    assert.match(await button("saveError").textContent(),/화면 1.*원본 디코딩 시험/);
    assert.equal(await button("saveConfirm").isEnabled(),true);
    assert.deepEqual(await app.evaluate(()=>globalThis.testClipboard.writes),clipboardBefore);
    assert.deepEqual((await fs.readdir(destination)).sort(),filesBefore);
    await page.evaluate(()=>window.restoreDecode());
    await button("saveConfirm").click();
    await button("saveDialog").waitFor({state:"hidden"});
    assert.equal(await sha(path.join(destination,"실패 후 재시도","feedback-001.jpg")),savedHash);
    console.log("PASS 원본 실패 시 전체 취소·클립보드 보존·같은 대화상자 재시도");

    // JPEG-only failures leave a complete editable bundle and a visible warning.
    for(const failure of ["font","encode","mime","native","disk"]){
      if(failure==="native"||failure==="disk"){
        await app.evaluate(({nativeImage},failure)=>{
          if(failure==="native"){
            const original=nativeImage.createFromBuffer;
            nativeImage.createFromBuffer=function(bytes,...args){
              if(bytes[0]===255&&bytes[1]===216)return nativeImage.createEmpty();
              return original.call(this,bytes,...args);
            };
            globalThis.restoreJpgFailure=()=>{nativeImage.createFromBuffer=original;};
          }else{
            const fs=process.getBuiltinModule("node:fs/promises"),original=fs.writeFile;
            fs.writeFile=async function(file,...args){
              if(String(file).endsWith(".jpg"))throw new Error("JPG 쓰기 시험");
              return original.call(this,file,...args);
            };
            globalThis.restoreJpgFailure=()=>{fs.writeFile=original;};
          }
        },failure);
      }else{
        await page.evaluate(failure=>{
          if(failure==="font"){
            const original=window.feedbackJpg.ready;
            window.feedbackJpg.ready=async()=>{throw new Error("JPG 글꼴 시험");};
            window.restoreJpgFailure=()=>{window.feedbackJpg.ready=original;};
          }else{
            const original=HTMLCanvasElement.prototype.toDataURL;
            HTMLCanvasElement.prototype.toDataURL=function(mime,...args){
              if(mime==="image/jpeg")return failure==="encode"?"data:,":original.call(this,"image/png");
              return original.call(this,mime,...args);
            };
            window.restoreJpgFailure=()=>{HTMLCanvasElement.prototype.toDataURL=original;};
          }
        },failure);
      }
      try{
        const name="합성 제외 "+failure,dir=path.join(destination,name);
        await prepareSave(name);
        await button("saveConfirm").click();
        await button("saveDialog").waitFor({state:"hidden"});
        const warning=await button("toastText").textContent();
        assert.match(warning,/기본 파일 저장 완료.*JPG 4장 제외.*화면 1/);
        assert.match(warning,{font:/글꼴/,encode:/생성 실패/,mime:/생성 실패/,native:/검증 실패/,disk:/쓰기 실패/}[failure]);
        assert.equal(await app.evaluate(()=>globalThis.testClipboard.writes.at(-1)),dir);
        const required=(await fs.readdir(allScreens.dir)).filter(f=>!f.endsWith(".jpg")).sort();
        assert.deepEqual((await fs.readdir(dir)).sort(),required);
        for(const file of required)assert.equal(await sha(path.join(dir,file)),await sha(path.join(allScreens.dir,file)));
        assert.equal(await sha(path.join(allScreens.dir,"feedback-001.jpg")),savedHash);
        assert.equal(await page.getByLabel("1번 메모",{exact:true}).inputValue(),rich.screens[0].annotations[0].memo);
      }finally{
        if(failure==="native"||failure==="disk")await app.evaluate(()=>globalThis.restoreJpgFailure());
        else await page.evaluate(()=>window.restoreJpgFailure());
      }
    }
    console.log("PASS JPG 글꼴·인코딩·MIME·디코더·쓰기 실패 시 원본 묶음과 폴더 복사, 화면별 제외 안내");
    const mixed=structuredClone(rich);
    mixed.source={kind:"pptx",name:"긴 화면.pptx"};
    // A long slide exceeds the composite height but fits the original PNG limit.
    Object.assign(mixed.screens[2],await page.evaluate(()=>{
      const c=document.createElement("canvas");
      c.width=128;c.height=16300;
      return {width:c.width,height:c.height,png:c.toDataURL()};
    }));
    const mixedPath=path.join(temp,"mixed.afreview");
    await fs.writeFile(mixedPath,JSON.stringify(mixed));
    await open(mixedPath);
    await prepareSave("한 장만 제외");
    await button("saveConfirm").click();
    await button("saveDialog").waitFor({state:"hidden"});
    const mixedDir=path.join(destination,"한 장만 제외");
    assert.match(await button("toastText").textContent(),/JPG 1장 제외.*슬라이드 3 크기 초과/);
    assert.equal(await app.evaluate(()=>globalThis.testClipboard.writes.at(-1)),mixedDir);
    assert.deepEqual((await fs.readdir(mixedDir)).sort(),["feedback-slide-01.jpg","feedback.md","original-slide-01.png",
      "original-slide-03.png","project.afreview","slide-01.png","slide-03.png"]);
    assert.equal(await sha(path.join(mixedDir,"feedback-slide-01.jpg")),await sha(path.join(richSlides.dir,"feedback-slide-01.jpg")));
    await open(path.join(mixedDir,"project.afreview"));
    await button("next").click();
    await button("busy").waitFor({state:"hidden"});
    await button("next").click();
    await button("busy").waitFor({state:"hidden"});
    assert.equal(await page.getByLabel("100번 메모",{exact:true}).inputValue(),"세 자리 번호");
    await open(allScreens.file);
    console.log("PASS 합성 크기 초과 슬라이드만 JPG 제외·나머지 JPG와 이전 파일 보존·재열기");
    await page.evaluate(()=>{
      const original=window.feedbackJpg.ready;
      window.feedbackJpg.ready=async()=>{
        await new Promise(resolve=>{window.releaseJpgFont=resolve;});
        await original();
      };
      window.restoreJpgReady=()=>{window.feedbackJpg.ready=original;};
    });
    await prepareSave("저장 스냅샷");
    await button("saveConfirm").click();
    await page.waitForFunction(()=>typeof window.releaseJpgFont==="function");
    await page.evaluate(()=>{
      const overall=document.getElementById("overall");
      overall.value="저장 도중 수정한 내용";
      overall.dispatchEvent(new Event("input",{bubbles:true}));
      window.releaseJpgFont();
      window.restoreJpgReady();
    });
    await button("saveDialog").waitFor({state:"hidden"});
    const snapshotDir=path.join(destination,"저장 스냅샷");
    assert.equal(JSON.parse(await fs.readFile(path.join(snapshotDir,"project.afreview"),"utf8")).overall,rich.overall);
    assert.ok((await fs.readFile(path.join(snapshotDir,"feedback.md"),"utf8")).includes("전체지시끝"));
    assert.equal(await sha(path.join(snapshotDir,"feedback-001.jpg")),savedHash);
    assert.equal(await button("overall").inputValue(),"저장 도중 수정한 내용");
    console.log("PASS 폰트 대기 중 편집해도 JPG·PNG·Markdown·프로젝트가 같은 저장 스냅샷을 사용");
    assert.deepEqual(pageErrors,[]);
    console.log("PASS 기존 다중 화면 저장본 유지");
  } finally {
    await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(()=>{});
    await app.close();
    await new Promise((r) => server.close(r));
    await fs.rm(temp, { recursive: true, force: true });
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
