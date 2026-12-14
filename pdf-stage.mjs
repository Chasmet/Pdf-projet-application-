// All geometry is in the rotated PDF.js viewport at scale 1. The camera alone
// translates those coordinates into CSS pixels. It never mutates the document.
export const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const distance = (a,b) => Math.hypot(a.x-b.x, a.y-b.y);
const mid = (a,b) => ({x:(a.x+b.x)/2, y:(a.y+b.y)/2});

export function createStage(ui, actions) {
  const stage = ui.Stage, pointers = new Map();
  let w=0, h=0, width=0, height=0, zoom=1, scale=1, x=0, y=0;
  let gesture, lastTap, fitPage=false;
  const center = () => ({x:width/2, y:height/2});
  const toPage = p => ({x:(p.x-x)/scale,y:(p.y-y)/scale});
  const local = e => {
    const r=stage.getBoundingClientRect();
    return {x:e.clientX-r.left,y:e.clientY-r.top};
  };
  const fitWidth = () => Math.min((width-16)/w, 1100/w);
  const limit = (offset, paper, space) => paper<=space ? (space-paper)/2 : clamp(offset,space-paper,0);
  function layout() {
    x=limit(x,w*scale,width);
    y=limit(y,h*scale,height);
    Object.assign(ui.Paper.style, {
      width:w*scale+'px',height:h*scale+'px',transform:`translate(${x}px,${y}px)`
    });
    ui.Zoom.textContent=Math.round(zoom*100)+' %';
    ui.Minus.disabled=zoom<=.25;
    ui.Plus.disabled=zoom>=6;
    actions.layout(scale);
  }
  function magnify(value, anchor=center(), target=anchor) {
    if (!w) return;
    fitPage=false;
    const at=toPage(anchor);
    zoom=clamp(value,.25,6);
    scale=zoom*fitWidth();
    x=target.x-at.x*scale;
    y=target.y-at.y*scale;
    layout();
  }
  function fit() {
    if(!w) return;
    const ratio=(height-16)/h/fitWidth();
    magnify(Math.min(1,ratio));
    fitPage=true;
  }
  function measure() {
    if (!stage.clientWidth || !stage.clientHeight) return;
    const old=center();
    width=stage.clientWidth;
    height=stage.clientHeight;
    if(w) fitPage ? fit() : magnify(zoom,old,center());
  }
  new ResizeObserver(measure).observe(stage);
  ui.Fit.onclick=fit;
  ui.Zoom.onclick=()=>magnify(1);
  ui.Plus.onclick=()=>magnify(zoom*1.25);
  ui.Minus.onclick=()=>magnify(zoom/1.25);
  stage.onwheel=e=>{
    if(!w) return;
    e.preventDefault();
    if(e.ctrlKey||e.metaKey) magnify(zoom*Math.exp(-e.deltaY*.005),local(e));
    else { x-=e.deltaX; y-=e.deltaY; layout(); }
  };
  function reset() {
    pointers.clear();
    gesture=lastTap=null;
    w=h=0;
  }
  function begin(viewport) {
    reset();
    measure();
    w=viewport.width;
    h=viewport.height;
    zoom=1; fitPage=false;
    scale=fitWidth();
    x=(width-w*scale)/2; y=8;
    layout();
  }
  stage.addEventListener('touchstart',e=>e.preventDefault(),{passive:false});
  stage.onpointerdown=e=>{
    if(!w || actions.busy() || e.button!==0 || pointers.size>=2) return;
    stage.setPointerCapture(e.pointerId);
    const p=local(e);
    pointers.set(e.pointerId,p);
    if(pointers.size===2) {
      // A second finger always takes over the camera, including on a selection.
      if(gesture?.drag) actions.cancel();
      lastTap=null;
      gesture={pinch:true};
      return;
    }
    const hit=actions.hit(toPage(p),scale);
    gesture={start:p,x,y,hit,moved:false};
  };
  stage.onpointermove=e=>{
    if(!pointers.has(e.pointerId)) return;
    const p=local(e), g=gesture;
    if(pointers.size===2) {
      const [a,b]=pointers.values();
      pointers.set(e.pointerId,p);
      const [c,d]=pointers.values();
      magnify(zoom*distance(c,d)/Math.max(1,distance(a,b)),mid(a,b),mid(c,d));
      return;
    }
    pointers.set(e.pointerId,p);
    if(g.pinch) return;
    if(!g.moved && distance(g.start,p)<4) return;
    g.moved=true;
    lastTap=null;
    const dx=p.x-g.start.x, dy=p.y-g.start.y;
    if(g.hit) {
      if(!g.drag) { actions.start(g.hit); g.drag=true; }
      actions.drag(g.hit,dx/scale,dy/scale);
    } else {
      x=g.x+dx; y=g.y+dy;
      layout();
    }
  };
  function finish(e) {
    if(!pointers.delete(e.pointerId)) return;
    const g=gesture;
    if(g.drag) {
      if(e.type==='pointerup') actions.commit();
      else actions.cancel();
    } else if(!g.pinch && !g.moved && e.type==='pointerup') {
      const p=local(e);
      if(!g.hit && lastTap && performance.now()-lastTap.time<320 && distance(lastTap,p)<28) {
        magnify(zoom>1.1?1:2.5,p);
        lastTap=null;
      } else {
        actions.select(g.hit?.item);
        lastTap=g.hit?null:{...p,time:performance.now()};
      }
    }
    if(!pointers.size) gesture=null;
  }
  stage.onpointerup=stage.onpointercancel=stage.onlostpointercapture=finish;
  return {begin,reset,center:()=>toPage(center()),scale:()=>scale,busy:()=>pointers.size>0};
}
