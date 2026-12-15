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
  function exportScreens(project) {
    return project.screens.filter(s => s.annotations.length || project.source.kind !== "pptx");
  }
  const feedback = { coordinates, exportScreens };
  if (typeof module !== "undefined") module.exports = feedback;
  else window.feedback = feedback;
})();
