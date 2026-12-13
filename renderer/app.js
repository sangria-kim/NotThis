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
  let gesture = null,
    loadKey = 0,
    toastTimer = null;
  let spaceHeld = false, pan = null, wheelDelta = 0;
  const screen = () => project?.screens.find((s) => s.id === project.activeId);
  function notify(msg, duration = 4500) {
    clearTimeout(toastTimer);
    $("toastText").textContent = msg;
    $("toast").hidden = false;
    if (duration > 0) toastTimer = setTimeout(() => ($("toast").hidden = true), duration);
  }
  function dirty(val) {
    changed = val;
    af.dirty(val);
    syncHeader();
  }
  function syncHeader() {
    $("stateLabel").textContent = changed ? "저장되지 않은 변경 사항" : "";
    $("save").disabled = !project;
  }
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
      notify(e.message, 0);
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
    if (mode !== "home") {
      layout();
      paint();
    }
  }
  function layout() {
    const s = screen();
    if (!s || mode === "home") return;
    const fit = Math.min(
      (viewport.offsetWidth - 36) / s.width,
      (viewport.offsetHeight - 36) / s.height,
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
  const zoomControl = $("zoom");
  function setZoom(next, x, y) {
    const bounded = Math.min(Number(zoomControl.max), Math.max(Number(zoomControl.min), next));
    if (zoom === bounded || !image) return;
    const before = canvas.getBoundingClientRect();
    const u = draw.clamp((x - before.left) / before.width, 0, 1);
    const v = draw.clamp((y - before.top) / before.height, 0, 1);
    const anchorX = before.left + u * before.width;
    const anchorY = before.top + v * before.height;
    zoom = bounded;
    zoomControl.value = String(zoom);
    layout();
    const after = canvas.getBoundingClientRect();
    viewport.scrollLeft += after.left + u * after.width - anchorX;
    viewport.scrollTop += after.top + v * after.height - anchorY;
  }
  zoomControl.oninput = () => {
    const r = viewport.getBoundingClientRect();
    setZoom(Number(zoomControl.value), r.left + viewport.clientWidth / 2, r.top + viewport.clientHeight / 2);
    wheelDelta = 0;
  };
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
  window.addEventListener("keydown", (e) => {
    if (e.code !== "Space" || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey
      || e.defaultPrevented || $("saveDialog").open || mode !== "edit" || waiting || !image || gesture
      || (e.target instanceof Element && (e.target.isContentEditable ||
        e.target.closest("input,textarea,select,button,a,[role=button]")))) return;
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
  async function showScreen() {
    const s = screen(),
      key = ++loadKey,
      nextImage = new Image();
    nextImage.src = s.png;
    await nextImage.decode();
    if (key !== loadKey) return;
    image = nextImage;
    selected = null;
    gesture = null;
    resetHand();
    wheelDelta = 0;
    canvas.classList.remove("over-badge");
    viewport.scrollTo(0, 0);
    zoom = 1;
    $("zoom").value = "1";
    $("dims").textContent = s.width + " × " + s.height + " px";
    $("screenSelect").value = s.id;
    for (const page of $("slidePages").children) {
      if (page.dataset.screenId === s.id) page.setAttribute("aria-current", "page");
      else page.removeAttribute("aria-current");
    }
    layout();
    renderNotes();
    paint();
  }
  async function accept(result) {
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
    image = null;
    dirty(false);
    $("toast").hidden = true;
    $("fileName").textContent = p.source.name;
    $("kind").textContent = {
      image: "이미지",
      html: "HTML 캡처",
      pptx: "PowerPoint",
      markdown: "Markdown",
    }[p.source.kind];
    $("screenSelect").replaceChildren(
      ...p.screens.map((s) => new Option(s.label, s.id)),
    );
    const isSlides = p.source.kind === "pptx";
    $("screenPicker").hidden = isSlides || p.screens.length === 1;
    $("slideRail").hidden = !isSlides;
    $("workgrid").classList.toggle("with-slides", isSlides);
    $("slideCount").textContent = isSlides ? p.screens.length : "";
    $("slidePages").replaceChildren(...(isSlides ? p.screens.map((s) => {
      const page = document.createElement("button");
      page.type = "button";
      page.dataset.screenId = s.id;
      const thumb = new Image();
      thumb.src = s.png;
      thumb.alt = "";
      thumb.loading = "lazy";
      thumb.decoding = "async";
      const label = document.createElement("span");
      label.textContent = s.label;
      page.append(thumb, label);
      return page;
    }) : []));
    show("edit");
    await showScreen();
    requestAnimationFrame(() => { if (!waiting) canvas.focus({preventScroll:true}); });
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
  $("choose").onclick = () => action("파일 여는 중…", async () => open(await value(af.choose())));
  $("filePath").addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    const file=e.currentTarget.value.trim();
    if(file) action("파일 여는 중…", () => open(file));
  });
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
  function selectScreen(id) {
    if (!project || id === project.activeId || !project.screens.some((s) => s.id === id)) return;
    return action("화면 여는 중…", async () => {
      project.activeId = id;
      await showScreen();
      if (mode === "edit") dirty(true);
    });
  }
  $("screenSelect").onchange = (e) => selectScreen(e.target.value);
  $("slidePages").onclick = (e) => {
    const page = e.target.closest("button[data-screen-id]");
    if (page) selectScreen(page.dataset.screenId);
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
    dirty(true);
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
    if (!list.length) {
      const p = document.createElement("p");
      p.className = "empty";
      p.textContent =
        "화면을 클릭하면 여기에 메모를 쓸 수 있어요.";
      box.append(p);
      return;
    }
    for (const a of list) {
      const card = document.createElement("section");
      card.className = "card" + (a.id === selected ? " active" : "");
      card.dataset.id = a.id;
      const num = document.createElement("span");
      num.className = "badge";
      num.textContent = a.number;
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
      card.append(num,textarea);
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
  let sequenceByScreen = new WeakMap();
  function make(s, point, region) {
    const next = sequenceByScreen.get(s) ?? (s.nextNumber || s.annotations.reduce((m,a) => Math.max(m,a.number),0)+1);
    s.nextNumber = next + 1;
    sequenceByScreen.set(s, next + 1);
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
    const hit = badgeAt(e);
    gesture = { pointer:e.pointerId, start:pos(e), clientX:e.clientX, clientY:e.clientY, original:hit, draft:hit, replace:!!hit };
    canvas.setPointerCapture(e.pointerId);
    if (hit) markSelected(hit.id);
  };
  canvas.onpointermove = (e) => {
    canvas.classList.toggle("over-badge", !!(gesture?.original || badgeAt(e)));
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
        s.annotations=s.annotations.map(a=>a.id===draft.id?draft:a);dirty(true);
      }
      paint();return;
    }
    const region=regionBetween(g.start,p);
    if(!region&&moved(e,g)){paint();return;}
    if(s.annotations.length>=10000){notify("한 화면에 메모를 10,000개까지 추가할 수 있습니다.");paint();return;}
    const a=make(s,p,region);s.annotations.push(a);selected=a.id;dirty(true);renderNotes();paint();focusMemo(a.id);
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
    const stem=project.source.name.replace(/\.[^.]+$/,"").slice(0,60).trim();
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
      const output=[];
      for(const s of project.screens.filter(s=>s.annotations.length)){
        const source=new Image();source.src=s.png;await source.decode();
        const out=document.createElement("canvas");out.width=s.width;out.height=s.height;
        draw.paint(out,source,s.annotations);
        output.push({screenId:s.id,png:out.toDataURL("image/png")});
      }
      const {folder,copied}=await value(af.save(project,output,name));
      dirty(false);
      saveDialog.close();
      notify("저장 완료 · "+(copied?"폴더 경로 복사됨":"폴더 경로를 복사하지 못했습니다")+" · "+folder,2000);
    }catch(e){saveError(e);}
    finally {dialogLock(false);if(saveDialog.open)$("saveName").focus();}
  };
})();
