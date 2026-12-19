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
    zoom = 1,
    mode = "home",
    changed = false,
    waiting = false;
  let editRevision = 0, savedRevision = 0, nextRevision = 0;
  const undoStack = [];
  let textEdit = null, autoMemo = null;
  let gesture = null,
    toastTimer = null;
  let spaceHeld = false, pan = null, wheelDelta = 0;
  const screen = () => project?.screens.find((s) => s.id === project.activeId);
  const maxZoom = 5;
  const slideTypes = {pptx:"PowerPoint", "slide-images":"이미지", "html-slides":"HTML"};
  function notify(msg, duration = 4500) {
    clearTimeout(toastTimer);
    $("toastText").textContent = msg;
    $("toast").hidden = false;
    if (duration > 0) toastTimer = setTimeout(() => ($("toast").hidden = true), duration);
  }
  function setRevision(revision = ++nextRevision) {
    editRevision = revision;
    $("toast").hidden = true;
    changed = editRevision !== savedRevision;
    af.dirty(changed);
    syncHeader();
  }
  function markSaved() {
    savedRevision = editRevision;
    setRevision(editRevision);
  }
  // Keep the images out of history. Edits replace annotation objects, so
  // unchanged notes and stroke coordinates can be shared between revisions.
  function checkpoint() {
    const s = screen();
    textEdit = null;
    undoStack.push({
      screenId:s.id, annotations:s.annotations.slice(), nextNumber:s.nextNumber,
      overall:project.overall, selected, revision:editRevision,
    });
    if (undoStack.length > 100) undoStack.shift();
  }
  function editText(field, before, apply) {
    autoMemo = null;
    if (field.value === before) return;
    if (textEdit?.field !== field) {
      checkpoint();
      textEdit = {field, before};
    }
    apply(field.value);
    if (field.value === textEdit.before) {
      // Native text undo has already restored this entire edit.
      textEdit = null;
      setRevision(undoStack.pop().revision);
    } else setRevision();
  }
  document.addEventListener("focusout", () => { textEdit = autoMemo = null; });
  async function undo() {
    const prior = undoStack.at(-1);
    if (!prior) return notify("실행 취소할 작업이 없습니다.", 1600);
    if (prior.screenId !== project.activeId) {
      await selectScreen(prior.screenId);
      if (project.activeId !== prior.screenId || undoStack.at(-1) !== prior) return;
    }
    undoStack.pop();
    const s = screen();
    s.annotations = prior.annotations;
    s.nextNumber = prior.nextNumber;
    project.overall = prior.overall;
    $("overall").value = project.overall || "";
    selected = prior.selected;
    setRevision(prior.revision);
    renderNotes();
    paint();
    canvas.focus({preventScroll:true});
  }
  function syncHeader() {
    $("save").disabled = !project;
    $("zoomOut").disabled = !project || zoom <= 0.5;
    $("zoomIn").disabled = !project || zoom >= maxZoom;
    $("zoomVal").value = Math.round(zoom * 100) + "%";
  }
  syncHeader();
  async function action(msg, fn) {
    if (waiting) return;
    waiting = true;
    resetHand();
    $("busyText").textContent = msg;
    $("busy").hidden = false;
    for (const el of document.querySelectorAll("header,main")) el.inert = true;
    try {
      await fn();
    } catch (e) {
      notify(e.message);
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
    syncHeader();
  }
  function layout() {
    const s = screen();
    if (!s || mode === "home") return;
    const padding = getComputedStyle($("sheet"));
    const fit = Math.min(
      (viewport.offsetWidth - 2 * parseFloat(padding.paddingLeft)) / s.width,
      (viewport.offsetHeight - 2 * parseFloat(padding.paddingTop)) / s.height,
    );
    const ratio = Math.max(0.001, fit) * zoom;
    const width=Math.max(1,s.width*ratio),height=Math.max(1,s.height*ratio);
    canvas.style.width=width+"px";
    canvas.style.height=height+"px";
    const pixelRatio=Math.min(window.devicePixelRatio||1,3,8192/Math.max(width,height),Math.sqrt(24_000_000/(width*height)));
    const pixelsWide=Math.max(1,Math.round(width*pixelRatio)),pixelsHigh=Math.max(1,Math.round(height*pixelRatio));
    if(canvas.width!==pixelsWide)canvas.width=pixelsWide;
    if(canvas.height!==pixelsHigh)canvas.height=pixelsHigh;
    paint();
  }
  new ResizeObserver(layout).observe(viewport);
  function setZoom(next, x, y) {
    const bounded = draw.clamp(next, 0.5, maxZoom);
    if (zoom === bounded || !image) return;
    const before = canvas.getBoundingClientRect();
    const u = draw.clamp((x - before.left) / before.width, 0, 1);
    const v = draw.clamp((y - before.top) / before.height, 0, 1);
    const anchorX = before.left + u * before.width;
    const anchorY = before.top + v * before.height;
    zoom = bounded;
    syncHeader();
    layout();
    const after = canvas.getBoundingClientRect();
    viewport.scrollLeft += after.left + u * after.width - anchorX;
    viewport.scrollTop += after.top + v * after.height - anchorY;
  }
  function zoomBy(step) {
    const r = viewport.getBoundingClientRect();
    setZoom((Math.round(zoom * 10) + step) / 10, r.left + r.width / 2, r.top + r.height / 2);
    wheelDelta = 0;
  }
  $("zoomOut").onclick = () => zoomBy(-1);
  $("zoomIn").onclick = () => zoomBy(1);
  viewport.addEventListener("wheel", (e) => {
    if (!e.ctrlKey) {
      wheelDelta = 0;
      return; // Let the viewport handle normal vertical and horizontal scrolling.
    }
    if (mode !== "edit" || waiting || !image || !e.deltaY) return;
    e.preventDefault();
    if (gesture || pan) return;
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? viewport.clientHeight : 1);
    if (Math.sign(delta) !== Math.sign(wheelDelta)) wheelDelta = 0;
    wheelDelta += delta;
    const ticks = Math.trunc(wheelDelta / 40);
    if (!ticks) return;
    wheelDelta %= 40;
    setZoom(Math.round((zoom - Math.max(-4, Math.min(4, ticks)) / 10) * 10) / 10, e.clientX, e.clientY);
  }, {passive:false});
  function syncHand() {
    viewport.classList.toggle("hand", spaceHeld);
    viewport.classList.toggle("panning", !!pan);
  }
  function endPan(event) {
    if (!pan || (event && event.pointerId !== pan.pointer)) return;
    const {pointer} = pan;
    pan = null;
    if (viewport.hasPointerCapture(pointer)) viewport.releasePointerCapture(pointer);
    syncHand();
  }
  function resetHand() {
    spaceHeld = false;
    endPan();
    syncHand();
  }
  window.addEventListener("keydown", async (e) => {
    if (e.isComposing || e.altKey || e.shiftKey || e.defaultPrevented ||
        $("saveDialog").open || waiting || gesture || pan) return;
    const editing = e.target instanceof Element &&
      (e.target.isContentEditable || e.target.closest("input,textarea,select"));
    if (e.ctrlKey || e.metaKey) {
      if (spaceHeld) return;
      if (e.code === "KeyV" && !editing) {
        e.preventDefault();
        if (!e.repeat) await action("이미지 붙여넣는 중…", async () => {
          if (confirmReplace()) await accept(await value(af.pasteImage()));
        });
      } else if (e.code === "KeyZ" && project && (!editing || e.target === autoMemo)) {
        e.preventDefault();
        await undo();
      }
      return;
    }
    if (editing || mode !== "edit" || !image) return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      if ($("slideRail").hidden || project.screens.length < 2 || spaceHeld || pan) return;
      e.preventDefault();
      const fromRail = $("slidePages").contains(e.target);
      await stepPage(e.key === "ArrowUp" ? -1 : 1);
      if (fromRail) $("slidePages").querySelector(".active")?.focus({preventScroll:true});
      return;
    }
    if (e.code !== "Space" || (e.target instanceof Element && e.target.closest("button,a,[role=button]"))) return;
    e.preventDefault();
    spaceHeld = true;
    syncHand();
  });
  window.addEventListener("keyup", (e) => {
    if (e.key === "Control") wheelDelta = 0;
    if (e.code !== "Space" || !spaceHeld) return;
    e.preventDefault();
    resetHand();
  });
  window.addEventListener("blur", () => {
    wheelDelta = 0;
    resetHand();
  });
  viewport.addEventListener("pointerdown", (e) => {
    if (!spaceHeld || e.button !== 0 || waiting || !image) return;
    e.preventDefault();
    e.stopPropagation();
    if (pan || gesture) return;
    pan = {pointer:e.pointerId, x:e.clientX, y:e.clientY, left:viewport.scrollLeft, top:viewport.scrollTop};
    canvas.focus({preventScroll:true});
    viewport.setPointerCapture(e.pointerId);
    syncHand();
  }, true);
  viewport.addEventListener("pointermove", (e) => {
    if (pan?.pointer !== e.pointerId) return;
    viewport.scrollLeft = pan.left + pan.x - e.clientX;
    viewport.scrollTop = pan.top + pan.y - e.clientY;
  });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
    viewport.addEventListener(name, endPan);
  }
  function paint() {
    if (!image || mode === "home") return;
    const s = screen();
    let list = s.annotations;
    if (gesture?.draft)
      list = gesture.replace
        ? list.map((a) => (a.id === gesture.draft.id ? gesture.draft : a))
        : [...list, gesture.draft];
    const {width,height}=canvas.getBoundingClientRect();
    if(width&&height)draw.paint(canvas,image,list,mode==="edit"?selected:null,{width,height,preview:gesture?.region});

  }
  function showScreen(nextImage) {
    const s = screen();
    image = nextImage;
    selected = null;
    gesture = null;
    resetHand();
    wheelDelta = 0;
    viewport.scrollTo(0, 0);
    zoom = 1;
    syncHeader();
    const index = project.screens.indexOf(s);
    const count = project.screens.length;
    $("pageNav").hidden = count === 1;
    $("prev").disabled = index === 0;
    $("next").disabled = index === count - 1;
    $("pageIndicator").value = (index + 1) + " / " + count;
    $("sideTitle").textContent = count > 1 || s.slide ? "피드백 · " + (s.slide || index + 1) + "페이지" : "피드백";
    const sourceType = slideTypes[project.source.kind];
    const meta = window.feedback.isSlideDeck(project.source.kind) ? sourceType + " · " + count + "장" : s.width + " × " + s.height;
    $("fileMeta").textContent = project.source.address ? meta + " · " + project.source.address : meta;
    for (const page of $("slidePages").children) {
      const active = page.dataset.screenId === s.id;
      page.classList.toggle("active", active);
      if (active) {
        page.setAttribute("aria-current", "page");
        page.scrollIntoView({block:"nearest", inline:"nearest", container:"nearest"});
      } else page.removeAttribute("aria-current");
    }
    $("notes").scrollTop = 0;
    layout();
    renderNotes();
  }
  async function accept(result, address) {
    const sourceId = result?.originalId;
    if (result?.markdown) {
      const { name, text } = result.markdown;
      const screens = window.markdownScreens(text);
      result = { project: { version: 1, source: { name, kind: "markdown" }, screens, activeId: screens[0].id } };
    }
    if (!result?.project) return;
    // Decode before replacing the visible document.
    const p = result.project;
    const opened = new Image();
    opened.src = p.screens.find((s) => s.id === p.activeId).png;
    await opened.decode();
    project = p;
    undoStack.length = 0;
    textEdit = autoMemo = null;
    af.opened(sourceId);
    image = null;
    markSaved();
    if (address && !result.reopened && !p.source.address) p.source.address = address.replace(/^"(.+)"$/, "$1");
    $("filePath").value = p.source.address || "";
    $("fileChip").hidden = false;
    $("fileChip").title = p.source.address || p.source.name;
    $("fileName").textContent = p.source.name;
    $("overall").value = p.overall || "";
    const isSlides = window.feedback.isSlideDeck(p.source.kind);
    if (isSlides) $("slideRail").setAttribute("aria-label", p.source.kind === "slide-images"
      ? "슬라이드 이미지" : slideTypes[p.source.kind] + " 슬라이드");
    $("slideRail").hidden = !isSlides;
    $("workspace").classList.toggle("with-slides", isSlides);
    $("slideCount").textContent = p.screens.length + "장";
    $("slidePages").replaceChildren(...(isSlides ? p.screens.map((s) => {
      const page = $("pageTemplate").content.firstElementChild.cloneNode(true);
      page.dataset.screenId = s.id;
      page.setAttribute("aria-label", s.label);
      page.title = s.label;
      page.querySelector("img").src = s.png;
      page.querySelector(".page-no").textContent = s.slide;
      page.querySelector(".page-title").textContent = s.label;
      updateBadge(page, s);
      return page;
    }) : []));
    show("edit");
    $("workspace").scrollTop = 0;
    showScreen(opened);
    requestAnimationFrame(() => { if (!waiting) canvas.focus({preventScroll:true}); });
  }
  function confirmReplace() {
    return !changed || window.confirm("저장하지 않은 변경 사항이 있습니다. 새 작업을 열까요?");
  }
  async function open(file, typed = false) {
    if (!file || !confirmReplace()) return;
    if (typeof file === "string" && !/^https?:/i.test(file) && /\.pptx?"?$/i.test(file))
      $("busyText").textContent = "PowerPoint에서 여는 중… 로그인이나 권한 확인 창이 뜨면 확인해 주세요.";
    await accept(await value(af.open(file, typed)), typed ? file : null);
  }
  $("choose").onclick = () => action("파일 여는 중…", async () => open(await value(af.choose())));
  $("drop").onclick = $("choose").onclick;
  $("addressForm").onsubmit = (event) => {
    event.preventDefault();
    const file = $("filePath").value.trim();
    if (!file) return notify("열 URL이나 파일 경로를 입력해 주세요.");
    action("파일 여는 중…", () => open(file, true));
  };
  document.addEventListener("keydown", (e) => {
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="l"){e.preventDefault();$("filePath").focus();$("filePath").select();}
  });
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
    const paths = Array.from(e.dataTransfer.files, file => af.pathForFile(file));
    if (!paths.length || paths.some(path => !path)) {
      notify("로컬 파일을 선택해 주세요.");
      return;
    }
    action("파일 여는 중…", () => open(paths.length === 1 ? paths[0] : paths));
  });
  af.onCapture((r) => action("화면 준비 중…", () => accept(r)));
  function selectScreen(id) {
    if (!project || id === project.activeId || !project.screens.some((s) => s.id === id)) return;
    return action("화면 여는 중…", async () => {
      const next = project.screens.find(s => s.id === id);
      const decoded = new Image();
      decoded.src = next.png;
      await decoded.decode();
      project.activeId = id;
      showScreen(decoded);
    });
  }
  function stepPage(delta) {
    const index = project.screens.indexOf(screen());
    return selectScreen(project.screens[index + delta]?.id);
  }
  $("prev").onclick = () => stepPage(-1);
  $("next").onclick = () => stepPage(1);
  $("overall").oninput = () => {
    editText($("overall"), project.overall || "", text => { project.overall = text; });
  };
  $("slidePages").onclick = (e) => {
    const page = e.target.closest("button[data-screen-id]");
    if (page) selectScreen(page.dataset.screenId);
  };
  function focusMemo(id, justEdited = false) {
    const el = document.getElementById("memo-" + id);
    el?.focus();
    // A new or moved mark focuses its memo automatically. Until typing
    // begins, Ctrl+Z should undo the mark instead of an empty text edit.
    autoMemo = justEdited ? el : null;
    el?.scrollIntoView({ block: "nearest" });
  }
  function remove(id) {
    const s = screen();
    checkpoint();
    s.annotations = s.annotations.filter(a => a.id !== id)
      .map((a, i) => a.number === i+1 ? a : {...a, number:i+1});
    s.nextNumber = s.annotations.length + 1;
    if (selected === id) selected = null;
    setRevision();
    renderNotes();
    paint();
  }
  function markSelected(id) {
    selected = id;
    for (const n of $("notes").children)
      n.classList.toggle("sel", n.dataset.id === id);
    paint();
  }
  function updateBadge(page, s) {
    const badge = page.querySelector(".pin-badge");
    badge.textContent = s.annotations.length;
    badge.hidden = !s.annotations.length;
  }
  function renderNotes() {
    const s = screen(), list = s.annotations;
    const box = $("notes");
    $("count").textContent = String(list.length);
    const page = $("slidePages").querySelector(".active");
    if (page) updateBadge(page, s);
    $("totalCount").textContent = page
      ? "전체 " + project.screens.reduce((sum, item) => sum + item.annotations.length, 0) + "개" : "";
    box.replaceChildren(...list.map((a, index) => {
      const card = $("memoTemplate").content.firstElementChild.cloneNode(true);
      card.classList.toggle("sel", a.id === selected);
      card.dataset.id = a.id;
      card.querySelector(".num").textContent = a.number;
      const kind = { pin:"핀", region:"영역", stroke:"자유선" }[a.type];
      card.querySelector(".coord").textContent = window.feedback.coordinates(a) + " · " + kind;
      const del = card.querySelector(".del");
      del.setAttribute("aria-label", a.number + "번 피드백 삭제");
      del.onclick = () => remove(a.id);
      const textarea = card.querySelector("textarea");
      textarea.id = "memo-" + a.id;
      textarea.setAttribute("aria-label", a.number + "번 메모");
      textarea.value = a.memo;
      textarea.onpointerdown = () => { autoMemo = null; };
      textarea.oninput = () => {
        editText(textarea, list[index].memo, text => {
          list[index] = {...list[index], memo:text};
        });
      };
      textarea.onfocus = () => markSelected(a.id);
      card.onclick = e => {
        if (del.contains(e.target)) return;
        markSelected(a.id);
        const point = a.point || a.points[0];
        const x = canvas.offsetWidth * point.x, y = canvas.offsetHeight * point.y;
        const rect = canvas.getBoundingClientRect(), bounds = viewport.getBoundingClientRect();
        if (rect.left+x < bounds.left+16 || rect.left+x > bounds.right-16 ||
            rect.top+y < bounds.top+16 || rect.top+y > bounds.bottom-16)
          viewport.scrollBy(rect.left+x-bounds.left-bounds.width/2, rect.top+y-bounds.top-bounds.height/2);
      };
      return card;
    }));
  }
  function pos(e) {
    const r = canvas.getBoundingClientRect();
    return {
      x: draw.clamp((e.clientX - r.left) / r.width, 0, 1),
      y: draw.clamp((e.clientY - r.top) / r.height, 0, 1),
    };
  }
  function make(s, point, region) {
    const next = s.nextNumber || s.annotations.reduce((m,a) => Math.max(m,a.number),0)+1;
    s.nextNumber = next + 1;
    const common={id:crypto.randomUUID(),memo:"",number:next};
    return region?{...common,type:"region",points:region}:{...common,type:"pin",point};
  }
  function badgeAt(e) {
    const s = screen();
    const {width,height}=canvas.getBoundingClientRect();
    return s && width && height && draw.hitBadge(s.annotations,pos(e),width,height,{display:true});
  }
  const moved = (e,g) => Math.hypot(e.clientX-g.clientX,e.clientY-g.clientY)>=4;
  function regionBetween(start,end) {
    const {width,height}=canvas.getBoundingClientRect();
    if(Math.abs(end.x-start.x)*width<4||Math.abs(end.y-start.y)*height<4)return null;
    return [{x:Math.min(start.x,end.x),y:Math.min(start.y,end.y)},
      {x:Math.max(start.x,end.x),y:Math.max(start.y,end.y)}];
  }
  canvas.onpointerdown = (e) => {
    if (mode !== "edit" || waiting || !image || e.button !== 0 || gesture || spaceHeld || pan) return;
    const start = pos(e);
    const hit = badgeAt(e) || screen().annotations.findLast(a =>
      a.type === "region" && start.x >= a.points[0].x && start.x <= a.points[1].x &&
      start.y >= a.points[0].y && start.y <= a.points[1].y);
    gesture = { pointer:e.pointerId, start, clientX:e.clientX, clientY:e.clientY, original:hit, draft:hit, replace:!!hit };
    canvas.setPointerCapture(e.pointerId);
    if (hit) markSelected(hit.id);
  };
  canvas.onpointermove = (e) => {
    if (!gesture || gesture.pointer !== e.pointerId) return;
    const p=pos(e),g=gesture;
    if(g.original)g.draft=moved(e,g)?draw.translate(g.original,p.x-g.start.x,p.y-g.start.y):g.original;
    else g.region=regionBetween(g.start,p);
    paint();
  };
  canvas.onpointerup = (e) => {
    if (!gesture || gesture.pointer !== e.pointerId) return;
    const g=gesture,s=screen(),p=pos(e);
    gesture=null;
    if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
    if(g.original) {
      if(moved(e,g)) {
        const draft=draw.translate(g.original,p.x-g.start.x,p.y-g.start.y);
        checkpoint();
        s.annotations[s.annotations.indexOf(g.original)] = draft;
        setRevision();
        renderNotes();
      }
      focusMemo(g.original.id, moved(e,g));
      paint();return;
    }
    const region=regionBetween(g.start,p);
    if(!region&&moved(e,g)){paint();return;}
    if(s.annotations.length>=10000){notify("한 화면에 메모를 10,000개까지 추가할 수 있습니다.");paint();return;}
    checkpoint();
    const a=make(s,p,region);s.annotations.push(a);selected=a.id;setRevision();renderNotes();paint();focusMemo(a.id,true);
  };
  canvas.onpointercancel = canvas.onlostpointercapture = () => {
    if(!gesture)return;
    gesture=null;paint();
  };
  canvas.oncontextmenu = (e) => {
    e.preventDefault();
    if(mode==="edit"&&!waiting&&!gesture&&!spaceHeld&&!pan&&image){const hit=badgeAt(e);if(hit)remove(hit.id);}
  };
  canvas.onkeydown = (e) => {
    if(mode==="edit"&&selected&&(e.key==="Delete"||e.key==="Backspace")){e.preventDefault();remove(selected);}
  };
  const saveDialog=$("saveDialog");
  const saveFields=[$("saveName"),$("saveWhere"),$("saveCancel"),$("saveConfirm")];
  let dialogBusy=false;
  function dialogLock(locked) {
    dialogBusy=locked;
    saveFields.forEach((field)=>field.disabled=locked);
  }
  function saveError(error) {
    $("saveError").textContent=error?.message||"저장하지 못했습니다.";
    $("saveError").hidden=false;
  }
  $("save").onclick = () => action("저장 위치 확인 중…", async () => {
    if (!project || saveDialog.open) return;
    const parent = await value(af.saveDefaults());
    $("saveParent").textContent=parent;
    const stem=project.source.name.replace(/\.[^.]+$/,"").replace(/[<>:"/\\|?*]/g,"_").slice(0,60).trim();
    $("saveName").value=(stem||"작업")+" 피드백";
    $("saveError").hidden=true;
    saveDialog.showModal();
    $("saveName").select();
  });
  $("saveCancel").onclick=()=>saveDialog.close();
  saveDialog.addEventListener("cancel",e=>{if(dialogBusy)e.preventDefault();});
  $("saveWhere").onclick=async ()=>{
    if(dialogBusy)return;
    dialogLock(true);
    try {
      const folder=await value(af.chooseSaveFolder());
      if(folder)$("saveParent").textContent=folder;
    } catch(e){saveError(e);}
    finally {dialogLock(false);}
  };
  $("saveForm").onsubmit=async (e)=>{
    e.preventDefault();
    if(dialogBusy)return;
    const name=$("saveName").value;
    dialogLock(true);
    $("saveError").hidden=true;
    try {
      const savingProject=project, revision=editRevision;
      const snapshot=structuredClone(savingProject);
      const screens=window.feedback.exportScreens(snapshot);
      const exportImage=await window.feedbackJpg.exporter(snapshot,screens);
      const output=[];
      for(const s of screens){
        const source=new Image(),out=document.createElement("canvas");
        try {
          source.src=s.png;await source.decode();
          out.width=s.width;out.height=s.height;
          draw.paint(out,source,s.annotations);
          output.push(exportImage(s,out,out.toDataURL("image/png")));
        } catch(error) {
          const label=window.feedback.isSlideDeck(snapshot.source.kind)?"슬라이드 "+s.slide:"화면 "+(snapshot.screens.indexOf(s)+1);
          throw new Error(label+": "+error.message);
        } finally {
          out.width=out.height=1;
          source.src="";
        }
      }
      const {folder,copied,skipped}=await value(af.save(snapshot,output,name));
      if(project===savingProject && revision===editRevision)markSaved();
      saveDialog.close();
      const status=copied?"폴더 경로 복사됨":"폴더 경로를 복사하지 못했습니다";
      if(skipped.length){
        const details=skipped.slice(0,3).join(", ")+(skipped.length>3?" 외 "+(skipped.length-3)+"장":"");
        notify("기본 파일 저장 완료 · 합성 JPG "+skipped.length+"장 제외 ("+details+") · "+status+" · "+folder,10000);
      }else notify("저장 완료 · "+status+" · "+folder,2000);
    }catch(e){saveError(e);}
    finally {dialogLock(false);if(saveDialog.open)$("saveName").focus();}
  };
})();
