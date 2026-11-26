document.getElementById("capture").onclick = async function () {
  this.disabled = true;
  try {
    const r = await window.af.capture();
    if (!r.ok) alert(r.error);
  } finally {
    this.disabled = false;
  }
};
