import {clamp} from './pdf-stage.mjs';

export function createPad(ui, accept) {
  const pad=ui.Pad, ctx=pad.getContext('2d');
  let strokes=[], pointer=null, width=0, height=0, frame;
  function show() {
    cancelAnimationFrame(frame);
    ctx.clearRect(0,0,width,height);
    ctx.strokeStyle='#10254d';
    ctx.lineWidth=2.6;
    ctx.lineCap=ctx.lineJoin='round';
    for(const line of strokes) {
      ctx.beginPath();
      ctx.moveTo(...line[0]);
      for(const p of line) ctx.lineTo(...p);
      ctx.stroke();
    }
    ui.PadHint.hidden=!!strokes.length;
    ui.PadClear.disabled=ui.PadUndo.disabled=!strokes.length;
    ui.PadConfirm.disabled=pointer!==null || !strokes.some(s=>s.length>1);
  }
  function resize() {
    const w=pad.clientWidth, h=pad.clientHeight;
    if(!w||!h) return;
    if(width && (width!==w || height!==h)) {
      const k=Math.min(w/width,h/height);
      strokes=strokes.map(line=>line.map(([x,y])=>[(w-width*k)/2+x*k,(h-height*k)/2+y*k]));
    }
    const ratio=Math.min(devicePixelRatio||1,3);
    width=w; height=h;
    pad.width=Math.round(width*ratio);
    pad.height=Math.round(height*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    show();
  }
  new ResizeObserver(resize).observe(pad);
  function sample(e) {
    const rect=pad.getBoundingClientRect(), line=strokes.at(-1);
    const events=e.getCoalescedEvents?.() || [];
    for(const v of [...events,e]) {
      const x=clamp(v.clientX-rect.left,0,width);
      const y=clamp(v.clientY-rect.top,0,height);
      const last=line.at(-1);
      if(!last || Math.hypot(last[0]-x,last[1]-y)>.45) line.push([x,y]);
    }
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(show);
  }
  pad.addEventListener('touchstart',e=>e.preventDefault(),{passive:false});
  pad.onpointerdown=e=>{
    if(pointer!==null || e.button!==0) return;
    pointer=e.pointerId;
    pad.setPointerCapture(pointer);
    strokes.push([]);
    sample(e);
  };
  pad.onpointermove=e=>{if(pointer===e.pointerId)sample(e);};
  pad.onpointerup=pad.onpointercancel=pad.onlostpointercapture=e=>{
    if(pointer!==e.pointerId) return;
    if(e.type==='pointerup') sample(e);
    pointer=null;
    show();
  };
  ui.PadUndo.onclick=()=>{if(pointer===null){strokes.pop();show();}};
  ui.PadClear.onclick=()=>{pointer=null;strokes=[];show();};
  ui.PadCancel.onclick=()=>ui.Signature.close();
  ui.Signature.onclose=()=>{pointer=null;strokes=[];show();};
  ui.PadConfirm.onclick=()=>{
    if(pointer!==null || ui.PadConfirm.disabled) return;
    let left=width, top=height, right=0, bottom=0;
    for(const line of strokes) for(const [x,y] of line) {
      left=Math.min(x,left); top=Math.min(y,top);
      right=Math.max(x,right); bottom=Math.max(y,bottom);
    }
    const w=Math.max(2,right-left), h=Math.max(2,bottom-top);
    const shape=strokes.map(line=>line.map(([x,y])=>[(x-left)/w,(y-top)/h]));
    ui.Signature.close();
    accept({shape,ratio:w/h});
  };
  return previous=>{
    pointer=null;
    strokes=[];
    ui.Signature.showModal();
    resize();
    if(previous) {
      const w=Math.min(width*.8,height*.75*previous.ratio),h=w/previous.ratio;
      strokes=previous.shape.map(line=>line.map(([x,y])=>[(width-w)/2+x*w,(height-h)/2+y*h]));
      show();
    }
  };
}
