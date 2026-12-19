"use strict";
// The editor and the exported Markdown use the same original-image coordinates.
(() => {
  const percent = value => Math.round(value * 100) + "%";
  function coordinates(a) {
    const start = a.type === "pin" ? a.point : a.points[0];
    const xy = percent(start.x) + ", " + percent(start.y);
    if (a.type !== "region") return xy;
    const end = a.points[1];
    return xy + " · " + percent(end.x - start.x) + "×" + percent(end.y - start.y);
  }
  const slideTypes = new Map([
    ["pptx", "PowerPoint"], ["slide-images", "이미지"], ["html-slides", "HTML"],
  ]);
  const slideType = kind => slideTypes.get(kind);
  const isSlideDeck = kind => slideTypes.has(kind);
  function exportScreens(project) {
    const slides = isSlideDeck(project.source.kind);
    return project.screens.filter(s => !slides || s.annotations.length);
  }
  const feedback = { coordinates, exportScreens, slideType, isSlideDeck };
  if (typeof module !== "undefined") module.exports = feedback;
  else window.feedback = feedback;
})();
