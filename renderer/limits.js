"use strict";
// Shared by Electron's main process and the sandboxed editor and preview.
(() => {
  const MAX_SIDE = 16384;
  const MAX_AREA = 32_000_000;
  function fits(width, height) {
    return Number.isInteger(width) && Number.isInteger(height)
      && width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE
      && width * height <= MAX_AREA;
  }
  const limits = Object.freeze({
    MAX_SIDE, fits,
    MAX_BYTES: 200 * 1024 * 1024,
    MAX_SCREENS: 500,
    MAX_ANNOTATIONS: 10_000,
    MIN_ZOOM: 0.5,
    MAX_ZOOM: 5,
  });
  if (typeof module !== "undefined") module.exports = limits;
  else window.limits = limits;
})();
