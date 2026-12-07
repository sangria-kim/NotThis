"use strict";
const { readFileSync } = require("node:fs");
const path = require("node:path").win32;

const ID = "SangriaKim.NotThis";
const ICON_FILE = "NotThis-Taskbar.ico";
function windowIconPng(ico = readFileSync(require("node:path").join(__dirname, "assets", "notthis.ico"))) {
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  if (ico.length >= 6 && ico.readUInt16LE(0) === 0 && ico.readUInt16LE(2) === 1) {
    const count = ico.readUInt16LE(4);
    for (let i=0; i<count; i++) {
      const entry = 6 + i*16;
      if (entry+16 > ico.length || ico[entry] || ico[entry+1]) continue;
      const size=ico.readUInt32LE(entry+8), offset=ico.readUInt32LE(entry+12);
      if (size<24 || offset+size>ico.length || !ico.subarray(offset,offset+8).equals(png)) continue;
      return ico.subarray(offset,offset+size);
    }
  }
  throw new Error("NotThis 256 px PNG icon is missing.");
}

function updateStartMenuLink(shell, appData, executable) {
  const link = path.join(appData, "Microsoft", "Windows", "Start Menu", "Programs", "이거 아니야.lnk");
  const icon = path.join(path.dirname(executable), ICON_FILE);
  const same = (a,b) => typeof a === "string" && path.normalize(a).toLowerCase() === path.normalize(b).toLowerCase();
  try {
    const current = shell.readShortcutLink(link);
    // Do not change a shortcut outside the current installed app or any taskbar pins.
    if (!same(current.target, executable)) return false;
    if (current.appUserModelId === ID && same(current.icon,icon) && current.iconIndex === 0) return true;
    return shell.writeShortcutLink(link, "update", {appUserModelId:ID, icon, iconIndex:0});
  } catch {
    return false;
  }
}

module.exports = {ID,ICON_FILE,windowIconPng,updateStartMenuLink};
