"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const {
  jpegSize,
  jpegData,
  size,
  validate,
  readLimited,
  resolveInputPath,
  MAX_BYTES,
} = require("../desktop/model");
const { resolveAsset, serve } = require("../desktop/local-html");
const { htmlSnapshot } = require("../desktop/preview-render");
const { slideFiles, readSlideImages, readSlides } = require("../desktop/slides");
const fixtures = path.join(__dirname, "fixtures");
const jpegFixture = require("node:fs").readFileSync(path.join(fixtures, "sample.jpg"));
const feedbackJpg = { data: "data:image/jpeg;base64," + jpegFixture.toString("base64"), ...jpegSize(jpegFixture) };
const exportImage = s => ({ screenId: s.id, png: s.png, feedbackJpg });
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
test("현재 화면 캡처는 PNG 원본 픽셀과 페이지 좌표를 따로 보존한다", async () => {
  const png = await fs.readFile(path.join(fixtures, "sample.png"));
  const capture = { x:12, y:60, width:320, height:200 };
  const wc = {
    executeJavaScriptInIsolatedWorld: async () => ({...capture, pixelRatio:2}),
    capturePage: async () => ({isEmpty:() => false, toPNG:() => png}),
  };
  const screen = await htmlSnapshot(wc, false);
  assert.deepEqual(screen.capture, capture);
  assert.deepEqual([screen.width, screen.height], [640, 400]);
  assert.equal(screen.png, "data:image/png;base64," + png.toString("base64"));
  assert.equal(screen.slide, undefined);
  const p = {version:1, source:{kind:"html", name:"test.html"}, screens:[screen], activeId:screen.id};
  assert.equal(validate(p), p);
});
test("전체 화면 캡처가 실패해도 다음 시도를 위해 디버거 연결을 해제한다", async () => {
  let attached = false;
  const wc = {
    executeJavaScriptInIsolatedWorld: async () => ({pixelRatio:1}),
    isDestroyed: () => false,
    debugger: {
      isAttached: () => attached,
      attach: () => { attached = true; },
      detach: () => { attached = false; },
      sendCommand: async () => { throw new Error("capture failed"); },
    },
  };
  await assert.rejects(htmlSnapshot(wc, true), /전체 화면을 캡처할 수 없습니다/);
  assert.equal(attached, false);
});
test("버전, 크기, 빈 화면, 잘못된 번호·좌표·중복 ID·손상된 이미지 거부", async () => {
  const edits = [
    (p) => (p.version = 2),
    (p) => (p.source.kind = "constructor"),
    (p) => (p.source.kind = ["pptx"]),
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
    (p) => (p.screens[0].annotations[0].target = "a".repeat(301)),
  ];
  for (const edit of edits) {
    const p = await project();
    edit(p);
    assert.throws(() => validate(p));
  }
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

test("Markdown은 한글 제목·목록·인용·코드와 HTML 리터럴을 구분한다", () => {
  const {blocks}=require("../renderer/markdown");
  const result=blocks("# 제목\r\n- 항목\r\n> 인용\r\n```html\r\n<h1>텍스트</h1>\r\n```");
  assert.deepEqual(result.map(x=>x.kind),["heading","list","quote","code"]);
  assert.equal(result[3].text,"<h1>텍스트</h1>");
});

test("단일 저장 성공 시 프로젝트·번호 이미지·메모를 만들고 실패 시 새 폴더를 남기지 않는다", async()=>{
  const {writeBundle}=require("../desktop/save-bundle");
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"af-bundle-"));
  try {
    const p=await project(), s=p.screens[0];
    p.source.originalPath=path.join(dir,"원본.png");
    s.annotations[0].target="왼쪽 카드 썸네일";
    await fs.writeFile(p.source.originalPath,"원본");
    s.nextNumber=3;
    const png=s.png;
    const {folder:out}=await writeBundle(dir,p,[exportImage(s)]);
    const saved=JSON.parse(await fs.readFile(path.join(out,"project.afreview"),"utf8"));
    assert.equal(saved.source.originalPath,undefined);
    assert.equal(saved.screens[0].nextNumber,3);
    assert.equal(await fs.readFile(p.source.originalPath,"utf8"),"원본");
    assert.deepEqual(await fs.readdir(out),["feedback-001.jpg","feedback.md","original-001.png","project.afreview","screen-001.png"]);
    assert.deepEqual(await fs.readFile(path.join(out,"feedback-001.jpg")),jpegFixture);
    assert.deepEqual(await fs.readFile(path.join(out,"screen-001.png")),Buffer.from(png.split(",")[1],"base64"));
    assert.deepEqual(await fs.readFile(path.join(out,"original-001.png")),Buffer.from(s.png.split(",")[1],"base64"));
    const handoff=await fs.readFile(path.join(out,"feedback.md"),"utf8");
    assert.match(handoff,/original-001\.png/);
    assert.match(handoff,/screen-001\.png/);
    assert.match(handoff,/수정 대상: 왼쪽 카드 썸네일/);
    assert.match(handoff,/위치: 점 \(x=64, y=360\)/);
    assert.match(handoff,/변경 요청: 왼쪽/);
    assert.equal((handoff.match(/수정 대상:/g) || []).length, 1);
    assert.equal(saved.screens[0].annotations[0].target,s.annotations[0].target);
    await assert.rejects(writeBundle(dir,p,[{...exportImage(s),png:"invalid"}],null,"실패"),/PNG/);
    assert.deepEqual((await fs.readdir(dir)).sort(),[path.basename(out),"원본.png"].sort());
    assert.equal(await fs.readFile(p.source.originalPath,"utf8"),"원본");
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test("다음 메모 번호는 저장 후에도 감소하지 않아야 한다", async()=>{
 const p=await project();
 p.screens[0].nextNumber=7;assert.equal(validate(p).screens[0].nextNumber,7);
 p.screens[0].nextNumber=2;assert.throws(()=>validate(p),/다음 메모 번호/);
});


test("Windows 설치 경로의 예제·피드백 폴더 및 개발 환경 기본 위치", () => {
  const { workspacePaths }=require("../desktop/workspace-paths");
  const home=String.raw`C:\Users\user\Documents`;
  const dir=String.raw`D:\팀 앱\MarkupNote`;
  const install=workspacePaths("win32",dir+"\\resources\\app",dir+"\\resources",dir+"\\NotThis.exe",home);
  assert.deepEqual(install,{samples:dir+"\\samples",feedback:dir+"\\feedback"});
  assert.deepEqual(workspacePaths("win32",dir+"\\resources\\app",dir+"\\resources",dir+"\\MarkupNote.exe",home),install);
  const dev=workspacePaths("win32",String.raw`C:\src`,dir+"\\resources",dir+"\\electron.exe",home);
  assert.equal(dev.feedback,home+"\\NotThis\\feedback");
});

test("저장 이름은 새 하위 폴더만 만들고 기존 폴더와 잘못된 이름은 거부한다", async()=>{
  const {writeBundle}=require("../desktop/save-bundle");
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"af-name-save-"));
  try {
    const p=await project(), s=p.screens[0], imgs=[exportImage(s)];
    const {folder:out}=await writeBundle(dir,p,imgs,null,"dd");
    assert.equal(out,path.join(dir,"dd"));
    const saved=await fs.readFile(path.join(out,"project.afreview"),"utf8");
    await assert.rejects(writeBundle(dir,p,imgs,null,"dd"),/같은 이름/);
    for(const invalid of ["../escape","C:\\other","NUL.txt","끝."])
      await assert.rejects(writeBundle(dir,p,imgs,null,invalid),/이 이름/);
    assert.deepEqual(await fs.readdir(dir),["dd"]);
    assert.equal(await fs.readFile(path.join(out,"project.afreview"),"utf8"),saved);
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test("영역 메모는 유효한 두 꼭짓점만 저장하며 이전 점·자유선 기록도 유지한다", async()=>{
  const p=await project(),s=p.screens[0];
  const region={id:"area",type:"region",number:3,memo:"영역",points:[{x:.13,y:.2},{x:.5,y:.6}]};
  s.annotations.push(region);
  assert.deepEqual(validate(JSON.parse(JSON.stringify(p))).screens[0].annotations.map(a=>a.type),["pin","stroke","region"]);
  for(const points of [[{x:.2,y:.2},{x:.2,y:.4}],[{x:.6,y:.4},{x:.2,y:.2}],[{x:.2,y:.2},{x:2,y:.5}],[{x:0,y:0},{x:1,y:1},{x:.5,y:.5}]]){
    region.points=points;
    assert.throws(()=>validate(p),/주석 좌표/);
  }
});


test("작업 표시줄 아이콘 PNG와 시작 메뉴 바로가기 갱신 범위", () => {
  const { ID, ICON_FILE, windowIconPng, updateStartMenuLink } = require("../desktop/windows-shell");
  const png=windowIconPng();
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[256,256]);
  assert.throws(()=>windowIconPng(Buffer.alloc(6)));
  const appData=String.raw`C:\Users\Sample\AppData\Roaming`;
  const exe=String.raw`C:\Local App\NotThis.exe`;
  const expected=require("node:path").win32.join(String.raw`C:\Local App`,ICON_FILE);
  const writes=[];
  let shortcut={target:exe,icon:exe,iconIndex:0};
  const shell={
    readShortcutLink:()=>shortcut,
    writeShortcutLink:(...args)=>{writes.push(args);return true;},
  };
  assert.ok(updateStartMenuLink(shell,appData,exe));
  assert.equal(writes.length,1);
  assert.match(writes[0][0],/Start Menu\\Programs\\이거 아니야\.lnk$/);
  assert.equal(writes[0][1],"update");
  assert.deepEqual(writes[0][2],{appUserModelId:ID,icon:expected,iconIndex:0});
  shortcut={target:exe,appUserModelId:ID,icon:expected,iconIndex:0};
  assert.ok(updateStartMenuLink(shell,appData,exe));
  shortcut={target:String.raw`C:\Other App\NotThis.exe`};
  assert.equal(updateStartMenuLink(shell,appData,exe),false);
  assert.equal(writes.length,1);
});


test("PowerPoint는 원본 경로를 전달하고 임시 이미지와 실패한 변환 결과를 정리한다", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "af-source-"));
  t.after(() => fs.rm(root, {recursive:true, force:true}));
  const file = path.join(root, "기획 [최종] & 100%.PPTX");
  const bytes = await fs.readFile(path.join(fixtures, "sample.pptx"));
  await fs.writeFile(file, bytes);
  let temp;
  async function convert(source, dir) {
    assert.equal(source, file);
    assert.deepEqual(await fs.readdir(dir), []);
    temp = dir;
    await fs.copyFile(path.join(fixtures,"sample.png"), path.join(dir,"slide-0001.png"));
    return "OK 1";
  }
  const make = (data,label) => ({label, length:data.length});
  const [screen] = await readSlides(file, make, convert);
  assert.equal(screen.slide, 1);
  assert.equal(screen.label, "슬라이드 1");
  assert.ok(screen.length > 0);
  await assert.rejects(fs.stat(temp), {code:"ENOENT"});
  for (const [code, msg] of [["OPEN_FAILED",/열람 권한/],["VIEW_FAILED",/제한된 보기/],
    ["EXPORT_FAILED",/내보내기 권한/],["UNSAVED",/저장하지 않은/],["EXTERNAL",/외부 연결/]]) {
    await assert.rejects(readSlides(file, make, async (source,dir) => {
      await convert(source,dir);
      throw Object.assign(new Error("private"), {stdout:code + "\r\n"});
    }), msg);
    await assert.rejects(fs.stat(temp), {code:"ENOENT"});
  }
  assert.deepEqual(await fs.readFile(file), bytes);
  await assert.rejects(readSlides("https://example.com/a.pptx", make, convert), /로컬/);
  await assert.rejects(readSlides(file + ".pptm", make, convert), /로컬/);
  const legacy = path.join(root, "외부.ppt");
  await fs.writeFile(legacy, "legacy");
  await assert.rejects(readSlides(legacy, make, async () => {
    throw Object.assign(new Error("timeout"), {killed:true});
  }), /시간이 초과/);
});

test("PowerPoint 변환 이미지 목록은 순번과 전체 매수 일치가 필요하다", () => {
  assert.deepEqual(slideFiles(["slide-0002.png", "slide-0001.png"], "OK 2"), ["slide-0001.png", "slide-0002.png"]);
  for (const [entries, result] of [
    [["slide-0002.png"], "OK 1"],
    [["slide-0001.png"], "OK 2"],
    [["slide-0001.png"], "NO_POWERPOINT"],
  ]) assert.throws(() => slideFiles(entries, result), /일부 슬라이드/);
});


test("슬라이드 이미지의 원래 번호를 보존하고 일반 파일은 숫자순으로 정렬한다", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "af-images-"));
  t.after(() => fs.rm(dir, {recursive:true, force:true}));
  const files = ["Slide10.JPG", "슬라이드 02.png", "Slide-2.jpeg", "자료10.png", "자료2.png"]
    .map(name => path.join(dir, name));
  for (const file of files) await fs.writeFile(file, "sample");
  const [ten, two, sameNumber, a, b] = files;
  const make = (bytes, label) => ({label, png:bytes.toString()});
  const result = await readSlideImages([ten, two], make);
  assert.deepEqual(result.map(s => [s.label, s.slide]), [["슬라이드 02.png",2], ["Slide10.JPG",10]]);
  const ordinary = await readSlideImages([a,b], make);
  assert.deepEqual(ordinary.map(s => [s.label, s.slide]), [["자료2.png",1], ["자료10.png",2]]);
  assert.deepEqual((await readSlideImages([two,sameNumber], make)).map(s => s.slide), [1,2]);
  await assert.rejects(readSlideImages([a,a], make), /같은 이미지/);
  await assert.rejects(readSlideImages([a,"https://example.org/1.png"], make), /파일 경로/);
  await assert.rejects(readSlideImages(Array(501).fill(a), make), /500장/);
  await assert.rejects(readSlideImages([a,b], () => ({png:{length:MAX_BYTES / 2}})), /200MB/);
});

test("이미지 묶음의 저장본에는 유효하고 고유한 슬라이드 번호가 필요하다", async () => {
  const p = await project();
  p.source.kind = "slide-images";
  assert.throws(() => validate(p), /슬라이드 번호/);
  p.screens[0].slide = 2;
  p.screens.push({...p.screens[0], id:"copy", annotations:[]});
  assert.throws(() => validate(p), /슬라이드 번호/);
  p.screens[1].slide = 10;
  assert.equal(validate(p), p);
  assert.deepEqual(require("../renderer/feedback").exportScreens(p), [p.screens[0]]);
});

test("HTML 슬라이드 저장본은 캡처 크기와 슬라이드 번호를 함께 검증한다", async () => {
  const p = await project();
  p.source = {kind:"html-slides", name:"발표.html"};
  const [first] = p.screens;
  first.slide = 1;
  assert.throws(() => validate(p), /HTML 캡처/);
  first.capture = {x:0, y:0, width:640, height:400};
  const second = {...first, id:"second", annotations:[]};
  p.screens.push(second);
  assert.throws(() => validate(p), /슬라이드 번호/);
  second.slide = 2;
  assert.equal(validate(p),p);
  assert.deepEqual(require("../renderer/feedback").exportScreens(p),[first]);
});

test("한글·공백·%가 있는 일반 경로와 로컬 file 주소", async (t) => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "af-path-test-"));
  t.after(() => fs.rm(temp, { recursive:true, force:true }));
  const file = path.join(temp, "한글 100%.md");
  const encoded = path.join(temp, encodeURIComponent(path.basename(file)));
  await fs.writeFile(file, "hi");
  const real = await fs.realpath(file);
  assert.equal(await resolveInputPath('"' + file + '"'), real);
  assert.equal(await resolveInputPath(require("node:url").pathToFileURL(file).href), real);
  assert.equal(await resolveInputPath(encoded), real);
  await fs.writeFile(encoded,"literal");
  assert.equal(await resolveInputPath(encoded), await fs.realpath(encoded));
  await assert.rejects(resolveInputPath("file://server/shared/hi.md"));
  await assert.rejects(resolveInputPath("https://example.org/hi.md"));
  await assert.rejects(resolveInputPath("../hi.md"));
  await assert.rejects(resolveInputPath(path.join(temp, "%00hidden.md")));
});

test("PPT는 메모가 있는 페이지만 원래 번호로 저장하고 전체 지시와 출처를 한 번 기록한다", async t => {
  const {writeBundle} = require("../desktop/save-bundle");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),"notthis-slides-"));
  t.after(() => fs.rm(dir,{recursive:true,force:true}));
  const p = await project();
  p.source = {kind:"pptx",name:"발표.pptx",address:"C:\\자료\\발표.pptx"};
  p.overall = "여백을 넓혀 주세요";
  const [first] = p.screens;
  first.slide = 1;
  first.annotations.length = 1;
  p.screens.push({...first, id:"two", slide:2, annotations:[]},
    {...first, id:"three", slide:3, annotations:[{...first.annotations[0],id:"third"}]});
  const images = [first,p.screens[2]].map(exportImage);
  const {folder:output} = await writeBundle(dir,p,images,null,"검토");
  const files = await fs.readdir(output);
  assert.deepEqual(files.filter(f=>f.endsWith(".png")).sort(),
    ["original-slide-01.png","original-slide-03.png","slide-01.png","slide-03.png"]);
  assert.deepEqual(files.filter(f=>f.endsWith(".jpg")).sort(),["feedback-slide-01.jpg","feedback-slide-03.jpg"]);
  const md = await fs.readFile(path.join(output,"feedback.md"),"utf8");
  assert.ok(md.includes(p.source.address));
  assert.match(md,/## 전체 지시\n\n여백을 넓혀 주세요[\s\S]+## 1페이지[\s\S]+## 3페이지/);
  assert.equal(md.match(/10%, 90%/g).length,2);
  assert.equal(md.match(/## 전체 지시/g).length,1);
  assert.doesNotMatch(md,/## 2페이지/);
  p.screens[2].slide = 1;
  assert.throws(()=>validate(p),/슬라이드 번호/);
});

test("전체 지시와 출처 제한, 영역 좌표 백분율", async () => {
  const p = await project();
  assert.throws(()=>validate({...p,overall:"a".repeat(20001)}),/전체 지시/);
  assert.throws(()=>validate({...p,source:{...p.source,address:"a\nb"}}),/원본 정보/);
  const {coordinates} = require("../renderer/feedback");
  assert.equal(coordinates({type:"region",points:[{x:.25,y:.17},{x:.58,y:.56}]}),"25%, 17% · 33%×39%");
});

test("한글 위키 주소의 일반·인코딩·이중 인코딩 입력과 예약 문자를 구분한다", () => {
  const {parseWebAddress, readableAddress} = require("../desktop/web-address");
  const page = "https://wiki.example.test/display/TEAM/연간+매출%2F비용?title=검토&token=a%2Fb%3D#요약";
  const encoded = new URL(page).href;
  const twice = encoded.replace(/%E[A-D](?:%[89AB][\dA-F]){2}/gi, s => s.replaceAll("%","%25"));
  for (const input of [page, encoded, twice, encodeURIComponent(encoded), encodeURIComponent(encodeURIComponent(page)),
    "<"+encoded+">", '"'+encoded+'"']) {
    const url = parseWebAddress(input);
    assert.equal(url.href, encoded);
    assert.equal(readableAddress(url.href),page);
  }
  const title = encodeURIComponent(encodeURIComponent("기획 보고서"));
  assert.equal(parseWebAddress("https://wiki.example.test/display/TEAM/" + title).pathname,
    "/display/TEAM/" + encodeURIComponent("기획 보고서"));
  const nested = "https://wiki.example.test/page?returnUrl=" + encodeURIComponent(encoded);
  assert.equal(parseWebAddress(nested).href, nested);
  assert.equal(parseWebAddress("file:///tmp/한글.html"), null);
  assert.equal(parseWebAddress("C:\\한글\\test.html"), null);
  assert.throws(()=>parseWebAddress("https%3A%2F%2Fuser%3Apw%40example.test"),/로그인/);
  assert.throws(()=>parseWebAddress("https%3A%2F%2Fexample.test%5%d"),/인코딩/);
});

test("문서 이동은 같은 출처의 HTTP(S) 주소로만 허용한다", () => {
  const {parseWebAddress,previewTarget} = require("../desktop/web-address");
  const url = parseWebAddress("https://wiki.example.test/x/short");
  assert.ok(previewTarget(url,"https://wiki.example.test/display/TEAM/한글"));
  for (const next of ["https://wiki.example.test.evil.test/", "http://wiki.example.test/",
    "https://wiki.example.test:444/", "https://user@wiki.example.test", "file:///tmp/doc",
    "af-local://preview/index.html","data:text/html,hello","not a url"]) {
    assert.equal(previewTarget(url,next),false);
  }
});

test("UTF-8이 아닌 로컬 HTML은 자동 실행 없이 원본과 정적 미리보기를 유지한다", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),"notthis-legacy-"));
  t.after(() => fs.rm(dir,{recursive:true,force:true}));
  const root = await fs.realpath(dir);
  const bytes = Buffer.concat([Buffer.from([0xb0,0xa1]),Buffer.from("<script>document.title='ran'</script>")]);
  await fs.writeFile(path.join(root,"legacy.htm"),bytes);
  let active;
  const response = await serve(root,{method:"GET",url:"af-local://preview/legacy.htm"},true,
    (_file,_bytes,dynamic) => { active = dynamic; });
  assert.equal(active,false);
  assert.match(response.headers.get("Content-Security-Policy"),/script-src 'none'/);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
});

test("동적 HTML에서 호환되는 차트 스크립트를 로컬로 대체하고 원본은 유지한다", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),"notthis-chart-"));
  t.after(() => fs.rm(dir,{recursive:true,force:true}));
  const root = await fs.realpath(dir);
  const code = '<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script>' +
    '<script src="https://unpkg.com/echarts@5/dist/echarts.min.js"></script>' +
    '<script src="https://cdn.jsdelivr.net/npm/chart.js@2"></script>' +
    '<script integrity="abc" src="https://cdn.jsdelivr.net/npm/chart.js"></script>' +
    '<script src="https://example.test/npm/chart.js"></script>';
  await fs.writeFile(path.join(root,"demo.html"),code);
  const request = {method:"GET",url:"af-local://preview/demo.html"};
  assert.equal(await (await serve(root,request)).text(),code);
  const response = await serve(root,request,true);
  assert.doesNotMatch(response.headers.get("Content-Security-Policy"),/https:/);
  const text = await response.text();
  assert.ok(text.includes('src="af-local://preview/.notthis-libs/chart.js"'));
  assert.ok(text.includes('src="af-local://preview/.notthis-libs/echarts"'));
  assert.ok(text.endsWith(code.slice(code.indexOf('<script src="https://cdn.jsdelivr.net/npm/chart.js@2'))));
  assert.equal(await fs.readFile(path.join(root,"demo.html"),"utf8"),code);
  const lib = {...request,url:"af-local://preview/.notthis-libs/chart.js"};
  assert.equal((await serve(root,lib)).status,403);
  assert.equal((await serve(root,lib,true)).status,200);
  assert.equal((await serve(root,{...lib,method:"POST"},true)).status,403);
});

const composite = require("../renderer/feedback-jpg");
const measure = text => Array.from(text).length * 24;
test("JPG 배치는 전체 한글·긴 문자열·줄바꿈·수정 대상·전체 지시·빈 메모를 원본 밖에 보존한다", async () => {
  const p = await project(), s = p.screens[0];
  s.annotations[0].target = "대상시작" + "수정대상".repeat(60) + "대상끝";
  s.annotations[0].memo = "메모시작\r\n\r\n" + "한글XYZ".repeat(200) + "메모끝";
  s.annotations[1].memo = "";
  p.overall = "전체시작\n" + "전체지시".repeat(100) + "전체끝";
  const result = composite.layout(p, s, measure);
  assert.equal(result.title, "화면 1 / 1");
  assert.deepEqual(result.original, {x:32, y:112, width:640, height:400});
  const text = result.lines.map(l => l.text).join("");
  assert.ok(text.includes("수정 대상: " + s.annotations[0].target));
  assert.ok(text.includes(s.annotations[0].memo.replace(/[\r\n]/g, "")));
  assert.ok(text.includes(p.overall.replace(/\n/g, "")));
  assert.ok(text.includes("#2(미입력)"));
  assert.ok(result.lines.some(l => l.text === ""));
  for (const line of result.lines) {
    assert.ok(line.x >= result.panel.x && line.x + line.width <= result.panel.x + result.panel.width);
    assert.ok(line.y >= result.panel.y && line.y + line.height <= result.panel.y + result.panel.height);
    assert.ok(line.x >= result.original.x + result.original.width || line.y >= result.original.y + result.original.height);
    assert.ok(line.x + line.width <= result.width && line.y + line.height <= result.height);
  }
  assert.deepEqual([...composite.wrap("가나다\n\nabc\r\n끝", 48, measure)], ["가나","다","","ab","c","끝"]);
  assert.deepEqual([...composite.wrap("가👨‍👩‍👧‍👦나", 2, s => [...new Intl.Segmenter("ko", {granularity:"grapheme"}).segment(s)].length)], ["가👨‍👩‍👧‍👦","나"]);
});

test("가로·세로·긴 화면과 많은 메모, 아래 대체 배치, 페이지 식별과 이미지 한계", async () => {
  const p = await project(), s = p.screens[0];
  for (const [width,height] of [[1,1],[1800,900],[600,1800],[640,12000],[16000,200]]) {
    Object.assign(s, {width,height,annotations:[]});
    const result = composite.layout(p,s,measure);
    assert.equal(result.original.width,width);
    assert.equal(result.original.height,height);
    assert.ok(result.lines.some(l => l.text === "등록된 메모 없음"));
    size(result.width,result.height);
    if (width === 16000) assert.equal(result.placement,"below");
  }
  for (const [width,height] of [[16384,1],[4000,8000],[16385,10],[1,16385],[8000,4001]]) {
    Object.assign(s,{width,height});
    assert.throws(() => composite.layout(p,s,measure),/지원 크기/);
  }
  for (const [w,h] of [[16384,1],[1,16384],[4000,8000]]) {
    assert.equal(composite.fits(w,h), true);
    assert.doesNotThrow(() => size(w,h));
  }
  for (const [w,h] of [[4000,8001],[16385,1],[1,16385],[0,10],[1.5,10]]) {
    assert.equal(composite.fits(w,h), false);
    assert.throws(() => size(w,h), /이미지 크기/);
  }
  Object.assign(s,{width:640,height:400});
  s.annotations = Array.from({length:80},(_,i)=>({number:i+1,memo:`한글 메모 ${i+1}`}));
  assert.ok(composite.layout(p,s,measure).lines.some(l=>l.text==="한글 메모 80"));
  s.annotations = Array.from({length:10000},(_,i)=>({number:i+1,memo:"최대 메모"}));
  assert.throws(()=>composite.layout(p,s,measure),/지원 크기/);
  s.annotations=[];
  p.screens.push({...s,id:"second"});
  assert.equal(composite.layout(p,p.screens[1],measure).title,"화면 2 / 2");
  p.source.kind="pptx";s.slide=3;
  assert.equal(composite.layout(p,s,measure).title,"슬라이드 3");
  p.source.kind="slide-images";s.slide=10;
  assert.equal(composite.layout(p,s,measure).title,"슬라이드 10");
});

test("JPG는 실제 JPEG 구조·정규 base64·치수·크기 한계를 검증한다", () => {
  assert.deepEqual(jpegData(feedbackJpg),jpegFixture);
  const data = bytes => "data:image/jpeg;base64," + bytes.toString("base64");
  const damaged = Buffer.from(jpegFixture);damaged[0]=0;
  for (const image of [undefined, {...feedbackJpg,data:feedbackJpg.data.replace("jpeg","png")},
    {...feedbackJpg,data:feedbackJpg.data+"\n"}, {...feedbackJpg,data:data(damaged)},
    {...feedbackJpg,data:data(jpegFixture.subarray(0,-2))}, {...feedbackJpg,data:data(Buffer.from([255,216,255,217]))},
    {...feedbackJpg,width:feedbackJpg.width+1}, {...feedbackJpg,width:16385},
    {...feedbackJpg,data:data(require("node:fs").readFileSync(path.join(fixtures,"sample.png")))}]) {
    assert.throws(()=>jpegData(image));
  }
});

test("필수 화면의 누락·중복은 전체 취소하고 JPG만 실패하면 나머지를 보존한다", async t => {
  const {writeBundle} = require("../desktop/save-bundle");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),"notthis-jpg-failure-"));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const p=await project();
  p.screens.push({...p.screens[0],id:"second",annotations:[]});
  const good=p.screens.map(exportImage);
  for (const images of [[], [good[0]], [good[0],good[0]], [good[0],{...good[1],screenId:"unknown"}]]) {
    await assert.rejects(writeBundle(dir,p,images,null,"실패"));
    assert.deepEqual(await fs.readdir(dir),[]);
  }
  const calls=[];
  const {folder:out}=await writeBundle(dir,p,good,(bytes,w,h)=>calls.push([bytes[0],w,h]),"정상");
  assert.equal(calls.filter(c=>c[0]===255).length,2);
  assert.deepEqual((await fs.readdir(out)).filter(f=>f.endsWith(".jpg")),["feedback-001.jpg","feedback-002.jpg"]);
  for (const [name, image] of [["누락",undefined],["손상",{...feedbackJpg,data:"data:,"}]]) {
    const result=await writeBundle(dir,p,[good[0],{...good[1],feedbackJpg:image}],null,name);
    assert.match(result.skipped.join(),/화면 2/);
    assert.deepEqual((await fs.readdir(result.folder)).filter(f=>f.endsWith(".jpg")),["feedback-001.jpg"]);
    assert.ok((await fs.stat(path.join(result.folder,"screen-002.png"))).size);
  }
  const rejected=await writeBundle(dir,p,good,bytes=>{
    if(bytes[0]===255)throw new Error("JPEG 디코더 거부");
  },"디코딩 실패");
  assert.equal(rejected.skipped.length,2);
  assert.deepEqual((await fs.readdir(rejected.folder)).filter(f=>f.endsWith(".jpg")),[]);
  await assert.rejects(writeBundle(dir,p,good,()=>{throw new Error("PNG 디코더 거부");},"원본 실패"),/PNG 디코더/);
  await assert.rejects(fs.stat(path.join(dir,"원본 실패")),{code:"ENOENT"});
  p.source.kind="pptx";
  p.screens.forEach((s,i)=>{s.slide=i+1;s.annotations=[];});
  p.overall="전체 지시만";
  const {folder:empty}=await writeBundle(dir,p,[],null,"표시 없음");
  assert.deepEqual(await fs.readdir(empty),["feedback.md","project.afreview"]);
});

// Exercise filesystem faults and the exact byte budget without allocating 200 MiB fixtures.
async function bundleWith(overrides) {
  const source=await fs.readFile(path.join(__dirname,"../desktop/save-bundle.js"),"utf8");
  const localRequire=require("node:module").createRequire(path.join(__dirname,"../desktop/save-bundle.js"));
  const module={exports:{}};
  require("node:vm").runInNewContext(source,{module,Buffer,require:id=>overrides[id]||localRequire(id)});
  return module.exports.writeBundle;
}

test("JPG 바이트를 전체 용량에 포함하고 JPG 쓰기 실패에서도 원본과 기존 저장본을 보존한다", async t => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"notthis-jpg-atomic-"));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const p=await project(), s=p.screens[0], images=[exportImage(s)];
  const original=Buffer.from("원본 보존");
  const originalFile={name:"원본.md",bytes:original};
  const baseline=Buffer.byteLength(JSON.stringify(p))+Buffer.from(s.png.split(",")[1],"base64").length*2+original.length;
  const model=require("../desktop/model");
  const reference=await require("../desktop/save-bundle").writeBundle(dir,p,images,null,"기준",originalFile);
  const mdBytes=(await fs.stat(path.join(reference.folder,"feedback.md"))).size;
  const total=baseline+mdBytes+jpegFixture.length;
  const tooSmall=await bundleWith({"./model":{...model,MAX_BYTES:total-1}});
  const limited=await tooSmall(dir,p,images,null,"초과",originalFile);
  assert.match(limited.skipped.join(),/화면 1 용량 초과/);
  assert.deepEqual(await fs.readFile(path.join(limited.folder,"original","원본.md")),original);
  await assert.rejects(fs.stat(path.join(limited.folder,"feedback-001.jpg")),{code:"ENOENT"});
  const exact=await bundleWith({"./model":{...model,MAX_BYTES:total}});
  const {folder:out,skipped}=await exact(dir,p,images,null,"정상",originalFile);
  assert.equal(skipped.length,0);
  assert.deepEqual(await fs.readFile(path.join(out,"feedback-001.jpg")),jpegFixture);
  const saved=await fs.readFile(path.join(out,"project.afreview"));
  const faulty=await bundleWith({"node:fs/promises":{...fs,writeFile:async(file,...args)=>{
    if(file.endsWith(".jpg")){
      await fs.writeFile(file,"partial");
      throw new Error("JPG 쓰기 실패");
    }
    return fs.writeFile(file,...args);
  }}});
  const partial=await faulty(dir,p,images,null,"쓰기 실패",originalFile);
  assert.match(partial.skipped.join(),/화면 1 파일 쓰기 실패/);
  await assert.rejects(fs.stat(path.join(partial.folder,"feedback-001.jpg")),{code:"ENOENT"});
  for (const folder of [out,partial.folder,limited.folder]) {
    assert.deepEqual(await fs.readFile(path.join(folder,"project.afreview")),saved);
    assert.deepEqual(await fs.readFile(path.join(folder,"original","원본.md")),original);
  }
  const mandatory=await bundleWith({"./model":{...model,MAX_BYTES:baseline-1}});
  await assert.rejects(mandatory(dir,p,images,null,"기본 용량 초과",originalFile),/저장본 용량/);
  assert.ok(!(await fs.readdir(dir)).some(f=>f.startsWith(".memo-") || f==="기본 용량 초과"));
});

test("앞쪽 JPG보다 뒷쪽 필수 PNG에 용량을 우선 배정한다",async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"notthis-jpg-budget-"));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const p=await project();
  p.screens.push({...p.screens[0],id:"other",annotations:[]});
  const baseline=Buffer.byteLength(JSON.stringify(p))+4*Buffer.from(p.screens[0].png.split(",")[1],"base64").length;
  const reference=await require("../desktop/save-bundle").writeBundle(dir,p,p.screens.map(exportImage),null,"기준");
  const mdBytes=(await fs.stat(path.join(reference.folder,"feedback.md"))).size;
  const write=await bundleWith({"./model":{...require("../desktop/model"),MAX_BYTES:baseline+mdBytes+jpegFixture.length}});
  const {folder,skipped}=await write(dir,p,p.screens.map(exportImage));
  assert.match(skipped.join(),/화면 2 용량 초과/);
  assert.deepEqual((await fs.readdir(folder)).filter(f=>f.endsWith(".jpg")),["feedback-001.jpg"]);
  assert.ok((await fs.stat(path.join(folder,"screen-002.png"))).size);
});

test("렌더러는 JPG 예산이 소진되면 PNG를 보존하고 합성을 중단한다",async t=>{
  const p=await project(),s=p.screens[0];
  t.mock.method(composite,"ready",async()=>{});
  const render=t.mock.method(composite,"render",()=>feedbackJpg);
  const make=await composite.exporter(p,p.screens,2*s.png.length+feedbackJpg.data.length);
  assert.equal(make(s,null,s.png).feedbackJpg,feedbackJpg);
  const next=make(s,null,s.png);
  assert.equal(next.png,s.png);
  assert.equal(next.jpgIssue,"budget");
  assert.equal(render.mock.callCount(),1);
});
