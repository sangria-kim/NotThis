"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { NtExecutable, NtExecutableResource } = require("pe-library");
const { Data, Resource } = require("resedit");

const ico = path.resolve(__dirname, "../desktop/assets/notthis.ico");
const source = Data.IconFile.from(fs.readFileSync(ico)).icons.map((item) => item.data);
assert.deepEqual(source.map((item) => item.width).sort((a,b) => a-b), [16,24,32,48,64,128,256]);
assert.ok(source.every((item) => item.isRaw() && item.width === item.height));
const key = (item) => Buffer.from(item.bin).toString("base64");
const expected = source.map(key).sort();
function resources(file) {
  // Only used on the pinned Electron build input and on our generated Windows files.
  const exe = NtExecutable.from(fs.readFileSync(file), {ignoreCert:true});
  return {exe, res:NtExecutableResource.from(exe)};
}
function verify(file) {
  const {res} = resources(file);
  const match = Resource.IconGroupEntry.fromEntries(res.entries).some((group) => {
    const actual = group.getIconItemsFromEntries(res.entries);
    return actual.length === expected.length && actual.every((item) => item.isRaw())
      && actual.map(key).sort().every((item,i) => item === expected[i]);
  });
  assert.ok(match, "Missing the seven approved NotThis icon sizes in " + path.basename(file));
}
if (process.argv[2] === "--check") {
  verify(process.argv[3]);
} else {
  const [input, output] = process.argv.slice(2);
  assert.notEqual(path.resolve(input), path.resolve(output), "Keep the Electron input intact.");
  const {exe,res} = resources(input);
  const groups = Resource.IconGroupEntry.fromEntries(res.entries);
  assert.ok(groups.length, "Electron input has no icon group.");
  for (const group of groups) {
    Resource.IconGroupEntry.replaceIconsForResource(res.entries, group.id, group.lang, source);
  }
  res.outputResource(exe);
  fs.writeFileSync(output, Buffer.from(exe.generate()), {flag:"wx"});
  verify(output);
}
