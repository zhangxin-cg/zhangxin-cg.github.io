'use strict';
const D=window.PAGE_DATA;
const sceneNames={morton:'Morton',classroom:'Classroom',clothing:'Clothing',storefront:'Storefront'};
[...D.scenes,...D.freeScenes].forEach(s=>s.title=sceneNames[s.id]||s.title);
D.camera.forEach(s=>s.title={speaker:'Speakers'}[s.id]||s.title);
const $=s=>document.querySelector(s);
const NAMES={ours:'HiFiNVS',xplat:'2Xplat',resplat:'ReSplat',adapt:'AdaptSplat',mvp:'MVP',gt:'HiFiNVS'};
const COLORS=['#42978a','#e6b573','#a7b5c8','#b9b1ca','#bac7a8'];
// Fetch below-the-fold images shortly before their section enters view.
const nearbySections = new WeakSet();
function loadPreview(el) {
  if (el.dataset.poster) el.poster = el.dataset.poster;
  if (el.dataset.src) el.src = el.dataset.src;
}
const stripObserver = new IntersectionObserver(entries => {
  for (const {target, isIntersecting} of entries) {
    if (!isIntersecting) continue;
    loadPreview(target);
    stripObserver.unobserve(target);
  }
}, {root: $('#more-scenes'), rootMargin: '0px 120px'});
const previewObserver = new IntersectionObserver(entries => {
  for (const {target, isIntersecting} of entries) {
    if (!isIntersecting) continue;
    nearbySections.add(target);
    target.querySelectorAll('[data-poster]').forEach(loadPreview);
    target.querySelectorAll('[data-src]').forEach(img => {
      if (img.closest('button')) img.fetchPriority = 'low';
      if (img.closest('#more-scenes')) stripObserver.observe(img);
      else loadPreview(img);
    });
    previewObserver.unobserve(target);
  }
}, {rootMargin: '600px 0px'});
for (const id of ['comparison','method','refinement','results']) {
  previewObserver.observe(document.getElementById(id));
}
const activePlayers=new Set();
$('#abstract-text').textContent=D.abstract;
const visiblePlayers=new Map();
// Warm only selected players near the viewport. Skip fast scrolls and metered connections.
const warmObserver = new IntersectionObserver(entries => {
  for (const entry of entries) {
    const player = visiblePlayers.get(entry.target);
    if (!player) continue;
    clearTimeout(player.warmTimer);
    if (!entry.isIntersecting || navigator.connection?.saveData ||
        ['slow-2g','2g','3g'].includes(navigator.connection?.effectiveType)) continue;
    player.warmTimer = setTimeout(() => {
      if (document.hidden || player.visible || player.destroyed) return;
      for (const video of player.videos) {
        if (!video._ready && !video.readyState) player.ready(video).catch(() => {});
      }
    }, 180);
  }
}, {rootMargin: '220px 0px'});
const viewportObserver=new IntersectionObserver(entries=>{
 for(const entry of entries){
  const controller=visiblePlayers.get(entry.target);
  if(controller)controller.setVisible(entry.isIntersecting&&entry.intersectionRatio>.02);
 }
},{threshold:[0,.025]});

function initOverview() {
  const video = $('#overview-video');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let inView = false;
  let userPaused = reducedMotion.matches;

  function syncPlayback() {
    if (inView && !document.hidden && !userPaused) {
      // Browsers that block autoplay leave the native play button available.
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }

  video.addEventListener('play', () => { userPaused = false; });
  video.addEventListener('pause', () => {
    if (inView && !document.hidden) userPaused = true;
  });
  reducedMotion.addEventListener('change', event => {
    userPaused = event.matches;
    syncPlayback();
  });
  document.addEventListener('visibilitychange', syncPlayback);
  visiblePlayers.set(video, {
    setVisible(visible) {
      inView = visible;
      syncPlayback();
    }
  });
  viewportObserver.observe(video);
}
initOverview();

function drawMap(canvas,map,frameIndex){
  if(!map)return;
  const ctx=canvas.getContext('2d');const size=400;
  if(canvas.width!==size){canvas.width=size;canvas.height=size;}
  ctx.clearRect(0,0,size,size);ctx.save();ctx.scale(2,2);
  function glyph(p,color,length,width){
    if(Math.hypot(p[2],p[3])<.1)return;
    const [x,y,dx,dy]=p, tx=x+dx*length,ty=y+dy*length;
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(tx-dy*length*.38,ty+dx*length*.38);ctx.lineTo(tx+dy*length*.38,ty-dx*length*.38);ctx.closePath();ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineJoin='round';ctx.stroke();ctx.beginPath();ctx.arc(x,y,width*.6,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();
  }
  map.inputs.forEach(p=>glyph(p,'#176caf',6,1.15));
  ctx.beginPath();map.path.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));ctx.strokeStyle='#263139';ctx.lineWidth=1.4;ctx.stroke();
  const index=Math.min(map.path.length-1,Math.max(0,frameIndex));
  const p=map.path[index];glyph(p,'#fff',10,3.5);glyph(p,'#d13d40',10,1.9);
  canvas.dataset.frame=String(index);ctx.restore();
}
// Each pair restarts together; one video clock drives both the map and synchronization.
class Player{
 constructor(host,left,right,map,labels){
  this.host=host;this.map=map;this.duration=Math.min(left.duration,right?.duration??Infinity);
  this.want=false;this.visible=false;this.destroyed=false;this.busy=false;this.buffering=false;this.loops=0;
  host.innerHTML=`<div class="video-stage">${right?'<video class="right-video" playsinline muted preload="none"></video>':''}<video class="${right?'left-video':'single-video'}" playsinline muted preload="none"></video>${right?'<div class="split-line"></div><input class="wipe-input" type="range" min="0" max="100" value="50" aria-label="Video comparison divider">':''}<canvas class="minimap" aria-label="Input cameras, render trajectory and current viewpoint" role="img"></canvas><span class="play-status" role="status"></span>${labels?`<div class="video-label left"><b>${labels[0][0]}</b>${labels[0][1]}</div>${right?`<div class="video-label right"><b>${labels[1][0]}</b>${labels[1][1]}</div>`:''}`:''}</div>`;
  this.left=host.querySelector('.left-video,.single-video');this.right=host.querySelector('.right-video');
  this.videos=[this.left,this.right].filter(Boolean);this.canvas=host.querySelector('canvas');this.status=host.querySelector('.play-status');
  this.left.src=left.src;this.left.dataset.poster=left.poster;if(right){this.right.src=right.src;this.right.dataset.poster=right.poster;}
  if(nearbySections.has(host.closest('section')))this.videos.forEach(loadPreview);
  this.videos.forEach(v=>{
   v.muted=true;v.controls=false;
   v.addEventListener('error',()=>{if(!this.destroyed){this.pause();this.status.textContent='Video unavailable';}});
   v.addEventListener('waiting',()=>{if(this.want&&!this.busy&&!this.buffering){this.buffering=true;this.videos.forEach(x=>x.pause());}});
   v.addEventListener('canplay',()=>{if(this.buffering&&this.videos.every(x=>x.readyState>=3)){this.buffering=false;this.play();}});
  });
  if(!map)this.canvas.hidden=true;else drawMap(this.canvas,map,0);
  if(map?.approximate)this.canvas.setAttribute('aria-label','Input cameras and approximate render trajectory and viewpoint');
  if(right)this.setupDivider();
  this.left.addEventListener('ended',()=>this.restart());
  if(map && this.left.requestVideoFrameCallback){
   const presented=(_,frame)=>{
    if(this.destroyed)return;
    drawMap(this.canvas,map,Math.round(frame.mediaTime*map.fps));
    this.frameCallback=this.left.requestVideoFrameCallback(presented);
   };
   this.frameCallback=this.left.requestVideoFrameCallback(presented);
  }else if(map){
   this.left.addEventListener('timeupdate',()=>this.update());
  }
  // A gesture only retries browser-blocked autoplay; no transport controls are displayed.
  this.onPointerDown=()=>{if(this.visible&&!this.want)this.play();};
  host.addEventListener('pointerdown',this.onPointerDown);
  activePlayers.add(this);visiblePlayers.set(host,this);warmObserver.observe(host);viewportObserver.observe(host);this.tick();
 }
 setupDivider(){
  const stage=this.host.querySelector('.video-stage');
  const input=stage.querySelector('.wipe-input');
  const left=stage.querySelector('.video-label.left'),right=stage.querySelector('.video-label.right');
  const update=()=>{
   // Keep each label wholly on its own side, even after a resize or font change.
   const bounds=stage.getBoundingClientRect();
   const split=bounds.left+bounds.width*input.valueAsNumber/100;
   const fitsLeft=left && left.getBoundingClientRect().right+5<=split;
   const fitsRight=right && right.getBoundingClientRect().left-7>=split;
   stage.style.setProperty('--split',input.value+'%');
   if(left)left.style.visibility=fitsLeft?'visible':'hidden';
   if(right)right.style.visibility=fitsRight?'visible':'hidden';
  };
  input.addEventListener('input',update);
  this.splitObserver=new ResizeObserver(update);
  [stage,left,right].filter(Boolean).forEach(el=>this.splitObserver.observe(el));
  update();
 }
 setVisible(visible){this.visible=visible;if(visible)this.play();else this.pause();}
 update(){if(this.map)drawMap(this.canvas,this.map,Math.floor(this.left.currentTime*this.map.fps+1e-5));}
 async ready(v){
  if(v.readyState>=2)return;
  if(v._ready)return v._ready;
  v._ready=new Promise((resolve,reject)=>{
   const cleanup=()=>{v.removeEventListener('loadeddata',done);v.removeEventListener('error',error);};
   const done=()=>{cleanup();resolve();};const error=()=>{cleanup();v._ready=null;reject(new Error('load'));};
   v.addEventListener('loadeddata',done,{once:true});v.addEventListener('error',error,{once:true});v.preload='auto';v.load();
  });return v._ready;
 }
 seek(v,t){return new Promise(resolve=>{if(Math.abs(v.currentTime-t)<.001){resolve();return;}v.addEventListener('seeked',resolve,{once:true});v.currentTime=t;});}
 async play(){
  if(this.destroyed||!this.visible)return;this.want=true;if(this.busy)return;this.busy=true;
  try{
   await Promise.all(this.videos.map(v=>this.ready(v)));if(!this.want||this.destroyed)return;
   if(this.left.ended||this.left.currentTime>=this.duration-.01)await Promise.all(this.videos.map(v=>this.seek(v,0)));
   if(this.right&&Math.abs(this.right.currentTime-this.left.currentTime)>.005)await this.seek(this.right,this.left.currentTime);
   if(!this.want||this.destroyed)return;
   await Promise.all(this.videos.map(v=>v.play()));
   if(!this.want)this.videos.forEach(v=>v.pause());else this.status.textContent='';
  }catch(e){if(!this.destroyed&&this.want){this.pause();this.status.textContent=e.name==='NotAllowedError'?'Tap to start':'Video unavailable';}}
  finally{this.busy=false;}
 }
 pause(){this.want=false;this.buffering=false;this.videos.forEach(v=>v.pause());}
 async restart(){
  if(this.busy||this.destroyed)return;
  this.busy=true;this.videos.forEach(v=>v.pause());
  try{await Promise.all(this.videos.map(v=>this.seek(v,0)));this.update();this.host.dataset.loopCount=String(++this.loops);}
  finally{this.busy=false;}
  if(this.visible)this.play();
 }
 tick(){
  if(this.destroyed)return;
  if(this.want&&!this.left.paused&&!this.busy){
   if(this.right&&!this.right.seeking&&!this.right.ended&&Math.abs(this.right.currentTime-this.left.currentTime)>.045)this.right.currentTime=this.left.currentTime;
   if(this.map && this.frameCallback===undefined)this.update();
  }
  this.raf=requestAnimationFrame(()=>this.tick());
 }
 destroy(){this.destroyed=true;this.splitObserver?.disconnect();this.host.removeEventListener('pointerdown',this.onPointerDown);this.pause();cancelAnimationFrame(this.raf);if(this.frameCallback!==undefined)this.left.cancelVideoFrameCallback(this.frameCallback);clearTimeout(this.warmTimer);warmObserver.unobserve(this.host);viewportObserver.unobserve(this.host);visiblePlayers.delete(this.host);activePlayers.delete(this);this.videos.forEach(v=>{v.removeAttribute('src');v.load();});}
}
function picker(host,items,onSelect){
 const el=$(host);el.innerHTML='';items.forEach((s,i)=>{const b=document.createElement('button');const poster=(s.videos?.ours||s.videos?.after||s.video)?.poster;if(poster){const img=document.createElement('img');img.dataset.src=poster;img.alt='';img.loading='lazy';b.append(img);}const label=document.createElement('span');label.textContent=s.title;b.append(label);b.className=i?'':'active';b.setAttribute('aria-pressed',String(!i));b.onclick=()=>{el.querySelectorAll('button').forEach(x=>{x.classList.toggle('active',x===b);x.setAttribute('aria-pressed',String(x===b));});onSelect(s);};el.append(b);});
}
function compare(host,scene,baseline,old){
 old?.destroy();$(host.replace('-player','-setting')).textContent=`${scene.views} Views · 960 × 540`;const rightSetting=baseline==='xplat'?'Unposed':'Posed · GT Cameras';return new Player($(host),scene.videos.ours,scene.videos[baseline],scene.map,[['HiFiNVS','Unposed'],[NAMES[baseline],rightSetting]]);
}
let freeScene=D.freeScenes[0],freePlayer=compare('#free-player',freeScene,'xplat');picker('#free-scenes',D.freeScenes,s=>{freeScene=s;freePlayer=compare('#free-player',s,'xplat',freePlayer);});
let posedScene=D.scenes[0],baseline='resplat',posedPlayer=compare('#posed-player',posedScene,baseline);
picker('#posed-scenes',D.scenes,s=>{posedScene=s;posedPlayer=compare('#posed-player',s,baseline,posedPlayer);});
$('#baseline-methods').querySelectorAll('button').forEach(b=>b.onclick=()=>{baseline=b.dataset.method;$('#baseline-methods').querySelectorAll('button').forEach(x=>{x.classList.toggle('active',x===b);x.setAttribute('aria-pressed',String(x===b));});posedPlayer=compare('#posed-player',posedScene,baseline,posedPlayer);});
let cameraPlayer;function showCamera(s){cameraPlayer?.destroy();$('#camera-setting').textContent=`${s.views} Views · 960 × 540`;cameraPlayer=new Player($('#camera-player'),s.videos.before,s.videos.after,null,[['Before',''],['After','']]);}
picker('#camera-scenes',D.camera,showCamera);showCamera(D.camera[0]);
const moreScenes=[...D.more].sort((a,b)=>Number(a.id.slice(1))-Number(b.id.slice(1)));
let moreIndex=0,morePlayer;
const moreStrip=$('#more-scenes');
const motion=()=>matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth';
const wrapMore=index=>(index+moreScenes.length)%moreScenes.length;
// Repeat thumbnails only, never video players. Rebase by one identical strip
// before reaching either physical edge so native horizontal scrolling can continue.
for(let copy=0;copy<3;copy++){
 moreScenes.forEach((scene,index)=>{
  const button=document.createElement('button');button.dataset.index=index;
  const img=document.createElement('img');img.dataset.src=scene.video.poster;img.alt='';img.loading='lazy';img.draggable=false;
  const label=document.createElement('span');label.textContent=scene.title;
  button.append(img,label);button.onclick=()=>showMore(index);
  if(copy!==1){button.setAttribute('aria-hidden','true');button.tabIndex=-1;}
  moreStrip.append(button);
 });
}
function moreSpan(){const b=moreStrip.querySelectorAll('button');return b[moreScenes.length].offsetLeft-b[0].offsetLeft;}
moreStrip.addEventListener('scroll',()=>{
 const span=moreSpan(),x=moreStrip.scrollLeft;
 if(x<span*.35)moreStrip.scrollTo({left:x+span,behavior:'instant'});
 else if(x>span*2.35)moreStrip.scrollTo({left:x-span,behavior:'instant'});
},{passive:true});
function revealMoreThumbnail(instant=false){
 const strip=moreStrip.getBoundingClientRect(),center=strip.left+strip.width/2;
 const matches=[...moreStrip.querySelectorAll(`button[data-index="${moreIndex}"]`)];
 const selected=matches.reduce((a,b)=>Math.abs(a.getBoundingClientRect().left+a.offsetWidth/2-center)<Math.abs(b.getBoundingClientRect().left+b.offsetWidth/2-center)?a:b);
 const rect=selected.getBoundingClientRect();
 moreStrip.scrollTo({left:moreStrip.scrollLeft+rect.left+rect.width/2-center,behavior:instant?'instant':motion()});
}
function showMore(index){
 moreIndex=wrapMore(index);const scene=moreScenes[moreIndex];
 morePlayer?.destroy();
 $('#more-title').textContent=scene.title;
 const setting=`${scene.views} Views · 960 × 540`;
 $('#more-setting').textContent=scene.map?.approximate?`${setting} · Approx. trajectory`:setting;
 $('#more-player').dataset.scene=scene.id;
 delete $('#more-player').dataset.loopCount;
 morePlayer=new Player($('#more-player'),scene.video,null,scene.map,null);
 moreStrip.querySelectorAll('button').forEach(b=>{const active=Number(b.dataset.index)===moreIndex;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
 revealMoreThumbnail();
}
window.addEventListener('resize',()=>revealMoreThumbnail(true));
$('#more-prev').onclick=()=>showMore(moreIndex-1);
$('#more-next').onclick=()=>showMore(moreIndex+1);
moreStrip.addEventListener('keydown',event=>{
 const offset={ArrowLeft:-1,ArrowRight:1}[event.key];
 if(offset===undefined&&event.key!=='Home'&&event.key!=='End')return;
 event.preventDefault();
 showMore(event.key==='Home'?0:event.key==='End'?moreScenes.length-1:moreIndex+offset);
 moreStrip.querySelectorAll('button')[moreScenes.length+moreIndex].focus({preventScroll:true});
});
moreStrip.scrollTo({left:moreSpan(),behavior:'instant'});
showMore(0);

let metric=0;
function charts(){
 const metrics=['PSNR ↑','SSIM ↑','LPIPS ↓'],names=['ours','xplat','resplat','adapt','mvp'];const values=D.quant.DL3DV;const max=[35,1,.3][metric],dec=metric===0?2:3;
 const tickDecimals=metric===2?3:2;
 $('#quant-charts').innerHTML=[8,16,32].map((views,col)=>{
   let svg=`<svg viewBox="0 0 350 305" role="img" aria-label="DL3DV, ${views} views, ${metrics[metric]}"><text x="175" y="27" text-anchor="middle" fill="#284a45" font-size="20" font-family="Arial, sans-serif">${views} Views</text><text x="98" y="51" text-anchor="middle" fill="#257c78" font-size="11">Pose-free</text><text x="246" y="51" text-anchor="middle" fill="#75808b" font-size="11">Pose-dependent</text>`;
   for(let i=0;i<=4;i++){const val=max*i/4,y=245-i*43;svg+=`<line x1="39" y1="${y}" x2="340" y2="${y}" stroke="#e7ece8"/><text x="32" y="${y+4}" text-anchor="end" font-size="10" fill="#7c8585">${val.toFixed(tickDecimals)}</text>`;}
   svg+='<line x1="157" y1="60" x2="157" y2="248" stroke="#c7d6d0" stroke-dasharray="4 4"/>';
   names.forEach((key,i)=>{const val=values[key][col][metric],x=53+i*59,height=val/max*172,y=245-height;svg+=`<rect x="${x}" y="${y}" width="36" height="${height}" rx="2" fill="${COLORS[i]}"/><text x="${x+18}" y="${y-8}" text-anchor="middle" font-size="11" font-weight="600" fill="#2f3e42">${val.toFixed(dec)}</text><text x="${x+18}" y="265" text-anchor="middle" font-size="10" fill="#43504e">${NAMES[key]}</text>`;});
   svg+=`<text x="175" y="290" text-anchor="middle" font-size="10" fill="#7b8580">${metrics[metric]}${metric===0?' · dB':''}</text></svg>`;return '<div class="chart-card">'+svg+'</div>';
 }).join('');
}
$('#metric-controls').querySelectorAll('button').forEach(b=>b.onclick=()=>{metric=+b.dataset.metric;$('#metric-controls').querySelectorAll('button').forEach(x=>{x.classList.toggle('active',x===b);x.setAttribute('aria-pressed',String(x===b));});charts();});charts();
// Local review hooks expose only player state, never modify the source videos.
window.projectPage={players:activePlayers};
