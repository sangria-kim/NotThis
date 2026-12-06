"use strict";
const fs=require("node:fs/promises");
const path=require("node:path");
const {randomUUID}=require("node:crypto");
const {check,validate,pngData,MAX_BYTES,localPath}=require("./model");
const escape=(text)=>text.replace(/[\u0000-\u001f\u007f]/g," ").replace(/[\\\x60*_{}\[\]<>()#+\-.!|~&]/g,"\\$&");
async function writeBundle(parent,project,images,decode) {
  check(localPath(parent),"로컬 저장 위치를 선택해 주세요.");
  validate(project);
  const marked=project.screens.filter(s=>s.annotations.length);
  check(Array.isArray(images)&&images.length===marked.length,"저장할 번호 이미지가 일치하지 않습니다.");
  const map=new Map();
  for(const a of images){
    check(a&&typeof a.screenId==="string"&&!map.has(a.screenId),"저장할 번호 이미지가 중복됐습니다.");
    map.set(a.screenId,a.png);
  }
  const clean={...project,source:{name:project.source.name,kind:project.source.kind}};
  const json=JSON.stringify(clean);
  let bytes=Buffer.byteLength(json);
  check(bytes<=MAX_BYTES,"프로젝트 용량이 200MB를 초과했습니다.");
  const id=randomUUID(),temp=path.join(parent,".memo-"+id);
  const out=path.join(parent,"memo-"+id);
  await fs.mkdir(temp);
  try{
    await fs.writeFile(path.join(temp,"project.afreview"),json,{flag:"wx"});
    const md=["# 메모","", "원본: "+escape(path.basename(project.source.name)), ""];
    for(const [i,s] of marked.entries()){
      const png=pngData(map.get(s.id),s.width,s.height);
      bytes+=png.length;
      check(bytes<=MAX_BYTES,"저장본 용량이 200MB를 초과했습니다.");
      if(decode)decode(png,s.width,s.height);
      const f="screen-"+String(i+1).padStart(3,"0")+".png";
      await fs.writeFile(path.join(temp,f),png,{flag:"wx"});
      md.push("## "+escape(s.label),"","[번호 표시 이미지]("+f+")","");
      for(const a of s.annotations)md.push("- **#"+a.number+"** · "+escape(a.memo||"(메모 없음)"));
      md.push("");
    }
    await fs.writeFile(path.join(temp,"feedback.md"),md.join("\n"),{flag:"wx"});
    await fs.rename(temp,out);
  }catch(e){
    await fs.rm(temp,{recursive:true,force:true}).catch(()=>{});
    throw e;
  }
  return out;
}
module.exports={writeBundle};
