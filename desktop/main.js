"use strict";
const {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  dialog,
  clipboard,
  nativeImage,
  protocol,
  session,
  Menu,
} = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const {
  localPath,
  jpegSize,
  validate,
  size,
  readLimited,
  writeAtomic,
  check,
  pngData,
  MAX_BYTES,
} = require("./model");
const { serve } = require("./local-html");
const { readSlides } = require("./slides");
const { copyMemo } = require("./clipboard");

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
  dirty = false,
  projectPath = null,
  originalPath = null;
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
  {
    name: "지원하는 파일",
    extensions: ["png", "jpg", "jpeg", "html", "htm", "pptx", "afreview"],
  },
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
  projectPath = file;
  originalPath = project.source.originalPath || null;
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
handle("choose", async (mode) => {
  const res = await dialog.showOpenDialog(main, {
    properties: ["openFile"],
    filters:
      mode === "project"
        ? [{ name: "피드백 프로젝트", extensions: ["afreview"] }]
        : filters,
  });
  return res.canceled ? null : res.filePaths[0];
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
    [".png", ".jpg", ".jpeg", ".htm", ".html", ".pptx", ".afreview"].includes(
      ext,
    ),
    "지원하지 않는 형식입니다. PNG, JPG, HTML, PPTX 또는 피드백 프로젝트를 열어 주세요.",
  );
  const bytes = await readLimited(file);
  if (ext === ".html" || ext === ".htm") return openHTML(file);
  if (ext === ".afreview") {
    let p;
    try {
      p = JSON.parse(bytes.toString("utf8"));
    } catch {
      throw new Error("프로젝트 파일이 손상되었습니다.");
    }
    return commitProject(validate(p, decode), file);
  }
  if (ext === ".pptx")
    return commitProject(
      newProject(file, "pptx", await readSlides(bytes, screenFor)),
    );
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
handle("save", async (p) => {
  validate(p);
  const str = JSON.stringify(p);
  check(
    Buffer.byteLength(str) <= MAX_BYTES,
    "프로젝트 용량이 200MB를 초과했습니다.",
  );
  let file = projectPath;
  if (!file) {
    const res = await dialog.showSaveDialog(main, {
      title: "피드백 프로젝트 저장",
      defaultPath: path.parse(p.source.name).name + ".afreview",
      filters: [{ name: "피드백 프로젝트", extensions: ["afreview"] }],
    });
    if (res.canceled) return null;
    file = res.filePath;
  }
  if (!file.toLowerCase().endsWith(".afreview")) file += ".afreview";
  await writeAtomic(file, str, [originalPath, p.source.originalPath]);
  projectPath = file;
  return path.basename(file);
});
handle("export", async (data, w, h, label) => {
  size(w, h);
  const bytes = pngData(data, w, h);
  decode(bytes, w, h);
  const res = await dialog.showSaveDialog(main, {
    title: "주석 PNG 내보내기",
    defaultPath: path.parse(path.basename(String(label))).name + "-피드백.png",
    filters: [{ name: "PNG 이미지", extensions: ["png"] }],
  });
  if (res.canceled) return null;
  const file = res.filePath.toLowerCase().endsWith(".png")
    ? res.filePath
    : res.filePath + ".png";
  await writeAtomic(file, bytes, [originalPath, projectPath]);
  return file;
});
handle("copy", (text) => {
  check(
    typeof text === "string" && text.length <= 10000000,
    "복사할 메모가 너무 깁니다.",
  );
  return copyMemo(text, clipboard);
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
    title: "마크업 노트",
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
