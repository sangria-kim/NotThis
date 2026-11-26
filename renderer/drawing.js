"use strict";
window.drawing = (() => {
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const anchor = (a) => (a.type === "pin" ? a.point : a.points[0]);
  function geometry(a, w, h) {
    const p = anchor(a),
      r = clamp(Math.round(Math.min(w, h) * 0.022), 4, 40);
    const rx = Math.min(
      w / 2,
      Math.max(r, r * (0.38 + String(a.number).length * 0.38)),
    );
    const ry = Math.min(h / 2, r);
    return {
      x: clamp(p.x * w, rx, w - rx),
      y: clamp(p.y * h, ry, h - ry),
      rx,
      ry,
    };
  }
  function paint(canvas, img, annotations, selected = null) {
    const c = canvas.getContext("2d");
    const w = canvas.width,
      h = canvas.height;
    c.clearRect(0, 0, w, h);
    c.drawImage(img, 0, 0, w, h);
    const line = clamp(Math.min(w, h) * 0.006, 1.5, 12);
    for (const a of annotations) {
      if (a.type === "stroke") {
        c.beginPath();
        a.points.forEach((p, i) =>
          i ? c.lineTo(p.x * w, p.y * h) : c.moveTo(p.x * w, p.y * h),
        );
        c.lineCap = "round";
        c.lineJoin = "round";
        c.strokeStyle = "white";
        c.lineWidth = line + 2;
        c.stroke();
        c.strokeStyle = "#bd3823";
        c.lineWidth = line;
        c.stroke();
      }
      const b = geometry(a, w, h);
      c.beginPath();
      c.ellipse(b.x, b.y, b.rx * 0.91, b.ry * 0.91, 0, 0, Math.PI * 2);
      c.fillStyle = "#bb3d25";
      c.fill();
      c.strokeStyle = "white";
      c.lineWidth = Math.max(1, b.ry * 0.13);
      c.stroke();
      c.fillStyle = "white";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.font = "bold " + Math.max(4, b.ry * 1.14) + "px sans-serif";
      c.fillText(a.number, b.x, b.y + b.ry * 0.055, b.rx * 1.65);
      if (a.id === selected) {
        c.beginPath();
        c.ellipse(b.x, b.y, b.rx + 2, b.ry + 2, 0, 0, Math.PI * 2);
        c.lineWidth = Math.max(1, b.ry * 0.12);
        c.strokeStyle = "#04674d";
        c.stroke();
      }
    }
  }
  function hit(annotations, p, w, h) {
    const x = p.x * w,
      y = p.y * h;
    function lineDistance(a, b) {
      const dx = (b.x - a.x) * w,
        dy = (b.y - a.y) * h;
      const t = clamp(
        ((x - a.x * w) * dx + (y - a.y * h) * dy) / (dx * dx + dy * dy || 1),
        0,
        1,
      );
      return Math.hypot(x - a.x * w - t * dx, y - a.y * h - t * dy);
    }
    return annotations
      .slice()
      .reverse()
      .find((a) => {
        const b = geometry(a, w, h);
        return (
          ((x - b.x) / (b.rx + 3)) ** 2 + ((y - b.y) / (b.ry + 3)) ** 2 <= 1 ||
          (a.type === "stroke" &&
            a.points.some(
              (q, i) =>
                i > 0 &&
                lineDistance(a.points[i - 1], q) < Math.max(5, b.ry * 0.65),
            ))
        );
      });
  }
  function translate(a, dx, dy) {
    const pts = a.type === "pin" ? [a.point] : a.points;
    let minX = 1,
      maxX = 0,
      minY = 1,
      maxY = 0;
    for (const p of pts) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    dx = clamp(dx, -minX, 1 - maxX);
    dy = clamp(dy, -minY, 1 - maxY);
    const moved = pts.map((p) => ({
      x: clamp(p.x + dx, 0, 1),
      y: clamp(p.y + dy, 0, 1),
    }));
    return a.type === "pin"
      ? { ...a, point: moved[0] }
      : { ...a, points: moved };
  }
  return { paint, hit, translate, clamp };
})();
