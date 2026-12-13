const $=id=>document.getElementById(id)
const icons={
 lock:'M6 10H18V21H6ZM8 10V7a4 4 0 0 1 8 0V10M12 15v2',
 photo:'M3 4H21V20H3ZM3 17L9 11L14 16L17 13L21 17M15 8h1',
 camera:'M3 7H7L9 4H15L17 7H21V20H3ZM16 13a4 4 0 1 1-8 0a4 4 0 1 1 8 0',
 rotate:'M20 10A8 8 0 1 0 19 17M20 4V10H14',
 trash:'M3 6H21M6 6L7 21H17L18 6M9 6V3H15V6M10 10V17M14 10V17',
 download:'M12 3V15M7 10L12 15L17 10M4 16V21H20V16'
}
document.querySelectorAll('i').forEach(i=>i.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"><path d="'+icons[i.dataset.icon]+'"/></svg>')
const pages=[], editor=$('editor'),ctx=editor.getContext('2d')
let current,wide=true,busy=false,preview,version=0,drag,sorting
const pause=()=>new Promise(resolve=>setTimeout(resolve,16))
const say=s=>$('status').textContent=s
function invalidate(){
 if($('again').hasAttribute('href')) URL.revokeObjectURL($('again').href)
 $('again').removeAttribute('href')
 $('again').hidden=true
}
function valid(points){
 return points.every(([x,y],i)=>{
  const [a,b]=points[(i+1)%4],[c,d]=points[(i+2)%4]
  return (a-x)*(d-y)-(b-y)*(c-x)>.001
 })
}
function controls(){
 $('save').disabled=busy||!pages.length||pages.some(p=>!valid(p.points))
}
async function run(fn){
 if(busy)return
 busy=true
 $('drop').inert=$('work').inert=document.querySelector('.switch').inert=true
 controls();say('')
 try{await fn()}catch(e){console.error(e);say('처리에 실패했어요. 사진 형식을 확인하거나 사진 수를 줄여 주세요.')}
 finally{
  busy=false
  $('drop').inert=$('work').inert=document.querySelector('.switch').inert=false
  controls()
 }
}
async function photo(page,max){
 const img=new Image(),url=URL.createObjectURL(page.file)
 try{
  img.src=url;await img.decode()
  const c=document.createElement('canvas'),g=c.getContext('2d')
  const scale=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight))
  const w=Math.round(img.naturalWidth*scale),h=Math.round(img.naturalHeight*scale)
  c.width=page.turn%2?h:w;c.height=page.turn%2?w:h
  g.translate(c.width/2,c.height/2);g.rotate(page.turn*Math.PI/2)
  g.drawImage(img,-w/2,-h/2,w,h)
  return c
 }finally{img.removeAttribute('src');URL.revokeObjectURL(url)}
}
function thumb(c){
 const t=document.createElement('canvas')
 t.width=160;t.height=Math.max(1,Math.round(160*c.height/c.width))
 t.getContext('2d').drawImage(c,0,0,t.width,t.height)
 return t.toDataURL('image/jpeg',.75)
}
// Release WebAssembly allocations even when an operation fails.
function mats(fn){
 const all=[]
 try{return fn(m=>{all.push(m);return m})}
 finally{all.reverse().forEach(m=>m.delete())}
}
function detect(canvas){
 return mats(own=>{
  const src=own(cv.imread(canvas)),gray=own(new cv.Mat()),mask=own(new cv.Mat())
  const kernel=own(cv.Mat.ones(7,7,cv.CV_8U))
  cv.cvtColor(src,gray,cv.COLOR_RGBA2GRAY)
  cv.GaussianBlur(gray,gray,new cv.Size(5,5),0)
  let best,score=0
  for(const level of [0,180,115,215]){
   cv.threshold(gray,mask,level,255,level?cv.THRESH_BINARY:cv.THRESH_OTSU)
   cv.morphologyEx(mask,mask,cv.MORPH_CLOSE,kernel)
   const list=own(new cv.MatVector()),hier=own(new cv.Mat()),poly=own(new cv.Mat())
   cv.findContours(mask,list,hier,cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE)
   for(let i=0;i<list.size();i++){
    const contour=list.get(i)
    try{
     const area=cv.contourArea(contour)/(src.cols*src.rows)
     if(area<.06||area>.985)continue
     for(const k of [.018,.035,.055]){
      cv.approxPolyDP(contour,poly,k*cv.arcLength(contour,true),true)
      if(poly.rows!==4||!cv.isContourConvex(poly))continue
      const data=poly.data32S
      let pts=[0,2,4,6].map(j=>[data[j]/src.cols,data[j+1]/src.rows])
      pts.sort((a,b)=>a[1]-b[1])
      const byX=(a,b)=>a[0]-b[0]
      pts=[...pts.slice(0,2).sort(byX),...pts.slice(2).sort(byX).reverse()]
      const edges=pts.filter(p=>p.some(v=>v<.005||v>.995)).length
      const rank=area*(1-.19*edges)
      if(valid(pts)&&rank>score){score=rank;best=pts}
      break
     }
    }finally{contour.delete()}
   }
  }
  return best
 })
}
async function ready(){
 for(let n=0;n<600;n++){
  if(window.cv?.Mat&&window.PDFLib)return
  await pause()
 }
 throw Error('라이브러리 로드 실패')
}
function add(files){
 const batch=Array.from(files)
 if(!batch.length)return
 run(async()=>{
  say('사진 보정 도구를 준비하고 있어요.')
  await ready()
  const added=[]
  for(const file of batch){
   say('모서리 찾는 중 · '+(batch.indexOf(file)+1)+' / '+batch.length)
   await pause()
   try{
    const meta=await window.exifr?.parse(file,['DateTimeOriginal','CreateDate']).catch(()=>null)
    const page={file,turn:0,time:+(meta?.DateTimeOriginal||meta?.CreateDate)||file.lastModified}
    const c=await photo(page,900)
    page.thumb=thumb(c)
    try{page.points=detect(c)}catch(e){console.warn(e)}
    page.manual=!page.points
    page.points??=[[.08,.08],[.92,.08],[.92,.92],[.08,.92]]
    c.width=0;added.push(page)
   }catch(e){console.warn(e)}
  }
  if(added.length){
   invalidate()
   added.sort((a,b)=>a.time-b.time)
   for(const p of added){
    const i=pages.findIndex(q=>q.time>p.time)
    pages.splice(i<0?pages.length:i,0,p)
   }
   await select(added[0])
  }
  say(batch.length===added.length?'':(batch.length-added.length)+'장은 열지 못했어요. JPG나 PNG로 다시 선택해 주세요.')
 })
}
function list(){
 $('counter').textContent=(pages.indexOf(current)+1)+' / '+pages.length+'장'
 const offset=$('strip').scrollLeft
 $('strip').replaceChildren(...pages.map((page,i)=>{
  const b=document.createElement('button')
  b.setAttribute('aria-current',String(current===page))
  b.setAttribute('aria-label',(i+1)+'번째 사진')
  b.innerHTML='<img alt="" draggable="false" src="'+page.thumb+'"><span>'+(i+1)+'</span>'
  b.onclick=()=>{if(!sorting)select(page)}
  b.onpointerdown=e=>{
   if(busy||!e.isPrimary)return
   b.setPointerCapture(e.pointerId)
   sorting={page,x:e.clientX,moved:false}
  }
  b.onpointermove=e=>{
   if(sorting?.page!==page||Math.abs(e.clientX-sorting.x)<6&&!sorting.moved)return
   sorting.moved=true;b.classList.add('moving')
   const strip=$('strip'),r=strip.getBoundingClientRect()
   if(e.clientX>r.right-25)strip.scrollLeft+=12
   if(e.clientX<r.left+25)strip.scrollLeft-=12
   const target=Math.max(0,Math.min(pages.length-1,Math.floor((e.clientX-r.left+strip.scrollLeft)/94)))
   const from=pages.indexOf(page)
   if(from!==target){
    invalidate();pages.splice(from,1);pages.splice(target,0,page)
    strip.insertBefore(b,strip.children[target+(from<target?1:0)]||null)
    if(!b.hasPointerCapture(e.pointerId))b.setPointerCapture(e.pointerId)
   }
  }
  b.onpointerup=b.onpointercancel=()=>{
   const moved=sorting?.moved
   sorting=null
   if(moved)list()
  }
  return b
 }))
 $('strip').scrollLeft=offset
}
async function select(page){
 const id=++version
 current=page;preview=null;drag=null
 $('intro').hidden=$('empty').hidden=!!page
 $('work').hidden=!page
 document.body.classList.toggle('active',!!page)
 controls()
 if(!page){editor.width=0;return}
 list()
 $('strip').querySelector('[aria-current=true]').scrollIntoView({block:'nearest',inline:'nearest'})
 ctx.clearRect(0,0,editor.width,editor.height)
 const c=await photo(page,1400)
 if(id!==version)return
 preview=c;page.thumb=thumb(c)
 editor.width=c.width;editor.height=c.height
 list();draw()
}
function draw(){
 if(!preview)return
 const w=editor.width,h=editor.height,s=w/editor.getBoundingClientRect().width
 ctx.drawImage(preview,0,0)
 const ok=valid(current.points)
 $('hint').textContent=!ok?'점이 겹치거나 교차했어요. 네 모서리로 옮겨 주세요.':current.manual?'자동 감지에 실패했어요. 네 점을 모서리로 옮겨 주세요.':'점을 끌어 슬라이드 모서리에 맞추세요.'
 $('hint').classList.toggle('invalid',!ok)
 const pts=current.points.map(([x,y])=>[x*w,y*h])
 ctx.beginPath();ctx.rect(0,0,w,h);ctx.moveTo(...pts[0]);pts.forEach(p=>ctx.lineTo(...p));ctx.closePath()
 ctx.fillStyle='#00171280';ctx.fill('evenodd')
 ctx.beginPath();pts.forEach(p=>ctx.lineTo(...p));ctx.closePath()
 ctx.strokeStyle=ok?'#32f4b4':'#ff643b';ctx.lineWidth=2*s;ctx.stroke()
 for(const p of pts){
  ctx.beginPath();ctx.arc(...p,9*s,0,Math.PI*2);ctx.fillStyle='#006a50';ctx.fill();ctx.strokeStyle='white';ctx.stroke()
 }
 controls()
}
function position(e){
 const r=editor.getBoundingClientRect()
 return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height]
}
editor.onpointerdown=e=>{
 if(!preview||!e.isPrimary)return
 const [x,y]=position(e),r=editor.getBoundingClientRect()
 let min=36
 current.points.forEach(([a,b],i)=>{
  const d=Math.hypot((a-x)*r.width,(b-y)*r.height)
  if(d<min){min=d;drag=i}
 })
 if(drag!=null)editor.setPointerCapture(e.pointerId)
}
editor.onpointermove=e=>{
 if(drag==null||!e.isPrimary)return
 invalidate();current.manual=false
 current.points[drag]=position(e).map(v=>Math.max(0,Math.min(1,v)))
 draw()
}
editor.onpointerup=editor.onpointercancel=()=>drag=null
$('rotate').onclick=()=>run(async()=>{
 invalidate();current.turn=(current.turn+1)%4
 const pts=current.points.map(([x,y])=>[1-y,x])
 pts.unshift(pts.pop());current.points=pts
 await select(current)
})
$('remove').onclick=()=>{
 invalidate();const i=pages.indexOf(current);pages.splice(i,1);select(pages[i]||pages[i-1]);say('')
}
for(const id of ['wide','normal'])$(id).onclick=()=>{
 invalidate();wide=id==='wide'
 $('wide').setAttribute('aria-pressed',wide);$('normal').setAttribute('aria-pressed',!wide)
}
for(const [btn,input] of [['pick','gallery'],['shoot','camera']]){
 $(btn).onclick=()=>$(input).click()
 $(input).onchange=e=>{add(e.target.files);e.target.value=''}
}
$('drop').ondragover=e=>{e.preventDefault();$('drop').classList.add('over')}
$('drop').ondragleave=()=>$('drop').classList.remove('over')
$('drop').ondrop=e=>{e.preventDefault();$('drop').classList.remove('over');add(e.dataTransfer.files)}
$('save').onclick=()=>run(async()=>{
 invalidate()
 const doc=await PDFLib.PDFDocument.create(),w=1920,h=wide?1080:1440
 const out=document.createElement('canvas')
 for(const [i,p] of pages.entries()){
  say('PDF 만드는 중 · '+(i+1)+' / '+pages.length);await pause()
  const c=await photo(p,2560)
  mats(own=>{
   const src=own(cv.imread(c)),dst=own(new cv.Mat())
   const from=own(cv.matFromArray(4,1,cv.CV_32FC2,p.points.flatMap(([x,y])=>[x*(c.width-1),y*(c.height-1)])))
   const to=own(cv.matFromArray(4,1,cv.CV_32FC2,[0,0,w-1,0,w-1,h-1,0,h-1]))
   const matrix=own(cv.getPerspectiveTransform(from,to))
   cv.warpPerspective(src,dst,matrix,new cv.Size(w,h),cv.INTER_LINEAR,cv.BORDER_REPLICATE)
   cv.imshow(out,dst)
  })
  c.width=0
  const jpeg=await new Promise(resolve=>out.toBlob(resolve,'image/jpeg',.93))
  const image=await doc.embedJpg(await jpeg.arrayBuffer())
  doc.addPage([w/2,h/2]).drawImage(image,{x:0,y:0,width:w/2,height:h/2})
 }
 out.width=0
 const a=$('again')
 a.href=URL.createObjectURL(new Blob([await doc.save()],{type:'application/pdf'}))
 a.hidden=false
 const link=document.createElement('a')
 link.download='강의슬라이드.pdf';link.href=a.href;document.body.append(link);link.click();link.remove()
 say('')
})
$('prev').onclick=()=>$('strip').scrollBy({left:-188,behavior:'smooth'})
$('next').onclick=()=>$('strip').scrollBy({left:188,behavior:'smooth'})
