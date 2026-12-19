"use strict";
const { createHash } = require("node:crypto");
const { check, MAX_BYTES, MAX_SCREENS } = require("./model");
const { waitForRender } = require("./preview-render");

// Executed in the preview's isolated world. Resolve controls again after
// every transition because a deck may replace its entire navigation bar.
function pageControls(command) {
  const visible = el => {
    const r = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && css.visibility !== "hidden" && css.opacity !== "0";
  };
  const selected = el => el.matches('.active,.current,.present,.is-active,[aria-current="page"],[aria-current="true"],[aria-selected="true"]');
  const enabled = el => !!el && !el.matches(':disabled,[aria-disabled="true"],.disabled');
  const controls = [...document.querySelectorAll(
    'button,[role="button"],[role="tab"],a[href^="#"],[onclick],.dot,.nav-dot,.control-next,.control-prev,' +
    '#next,#prev,#nextBtn,#prevBtn,.next,.prev,[data-action="next"],[data-action="prev"]'
  )].filter(el => {
    if (!(el instanceof HTMLElement) || el.form || el.closest("form,[download],[contenteditable],input,select,textarea")) return false;
    const link = el.closest("a[href]");
    return (!link || link.getAttribute("href").startsWith("#")) && visible(el);
  });
  const label = el => (el.innerText || "").trim().replace(/\s+/g, " ");
  function matches(el, forward) {
    const name = forward ? /^(?:다음|next)(?:\s*(?:페이지|장|쪽|슬라이드|page|slide))?$/i
      : /^(?:이전|앞|prev(?:ious)?|back)(?:\s*(?:페이지|장|쪽|슬라이드|page|slide))?$/i;
    const icon = forward ? /^[>›»→▶►❯⟩➡]+$/ : /^[<‹«←◀◄❮⟨⬅]+$/;
    const token = forward ? /^(?:(?:btn|nav|slide|page|control)[_-]?)?next(?:[_-]?(?:btn|button|page|slide))?$/i
      : /^(?:(?:btn|nav|slide|page|control)[_-]?)?prev(?:ious)?(?:[_-]?(?:btn|button|page|slide))?$/i;
    const text = label(el);
    if ([text,el.ariaLabel,el.title].some(s => s && name.test(s.replace(/[<>‹›«»←→▶◀►◄❯❮⟨⟩⬅➡\ufe0f]/g,"").trim()))) return true;
    if (icon.test(text)) return true;
    return !text && [el.id,...el.classList,el.dataset.action].some(s => s && token.test(s));
  }
  const next = controls.find(el => matches(el,true));
  const prev = controls.find(el => matches(el,false));
  // Only use grouped page numbers, tabs or navigation dots as a pager.
  const groups = new Map();
  for (const el of controls) {
    if (el === next || el === prev) continue;
    const text = label(el) || el.ariaLabel || el.title;
    const n = /^(?:(?:slide|page|슬라이드|페이지)\s*)?(\d{1,4})(?:\s*(?:장|쪽|페이지))?$/i.exec(text);
    if (!n && !el.matches('.dot,.nav-dot,[role="tab"],[data-slide-to],[data-page],[data-slide],[data-slide-index]')) continue;
    if (!groups.has(el.parentElement)) groups.set(el.parentElement, []);
    groups.get(el.parentElement).push({el, number:n ? Number(n[1]) : null});
  }
  const pager = [...groups.values()].find(group => group.length > 1 &&
    group.every(({number}, i) => number === i+1 || number === null)) || [];
  if (command !== null) {
    const el = command === "next" ? next : command === "prev" ? prev : pager[command-1]?.el;
    if (!enabled(el)) return false;
    el.click();
    return true;
  }
  let index = pager.findIndex(({el}) => selected(el)) + 1;
  if (!index && pager.filter(({el}) => !enabled(el)).length === 1)
    index = pager.findIndex(({el}) => !enabled(el)) + 1;
  let total = pager.length;
  if (!index) {
    for (const selector of [".slide", ".page", ".slides > section", "[data-slide]", '[role="tabpanel"]']) {
      const items = [...document.querySelectorAll(selector)].filter(el => !el.matches("button,a,[role=button]"));
      if (items.length < 2) continue;
      const active = items.filter(selected);
      const shown = active.length === 1 ? active : items.filter(visible);
      if (shown.length !== 1) continue;
      index = items.indexOf(shown[0])+1;
      total = items.length;
      break;
    }
  }
  if (!index && (next || prev || pager.length)) {
    for (const el of document.querySelectorAll("span,output,small,div,b,p,footer,strong")) {
      if (el.childElementCount > 5 || el.textContent.length > 60) continue;
      const count = /^(?:(?:slide|page|슬라이드|페이지)\s*)?(\d{1,4})\s*(?:\/|of)\s*(\d{1,4})(?:\s*(?:장|쪽|페이지))?$/i.exec(el.textContent.trim());
      if (count && +count[1] > 0 && +count[1] <= +count[2] && +count[2] > 1 && visible(el)) {
        index = +count[1];
        total = +count[2];
        break;
      }
    }
  }
  return {index,total,pager:pager.length,prev:enabled(prev),next:enabled(next)};
}

async function inspect(wc, command = null) {
  const code = "(" + pageControls + ")(" + JSON.stringify(command) + ")";
  return wc.executeJavaScriptInIsolatedWorld(1001, [{code}]);
}

async function captureSlides(wc, {snapshot, progress, cancelled, originalSize}) {
  const missing = "슬라이드 이동 버튼을 찾지 못했습니다. 현재 화면 또는 전체 화면 캡처를 이용해 주세요.";
  const incomplete = "슬라이드 순서를 확인할 수 없습니다. 첫 페이지에서 다시 시도해 주세요.";
  const limit = `슬라이드는 한 번에 최대 ${MAX_SCREENS}장까지 가져올 수 있습니다.`;
  const screens = [], seen = new Set();
  let bytes = originalSize;
  async function read(command = null) {
    if (cancelled()) return null;
    if (command !== null) check(await inspect(wc, command), incomplete);
    await waitForRender(wc, true);
    if (cancelled()) return null;
    return inspect(wc);
  }
  const fingerprint = screen => createHash("sha256").update(screen.png).digest("hex");
  let state = await read();
  if (!state) return null;
  const total = state.total;
  check(total <= MAX_SCREENS, limit);
  check(state.next || state.prev || state.pager, missing);
  if (state.pager && state.index !== 1) {
    state = await read(1);
    if (!state) return null;
  }
  // Some decks replace the content in place and expose no page counter.
  // Rewind until Previous stops working, or until a circular deck repeats.
  if (!total && state.prev) {
    const visited = new Set();
    while (state.prev && !cancelled()) {
      const key = fingerprint(await snapshot(1));
      if (visited.has(key) || cancelled()) break;
      visited.add(key);
      check(visited.size <= MAX_SCREENS, limit);
      state = await read("prev");
      if (!state) return null;
    }
  }
  while (state.index > 1) {
    const prior = state.index;
    check(state.prev, incomplete);
    progress(0, total);
    state = await read("prev");
    if (!state) return null;
    check(state.index === prior - 1, incomplete);
  }
  while (!cancelled()) {
    const number = screens.length + 1;
    check(!state.index || state.index === number, incomplete);
    check(!total || state.total === total, incomplete);
    const screen = await snapshot(number);
    if (cancelled()) return null;
    // Without a counter the last button may wrap, or do nothing at the end.
    if (!state.index) {
      const key = fingerprint(screen);
      if (seen.has(key)) {
        check(!total, incomplete);
        break;
      }
      seen.add(key);
    }
    check(number <= MAX_SCREENS, limit);
    bytes += screen.png.length;
    check(bytes < MAX_BYTES, "프로젝트 용량이 200MB를 초과했습니다. 이미지 크기를 줄여 다시 시도해 주세요.");
    screens.push(screen);
    progress(number, total);
    if (number === total) break;
    const command = state.pager > number ? number+1 : state.next ? "next" : null;
    if (command === null) {
      check(!total, incomplete);
      break;
    }
    state = await read(command);
    if (!state) return null;
  }
  if (cancelled()) return null;
  check(screens.length > 1, missing);
  return screens;
}

module.exports = {captureSlides};
