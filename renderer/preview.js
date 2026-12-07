"use strict";
const controls = [...document.querySelectorAll("button")];
async function perform(operation, onSuccess) {
  for (const button of controls) button.disabled = true;
  try {
    const result = await operation();
    if (!result.ok) throw new Error(result.error);
    onSuccess?.(result.value);
  } catch (error) {
    alert(error.message);
  } finally {
    for (const button of controls) button.disabled = false;
  }
}
for (const [id, direction] of [["zoomOut", -1], ["zoomReset", 0], ["zoomIn", 1]]) {
  document.getElementById(id).onclick = () => perform(
    () => window.af.previewZoom(direction),
    (factor) => { document.getElementById("zoomValue").textContent = Math.round(factor * 100) + "%"; },
  );
}
document.getElementById("capture").onclick = () => perform(() => window.af.capture("visible"));
document.getElementById("captureFull").onclick = () => perform(() => window.af.capture("full"));
