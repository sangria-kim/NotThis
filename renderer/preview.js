"use strict";
if (new URLSearchParams(location.search).get("mode") === "web") {
  document.getElementById("scriptStatus").textContent = "웹 미리보기 · 스크립트 차단";
}
window.af.onPreviewIssue(message => {
  const status = document.getElementById("scriptStatus");
  status.textContent = message;
  status.classList.add("warning");
  status.title = "수치가 누락될 수 있습니다. HTML의 UTF-8 인코딩과 연결 파일을 확인하세요.";
});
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
