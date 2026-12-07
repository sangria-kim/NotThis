"use strict";
window.drawing = (() => {
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const palette = getComputedStyle(document.documentElement);
  const color = (name) => palette.getPropertyValue(name).trim();
  const anchor = (a) => (a.type === "pin" ? a.point : a.points[0]);
  function geometry(a, w, h, display) {
    const p = anchor(a),
      r = display ? 16 : clamp(Math.round(Math.min(w,h)*0.025),12,38);
    const rx = Math.min(
      w / 2,
      Math.max(r, r * (0.38 + String(a.number).length * 0.38)),
    );
    const ry = Math.min(h / 2, r);
    return {
      x: clamp(p.x * w, rx, w - rx),
      y: clamp(a.type === "region" ? p.y * h - ry - 4 : p.y * h, ry, h - ry),
      rx,
      ry,
    };
  }
  function region(c, points, w, h, line, draft) {
    if(!points)return;
    const [a,b]=points;
    const box=[a.x*w,a.y*h,(b.x-a.x)*w,(b.y-a.y)*h];
    c.save();
    c.fillStyle=draft?"rgba(56,72,199,.14)":"rgba(89,59,183,.08)";
    c.fillRect(...box);
    if(draft)c.setLineDash([5,4]);
    c.lineWidth=line+2;c.strokeStyle="#fff";c.strokeRect(...box);
    c.lineWidth=line;c.strokeStyle=draft?color("--blue"):color("--annotation-fill");c.strokeRect(...box);
    c.restore();
  }
  function paint(canvas, img, annotations, selected = null, view = null) {
    const c = canvas.getContext("2d");
    const w=view?.width||canvas.width,h=view?.height||canvas.height;
    c.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
    c.imageSmoothingQuality="high";
    c.clearRect(0, 0, w, h);
    c.drawImage(img, 0, 0, w, h);
    const line=view?2:clamp(Math.min(w,h)*0.006,1.5,12);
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
        c.strokeStyle = color("--annotation-fill");
        c.lineWidth = line;
        c.stroke();
      }
      if(a.type==="region")region(c,a.points,w,h,line,false);
      const b = geometry(a, w, h, !!view);
      c.beginPath();
      c.ellipse(b.x, b.y, b.rx * 0.91, b.ry * 0.91, 0, 0, Math.PI * 2);
      c.fillStyle=color("--badge-fill");
      c.fill();
      c.strokeStyle = color("--badge-rim");
      c.lineWidth = Math.max(1, b.ry * 0.12);
      c.stroke();
      c.fillStyle = color("--badge-ink");
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.font = "700 " + Math.max(4,b.ry*(view?1:1.05)) + "px 'Segoe UI', Arial, sans-serif";
      c.fillText(a.number, b.x, b.y + b.ry * 0.055, b.rx * 1.65);
      if (a.id === selected) {
        c.beginPath();
        c.ellipse(b.x, b.y, b.rx + 2, b.ry + 2, 0, 0, Math.PI * 2);
        c.lineWidth = Math.max(1, b.ry * 0.12);
        c.strokeStyle = color("--violet");
        c.stroke();
      }
    }
    region(c,view?.preview,w,h,line,true);
  }
  function hitBadge(annotations, p, w, h, options = {}) {
    return annotations.slice().reverse().find((a) => {
      const b=geometry(a,w,h,options.display);
      return ((p.x*w-b.x)/(b.rx+3))**2+((p.y*h-b.y)/(b.ry+3))**2<=1;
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
  return { paint, hitBadge, translate, clamp };
})();
