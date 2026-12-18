"use strict";
const fs=require("node:fs/promises");
const path=require("node:path");
const {randomUUID}=require("node:crypto");
const {check,validate,pngData,jpegData,MAX_BYTES,localPath}=require("./model");
const {coordinates,exportScreens,isSlideDeck}=require("../renderer/feedback");
const escape=(text)=>text.replace(/[\u0000-\u001f\u007f]/g," ").replace(/[\\\x60*_{}\[\]<>()#+\-.!|~&]/g,"\\$&");
function bundleName(value) {
  check(typeof value==="string", "저장 이름을 입력해 주세요.");
  const name=value.trim();
  check(name.length>0&&name.length<=80, "저장 이름은 1~80자로 입력해 주세요.");
  check(!/[<>:"/\\|?*\u0000-\u001f]/.test(name)&&!name.endsWith(".")
    &&! /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(name),
      "이 이름으로 저장할 수 없습니다. 경로 기호나 Windows 예약 이름을 빼 주세요.");
  return name;
}
async function ensureAvailable(out) {
  let entry;
  try { entry=await fs.lstat(out); }
  catch(e) { if(e.code!=="ENOENT")throw e; }
  check(!entry, "같은 이름으로 저장된 항목이 있습니다. 다른 이름을 입력해 주세요.");
}
function location(annotation, width, height) {
  const clamp=(v,max)=>Math.min(max-1,Math.max(0,v));
  if(annotation.type==="pin"){
    const {x,y}=annotation.point;
    return '점 (x='+clamp(Math.round(x*width),width)+', y='+clamp(Math.round(y*height),height)+')';
  }
  const points=annotation.points;
  const xs=points.map(p=>p.x*width),ys=points.map(p=>p.y*height);
  const x1=clamp(Math.floor(Math.min(...xs)),width),y1=clamp(Math.floor(Math.min(...ys)),height);
  const x2=Math.max(x1,clamp(Math.ceil(Math.max(...xs))-1,width));
  const y2=Math.max(y1,clamp(Math.ceil(Math.max(...ys))-1,height));
  const kind=annotation.type==="region"?"영역":"자유선 범위";
  return kind+' (x='+x1+'~'+x2+', y='+y1+'~'+y2+')';
}
function memoText(text){
  return text.split(/\r\n?|\n/).map(escape).join("\n    ");
}
const jpgIssues = new Map([
  ["font", "글꼴 로드 실패"], ["size", "크기 초과"],
  ["budget", "용량 초과"], ["render", "이미지 생성 실패"],
]);

// Optional outputs must never consume space reserved for the existing bundle.
async function writeFeedbackImages(temp, pending, decode, remaining) {
  const skipped = [];
  for (const {item, file, label} of pending) {
    if (!item.feedbackJpg) {
      skipped.push(label + " " + (jpgIssues.get(item.jpgIssue) || "이미지 누락"));
      continue;
    }
    let jpg;
    try {
      const image = item.feedbackJpg;
      jpg = jpegData(image);
      if (jpg.length > remaining) {
        skipped.push(label + " 용량 초과");
        continue;
      }
      if (decode) decode(jpg, image.width, image.height);
    } catch {
      skipped.push(label + " 이미지 검증 실패");
      continue;
    }
    const target = path.join(temp, file);
    try {
      await fs.writeFile(target, jpg, {flag:"wx"});
      remaining -= jpg.length;
    } catch (error) {
      // A short write may have left a corrupt file. Never publish it.
      if (error.code === "EEXIST") throw error;
      await fs.rm(target, {force:true});
      skipped.push(label + " 파일 쓰기 실패");
    }
  }
  return skipped;
}
async function writeBundle(parent,project,images,decode,name,originalFile) {
  check(localPath(parent),"로컬 저장 위치를 선택해 주세요.");
  validate(project);
  const marked=exportScreens(project);
  check(Array.isArray(images)&&images.length===marked.length,"저장할 번호 이미지가 일치하지 않습니다.");
  const map=new Map();
  const ids=new Set(marked.map(s=>s.id));
  for(const a of images){
    check(a&&ids.has(a.screenId)&&!map.has(a.screenId),"저장할 번호 이미지의 식별자가 일치하지 않거나 중복됐습니다.");
    map.set(a.screenId,a);
  }
  const clean={...project,source:{name:project.source.name,kind:project.source.kind,address:project.source.address}};
  const json=JSON.stringify(clean);
  let bytes=Buffer.byteLength(json);
  check(bytes<=MAX_BYTES,"프로젝트 용량이 200MB를 초과했습니다.");
  const id=randomUUID(),temp=path.join(parent,".memo-"+id);
  const out=path.join(parent,name===undefined?"memo-"+id:bundleName(name));
  await ensureAvailable(out);
  const pending=[];
  let skipped;
  await fs.mkdir(temp);
  try{
    await fs.writeFile(path.join(temp,"project.afreview"),json,{flag:"wx"});
    const md=[
      "# AI 수정 요청", "",
      "원본 작업: "+escape(path.basename(project.source.name)), "",
      "표시 없는 원본 화면을 수정하세요. 번호 표시 이미지는 대상 확인용이며, 번호나 윤곽선을 결과물에 옮기지 마세요.",
      "각 화면의 메모를 해당 번호와 위치에 맞춰 적용하고, 요청하지 않은 부분은 유지하세요.",
      "좌표는 원본 왼쪽 위 기준입니다. 영역의 백분율은 시작점과 너비 × 높이입니다.",
      "",
    ];
    if (originalFile) {
      const {name, bytes:original} = originalFile;
      check(path.basename(name) === name && /\.(png|jpe?g|html?|md)$/i.test(name), "원본 이름을 확인해 주세요.");
      bytes += original.length;
      check(bytes <= MAX_BYTES, "저장본 용량이 200MB를 초과했습니다.");
      await fs.mkdir(path.join(temp,"original"));
      await fs.writeFile(path.join(temp,"original",name),original,{flag:"wx"});
      md.push("원본 파일: original/"+escape(name), "");
    }
    if (project.source.address) {
      const address = project.source.address;
      const fence = "`".repeat(1 + Math.max(0, ...(address.match(/`+/g) || []).map(s => s.length)));
      md.push("출처 주소: "+fence+" "+address+" "+fence, "");
    }
    if (project.overall?.trim()) md.push("## 전체 지시", "", memoText(project.overall.trim()), "");
    for(const [i,s] of marked.entries()){
      const item=map.get(s.id);
      const png=pngData(item.png,s.width,s.height);
      const original=pngData(s.png,s.width,s.height);
      bytes+=png.length+original.length;
      check(bytes<=MAX_BYTES,"저장본 용량이 200MB를 초과했습니다.");
      if(decode){decode(png,s.width,s.height);decode(original,s.width,s.height);}
      const suffix=String(i+1).padStart(3,"0")+".png";
      const slide = isSlideDeck(project.source.kind) ? String(s.slide).padStart(2,"0") : null;
      const f = slide ? "slide-"+slide+".png" : "screen-"+suffix;
      const originalFile = slide ? "original-slide-"+slide+".png" : "original-"+suffix;
      await fs.writeFile(path.join(temp,originalFile),original,{flag:"wx"});
      await fs.writeFile(path.join(temp,f),png,{flag:"wx"});
      const feedbackFile=slide?"feedback-slide-"+slide+".jpg":"feedback-"+String(i+1).padStart(3,"0")+".jpg";
      pending.push({item, file:feedbackFile, label:slide?"슬라이드 "+s.slide:"화면 "+(i+1)});
      md.push("## "+(slide ? s.slide+"페이지 · " : "")+escape(s.label),"","- [표시 없는 원본 화면]("+originalFile+")",
        "- [번호 표시 이미지]("+f+")","- 해상도: "+s.width+" × "+s.height+" px","");
      for(const a of s.annotations){
        md.push("- **#"+a.number+"**");
        if (a.target?.trim()) md.push("  - 수정 대상: "+escape(a.target.trim()));
        md.push("  - 위치: "+location(a,s.width,s.height)+" · "+coordinates(a),
          "  - 변경 요청: "+(a.memo.trim()?memoText(a.memo):"(미입력)"));
      }
      md.push("");
    }
    const markdown=md.join("\n");
    await fs.writeFile(path.join(temp,"feedback.md"),markdown,{flag:"wx"});
    // Preserve the legacy limit for required files. Include the Markdown
    // when determining the space available for additional JPEGs.
    skipped=await writeFeedbackImages(temp,pending,decode,MAX_BYTES-bytes-Buffer.byteLength(markdown));
    await ensureAvailable(out);
    await fs.rename(temp,out);
  }catch(e){
    await fs.rm(temp,{recursive:true,force:true}).catch(()=>{});
    throw e;
  }
  return {folder:out,skipped};
}
module.exports={writeBundle};
