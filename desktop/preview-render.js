"use strict";
const { check, pngScreen } = require("./model");

// Run only in an isolated world. Page code cannot replace the helpers we use
// for inspecting layout or deciding when to capture.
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
  const screen = pngScreen(bytes, slide ? "슬라이드 " + slide : full ? "전체 화면" : "현재 화면");
  screen.capture = capture;
  if (slide) screen.slide = slide;
  return screen;
}

module.exports = {waitForRender, htmlSnapshot};
