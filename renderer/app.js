(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const af = window.af,
    draw = window.drawing,
    canvas = $("canvas"),
    viewport = $("viewport");
  let project = null,
    image = null,
    selected = null,
    tool = "pin",
    zoom = 1,
    mode = "home",
    changed = false,
    waiting = false;
  let gesture = null,
    redrawId = null,
    loadKey = 0,
    toastTimer = null;
  const screen = () => project?.screens.find((s) => s.id === project.activeId);
  function notify(msg, keep = false) {
    clearTimeout(toastTimer);
    $("toastText").textContent = msg;
    $("toast").hidden = false;
    if (!keep) toastTimer = setTimeout(() => ($("toast").hidden = true), 4500);
  }
  $("hideToast").onclick = () => ($("toast").hidden = true);
  function dirty(val) {
    changed = val;
    af.dirty(val);
    syncHeader();
  }
  function syncHeader() {
    $("stateLabel").textContent = changed ? "저장되지 않은 변경 사항" : "";
    $("save").hidden = mode !== "edit";
    $("export").hidden = mode !== "edit";
    $("resume").hidden = mode !== "home" || !project;
    $("crumb").textContent = {
      home: "작업 공간",
      preview: "미리보기",
      edit: "주석 편집",
    }[mode];
  }
  async function action(msg, fn) {
    if (waiting) return;
    waiting = true;
    $("busyText").textContent = msg;
    $("busy").hidden = false;
    for (const el of document.querySelectorAll("header,main")) el.inert = true;
    try {
      await fn();
    } catch (e) {
      notify(e.message, true);
    } finally {
      for (const el of document.querySelectorAll("header,main"))
        el.inert = false;
      $("busy").hidden = true;
      waiting = false;
    }
  }
  async function value(p) {
    const res = await p;
    if (!res.ok) throw new Error(res.error);
    return res.value;
  }
  function show(next) {
    mode = next;
    $("home").hidden = mode !== "home";
    $("workspace").hidden = mode === "home";
    $("previewPanel").hidden = mode !== "preview";
    $("editPanel").hidden = mode !== "edit";
    $("tools").hidden = mode !== "edit";
    $("boardTitle").textContent = mode === "edit" ? "표시 도구" : "원본 화면";
    syncHeader();
    if (mode !== "home") {
      layout();
      syncTool();
      paint();
    }
  }
  function layout() {
    const s = screen();
    if (!s || mode === "home") return;
    const fit = Math.min(
      (viewport.clientWidth - 36) / s.width,
      (viewport.clientHeight - 36) / s.height,
    );
    const ratio = Math.max(0.001, fit) * zoom;
    canvas.style.width = Math.max(1, s.width * ratio) + "px";
    canvas.style.height = Math.max(1, s.height * ratio) + "px";
    $("fit").textContent = zoom === 1 ? "맞춤" : Math.round(zoom * 100) + "%";
  }
  new ResizeObserver(layout).observe(viewport);
  $("minus").onclick = () => {
    zoom = Math.max(0.25, zoom / 1.25);
    layout();
  };
  $("plus").onclick = () => {
    zoom = Math.min(6, zoom * 1.25);
    layout();
  };
  $("fit").onclick = () => {
    zoom = 1;
    layout();
  };
  function paint() {
    if (!image || mode === "home") return;
    const s = screen();
    let list = s.annotations;
    if (gesture?.draft)
      list = gesture.replace
        ? list.map((a) => (a.id === gesture.draft.id ? gesture.draft : a))
        : [...list, gesture.draft];
    draw.paint(canvas, image, list, mode === "edit" ? selected : null);
  }
  async function showScreen() {
    const s = screen(),
      key = ++loadKey,
      nextImage = new Image();
    nextImage.src = s.png;
    await nextImage.decode();
    if (key !== loadKey) return;
    image = nextImage;
    canvas.width = s.width;
    canvas.height = s.height;
    selected = null;
    gesture = null;
    redrawId = null;
    zoom = 1;
    $("dims").textContent = s.width + " × " + s.height + " px";
    $("screenSelect").value = s.id;
    layout();
    syncTool();
    renderNotes();
    paint();
  }
  async function accept(result) {
    if (!result?.project) return;
    // Decode before replacing the visible document.
    const p = result.project;
    const opened = new Image();
    opened.src = p.screens.find((s) => s.id === p.activeId).png;
    await opened.decode();
    project = p;
    image = null;
    dirty(false);
    $("toast").hidden = true;
    $("fileName").textContent = p.source.name;
    $("kind").textContent = {
      image: "이미지",
      html: "HTML 캡처",
      pptx: "프레젠테이션",
    }[p.source.kind];
    $("screenSelect").replaceChildren(
      ...p.screens.map((s) => new Option(s.label, s.id)),
    );
    $("screenPicker").hidden = p.screens.length === 1;
    $("previewHint").textContent =
      p.source.kind === "pptx"
        ? "목록에서 슬라이드를 고른 뒤 표시와 메모를 추가하세요."
        : "번호 핀이나 자유선으로 위치를 표시하고 메모를 추가하세요.";
    tool = "pin";
    show(result.restored ? "edit" : "preview");
    await showScreen();
  }
  async function open(file) {
    if (!file) return;
    if (
      changed &&
      !window.confirm("저장하지 않은 변경 사항이 있습니다. 다른 파일을 열까요?")
    )
      return;
    await accept(await value(af.open(file)));
  }
  function choose(mode) {
    return action("파일 여는 중…", async () =>
      open(await value(af.choose(mode))),
    );
  }
  $("choose").onclick = () => choose("file");
  $("openProject").onclick = () => choose("project");
  $("pathForm").onsubmit = (e) => {
    e.preventDefault();
    action("파일 여는 중…", () => open($("path").value));
  };
  document.addEventListener("dragover", (e) => {
    e.preventDefault();
    $("drop").classList.add("over");
  });
  document.addEventListener("dragleave", () =>
    $("drop").classList.remove("over"),
  );
  document.addEventListener("drop", (e) => {
    e.preventDefault();
    $("drop").classList.remove("over");
    const files = [...e.dataTransfer.files];
    if (files.length !== 1) {
      notify("파일을 한 번에 하나만 놓아 주세요.");
      return;
    }
    const name = af.pathForFile(files[0]);
    if (!name) {
      notify("로컬 파일을 선택해 주세요.");
      return;
    }
    action("파일 여는 중…", () => open(name));
  });
  af.onCapture((r) => action("화면 준비 중…", () => accept(r)));
  $("homeBtn").onclick = () => show("home");
  $("resume").onclick = () => show("edit");
  $("edit").onclick = () => show("edit");
  $("screenSelect").onchange = (e) =>
    action("화면 여는 중…", async () => {
      project.activeId = e.target.value;
      await showScreen();
      if (mode === "edit") dirty(true);
    });
  function syncTool() {
    for (const b of document.querySelectorAll("[data-tool]"))
      b.setAttribute("aria-pressed", b.dataset.tool === tool);
    canvas.style.cursor =
      mode !== "edit" ? "default" : tool === "select" ? "move" : "crosshair";
    $("hint").textContent =
      mode !== "edit"
        ? "편집할 화면을 확인하세요."
        : redrawId
          ? "새 획을 그리면 선택한 자유선을 교체합니다."
          : {
              pin: "화면을 눌러 번호 핀을 추가하세요.",
              stroke: "화면 위를 드래그해 자유선을 그리세요.",
              select: "표시를 눌러 선택하거나 끌어서 옮기세요.",
            }[tool];
  }
  for (const b of document.querySelectorAll("[data-tool]"))
    b.onclick = () => {
      tool = b.dataset.tool;
      redrawId = null;
      syncTool();
    };
  function focusMemo(id) {
    const el = document.getElementById("memo-" + id);
    el?.focus();
    el?.scrollIntoView({ block: "nearest" });
  }
  function remove(id) {
    const s = screen();
    s.annotations = s.annotations.filter((a) => a.id !== id);
    if (selected === id) selected = null;
    if (redrawId === id) redrawId = null;
    dirty(true);
    syncTool();
    renderNotes();
    paint();
  }
  function markSelected(id) {
    selected = id;
    for (const n of $("notes").querySelectorAll(".card"))
      n.classList.toggle("active", n.dataset.id === id);
    paint();
  }
  function renderNotes() {
    const list = screen().annotations;
    const box = $("notes");
    box.replaceChildren();
    $("count").textContent = String(list.length);
    $("copy").disabled = !list.length;
    if (!list.length) {
      const p = document.createElement("p");
      p.className = "empty";
      p.textContent =
        "화면에 핀을 놓거나 자유선을 그리면 여기에 메모를 쓸 수 있어요.";
      box.append(p);
      return;
    }
    for (const a of list) {
      const card = document.createElement("section");
      card.className = "card" + (a.id === selected ? " active" : "");
      card.dataset.id = a.id;
      const head = document.createElement("div");
      head.className = "cardHead";
      const num = document.createElement("span");
      num.className = "badge";
      num.textContent = a.number;
      const title = document.createElement("span");
      title.className = "spacer";
      title.textContent = a.type === "pin" ? "번호 핀" : "자유선";
      head.append(num, title);
      if (a.type === "stroke") {
        const redraw = document.createElement("button");
        redraw.textContent = "다시 그리기";
        redraw.onclick = () => {
          redrawId = a.id;
          tool = "stroke";
          markSelected(a.id);
          syncTool();
        };
        head.append(redraw);
      }
      const del = document.createElement("button");
      del.textContent = "삭제";
      del.setAttribute("aria-label", a.number + "번 삭제");
      del.onclick = () => remove(a.id);
      head.append(del);
      const textarea = document.createElement("textarea");
      textarea.id = "memo-" + a.id;
      textarea.maxLength = 20000;
      textarea.placeholder = "메모 입력";
      textarea.setAttribute("aria-label", a.number + "번 메모");
      textarea.value = a.memo;
      textarea.oninput = () => {
        a.memo = textarea.value;
        dirty(true);
      };
      textarea.onfocus = () => markSelected(a.id);
      card.addEventListener("pointerdown", () => markSelected(a.id));
      card.append(head, textarea);
      box.append(card);
    }
  }
  function pos(e) {
    const r = canvas.getBoundingClientRect();
    return {
      x: draw.clamp((e.clientX - r.left) / r.width, 0, 1),
      y: draw.clamp((e.clientY - r.top) / r.height, 0, 1),
    };
  }
  function make(type) {
    return {
      id: crypto.randomUUID(),
      type,
      memo: "",
      number:
        screen().annotations.reduce((max, a) => Math.max(max, a.number), 0) + 1,
    };
  }
  canvas.onpointerdown = (e) => {
    if (mode !== "edit" || waiting || !image || e.button !== 0 || gesture)
      return;
    const p = pos(e),
      s = screen();
    canvas.setPointerCapture(e.pointerId);
    if (tool === "select") {
      const hit = draw.hit(s.annotations, p, s.width, s.height);
      markSelected(hit?.id || null);
      if (hit)
        gesture = {
          pointer: e.pointerId,
          start: p,
          original: hit,
          draft: hit,
          replace: true,
        };
      return;
    }
    const old = redrawId ? s.annotations.find((a) => a.id === redrawId) : null;
    if (!old && s.annotations.length >= 10000) {
      notify("한 화면에 주석 10,000개까지 추가할 수 있습니다.");
      return;
    }
    const draft = old ? { ...old } : make(tool);
    if (tool === "pin") draft.point = p;
    else draft.points = [p, p];
    gesture = { pointer: e.pointerId, start: p, draft, replace: !!old };
    selected = draft.id;
    paint();
  };
  canvas.onpointermove = (e) => {
    if (!gesture || gesture.pointer !== e.pointerId) return;
    const p = pos(e),
      g = gesture;
    if (g.original) {
      g.draft = draw.translate(g.original, p.x - g.start.x, p.y - g.start.y);
    } else if (g.draft.type === "stroke") {
      if (g.draft.points.length < 10000) g.draft.points.push(p);
    } else g.draft.point = p;
    paint();
  };
  canvas.onpointerup = (e) => {
    if (!gesture || gesture.pointer !== e.pointerId) return;
    const g = gesture;
    gesture = null;
    if (canvas.hasPointerCapture(e.pointerId))
      canvas.releasePointerCapture(e.pointerId);
    const s = screen();
    if (g.replace)
      s.annotations = s.annotations.map((a) =>
        a.id === g.draft.id ? g.draft : a,
      );
    else s.annotations.push(g.draft);
    if (!g.original || g.draft !== g.original) dirty(true);
    redrawId = null;
    renderNotes();
    syncTool();
    paint();
    if (!g.original) focusMemo(g.draft.id);
  };
  canvas.onpointercancel = () => {
    gesture = null;
    paint();
  };
  canvas.onkeydown = (e) => {
    if (
      mode === "edit" &&
      selected &&
      (e.key === "Delete" || e.key === "Backspace")
    ) {
      e.preventDefault();
      remove(selected);
    }
  };
  $("save").onclick = () =>
    action("프로젝트 저장 중…", async () => {
      const file = await value(af.save(project));
      if (file) {
        dirty(false);
        notify("저장했습니다. " + file);
      }
    });
  $("export").onclick = () =>
    action("PNG 만드는 중…", async () => {
      const s = screen(),
        out = document.createElement("canvas");
      out.width = s.width;
      out.height = s.height;
      draw.paint(out, image, s.annotations);
      const file = await value(
        af.exportPNG(
          out.toDataURL("image/png"),
          s.width,
          s.height,
          project.source.kind === "pptx" ? s.label : project.source.name,
        ),
      );
      if (file) notify("PNG 저장 위치 · " + file, true);
    });
  $("copy").onclick = () =>
    action("메모 복사 중…", async () => {
      const s = screen();
      await value(
        af.copy(
          s.annotations
            .map((a) => "[" + a.number + "] " + (a.memo || "(메모 없음)"))
            .join("\n"),
        ),
      );
      notify(s.annotations.length + "개 메모를 복사했습니다.");
    });
})();
