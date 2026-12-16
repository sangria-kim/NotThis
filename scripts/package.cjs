"use strict";
// Offline packaging from a verified Windows runtime archive.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { ICON_FILE } = require("../desktop/windows-shell");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const archive = process.argv[2] || process.env.ELECTRON_WIN_ZIP;
if (!archive)
  throw new Error(
    "Electron 45.0.0 win32-x64 ZIP 경로를 인자 또는 ELECTRON_WIN_ZIP으로 지정하세요.",
  );
const sha = (file) =>
  crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
if (
  sha(archive) !==
  "ae53887a23bb640369c93dbd38c408a2af5c0deb86f2fa76c6c244cb444b7f47"
)
  throw new Error("Electron ZIP 체크섬이 일치하지 않습니다.");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "af-package-"));
const payload = path.join(temp, "runtime");
const dist = path.join(root, "dist");
fs.mkdirSync(dist, { recursive: true });
fs.mkdirSync(payload);
try {
  const windows = process.platform === "win32";
  if (windows) execFileSync("tar.exe", ["-xf", path.resolve(archive), "-C", payload]);
  else execFileSync("unzip", ["-q", path.resolve(archive), "-d", payload]);
  if (
    fs.readFileSync(path.join(payload, "version"), "utf8").trim() !== "45.0.0"
  )
    throw new Error("Electron 버전을 확인해 주세요.");
  const electron = path.join(payload, "electron.exe");
  const branded = path.join(payload, "NotThis.exe");
  const iconTool = path.join(__dirname, "windows-icon.cjs");
  execFileSync(process.execPath, [iconTool, electron, branded], {stdio:"inherit"});
  fs.rmSync(electron);
  fs.copyFileSync(path.join(root, "desktop/assets/notthis.ico"), path.join(payload, ICON_FILE));
  fs.rmSync(path.join(payload, "resources", "default_app.asar"));
  const resources = path.join(payload, "resources", "app");
  fs.mkdirSync(resources);
  for (const item of ["desktop", "native", "renderer", "package.json"])
    fs.cpSync(path.join(root, item), path.join(resources, item), {
      recursive: true,
    });
  // Include only the offline browser bundles and their notices, not the dev tree.
  const {libraries} = require("../desktop/offline-charts");
  for (const [library, files] of Object.entries(libraries)) {
    for (const file of files) {
      const relative = path.join("node_modules",library,file);
      fs.cpSync(path.join(root,relative),path.join(resources,relative),{recursive:true});
    }
  }
  const samples = path.join(temp, "samples");
  fs.mkdirSync(samples);
  for (const file of ["sample.png", "sample.jpg", "sample.html", "sample.css", "sample.md", "sample.pptx"])
    fs.copyFileSync(path.join(root, "tests", "fixtures", file), path.join(samples, file));
  const deletes = [];
  function manifest(rel) {
    for (const entry of fs.readdirSync(path.join(payload, rel), {
      withFileTypes: true,
    })) {
      const child = path.join(rel, entry.name),
        win = child.split(path.sep).join("\\");
      if (entry.isDirectory()) {
        manifest(child);
        deletes.push('RMDir "$INSTDIR\\' + win + '"');
      } else deletes.push('Delete "$INSTDIR\\' + win + '"');
    }
  }
  manifest("");
  const manifestFile = path.join(temp, "remove.nsh");
  fs.writeFileSync(manifestFile, deletes.join("\n"));
  const version = require("../package.json").version;
  const filename = `NotThis-${version}-win-x64-setup.exe`,
    installer = path.join(temp, filename);
  const flag = windows ? "/" : "-";
  execFileSync(
    "makensis",
    [
      flag + "V2",
      flag + "INPUTCHARSET", "UTF8",
      flag + "DOUTPUT_EXE=" + installer,
      flag + "DAPP_VERSION=" + version,
      flag + "DAPP_ICON=" + path.join(root, "desktop/assets/notthis.ico"),
      flag + "DPAYLOAD=" + payload,
      flag + "DSAMPLES=" + samples,
      flag + "DDELETE_MANIFEST=" + manifestFile,
      path.join(root, "installer/windows.nsi"),
    ],
    { stdio: "inherit" },
  );
  execFileSync(process.execPath, [iconTool, "--check", installer], {stdio:"inherit"});
  const hash = sha(installer);
  fs.copyFileSync(installer, path.join(dist, filename));
  fs.writeFileSync(
    path.join(dist, filename + ".sha256"),
    hash + "  " + filename + "\n",
  );
  console.log(
    filename + " · " + fs.statSync(installer).size + " bytes · SHA-256 " + hash,
  );
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
