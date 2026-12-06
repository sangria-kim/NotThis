"use strict";
const {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  dialog,
  nativeImage,
  protocol,
  session,
  Menu,
} = require("electron");
const fs = require("node:fs/promises");
const { mkdirSync } = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const {
  localPath,
  jpegSize,
  validate,
  size,
  readLimited,
  check,
  pngData,
  MAX_BYTES,
} = require("./model");
const { serve } = require("./local-html");
const { writeBundle } = require("./save-bundle");
const { workspacePaths } = require("./workspace-paths");
// Keep the existing installed app's settings and caches during the package rename.
if(process.platform==="win32"&&app.isPackaged){
  const profile=path.join(app.getPath("appData"),"artifact-feedback");
  mkdirSync(profile,{recursive:true});
  app.setPath("userData",profile);
}


protocol.registerSchemesAsPrivileged([
  {
    scheme: "af-local",
    privileges: { standard: true, secure: true, supportFetchAPI: false },
  },
]);
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("disable-component-update");
app.commandLine.appendSwitch("no-pings");
let main,
  preview,
  dirty = false;
const renderer = path.resolve(__dirname, "../renderer");
const prefs = {
  preload: path.join(__dirname, "preload.js"),
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  spellcheck: false,
  webviewTag: false,
};
const filters = [
  { name:"지원 파일", extensions:["png","jpg","jpeg","html","htm","md","afreview"] },
  { name:"이미지", extensions:["png","jpg","jpeg"] },
  { name:"HTML", extensions:["html","htm"] },
  { name:"Markdown", extensions:["md"] },
  { name:"저장본", extensions:["afreview"] },
];
function lockContents(wc) {
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("will-attach-webview", (e) => e.preventDefault());
  wc.on("will-navigate", (e) => e.preventDefault());
  wc.on("will-redirect", (e) => e.preventDefault());
}
function restrictSession(s, allow) {
  s.setPermissionRequestHandler((_wc, _p, reply) => reply(false));
  s.setPermissionCheckHandler(() => false);
  s.on("will-download", (e) => e.preventDefault());
  s.webRequest.onBeforeRequest((req, cb) => cb({ cancel: !allow(req.url) }));
}
function screenFor(bytes, label) {
  const img = nativeImage.createFromBuffer(bytes);
  check(!img.isEmpty(), "이미지가 손상되어 읽을 수 없습니다.");
  const { width, height } = img.getSize();
  size(width, height);
  return {
    id: randomUUID(),
    label,
    width,
    height,
    png: "data:image/png;base64," + img.toPNG().toString("base64"),
    annotations: [],
  };
}
function decode(bytes, w, h) {
  const img = nativeImage.createFromBuffer(bytes);
  const s = img.getSize();
  check(
    !img.isEmpty() && s.width === w && s.height === h,
    "손상된 스냅샷이 있습니다.",
  );
}
function newProject(file, kind, screens) {
  return validate({
    version: 1,
    source: { kind, name: path.basename(file), originalPath: file },
    screens,
    activeId: screens[0].id,
  });
}
function commitProject(project, file = null) {
  dirty = false;
  return { project, restored: !!file };
}
function closePreview() {
  if (preview && !preview.win.isDestroyed()) preview.win.destroy();
}
async function openHTML(file) {
  closePreview();
  const root = await fs.realpath(path.dirname(file));
  const ses = session.fromPartition("af-html-" + randomUUID());
  restrictSession(
    ses,
    (url) => url.startsWith("af-local://preview/") || url.startsWith("data:"),
  );
  ses.protocol.handle("af-local", (req) => serve(root, req));
  const win = new BrowserWindow({
    parent: main,
    modal: true,
    width: 1000,
    height: 760,
    minWidth: 540,
    minHeight: 300,
    show: false,
    webPreferences: prefs,
    autoHideMenuBar: true,
  });
  lockContents(win.webContents);
  const view = new WebContentsView({
    webPreferences: {
      session: ses,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      plugins: false,
      webviewTag: false,
      disableDialogs: true,
    },
  });
  lockContents(view.webContents);
  win.contentView.addChildView(view);
  const layout = () => {
    const [width, height] = win.getContentSize();
    view.setBounds({ x: 0, y: 56, width, height: Math.max(1, height - 56) });
  };
  layout();
  win.on("resize", layout);
  const current = { win, view, file };
  preview = current;
  win.once("closed", () => {
    if (preview === current) preview = null;
    if (!view.webContents.isDestroyed()) view.webContents.close();
    ses.protocol.unhandle("af-local");
    if (main && !main.isDestroyed()) main.webContents.send("preview-closed");
  });
  try {
    await win.loadFile(path.join(renderer, "preview.html"));
    await view.webContents.loadURL(
      "af-local://preview/" + encodeURIComponent(path.basename(file)),
    );
    if (preview !== current) throw new Error("미리보기 창이 닫혔습니다.");
    win.show();
    view.webContents.focus();
    return { preview: true };
  } catch (err) {
    if (!win.isDestroyed()) win.destroy();
    throw err;
  }
}
async function captureHTML() {
  check(preview, "HTML 미리보기를 먼저 열어 주세요.");
  const { view, file, win } = preview;
  const wc = view.webContents;
  const capture = await wc.executeJavaScriptInIsolatedWorld(1001, [
    {
      code: "({x:window.scrollX,y:window.scrollY,width:innerWidth,height:innerHeight})",
    },
  ]);
  const snap = await wc.capturePage();
  check(!snap.isEmpty(), "현재 화면을 캡처할 수 없습니다.");
  const s = screenFor(snap.toPNG(), "현재 화면");
  s.capture = capture;
  const p = newProject(file, "html", [s]);
  main.webContents.send("captured", commitProject(p));
  win.destroy();
  return true;
}
function safeError(err) {
  if (err.code === "ENOENT")
    return "파일을 찾을 수 없습니다. 경로를 확인해 주세요.";
  if (err.code === "EACCES" || err.code === "EPERM")
    return "파일에 접근할 수 없습니다. 폴더와 파일 권한을 확인해 주세요.";
  return /[가-힣]/.test(err.message) && !err.code
    ? err.message
    : "파일을 처리할 수 없습니다. 파일 형식과 내용을 확인해 주세요.";
}
function handle(name, fn, previewOnly = false) {
  ipcMain.handle(name, async (e, ...args) => {
    try {
      const trusted = previewOnly ? preview?.win.webContents : main.webContents;
      check(
        e.sender === trusted && e.senderFrame === trusted.mainFrame,
        "허용되지 않은 요청입니다.",
      );
      return { ok: true, value: await fn(...args) };
    } catch (err) {
      return { ok: false, error: safeError(err) };
    }
  });
}
async function defaultFolder(which) {
  const docs = app.getPath("documents");
  const folders = workspacePaths(process.platform, app.getAppPath(), process.resourcesPath, process.execPath, docs);
  const loc = folders[which];
  const stat = await fs.stat(loc).catch(() => null);
  return stat?.isDirectory() ? loc : docs;
}
handle("choose", async () => {
  const res=await dialog.showOpenDialog(main,{properties:["openFile"],filters,defaultPath:await defaultFolder("samples")});
  return res.canceled?null:res.filePaths[0];
});
handle("open", async (input) => {
  check(
    typeof input === "string" && input.trim() && !input.includes("\0"),
    "파일 한 개의 경로를 입력해 주세요.",
  );
  const requested = input.trim().replace(/^"(.+)"$/, "$1");
  check(path.isAbsolute(requested), "전체 파일 경로를 입력해 주세요.");
  check(
    !/^(?:\\\\|\/\/)/.test(requested),
    "로컬 디스크에 저장된 파일을 선택해 주세요.",
  );
  const file = await fs.realpath(requested);
  check(localPath(file), "로컬 디스크에 저장된 파일을 선택해 주세요.");
  const ext = path.extname(file).toLowerCase(),
    name = path.basename(file);
  check(
    [".png", ".jpg", ".jpeg", ".htm", ".html", ".md", ".afreview"].includes(
      ext,
    ),
    "지원하지 않는 형식입니다. PNG, JPG, HTML, Markdown 또는 저장본를 열어 주세요.",
  );
  if (ext === ".html" || ext === ".htm") return openHTML(file);
  const bytes = await readLimited(file, ext === ".md" ? 500_000 : MAX_BYTES);
  if(ext === ".md"){
    let text;
    try { text=new TextDecoder("utf-8",{fatal:true}).decode(bytes); }
    catch { throw new Error("Markdown 파일을 UTF-8로 저장한 뒤 다시 열어 주세요."); }
    return {markdown:{name,text}};
  }
  if (ext === ".afreview") {
    let p;
    try {
      p = JSON.parse(bytes.toString("utf8"));
    } catch {
      throw new Error("프로젝트 파일이 손상되었습니다.");
    }
    return commitProject(validate(p, decode), file);
  }
  const png = ext === ".png";
  check(
    png
      ? bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
      : bytes[0] === 255 && bytes[1] === 216,
    "이미지 형식과 파일 확장자가 일치하지 않습니다.",
  );
  if (png && bytes.length >= 24)
    size(bytes.readUInt32BE(16), bytes.readUInt32BE(20));
  if (!png) jpegSize(bytes);
  return commitProject(newProject(file, "image", [screenFor(bytes, name)]));
});
handle("capture", captureHTML, true);
let saveParent=null, writing=false;
handle("saveDefaults", async () => {
  check(!writing,"저장이 끝날 때까지 기다려 주세요.");
  saveParent=await defaultFolder("feedback");
  return saveParent;
});
handle("chooseSaveFolder", async () => {
  check(localPath(saveParent),"저장 화면을 먼저 열어 주세요.");
  const res=await dialog.showOpenDialog(main,{title:"저장할 상위 폴더 선택",properties:["openDirectory","createDirectory"],defaultPath:saveParent});
  if(res.canceled)return null;
  const folder=res.filePaths[0];
  check(localPath(folder),"로컬 저장 위치를 선택해 주세요.");
  saveParent=folder;
  return saveParent;
});
handle("save", async (p, images, name) => {
  check(localPath(saveParent)&&!writing,"저장 화면을 먼저 열어 주세요.");
  const parent=saveParent;
  writing=true;
  try {
    const out=await writeBundle(parent,p,images,decode,name);
    saveParent=null;
    return out;
  }finally{writing=false;}
});
ipcMain.on("dirty", (e, v) => {
  if (e.sender === main?.webContents) dirty = !!v;
});
app.whenReady().then(async () => {
  restrictSession(
    session.defaultSession,
    (url) =>
      url.startsWith("file:") ||
      url.startsWith("data:") ||
      url === "about:blank",
  );
  Menu.setApplicationMenu(null);
  main = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 840,
    minHeight: 570,
    backgroundColor: "#f5f7f5",
    webPreferences: prefs,
    show: false,
    title: "이거 아니야",
  });
  lockContents(main.webContents);
  main.on("close", (e) => {
    if (
      dirty &&
      dialog.showMessageBoxSync(main, {
        type: "question",
        buttons: ["계속 편집", "저장하지 않고 닫기"],
        defaultId: 0,
        cancelId: 0,
        message: "저장하지 않은 변경 사항이 있습니다.",
      }) === 0
    )
      e.preventDefault();
  });
  await main.loadFile(path.join(renderer, "index.html"));
  main.show();
});
app.on("window-all-closed", () => app.quit());
