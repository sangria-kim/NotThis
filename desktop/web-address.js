"use strict";
const {check} = require("./model");

// Decode only Hangul syllables. Escaped slashes, plus signs, query values and
// fragments can all be meaningful to a wiki or to a signed link.
function readableAddress(value) {
  return value.replace(/%E[A-D](?:%[89AB][\dA-F]){2}/gi, bytes => {
    try {
      const char = decodeURIComponent(bytes);
      if (/[가-힣]/.test(char)) return char;
    } catch { /* Leave invalid UTF-8 unchanged. */ }
    return bytes;
  });
}

function parseWebAddress(input) {
  if (typeof input !== "string") return null;
  let raw = input.trim().replace(/^<(.+)>$/, "$1").replace(/^"(.+)"$/, "$1").trim();
  // Only unwrap a whole encoded URL when its scheme is encoded too.
  for (let i = 0; i < 2 && /^https?%(?:25)?3a/i.test(raw); i++) {
    try { raw = decodeURIComponent(raw); }
    catch { throw new Error("인코딩된 웹 주소를 확인해 주세요."); }
  }
  if (!/^https?:\/\//i.test(raw)) return null;
  check(raw.length <= 32767 && !/[\r\n\0]/.test(raw) && URL.canParse(raw), "웹 주소를 확인해 주세요.");
  const url = new URL(raw);
  check(!url.username && !url.password, "로그인 정보가 없는 웹 주소를 입력해 주세요.");
  // Some clipboard sources escape the percent signs of an already escaped title.
  function repair(part) {
    const fixed = part.replace(/%25E[A-D](?:%25[89AB][\dA-F]){2}/gi, twice => {
      const once = twice.replaceAll("%25", "%");
      return readableAddress(once) === once ? twice : once;
    });
    return fixed === part ? part : fixed.replaceAll("%2520", "%20");
  }
  url.pathname = url.pathname.split("/").map(repair).join("/");
  url.hash = repair(url.hash);
  // Keep nested URLs (e.g. login return parameters) and opaque tokens intact.
  if (url.search) url.search = url.search.replace(/([?&](?:title|pageTitle|queryString|q)=)([^&]*)/gi,
    (_, key, value) => key + repair(value));
  return url;
}

function previewTarget(remote, address) {
  if (!URL.canParse(address)) return false;
  const target = new URL(address);
  return !target.username && !target.password && target.protocol === remote.protocol &&
    target.origin === remote.origin;
}

module.exports = {parseWebAddress, readableAddress, previewTarget};
