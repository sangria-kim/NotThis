"use strict";
((root)=>{
  function blocks(text) {
    let fence=null;
    return text.split(/\r\n?|\n/).flatMap((line)=>{
      const f=line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
      if(f&&!fence){fence=f[1];return [];}
      if(f&&fence&&f[1][0]===fence[0]&&f[1].length>=fence.length&&!f[2].trim()){fence=null;return [];}
      if(fence)return [{kind:"code",text:line.replaceAll("\t","    ")}];
      const h=line.match(/^\s{0,3}#{1,6}\s+(.*)$/);
      if(h)return [{kind:"heading",text:h[1]}];
      const l=line.match(/^\s{0,3}[-+*]\s+(.*)$/);
      if(l)return [{kind:"list",text:"• "+l[1]}];
      const q=line.match(/^\s{0,3}>\s?(.*)$/);
      if(q)return [{kind:"quote",text:q[1]}];
      return [{kind:"text",text:line}];
    });
  }
  function screens(text) {
    const c=document.createElement("canvas");c.width=1100;c.height=1420;
    const ctx=c.getContext("2d"),result=[];
    let y=55;
    function clear(){ctx.fillStyle="white";ctx.fillRect(0,0,c.width,c.height);}
    function finish(){
      if(result.length>=60)throw new Error("Markdown은 최대 60쪽까지 열 수 있습니다.");
      result.push({id:crypto.randomUUID(),label:"Markdown "+(result.length+1)+"쪽",width:c.width,height:c.height,png:c.toDataURL("image/png"),annotations:[]});
      clear();y=55;
    }
    clear();
    for(const {kind,text:value} of blocks(text)){
      const font=kind==="heading"?'bold 31px system-ui':kind==="code"?'22px Consolas, monospace':'23px system-ui';
      ctx.font=font;
      const lineHeight=kind==="heading"?44:33;
      const x=kind==="text"||kind==="heading"?60:76;
      let line="";
      function draw(row){
        if(y+lineHeight>c.height-55)finish();
        ctx.font=font;
        if(kind==="code"||kind==="quote"){
          ctx.fillStyle=kind==="code"?"#f1f5f9":"#cbd5e1";
          ctx.fillRect(60,y,kind==="code"?980:4,lineHeight);
        }
        ctx.fillStyle=kind==="quote"?"#475569":"#17212b";ctx.textBaseline="top";
        ctx.fillText(row,x,y+4);y+=lineHeight;
      }
      for(const ch of value){
        if(line&&ctx.measureText(line+ch).width>c.width-x-60){draw(line);line="";}
        line+=ch;
      }
      draw(line);
    }
    finish();return result;
  }
  if(typeof module!=="undefined")module.exports={blocks};
  else root.markdownScreens=screens;
})(globalThis);
