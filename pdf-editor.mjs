import {createStage,clamp} from './pdf-stage.mjs';
import {createPad} from './pdf-pad.mjs';
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/';
const ui=Object.fromEntries([...document.querySelectorAll('#pdfEditor [id^="edit"]')].map(n=>[n.id.slice(4),n]));
const ns='http://www.w3.org/2000/svg', ink='#10254d';
let source,viewDoc,name,active,pdfjsPromise,resultURL,signature,selected,editing,dragStart;
let loading=false,saving=false,pageNumber=1,annotations=[],past=[],future=[];
const busy=()=>loading||saving||!active;
const blocked=()=>busy()||camera.busy();
const current=()=>annotations.filter(a=>a.page===pageNumber);
const hint='Pince pour zoomer ou touche deux fois la page.';
function tell(message) {
  ui.Result.hidden=false;
  ui.Actions.hidden=true;
  ui.Status.textContent=message;
}
function fail(error) {
  console.error(error);
  const message=error.message||'Impossible de modifier ce PDF.';
  if(ui.Workspace.hidden) ui.HomeStatus.textContent=message;
  else tell(message);
}
const pdfjs = () => pdfjsPromise ||= import(PDFJS+'pdf.min.mjs').then(mod=>{mod.GlobalWorkerOptions.workerSrc=PDFJS+'pdf.worker.min.mjs';return mod;}).catch(e=>{pdfjsPromise=null;throw e;});
const svg=(tag,attrs={})=>{const node=document.createElementNS(ns,tag);Object.entries(attrs).forEach(([k,v])=>node.setAttribute(k,v));return node;};
const camera=createStage(ui,{
  busy,hit,select,layout:scale=>{positionBox(scale);sharpen(scale);},
  start:({item})=>{dragStart=annotations;select(item);},
  drag:({item,handle},dx,dy)=>{
    const replacement=handle ? resized(item,1+(dx*item.w+dy*item.h)/(item.w**2+item.h**2),false)
      : bounded({...item,x:item.x+dx,y:item.y+dy});
    annotations=dragStart.map(a=>a===item?replacement:a);
    select(replacement);
    paint();
  },
  cancel:()=>{annotations=dragStart;dragStart=null;select();paint();},
  commit:()=>{record(dragStart);dragStart=null;}
});
function updateControls(){
  ui.Open.disabled=loading;
  ui.Prev.disabled=loading||saving||pageNumber===1;
  ui.Next.disabled=loading||saving||pageNumber===viewDoc?.numPages;
  ui.Undo.disabled=busy()||!past.length;
  ui.Redo.disabled=busy()||!future.length;
  ui.Save.disabled=busy()||!annotations.length;
  ui.Close.disabled=loading||saving;
  for(const button of document.querySelectorAll('.edit-tools button')) button.disabled=busy();
  ui.PageCount.textContent=viewDoc?`${pageNumber} / ${viewDoc.numPages}`:'';
  ui.Selected.textContent=name||'';
}
function clearResult(){
  if(resultURL) URL.revokeObjectURL(resultURL);
  resultURL=null;
  ui.Result.replaceChildren();
}
window.pdfProEditorHasUnsavedWork=()=>loading||saving||Boolean(source)||ui.Signature.open;
const unsaved=()=>annotations.length&&!resultURL;
window.addEventListener('beforeunload',event=>{
  if(unsaved()||ui.Signature.open||ui.TextDialog.open){event.preventDefault();event.returnValue='';}
});
ui.Open.onclick=()=>ui.File.click();
ui.File.onchange=async()=>{
  const file=ui.File.files[0]; ui.File.value='';
  if(!file||saving||loading||viewDoc) return;
  if(file.size>50*1024*1024){ui.HomeStatus.textContent='Ce fichier dépasse la limite de 50 Mo.';return;}
  let candidate=null;
  try {
    loading=true; updateControls(); ui.HomeStatus.textContent='Ouverture du PDF…';
    if(!globalThis.PDFLib)throw Error('Bibliothèque PDF indisponible. Recharge la page avec une connexion.');
    const bytes=await file.arrayBuffer();
    let original;
    try{original=await PDFLib.PDFDocument.load(bytes);}
    catch(e){if(e.name==='EncryptedPDFError'||/encrypted/i.test(e.message))throw Error('PDF protégé : utilise une copie non chiffrée.');throw Error('Ce fichier ne peut pas être ouvert comme PDF.');}
    const acroForm=original.catalog.lookupMaybe(PDFLib.PDFName.of('AcroForm'),PDFLib.PDFDict);
    if(acroForm?.has(PDFLib.PDFName.of('XFA')))throw Error('Cette version ne modifie pas les formulaires dynamiques XFA.');
    const signed=original.getForm().getFields().some(f=>f instanceof PDFLib.PDFSignature &&
      Boolean(f.acroField.dict.lookupMaybe(PDFLib.PDFName.of('V'),PDFLib.PDFDict)));
    if(signed)throw Error('Ce PDF est déjà signé numériquement. Le modifier pourrait invalider sa signature.');
    const engine=await pdfjs();
    candidate=engine.getDocument({data:new Uint8Array(bytes.slice(0)),isEvalSupported:false,enableXfa:false,useSystemFonts:true});
    const doc=await candidate.promise;
    if(!doc.numPages)throw Error('Ce PDF ne contient aucune page.');
    viewDoc=doc; candidate=null; source=bytes; name=file.name; pageNumber=1;
    ui.HomeStatus.textContent='';
    ui.Workspace.hidden=false;
    for(const node of document.querySelectorAll('header,footer,main > :not(#pdfEditor),#editOpen')) node.inert=true;
    ui.Stage.focus({preventScroll:true});
    await render();
  } catch(e) {if(candidate)await candidate.destroy().catch(()=>{});fail(e);}
  finally {loading=false;updateControls();}
};
ui.Close.onclick=()=>{
  if(loading||saving||camera.busy())return;
  if(unsaved()&&!confirm('Fermer sans exporter les modifications ?'))return;
  stopRender();
  camera.reset();
  clearResult();
  viewDoc?.loadingTask.destroy().catch(console.error);
  viewDoc=source=name=active=signature=selected=editing=dragStart=null;
  annotations=[];past=[];future=[];
  ui.Text.value='';ui.Size.value=12;
  ui.Overlay.replaceChildren();ui.Canvas.width=0;
  ui.Workspace.hidden=true;
  for(const node of document.querySelectorAll('header,footer,main > :not(#pdfEditor),#editOpen')) node.inert=false;
  updateControls();
  ui.Open.focus({preventScroll:true});
};

// Keep a usable preview while PDF.js renders a sharper bitmap after a zoom.
let detailTask,detailTimer;
function stopRender(){
  clearTimeout(detailTimer);
  detailTask?.cancel();
  detailTask=null;
}
function resolution(page,base,scale){
  const maxSide=Math.max(base.width,base.height);
  const pixels=Math.min(3200, Math.max(1500,maxSide*scale*Math.min(2,devicePixelRatio)));
  return page.getViewport({scale:pixels/maxSide});
}
function raster(page,v){
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(v.width);
  canvas.height=Math.ceil(v.height);
  const canvasContext=canvas.getContext('2d',{alpha:false});
  const task=page.render({canvasContext,canvas,viewport:v});
  return {task,canvas};
}
function installCanvas(canvas){
  canvas.id='editCanvas';
  ui.Canvas.replaceWith(canvas);
  ui.Canvas=canvas;
}
function sharpen(scale){
  if(!active)return;
  const {page,viewport}=active;
  const v=resolution(page,viewport,scale);
  if(v.width<=ui.Canvas.width*1.1) return;
  clearTimeout(detailTimer);
  detailTimer=setTimeout(async()=>{
    if(active?.page!==page)return;
    try {
      detailTask?.cancel();
      const {task,canvas}=raster(page,v);
      detailTask=task;
      await task.promise;
      if(task===detailTask){installCanvas(canvas);detailTask=null;}
    }catch(e){if(e.name!=='RenderingCancelledException')console.warn(e);}
  },220);
}
async function render(){
  stopRender();camera.reset();active=null;selected=null;
  ui.Paper.hidden=true;
  ui.Overlay.replaceChildren();
  tell('Affichage de la page…');
  updateControls();
  const page=await viewDoc.getPage(pageNumber);
  const viewport=page.getViewport({scale:1});
  const {canvas,task}=raster(page,resolution(page,viewport,0));
  await task.promise;
  installCanvas(canvas);
  active={viewport,page};
  ui.Paper.hidden=false;
  camera.begin(viewport);
  paint();select();
}
async function turn(delta){
  const next=pageNumber+delta;
  if(loading||saving||camera.busy()||!viewDoc||next<1||next>viewDoc.numPages)return;
  pageNumber=next;loading=true;
  try{await render();}catch(e){fail(e);}
  finally{loading=false;updateControls();}
}
ui.Prev.onclick=()=>turn(-1);
ui.Next.onclick=()=>turn(1);

// A snapshot is an array of immutable annotations. Strokes and viewports are
// shared, so a long drag adds only one history entry and never copies PDF data.
function record(previous){
  past.push(previous);
  if(past.length>80)past.shift();
  future=[];clearResult();paint();updateControls();
}
function replace(item,old=null){
  const before=annotations;
  annotations=old?before.map(a=>a===old?item:a):[...before,item];
  record(before);select(item);
}
async function restore(from,to){
  if(blocked()||!from.length)return;
  const before=annotations;
  to.push(before);
  annotations=from.pop();
  const changed=annotations.find(a=>!before.includes(a));
  const affected=changed||before.find(a=>!annotations.includes(a));
  clearResult();
  if(affected.page!==pageNumber)await turn(affected.page-pageNumber);
  paint();select(changed);updateControls();
}
ui.Undo.onclick=()=>restore(past,future);
ui.Redo.onclick=()=>restore(future,past);
function bounded(a){
  const {width,height}=a.viewport;
  const margin=Math.min(2,width/8,height/8);
  const k=Math.min(1,(width-2*margin)/a.w,(height-2*margin)/a.h);
  const w=a.w*k,h=a.h*k;
  return {...a,w,h,x:clamp(a.x,margin,width-w-margin),y:clamp(a.y,margin,height-h-margin)};
}
function resized(a,factor,center=true){
  const minimum=a.label?6/(a.h/1.3):(a.shape?24:7)/Math.max(a.w,a.h);
  const maximum=a.label?96/(a.h/1.3):a.shape?Infinity:96/a.w;
  const k=clamp(factor,Math.min(minimum,1),Math.min(maximum,
    Math.max(1,(a.viewport.width-4)/a.w),Math.max(1,(a.viewport.height-4)/a.h)));
  return bounded({...a,w:a.w*k,h:a.h*k,x:a.x+(center?a.w*(1-k)/2:0),y:a.y+(center?a.h*(1-k)/2:0)});
}
function insert(data){
  const center=editing?{x:editing.x+editing.w/2,y:editing.y+editing.h/2}:camera.center();
  const {viewport,page}=active;
  replace(bounded({...data,viewport,rotation:page.rotate,page:pageNumber,
    x:center.x-data.w/2,y:center.y-data.h/2}),editing);
  editing=null;
}
function positionBox(scale){
  ui.Box.hidden=!selected;
  if(!selected)return;
  const {x,y,w,h}=selected;
  Object.assign(ui.Box.style,{left:x*scale-3+'px',top:y*scale-3+'px',width:w*scale+6+'px',height:h*scale+6+'px'});
}
function select(item=null){
  selected=item;
  positionBox(camera.scale());
  if(!item){tell(resultURL?'Copie prête.':hint);return;}
  ui.Status.textContent='';
  ui.Result.hidden=true;
  ui.Actions.hidden=false;
  ui.Change.hidden=item.kind==='check';
  ui.Scale.textContent=Math.round(item.label?item.h/1.3:item.w)+' pt';
}
ui.Done.onclick=()=>select();
ui.Delete.onclick=()=>{
  if(blocked()||!selected)return;
  const before=annotations;
  annotations=before.filter(a=>a!==selected);
  select();record(before);tell('Élément supprimé.');
};
function adjust(factor){
  if(!blocked()&&selected)replace(resized(selected,factor),selected);
}
ui.Grow.onclick=()=>adjust(1.15);
ui.Shrink.onclick=()=>adjust(1/1.15);
function hit(p,scale){
  if(selected){
    const a=selected;
    const dx=(p.x-a.x-a.w)*scale-3,dy=(p.y-a.y-a.h)*scale-3;
    if(Math.hypot(dx,dy)<Math.min(18,Math.max(9,Math.hypot(a.w,a.h)*scale*.4)) &&
        (dx>-7||dy>-7))return {item:a,handle:true};
  }
  const items=current().reverse();
  for(const pad of [0,12/scale]){
    const item=items.find(a=>p.x>=a.x-pad && p.x<=a.x+a.w+pad && p.y>=a.y-pad && p.y<=a.y+a.h+pad);
    if(item)return {item};
  }
}
function lines(a){
  const strokes=a.shape||[[[.06,.52],[.39,.86],[.94,.09]]];
  return strokes.map(line=>{
    const points=line.map(([u,v])=>[a.x+u*a.w,a.y+v*a.h]);
    if(points.length===1)points.push([points[0][0]+.01,points[0][1]]);
    return points;
  });
}
const thickness=a=>a.shape?clamp(Math.max(a.w,a.h)/95,.7,2.4):a.w*.115;
function paint(){
  if(!active)return;
  const {width,height}=active.viewport;
  const scene=svg('svg',{viewBox:`0 0 ${width} ${height}`,preserveAspectRatio:'none'});
  for(const a of current()){
    if(a.label){
      const size=a.h/1.3;
      const t=svg('text',{x:a.x,y:a.y+size,fill:ink,'font-size':size,'font-family':'Helvetica, Arial, sans-serif'});
      t.textContent=a.label;scene.append(t);
    }else{
      for(const line of lines(a))scene.append(svg('polyline',{points:line.join(' '),fill:'none',stroke:ink,
        'stroke-width':thickness(a),'stroke-linecap':'round','stroke-linejoin':'round'}));
    }
  }
  ui.Overlay.replaceChildren(scene);
}

const openPad=createPad(ui,data=>{
  signature=data;
  const {width,height}=active.viewport;
  const w=Math.min(height*.35*data.ratio,editing?.w||Math.min(width*.34,165,
    ui.Stage.clientWidth*.68/camera.scale(),ui.Stage.clientHeight*.65*data.ratio/camera.scale()));
  insert({...data,kind:'signature',w,h:w/data.ratio});
});
function openText(item){
  ui.Text.value=item?.label||'';
  ui.Size.value=item?clamp(Math.round(item.h/1.3*10)/10,6,96):12;
  ui.Text.setCustomValidity('');
  ui.TextDialog.showModal();
  ui.Text.focus();
}
ui.TextCancel.onclick=()=>ui.TextDialog.close();
ui.Text.oninput=ui.Size.oninput=()=>ui.Text.setCustomValidity('');
function labelData(label,size){
  const ctx=document.createElement('canvas').getContext('2d');
  ctx.font=`${size}px Helvetica, Arial, sans-serif`;
  return {kind:'text',label,w:Math.max(ctx.measureText(label).width,1),h:size*1.3};
}
ui.TextForm.onsubmit=e=>{
  e.preventDefault();
  const data=labelData(ui.Text.value.trim(),Number(ui.Size.value));
  if(!data.label||data.w>active.viewport.width-4){
    ui.Text.setCustomValidity(data.label?'Texte trop long. Réduis la taille ou raccourcis le texte.':'Saisis un texte.');
    ui.Text.reportValidity();
    return;
  }
  ui.TextDialog.close();insert(data);
};
ui.Draw.onclick=()=>{if(!blocked()){editing=null;openPad(signature);}};
ui.AddText.onclick=()=>{if(!blocked()){editing=null;openText();}};
ui.Check.onclick=()=>{if(!blocked()){editing=null;insert({kind:'check',w:16,h:16});}};
ui.Date.onclick=()=>{if(!blocked()){editing=null;insert(labelData(new Date().toLocaleDateString('fr-FR'),12));}};
ui.Change.onclick=()=>{
  if(blocked()||!selected)return;
  editing=selected;
  if(editing.shape)openPad(editing);
  else openText(editing);
};
document.addEventListener('keydown',e=>{
  if(ui.Workspace.hidden||ui.TextDialog.open||ui.Signature.open||blocked())return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){
    e.preventDefault();(e.shiftKey?ui.Redo:ui.Undo).click();return;
  }
  if(e.key==='Escape'){if(selected)select();else ui.Close.click();}
  if(!selected)return;
  if(e.key==='Delete')ui.Delete.click();
  const delta={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];
  if(delta){
    e.preventDefault();
    replace(bounded({...selected,x:selected.x+delta[0],y:selected.y+delta[1]}),selected);
  }
});
ui.Save.onclick=async()=>{
  if(blocked()||!source||!annotations.length)return;
  select();saving=true;updateControls();tell('Préparation de la copie PDF…');
  try{
    // Rebuild from original bytes. Share points with the SVG preview, including
    // CropBox offsets, rotation, and pages whose UserUnit differs from 1.
    const copy=await PDFLib.PDFDocument.load(source);
    const color=PDFLib.rgb(.063,.145,.302),font=await copy.embedFont(PDFLib.StandardFonts.Helvetica);
    for(const a of annotations){
      const v=a.viewport,page=copy.getPage(a.page-1);
      const unit=v.userUnit||1;
      const convert=([u,z])=>{const [x,y]=v.convertToPdfPoint(u,z);return{x,y};};
      if(a.label){
        try{font.encodeText(a.label);}catch{throw Error('Caractère non pris en charge. Modifie le texte et retire les emoji.');}
        const size=a.h/1.3;
        page.drawText(a.label,{...convert([a.x,a.y+size]),size:size/unit,font,color,rotate:PDFLib.degrees(a.rotation)});
      }else{
        for(const line of lines(a))for(let i=1;i<line.length;i++){
          page.drawLine({start:convert(line[i-1]),end:convert(line[i]),color,thickness:thickness(a)/unit,lineCap:PDFLib.LineCapStyle.Round});
        }
      }
    }
    const bytes=await copy.save({updateFieldAppearances:false});
    clearResult();
    resultURL=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
    const a=document.createElement('a');
    a.href=resultURL;
    a.download=name.replace(/\.pdf$/i,'')+'-modifie.pdf';
    a.textContent='Télécharger la copie';
    ui.Result.append(a);a.click();tell('Copie prête.');
  }catch(e){fail(e);}finally{saving=false;updateControls();}
};
updateControls();
