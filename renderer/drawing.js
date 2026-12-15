"use strict";
window.drawing = (() => {
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const palette = getComputedStyle(document.documentElement);
  const color = (name) => palette.getPropertyValue(name).trim();
  const anchor = (a) => (a.type === "pin" ? a.point : a.points[0]);
  function geometry(a, w, h, display) {
    const p = anchor(a),
      r = display ? (a.type === "region" ? 14 : 15) : clamp(Math.round(Math.min(w,h)*0.025),12,38);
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
  function region(c, points, w, h, line, opacity) {
    if (!points) return;
    const [a,b] = points;
    c.save();
    c.beginPath();
    c.roundRect(a.x*w, a.y*h, (b.x-a.x)*w, (b.y-a.y)*h, 8);
    c.fillStyle = "rgba(124,58,237," + opacity + ")";
    c.fill();
    c.setLineDash([line*3, line*2]);
    c.lineWidth = line;
    c.strokeStyle = color("--purple");
    c.stroke();
    c.restore();
  }
  function badge(c, a, b, selected) {
    c.save();
    c.translate(b.x, b.y);
    c.beginPath();
    if (a.type === "pin") {
      c.save();
      c.scale(b.rx, b.ry);
      c.rotate(-Math.PI/4);
      c.roundRect(-.93, -.93, 1.86, 1.86, [.93,.93,.93,.25]);
      c.restore();
    } else {
      c.ellipse(0, 0, b.rx * .93, b.ry * .93, 0, 0, Math.PI * 2);
    }
    if (selected) {
      c.strokeStyle = "rgba(124,58,237,.35)";
      c.lineWidth = 10;
      c.stroke();
    }
    const gradient = c.createLinearGradient(-b.rx, -b.ry, b.rx, b.ry);
    gradient.addColorStop(0, color("--blue"));
    gradient.addColorStop(1, color("--purple"));
    c.fillStyle = gradient;
    c.shadowColor = "rgba(70,50,200,.45)";
    c.shadowBlur = b.ry * .7;
    c.shadowOffsetY = b.ry * .3;
    c.fill();
    c.shadowColor = "transparent";
    c.strokeStyle = "#fff";
    c.lineWidth = Math.max(1, b.ry * .14);
    c.stroke();
    c.fillStyle = "#fff";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = "800 " + Math.max(4,b.ry*.88) + "px 'Pretendard Variable', 'Segoe UI', sans-serif";
    c.fillText(a.number, 0, b.ry * .055, b.rx * 1.55);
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
        c.strokeStyle = color("--purple");
        c.lineWidth = line;
        c.stroke();
      }
      if (a.type === "region") region(c,a.points,w,h,line,a.id === selected ? .18 : .10);
    }
    for (const a of annotations) {
      if (a.id !== selected) badge(c,a,geometry(a,w,h,!!view),false);
    }
    const active = selected && annotations.find(a => a.id === selected);
    if (active) badge(c,active,geometry(active,w,h,!!view),true);
    region(c,view?.preview,w,h,line,.14);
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
