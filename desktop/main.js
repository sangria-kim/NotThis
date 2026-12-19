"use strict";
const {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  dialog,
  nativeImage,
  shell,
  clipboard,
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
  resolveInputPath,
  jpegSize,
  validate,
  size,
  readLimited,
  check,
  MAX_BYTES,
} = require("./model");
const { serve } = require("./local-html");
const {parseWebAddress, readableAddress, previewTarget} = require("./web-address");
const {waitForRender} = require("./preview-render");
const {captureSlides} = require("./html-slides");
const { readSlides, readSlideImages } = require("./slides");
const { writeBundle } = require("./save-bundle");
const { workspacePaths } = require("./workspace-paths");
const { ID, windowIconPng, updateStartMenuLink } = require("./windows-shell");
// Keep the existing installed app's settings and caches during the package rename.
if(process.platform==="win32"&&app.isPackaged){
  const profile=path.join(app.getPath("appData"),"artifact-feedback");
  mkdirSync(profile,{recursive:true});
  app.setPath("userData",profile);
}


protocol.registerSchemesAsPrivileged([
  {
    scheme: "af-local",
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
]);
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("disable-component-update");
app.commandLine.appendSwitch("no-pings");
let main,
  preview,
  dirty = false;
const renderer = path.resolve(__dirname, "../renderer");
let windowsIcon;
if (process.platform === "win32" && app.isPackaged) app.setAppUserModelId(ID);
const prefs = {
  preload: path.join(__dirname, "preload.js"),
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  spellcheck: false,
  webviewTag: false,
};
const filters = [
  { name:"지원 파일", extensions:["png","jpg","jpeg","html","htm","md","pptx","ppt","afreview"] },
  { name:"이미지", extensions:["png","jpg","jpeg"] },
  { name:"HTML", extensions:["html","htm"] },
  { name:"Markdown", extensions:["md"] },
  { name:"PowerPoint", extensions:["pptx","ppt"] },
  { name:"저장본", extensions:["afreview"] },
];
function lockContents(wc, allowRedirect) {
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("will-attach-webview", (e) => e.preventDefault());
  wc.on("will-navigate", (e) => e.preventDefault());
  wc.on("will-redirect", e => {
    if (!e.isMainFrame || !allowRedirect?.(e.url)) e.preventDefault();
  });
}
function restrictSession(s, allow) {
  s.setPermissionRequestHandler((_wc, _p, reply) => reply(false));
  s.setPermissionCheckHandler(() => false);
  s.on("will-download", (e) => e.preventDefault());
  s.webRequest.onBeforeRequest((req, cb) => cb({ cancel: !allow(req.url, req) }));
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
    source: { kind, name: path.basename(file) },
    screens,
    activeId: screens[0].id,
  });
}
// Keep only bytes from a user-opened file. Never read a path from an imported project on save.
let original, pendingOriginal;
ipcMain.on("opened", (e, id) => {
  if (e.sender !== main?.webContents || e.senderFrame !== main.webContents.mainFrame) return;
  original = id && pendingOriginal?.id === id ? pendingOriginal : null;
  pendingOriginal = null;
  dirty = false;
});
function withOriginal(result, file, bytes) {
  const originalId = randomUUID();
  pendingOriginal = {id:originalId, name:path.basename(file), bytes};
  return {...result, originalId};
}
function closePreview() {
  if (preview && !preview.win.isDestroyed()) preview.win.destroy();
}
async function openHTML(file, address, remote = null) {
  closePreview();
  const root = remote ? null : await fs.realpath(path.dirname(file));
  const ses = session.fromPartition("af-html-" + randomUUID());
  if (remote) {
    // A typed website gets an ephemeral, read-only preview. Never grant it local protocols.
    restrictSession(ses, (url, req) => {
      if (url.startsWith("data:")) return req.resourceType !== "mainFrame";
      return previewTarget(remote, url) &&
        req.method === "GET" && ["mainFrame","image","stylesheet","font"].includes(req.resourceType);
    });
  } else {
    restrictSession(ses, url => url.startsWith("af-local://preview/") || url.startsWith("data:"));
    ses.protocol.handle("af-local", (req) => serve(root, req, current.dynamic, (asset, bytes, dynamic) => {
      if (asset !== file || current.originalHTML) return;
      current.originalHTML = bytes;
      current.dynamic = dynamic;
      if (!dynamic) warn("UTF-8이 아닌 파일 · 정적 미리보기");
    }));
  }
  const win = new BrowserWindow({
    parent: main,
    icon: windowsIcon,
    modal: true,
    width: 1000,
    height: 760,
    minWidth: 540,
    minHeight: 300,
    show: false,
    webPreferences: prefs,
    autoHideMenuBar: true,
  });
  if (windowsIcon && !windowsIcon.isEmpty()) win.setIcon(windowsIcon);
  lockContents(win.webContents);
  const view = new WebContentsView({
    webPreferences: {
      session: ses,
      javascript: !remote,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      plugins: false,
      webviewTag: false,
      disableDialogs: true,
    },
  });
  let blockedRedirect = false;
  lockContents(view.webContents, url => {
    if (remote && previewTarget(remote,url)) return true;
    blockedRedirect = true;
    return false;
  });
  // Surface missing dependencies without copying document text or URLs into the toolbar.
  let renderIssue = "";
  function warn(message) {
    if (renderIssue || win.isDestroyed()) return;
    renderIssue = message;
    win.webContents.send("preview-issue", message);
  }
  win.webContents.on("did-finish-load", () => {
    if (renderIssue) win.webContents.send("preview-issue", renderIssue);
  });
  view.webContents.on("console-message", ({level, message}) => {
    if (!current.dynamic || level !== "error") return;
    if (/violates.*(?:script-src|connect-src)|Refused to (?:load the script|connect to)/i.test(message))
      warn("외부 스크립트·데이터 차단");
    else if (/Failed to load resource.*403/i.test(message)) warn("연결된 파일 확인 필요");
    else if (/Uncaught/.test(message)) warn("스크립트 오류 · 수치 확인 필요");
  });
  view.webContents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
  win.contentView.addChildView(view);
  const layout = () => {
    const [width, height] = win.getContentSize();
    view.setBounds({ x: 0, y: 56, width, height: Math.max(1, height - 56) });
  };
  layout();
  win.on("resize", layout);
  const url = remote ? remote.href : "af-local://preview/" + encodeURIComponent(path.basename(file));
  const current = {
    win, view, file, address, remote, zoomIndex: HTML_ZOOM.indexOf(1), capturing: false,
    dynamic: !remote,
  };
  preview = current;
  win.once("closed", () => {
    if (preview === current) preview = null;
    if (!view.webContents.isDestroyed()) view.webContents.close();
    if (!remote) ses.protocol.unhandle("af-local");
    if (main && !main.isDestroyed()) main.webContents.send("preview-closed");
  });
  try {
    await win.loadFile(path.join(renderer, "preview.html"), {query:{mode:remote ? "web" : "local"}});
    const timeout = setTimeout(() => { if (!win.isDestroyed()) view.webContents.stop(); }, 30000);
    try {
      await view.webContents.loadURL(url);
    } catch (err) {
      if (blockedRedirect) throw new Error("다른 사이트로 이동하는 링크입니다. 문서의 최종 주소를 입력하거나 로그인한 브라우저에서 열어 주세요.");
      if (remote) throw new Error("웹 페이지를 열 수 없습니다. 주소와 사내망 연결을 확인해 주세요.");
      throw err;
    } finally {
      clearTimeout(timeout);
    }
    if (preview !== current) throw new Error("미리보기 창이 닫혔습니다.");
    win.show();
    view.webContents.focus();
    return { preview: true };
  } catch (err) {
    if (!win.isDestroyed()) win.destroy();
    throw err;
  }
}
const HTML_ZOOM = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 4.5, 5];
function zoomHTML(direction) {
  check(preview && !preview.capturing, "캡처가 끝날 때까지 기다려 주세요.");
  check([-1, 0, 1].includes(direction), "배율 변경 요청이 올바르지 않습니다.");
  const { view } = preview;
  const index = direction === 0 ? HTML_ZOOM.indexOf(1)
    : Math.min(HTML_ZOOM.length - 1, Math.max(0, preview.zoomIndex + direction));
  view.webContents.setZoomFactor(HTML_ZOOM[index]);
  preview.zoomIndex = index;
  return HTML_ZOOM[index];
}
async function captureFullPage(wc, pixelRatio, bounds) {
  const cdp = wc.debugger;
  check(!cdp.isAttached(), "다른 캡처가 끝난 뒤 다시 시도해 주세요.");
  cdp.attach("1.3");
  try {
    const { cssContentSize: rect } = await cdp.sendCommand("Page.getLayoutMetrics");
    check(rect && [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)
      && rect.width > 0 && rect.height > 0, "전체 화면 크기를 확인할 수 없습니다.");
    const capture = { x: rect.x, y: rect.y, width: Math.ceil(rect.width), height: Math.ceil(rect.height) };
    // A carousel often parks the other slides outside the clipped viewport.
    if (bounds?.clipX) { capture.x = bounds.x; capture.width = bounds.width; }
    if (bounds?.clipY) { capture.y = bounds.y; capture.height = bounds.height; }
    const { width, height } = capture;
    check(width <= 100000 && height <= 100000, "페이지가 너무 큽니다. 현재 화면 캡처를 이용해 주세요.");
    // Keep large pages within the same pixel budget as other saved snapshots.
    const outputScale = Math.min(1, 16000 / width, 16000 / height, Math.sqrt(31000000 / (width * height)));
    const { data } = await cdp.sendCommand("Page.captureScreenshot", {
      format: "png", fromSurface: true, captureBeyondViewport: true,
      clip: { ...capture, scale: outputScale / Math.max(1, pixelRatio || 1) },
    });
    return { bytes: Buffer.from(data, "base64"), capture };
  } finally {
    if (!wc.isDestroyed() && cdp.isAttached()) cdp.detach();
  }
}
function previewBounds() {
  const styles = [document.documentElement, document.body].filter(Boolean).map(el => getComputedStyle(el));
  const clipped = axis => styles.some(style => ["hidden","clip"].includes(style[axis]));
  return {x:scrollX, y:scrollY, width:innerWidth, height:innerHeight, pixelRatio:devicePixelRatio,
    clipX:clipped("overflowX"), clipY:clipped("overflowY")};
}
async function htmlSnapshot(wc, full, slide) {
  const bounds = await wc.executeJavaScriptInIsolatedWorld(1001, [{code:"(" + previewBounds + ")()"}]);
  let bytes, capture;
  if (full) {
    try {
      ({ bytes, capture } = await captureFullPage(wc, bounds.pixelRatio, slide ? bounds : null));
    } catch (err) {
      if (/[가-힣]/.test(err.message)) throw err;
      throw new Error("전체 화면을 캡처할 수 없습니다. 현재 화면 캡처를 이용해 주세요.");
    }
  } else {
    const snap = await wc.capturePage();
    check(!snap.isEmpty(), "현재 화면을 캡처할 수 없습니다.");
    bytes = snap.toPNG();
    const {x,y,width,height} = bounds;
    capture = {x,y,width,height};
  }
  const screen = screenFor(bytes, slide ? "슬라이드 " + slide : full ? "전체 화면" : "현재 화면");
  screen.capture = capture;
  if (slide) screen.slide = slide;
  return screen;
}
async function captureHTML(scope) {
  const current = preview;
  check(current, "HTML 미리보기를 먼저 열어 주세요.");
  check(["visible", "full", "slides"].includes(scope), "캡처 범위가 올바르지 않습니다.");
  check(!current.capturing, "캡처가 끝날 때까지 기다려 주세요.");
  current.capturing = true;
  current.cancelled = false;
  const { view, file, win } = current;
  const wc = view.webContents;
  try {
    let screens;
    if (scope === "slides") {
      check(!current.remote && current.dynamic && current.originalHTML, "로컬 UTF-8 HTML에서만 슬라이드를 가져올 수 있습니다.");
      screens = await captureSlides(wc, {
        snapshot: number => htmlSnapshot(wc, true, number),
        originalSize: current.originalHTML.length,
        progress: (count, total) => win.webContents.send("slide-progress", count, total),
        cancelled: () => current.cancelled || preview !== current || win.isDestroyed(),
      });
      if (!screens || current.cancelled) return false;
    } else {
      const full = scope === "full";
      if (current.dynamic) await waitForRender(wc, full);
      screens = [await htmlSnapshot(wc, full)];
    }
    check(preview === current && !win.isDestroyed(), "미리보기 창이 닫혔습니다.");
    const project = newProject(file, scope === "slides" ? "html-slides" : "html", screens);
    if (current.address) project.source.address = current.address;
    check(current.remote || current.originalHTML, "원본 HTML을 읽지 못했습니다.");
    const result = current.remote ? {project}
      : withOriginal({project}, file, current.originalHTML);
    main.webContents.send("captured", result);
    win.destroy();
    return true;
  } finally {
    current.capturing = false;
  }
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
  const res=await dialog.showOpenDialog(main,{properties:["openFile","multiSelections"],filters,defaultPath:await defaultFolder("samples")});
  if (res.canceled || !res.filePaths.length) return null;
  return res.filePaths.length === 1 ? res.filePaths[0] : res.filePaths;
});
function imageScreen(bytes, name) {
  const png = path.extname(name).toLowerCase() === ".png";
  check(
    png
      ? bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
      : bytes[0] === 255 && bytes[1] === 216,
    "이미지 형식과 파일 확장자가 일치하지 않습니다.",
  );
  if (png && bytes.length >= 24)
    size(bytes.readUInt32BE(16), bytes.readUInt32BE(20));
  if (!png) jpegSize(bytes);
  return screenFor(bytes, name);
}
function openImage(bytes, name) {
  return withOriginal({project:newProject(name, "image", [imageScreen(bytes, name)])}, name, bytes);
}
handle("paste-image", () => {
  const image = clipboard.readImage();
  check(!image.isEmpty(), "클립보드에 이미지가 없습니다. 화면을 캡처하거나 이미지를 복사해 주세요.");
  const {width,height} = image.getSize();
  size(width,height);
  return openImage(image.toPNG(), "클립보드.png");
});
async function openWebImage(remote) {
  const base = remote.pathname.split("/").pop();
  const name = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])\./i.test(base) || base.length > 180
    ? "image" + path.extname(base) : base;
  const response = await fetch(remote, {
    redirect: "error", credentials: "omit", signal: AbortSignal.timeout(30000),
  }).catch(() => null);
  check(response?.ok && response.body, "이미지를 열 수 없습니다. 이미지의 최종 주소를 확인해 주세요.");
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    check(length <= MAX_BYTES, "이미지가 200MB를 초과했습니다.");
    chunks.push(chunk);
  }
  return openImage(Buffer.concat(chunks), name);
}
handle("open", async (input, typed) => {
  if (Array.isArray(input)) {
    const screens = await readSlideImages(input, imageScreen);
    return {project:newProject("슬라이드 이미지", "slide-images", screens)};
  }
  const address = typed === true ? input : undefined;
  const remote = parseWebAddress(address);
  if (remote) {
    const source = readableAddress(remote.href);
    check(source.length <= 32767, "웹 주소가 너무 깁니다.");
    if (/\.(png|jpe?g)$/i.test(remote.pathname)) {
      const result = await openWebImage(remote);
      result.project.source.address = source;
      return result;
    }
    return openHTML(remote.hostname, source, remote);
  }
  const file = await resolveInputPath(input);
  const ext = path.extname(file).toLowerCase(),
    name = path.basename(file);
  if (ext === ".pptx" || ext === ".ppt")
    return {project:newProject(file, "pptx", await readSlides(file, screenFor))};
  check(
    [".png", ".jpg", ".jpeg", ".htm", ".html", ".md", ".afreview"].includes(
      ext,
    ),
    "지원하지 않는 형식입니다. PNG, JPG, HTML, Markdown, PowerPoint 또는 저장본을 열어 주세요.",
  );
  if (ext === ".html" || ext === ".htm") return openHTML(file, address);
  const bytes = await readLimited(file, ext === ".md" ? 500_000 : MAX_BYTES);
  if(ext === ".md"){
    let text;
    try { text=new TextDecoder("utf-8",{fatal:true}).decode(bytes); }
    catch { throw new Error("Markdown 파일을 UTF-8로 저장한 뒤 다시 열어 주세요."); }
    return withOriginal({markdown:{name,text}}, file, bytes);
  }
  if (ext === ".afreview") {
    let p;
    try {
      p = JSON.parse(bytes.toString("utf8"));
    } catch {
      throw new Error("프로젝트 파일이 손상되었습니다.");
    }
    return {project:validate(p, decode), reopened:true};
  }
  return openImage(bytes, name);
});
handle("capture", captureHTML, true);
handle("cancel-slides", () => {
  if (preview?.capturing) preview.cancelled = true;
}, true);
handle("previewZoom", zoomHTML, true);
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
    const {folder,skipped}=await writeBundle(parent,p,images,decode,name,original);
    saveParent=null;
    let copied=false;
    try {
      clipboard.writeText(folder);
      copied=true;
    } catch {
      // The files are already committed. Report a copy failure without retrying the save.
    }
    return {folder,copied,skipped};
  }finally{writing=false;}
});
ipcMain.on("dirty", (e, v) => {
  if (e.sender === main?.webContents) dirty = !!v;
});
app.whenReady().then(async () => {
  if (process.platform === "win32") {
    windowsIcon = nativeImage.createFromBuffer(windowIconPng());
    if (app.isPackaged) updateStartMenuLink(shell, app.getPath("appData"), process.execPath);
  }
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
    minWidth: 540,
    minHeight: 570,
    backgroundColor: "#f7f7ff",
    icon: windowsIcon,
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
  if (windowsIcon && !windowsIcon.isEmpty()) main.setIcon(windowsIcon);
  await main.loadFile(path.join(renderer, "index.html"));
  main.show();
});
app.on("window-all-closed", () => app.quit());
