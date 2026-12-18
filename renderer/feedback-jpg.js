"use strict";
(() => {
  const { isSlideDeck } = typeof module !== "undefined" ? require("./feedback") : window.feedback;
  const MAX_SIDE = 16384, MAX_AREA = 32_000_000;
  const MARGIN = 32, PANEL = 640, PADDING = 24, BODY_Y = 112;
  const FAMILY = '"Pretendard Variable", "Segoe UI", sans-serif';
  const font = (weight = 400) => `${weight} 24px ${FAMILY}`;
  const fits = (width, height) => Number.isInteger(width) && Number.isInteger(height)
    && width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE && width * height <= MAX_AREA;
  const limitError = () => new RangeError("피드백 JPG가 지원 크기를 초과했습니다.");
  const segmenter = new Intl.Segmenter("ko", { granularity: "grapheme" });

  // Yield lines as they are measured so oversized feedback fails before allocating a canvas.
  function* wrap(text, width, measure) {
    for (const paragraph of text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n")) {
      let line = "";
      for (const { segment } of segmenter.segment(paragraph)) {
        if (measure(segment) > width) throw limitError();
        const next = line + segment;
        if (line && measure(next) > width) {
          yield line;
          line = segment;
        } else line = next;
      }
      yield line;
    }
  }
  function pageTitle(project, screen) {
    return isSlideDeck(project.source.kind) ? `슬라이드 ${screen.slide}`
      : `화면 ${project.screens.findIndex(s => s.id === screen.id) + 1} / ${project.screens.length}`;
  }
  function panelLayout(project, screen, width, measure) {
    const lines = [];
    let y = PADDING;
    function add(text, weight = 400) {
      for (const line of wrap(text, width - PADDING * 2, s => measure(s, font(weight)))) {
        if (y + 36 + PADDING > MAX_SIDE) throw limitError();
        lines.push({ text: line, x: PADDING, y, width: measure(line, font(weight)), height: 36, font: font(weight), color: weight === 700 ? "#5141c9" : "#191c2e" });
        y += 36;
      }
    }
    if (project.overall?.trim()) {
      add("전체 지시", 700);
      add(project.overall);
      y += 24;
    }
    add("피드백", 700);
    y += 16;
    if (!screen.annotations.length) add("등록된 메모 없음");
    for (const a of screen.annotations) {
      add(`#${a.number}`, 700);
      if (a.target?.trim()) add("수정 대상: " + a.target);
      add(a.memo.trim() ? a.memo : "(미입력)");
      y += 24;
    }
    return { width, height: y + PADDING, lines };
  }
  function layout(project, screen, measure) {
    if (!fits(screen.width, screen.height)) throw limitError();
    for (const placement of ["right", "below"]) {
      const width = placement === "right" ? screen.width + PANEL + MARGIN * 3
        : Math.max(screen.width, PANEL) + MARGIN * 2;
      if (width > MAX_SIDE) continue;
      let panel;
      try {
        panel = panelLayout(project, screen, placement === "right" ? PANEL : width - MARGIN * 2, measure);
      } catch (e) {
        if (!(e instanceof RangeError) || placement === "below") throw e;
        continue;
      }
      const panelX = placement === "right" ? screen.width + MARGIN * 2 : MARGIN;
      const panelY = placement === "right" ? BODY_Y : BODY_Y + screen.height + MARGIN;
      const height = Math.max(BODY_Y + screen.height, panelY + panel.height) + MARGIN;
      if (!fits(width, height)) continue;
      return {
        width, height, placement, title: pageTitle(project, screen),
        original: { x: MARGIN, y: BODY_Y, width: screen.width, height: screen.height },
        panel: { x: panelX, y: panelY, width: panel.width, height: panel.height },
        lines: panel.lines.map(line => ({ ...line, x: line.x + panelX, y: line.y + panelY })),
      };
    }
    throw limitError();
  }
  async function ready() {
    for (const weight of [400, 700]) {
      const loaded = await document.fonts.load(font(weight), "피드백");
      if (!loaded.length || !document.fonts.check(font(weight), "피드백"))
        throw new Error("피드백 JPG 글꼴을 불러오지 못했습니다.");
    }
  }
  // annotated is the existing original-resolution PNG canvas, never the editor viewport.
  function render(project, screen, annotated) {
    const canvas = document.createElement("canvas");
    try {
      const c = canvas.getContext("2d");
      if (!c) throw new Error("피드백 JPG 캔버스를 만들지 못했습니다.");
      const result = layout(project, screen, (text, style) => {
        c.font = style;
        return c.measureText(text).width;
      });
      canvas.width = result.width;
      canvas.height = result.height;
      c.fillStyle = "#ffffff";
      c.fillRect(0, 0, canvas.width, canvas.height);
      c.fillStyle = "#191c2e";
      c.textBaseline = "top";
      c.font = `700 32px ${FAMILY}`;
      c.fillText(result.title, MARGIN, MARGIN);
      c.drawImage(annotated, result.original.x, result.original.y);
      c.fillStyle = "#f3f4f8";
      c.fillRect(result.panel.x, result.panel.y, result.panel.width, result.panel.height);
      for (const line of result.lines) {
        c.fillStyle = line.color;
        c.font = line.font;
        c.fillText(line.text, line.x, line.y + 4);
      }
      const data = canvas.toDataURL("image/jpeg", 0.95);
      if (!data.startsWith("data:image/jpeg;base64,") || data.length <= 23)
        throw new Error("피드백 JPG 인코딩에 실패했습니다.");
      return { data, width: result.width, height: result.height };
    } finally {
      canvas.width = canvas.height = 1;
    }
  }
  // Limit retained data URLs before IPC. The main process reserves all required
  // files first and enforces the exact decoded bundle size independently.
  async function exporter(project, screens, budget = 200 * 1024 * 1024) {
    let fontFailed = false;
    if (screens.length) {
      try { await api.ready(); } catch { fontFailed = true; }
    }
    let remaining = budget - project.screens.reduce((sum, s) => sum + s.png.length, 0);
    return (screen, marked, png) => {
      const item = { screenId: screen.id, png };
      remaining -= png.length;
      if (fontFailed) item.jpgIssue = "font";
      else if (remaining <= 0) item.jpgIssue = "budget";
      else {
        try {
          const jpg = api.render(project, screen, marked);
          if (jpg.data.length > remaining) item.jpgIssue = "budget";
          else {
            item.feedbackJpg = jpg;
            remaining -= jpg.data.length;
          }
        } catch (error) {
          item.jpgIssue = error instanceof RangeError ? "size" : "render";
        }
      }
      return item;
    };
  }
  const api = { fits, layout, wrap, ready, render, exporter };
  if (typeof module !== "undefined") module.exports = api;
  else window.feedbackJpg = api;
})();
