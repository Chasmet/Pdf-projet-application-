const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/';
const el = id => document.getElementById(id);
const ui = Object.fromEntries(['File','Workspace','Text','Size','Draw','Prev','Next','PageCount','Paper','Canvas','Overlay','Undo','Save','Status','Result','Signature','Pad','PadClear','PadCancel','PadConfirm'].map(k => [k, el('edit'+k)]));
const ns='http://www.w3.org/2000/svg', ink='#10254d';
let source=null, viewDoc=null, name='', pageNumber=1, active=null, generation=0, loading=false, saving=false, tool='text';
let pdfjsPromise, renderTask, annotations=[], signature=[], signatureRatio=3, working=[], drawing=false, resultURL;
const tools=[...document.querySelectorAll('[data-edit-tool]')];
const tell=s=>{ui.Status.textContent=s;};
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
const point=(e, target)=>{ const r=target.getBoundingClientRect();return [clamp((e.clientX-r.left)/r.width,0,1),clamp((e.clientY-r.top)/r.height,0,1)]; };
const pdfjs = () => pdfjsPromise ||= import(PDFJS+'pdf.min.mjs').then(mod=>{mod.GlobalWorkerOptions.workerSrc=PDFJS+'pdf.worker.min.mjs';return mod;}).catch(e=>{pdfjsPromise=null;throw e;});
const svg=(tag,attrs={})=>{const node=document.createElementNS(ns,tag);Object.entries(attrs).forEach(([k,v])=>node.setAttribute(k,v));return node;};
const updateControls=()=>{
  ui.Prev.disabled=loading||!viewDoc||pageNumber===1;
  ui.Next.disabled=loading||!viewDoc||pageNumber===viewDoc.numPages;
  ui.Undo.disabled=!annotations.length||saving;
  ui.Save.disabled=loading||saving||!annotations.length;
  ui.PageCount.textContent=viewDoc?`Page ${pageNumber} / ${viewDoc.numPages}`:'';
  el('editSelected').textContent=viewDoc?name:'';
};
const clearResult=()=>{if(resultURL){URL.revokeObjectURL(resultURL);resultURL=undefined;}ui.Result.replaceChildren();};
const fail=e=>{console.error(e);tell(e.message||'Impossible de modifier ce PDF.');};

window.pdfProEditorHasUnsavedWork=()=>loading||saving||Boolean(source)||ui.Signature.open;
window.addEventListener('beforeunload',event=>{
  if(annotations.length&&!resultURL){event.preventDefault();event.returnValue='';}
});
ui.File.addEventListener('change',async ()=>{
  const file=ui.File.files[0]; ui.File.value='';
  if(!file||saving||loading)return;
  if(annotations.length&&!resultURL&&!confirm('Ouvrir un autre PDF et abandonner les ajouts non exportés ?'))return;
  if(file.size>50*1024*1024){tell('Le PDF dépasse 50 Mo. Choisis un fichier plus léger sur ce téléphone.');return;}
  let candidate=null;
  try {
    loading=true; updateControls(); tell('Ouverture du PDF…');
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
    candidate=await engine.getDocument({data:new Uint8Array(bytes.slice(0)),isEvalSupported:false,enableXfa:false,useSystemFonts:true}).promise;
    if(!candidate.numPages)throw Error('Ce PDF ne contient aucune page.');
    const previous=viewDoc;
    viewDoc=candidate; candidate=null; source=bytes; name=file.name; annotations=[]; signature=[]; pageNumber=1; active=null;
    clearResult();
    if(previous)await previous.destroy();
    ui.Workspace.hidden=false;
    await render();
  } catch(e){if(candidate)await candidate.destroy().catch(()=>{});fail(e);}
  finally {loading=false;updateControls();}
});

async function render(){
  const job=++generation;
  if(renderTask) { renderTask.cancel(); await renderTask.promise.catch(()=>{}); }
  if(job!==generation)return;
  active=null; ui.Overlay.replaceChildren();
  const page=await viewDoc.getPage(pageNumber);
  if(job!==generation)return;
  const base=page.getViewport({scale:1});
  const v=page.getViewport({scale:Math.min(2,1750/Math.max(base.width,base.height))});
  const ctx=ui.Canvas.getContext('2d',{alpha:false});
  ui.Canvas.width=Math.ceil(v.width);ui.Canvas.height=Math.ceil(v.height);
  renderTask=page.render({canvasContext:ctx,canvas:ui.Canvas,viewport:v});
  await renderTask.promise;
  if(job!==generation)return;
  renderTask=null; active={viewport:base,number:pageNumber,rotation:page.rotate};
  paint();tell('Choisis un outil, puis touche la page à l’endroit voulu.');
}
async function turn(delta){
  if(loading||saving||!viewDoc)return;
  const next=pageNumber+delta;
  if(next<1||next>viewDoc.numPages)return;
  pageNumber=next;loading=true;updateControls();
  try{await render();}catch(e){if(e.name!=='RenderingCancelledException')fail(e);}
  finally{loading=false;updateControls();}
}
ui.Prev.onclick=()=>turn(-1);ui.Next.onclick=()=>turn(1);
tools.forEach(b=>b.onclick=()=>{
  tool=b.dataset.editTool;
  tools.forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
  el('editTextSettings').hidden=tool!=='text';
  ui.Draw.hidden=tool!=='signature';
  if(tool==='signature'&&!signature.length)openPad();
});
const stampBounds=(a,w,h)=>{
  const ratio=a.signatureRatio||3;
  const width=Math.min(w*.28,150,h*.24*ratio),height=width/ratio;
  return [clamp(a.x*w,0,w-width),clamp(a.y*h-height,0,h-height),width,height];
};
const markPoints=(a,w,h)=>{
  const x=clamp(a.x*w,0,w-14), y=clamp(a.y*h,14,h);
  return [[x,y-6],[x+5,y-1],[x+13,y-12]];
};
function paint(){
  if(!active)return;
  const {width:w,height:h}=active.viewport;
  const scene=svg('svg',{viewBox:`0 0 ${w} ${h}`,preserveAspectRatio:'none'});
  for(const a of annotations.filter(a=>a.page===active.number)){
    if(a.kind==='signature'){
      const [x,y,sw,sh]=stampBounds(a,w,h);
      a.strokes.forEach(stroke=>scene.append(svg('polyline',{points:stroke.map(([u,v])=>`${x+u*sw},${y+v*sh}`).join(' '),fill:'none',stroke:ink,'stroke-width':1.5,'stroke-linecap':'round','stroke-linejoin':'round'})));
    } else if(a.kind==='check'){
      scene.append(svg('polyline',{points:markPoints(a,w,h).join(' '),fill:'none',stroke:ink,'stroke-width':1.6,'stroke-linecap':'round'}));
    } else {
      const t=svg('text',{x:a.x*w,y:a.y*h,fill:ink,'font-size':a.size,'font-family':'Helvetica, Arial, sans-serif'});
      t.textContent=a.label;scene.append(t);
    }
  }
  ui.Overlay.replaceChildren(scene);
}
ui.Paper.addEventListener('click',e=>{
  if(!active||loading||saving)return;
  const [x,y]=point(e,ui.Paper),viewport=active.viewport;
  const a={kind:tool,page:active.number,x,y,viewport,rotation:active.rotation};
  if(tool==='text'||tool==='date'){
    a.label=tool==='date'?new Date().toLocaleDateString('fr-FR'):ui.Text.value.trim();
    a.size=clamp(Number(ui.Size.value)||12,6,60);
    if(!a.label){tell('Écris le texte à placer.');ui.Text.focus();return;}
    const ctx=document.createElement('canvas').getContext('2d');
    ctx.font=`${a.size}px Helvetica, Arial, sans-serif`;
    const labelWidth=ctx.measureText(a.label).width;
    if(labelWidth>viewport.width-3){tell('Ce texte est trop large pour la page. Réduis la taille ou raccourcis-le.');return;}
    a.x=Math.min(a.x,(viewport.width-labelWidth-2)/viewport.width);
    a.y=clamp(a.y,a.size/viewport.height,1-2/viewport.height);
  }
  if(tool==='signature'){
    if(!signature.length){openPad();return;}
    a.strokes=signature.map(s=>s.map(p=>[...p]));a.signatureRatio=signatureRatio;
  }
  annotations.push(a);clearResult();paint();updateControls();tell('Ajout placé. Tu peux l’annuler ou passer à la page suivante.');
});
ui.Undo.onclick=()=>{
  if(!annotations.length)return;
  annotations.pop();clearResult();paint();updateControls();tell('Dernier ajout annulé.');
};
function openPad(){working=[];drawing=false;drawPad();if(!ui.Signature.open)ui.Signature.showModal();}
function drawPad(){
  const ctx=ui.Pad.getContext('2d'), w=ui.Pad.width,h=ui.Pad.height;
  ctx.clearRect(0,0,w,h);ctx.strokeStyle=ink;ctx.lineWidth=4;ctx.lineCap='round';ctx.lineJoin='round';
  for(const s of working){ctx.beginPath();s.forEach(([x,y],i)=>i?ctx.lineTo(x*w,y*h):ctx.moveTo(x*w,y*h));ctx.stroke();}
  ui.PadConfirm.disabled=!working.some(s=>s.length>1);
}
ui.Draw.onclick=openPad;
ui.Pad.onpointerdown=e=>{if(drawing)return;ui.Pad.setPointerCapture(e.pointerId);drawing=true;working.push([point(e,ui.Pad)]);drawPad();};
ui.Pad.onpointermove=e=>{if(drawing&&ui.Pad.hasPointerCapture(e.pointerId)){working.at(-1).push(point(e,ui.Pad));drawPad();}};
ui.Pad.onpointerup=ui.Pad.onpointercancel=ui.Pad.onlostpointercapture=()=>{drawing=false;drawPad();};
ui.PadClear.onclick=()=>{working=[];drawPad();};
ui.PadCancel.onclick=()=>ui.Signature.close();
ui.PadConfirm.onclick=()=>{
  const strokes=working.filter(s=>s.length>1), all=strokes.flat();
  if(!all.length)return;
  const extents=axis=>all.reduce(([low,high],p)=>[Math.min(low,p[axis]),Math.max(high,p[axis])],[1,0]);
  const [x0,x1]=extents(0),[y0,y1]=extents(1);
  signatureRatio=clamp(Math.max(x1-x0,.01)*ui.Pad.width/(Math.max(y1-y0,.01)*ui.Pad.height),.35,8);
  signature=strokes.map(s=>s.map(([x,y])=>[(x-x0)/Math.max(x1-x0,.001),(y-y0)/Math.max(y1-y0,.001)]));
  ui.Signature.close();tell('Signature prête : touche la page pour la placer.');
};
ui.Save.onclick=async ()=>{
  if(saving||loading||!source||!annotations.length)return;
  saving=true;updateControls();tell('Préparation de la copie PDF…');
  try{
    // Start from unchanged bytes on every export so changes are never applied twice.
    const copy=await PDFLib.PDFDocument.load(source);
    const color=PDFLib.rgb(.063,.145,.302),font=await copy.embedFont(PDFLib.StandardFonts.Helvetica);
    for(const a of annotations){
      if(a.label)try{font.encodeText(a.label);}catch{throw Error('Le texte contient un caractère non pris en charge. Annule cet ajout et utilise du texte sans emoji.');}
      const {viewport:v}=a,w=v.width,h=v.height,page=copy.getPage(a.page-1);
      const convert=([u,z])=>{const [x,y]=v.convertToPdfPoint(u,z);return{x,y};};
      const stroke=(points,thickness)=>{for(let i=1;i<points.length;i++){
        const start=convert(points[i-1]),end=convert(points[i]);
        if(start.x!==end.x||start.y!==end.y)page.drawLine({start,end,color,thickness,lineCap:PDFLib.LineCapStyle.Round});
      }};
      if(a.kind==='signature'){
        const [x,y,sw,sh]=stampBounds(a,w,h);
        a.strokes.forEach(s=>stroke(s.map(([u,z])=>[x+u*sw,y+z*sh]),1.5));
      }else if(a.kind==='check'){
        stroke(markPoints(a,w,h),1.6);
      }else{
        const at=convert([a.x*w,a.y*h]);
        page.drawText(a.label,{...at,size:a.size,font,color,rotate:PDFLib.degrees(a.rotation)});
      }
    }
    const bytes=await copy.save({updateFieldAppearances:false});
    clearResult();resultURL=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
    const a=document.createElement('a');a.href=resultURL;a.download=name.replace(/\.pdf$/i,'')+'-modifie.pdf';a.className='download-link';a.textContent='Télécharger la copie modifiée';
    ui.Result.append(a);a.click();tell('Copie prête. Le document original n’a pas été modifié.');
  }catch(e){fail(e);}finally{saving=false;updateControls();}
};
updateControls();
