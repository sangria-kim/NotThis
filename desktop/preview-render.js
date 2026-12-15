"use strict";

// Run only in an isolated world. Page code cannot replace the helpers we use
// for inspecting layout or deciding when to capture.
function inspectScripts() {
  return [...document.scripts].some(script => {
    const type = script.type.trim().split(";")[0].toLowerCase();
    return !type || type === "module" || /\/(?:x-)?(?:java|ecma)script/.test(type);
  }) || !!document.querySelector("[onload], [onpageshow]");
}

async function settle(full) {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const start = performance.now();
  let activity = start;
  const observer = new MutationObserver(() => { activity = performance.now(); });
  observer.observe(document, {subtree:true, childList:true, characterData:true});
  const resources = new PerformanceObserver(() => { activity = performance.now(); });
  resources.observe({type:"resource"});
  try {
    if (full) {
      // Trigger charts and counters created only when they enter the viewport.
      const x = scrollX, y = scrollY;
      const limit = Math.min(document.documentElement.scrollHeight, 100000);
      const step = Math.max(1, Math.floor(innerHeight * .85), Math.ceil(limit / 60));
      try {
        for (let top = 0; limit > innerHeight && top < limit; top += step) {
          scrollTo({left:x, top, behavior:"instant"});
          await frame();
          await frame();
          if (performance.now() - start > 2000) break;
        }
      } finally {
        scrollTo({left:x, top:y, behavior:"instant"});
      }
    }
    const readyAt = performance.now();
    await Promise.race([document.fonts.ready, sleep(1200)]);
    // A dashboard can update after load, or keep ticking indefinitely.
    while (performance.now() - readyAt < 3500) {
      await sleep(60);
      const now = performance.now();
      if (now - activity >= 300 && now - readyAt >= (full ? 1200 : 1000)) break;
    }
    await frame();
    await frame();
  } finally {
    observer.disconnect();
    resources.disconnect();
  }
}

function hasScripts(wc) {
  return wc.executeJavaScriptInIsolatedWorld(1001, [{code:'(' + inspectScripts + ')()'}]);
}

async function waitForRender(wc, full = false) {
  let timer;
  try {
    await Promise.race([
      wc.executeJavaScriptInIsolatedWorld(1001, [{code:'(' + settle + ')(' + Boolean(full) + ')'}]),
      new Promise((_,reject) => {
        timer = setTimeout(() => reject(new Error("화면이 응답하지 않습니다. 잠시 후 다시 캡처해 주세요.")), 8500);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {hasScripts, waitForRender};
