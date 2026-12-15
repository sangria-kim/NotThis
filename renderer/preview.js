"use strict";
const mode = new URLSearchParams(location.search).get("mode");
if (mode === "dynamic") {
  document.getElementById("localScripts").hidden = true;
  document.getElementById("scriptStatus").textContent = "로컬 동적 미리보기";
} else if (mode === "web") {
  document.getElementById("localScripts").hidden = true;
  document.getElementById("scriptStatus").textContent = "웹 미리보기 · 스크립트 차단";
}
let issue = "";
window.af.onPreviewIssue(message => {
  issue = message;
  const status = document.getElementById("scriptStatus");
  status.textContent = message;
  status.classList.add("warning");
  status.title = "데이터가 누락될 수 있습니다. 연결 파일을 확인하거나 데이터가 포함된 HTML을 사용하세요.";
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
    for (const button of controls) button.disabled = button.dataset.done === "true";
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

document.getElementById("localScripts").onclick = (event) => {
  const button = event.currentTarget;
  if (!confirm("신뢰하는 HTML인가요? 현재 폴더의 스크립트와 데이터만 사용하며 외부 연결은 차단됩니다.")) return;
  return perform(() => window.af.previewLocalScripts(), () => {
    button.dataset.done = "true";
    if (!issue) document.getElementById("scriptStatus").textContent = "로컬 동적 미리보기";
  });
};
