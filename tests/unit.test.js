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
  resolveInputPath,
  MAX_BYTES,
} = require("../desktop/model");
const { resolveAsset, serve } = require("../desktop/local-html");
const { slideFiles } = require("../desktop/slides");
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
    const out=await writeBundle(dir,p,[{screenId:s.id,png}]);
    const saved=JSON.parse(await fs.readFile(path.join(out,"project.afreview"),"utf8"));
    assert.equal(saved.source.originalPath,undefined);
    assert.equal(saved.screens[0].nextNumber,3);
    assert.equal(await fs.readFile(p.source.originalPath,"utf8"),"원본");
    assert.deepEqual(await fs.readdir(out),["feedback.md","original-001.png","project.afreview","screen-001.png"]);
    assert.deepEqual(await fs.readFile(path.join(out,"original-001.png")),Buffer.from(s.png.split(",")[1],"base64"));
    const handoff=await fs.readFile(path.join(out,"feedback.md"),"utf8");
    assert.match(handoff,/original-001\.png/);
    assert.match(handoff,/screen-001\.png/);
    assert.match(handoff,/수정 대상: 왼쪽 카드 썸네일/);
    assert.match(handoff,/위치: 점 \(x=64, y=360\)/);
    assert.match(handoff,/변경 요청: 왼쪽/);
    assert.equal((handoff.match(/수정 대상:/g) || []).length, 1);
    assert.equal(saved.screens[0].annotations[0].target,s.annotations[0].target);
    await assert.rejects(writeBundle(dir,p,[{screenId:s.id,png:"invalid"}],null,"실패"));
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
    const p=await project(), s=p.screens[0], imgs=[{screenId:s.id,png:s.png}];
    const out=await writeBundle(dir,p,imgs,null,"dd");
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


test("PowerPoint 변환 이미지 목록은 순번과 전체 매수 일치가 필요하다", () => {
  assert.deepEqual(slideFiles(["source.pptx", "slide-0002.png", "slide-0001.png"], "OK 2"), ["slide-0001.png", "slide-0002.png"]);
  for (const [entries, result] of [
    [["slide-0002.png"], "OK 1"],
    [["slide-0001.png"], "OK 2"],
    [["slide-0001.png"], "NO_POWERPOINT"],
  ]) assert.throws(() => slideFiles(entries, result), /일부 슬라이드/);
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
  const images = [first,p.screens[2]].map(s=>({screenId:s.id,png:s.png}));
  const output = await writeBundle(dir,p,images,null,"검토");
  const files = await fs.readdir(output);
  assert.deepEqual(files.filter(f=>f.endsWith(".png")).sort(),
    ["original-slide-01.png","original-slide-03.png","slide-01.png","slide-03.png"]);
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
