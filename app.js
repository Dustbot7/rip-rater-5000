// Rip-Rater 5000 — UI. Audio analysis lives in audio.js.
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
let rec=$('#rec'),label=$('#recLabel'),statusEl=$('#status'),bar=$('#bar'),resultEl=$('#result'),upBtn=$('#upBtn'),upIn=$('#upIn');
const MIN=0.4,MAX=10,MAXB=20*1024*1024,MAXS=30,MAXSAVE=20;
var TOKEN_DAYS=7,KEEP_CLIPS=10;
const KEY='fartHistory',GKEY='fartGroups',NKEY='fartNick',SITE='rip-rater-5000.netlify.app';
let audioUrl=null,player=new Audio(),mr,chunks=[],stream,actx,analyser,raf,timer,startT,trimS=0,trimE=0,curBlob=null,curClip=null;
const APP_VERSION=24,VH={'x-app-version':String(APP_VERSION)};
const say=(t,err)=>{statusEl.textContent=t;statusEl.className=err?'err':''};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// ---------- nickname (pick once, reuse on every post) ----------
const getNick=()=>{try{return localStorage.getItem(NKEY)||''}catch{return''}};
function cleanNickLocal(raw){if(typeof raw!=='string')return null;const n=raw.normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g,'').replace(/\s+/g,' ').trim();if(!n||[...n].length>20)return null;return n}
function setNick(n){const c=cleanNickLocal(n);if(!c)return null;try{localStorage.setItem(NKEY,c)}catch{}renderNickBar();const by=$('#cardBy');if(by)by.textContent='by '+c;return c}
const displayNick=n=>(n&&String(n).trim())||'Anonymous';
function openNickDialog(cur, after){
  const dlg=$('#nickDialog');if(!dlg)return;
  const form=$('#nickDlgForm'),inp=$('#nickDlgIn');
  const first=!getNick();
  inp.value=cur||'';
  form.onsubmit=e=>{
    e.preventDefault();
    const c=cleanNickLocal(inp.value);
    if(!c){say('Alias must be 1–20 characters.',1);return}
    setNick(c);
    dlg.close();
    if(typeof after==='function')after(c);
    if(first){
      const mic=$('#micWarn');
      if(mic&&!localStorage.getItem('micWarned')){mic.showModal();$('#micOk').onclick=()=>{localStorage.setItem('micWarned','1');mic.close()}}
      else if(!after)say('Welcome, “'+c+'”.');
    }else if(!after)say('Nickname updated. New posts will use “'+c+'”.');
  };
  if(!dlg.open){dlg.showModal?dlg.showModal():dlg.setAttribute('open','')}
  setTimeout(()=>{try{inp.focus();inp.select()}catch{}},40);
}
function askNick(cur){openNickDialog(cur||getNick()||'');return null}
// ---------- streaks ----------
const STREAK_KEY='fartStreak';
function getStreak(){try{return JSON.parse(localStorage.getItem(STREAK_KEY)||'{"n":0,"last":0}')}catch{return{n:0,last:0}}}
function bumpStreak(){
  const s=getStreak(),today=new Date().toDateString();
  if(s.last===today)return s.n;
  const yest=new Date(Date.now()-864e5).toDateString();
  s.n=s.last===yest?s.n+1:1;s.last=today;
  localStorage.setItem(STREAK_KEY,JSON.stringify(s));
  return s.n;
}
function streakBadge(){const n=getStreak().n;return n>=3?`<span class="streak" title="${n}-day streak">🔥 ${n}</span>`:''}

function renderNickBar(){const el=$('#nickBar');if(!el)return;const n=getNick();
  if(n){el.innerHTML=`Alias: <b id="nickShown">${esc(n)}</b> ${streakBadge()} <button type="button" class="linkish" id="nickChange">change</button>`;$('#nickChange').onclick=()=>openNickDialog(n)}
  else{el.innerHTML=`<button type="button" class="linkish" id="nickSet">Set your nickname</button>`;$('#nickSet').onclick=()=>openNickDialog('')}}

// ---------- mic permission help ----------
function browserKind(){const u=navigator.userAgent,ios=/iPhone|iPad|iPod/.test(u)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1),and=/Android/.test(u);
  if(/FBAN|FBAV|FB_IAB|FBIOS|Instagram|Messenger|MessengerForiOS|Snapchat|TikTok|musical_ly|Line\/|Twitter|LinkedInApp|GSA\//.test(u)||(and&&/; wv\)/.test(u)))return/Instagram/.test(u)?'Instagram':/Messenger/.test(u)?'Messenger':/FBAN|FBAV|FB_IAB|FBIOS/.test(u)?'Facebook':'inapp';
  if(ios)return/CriOS/.test(u)?'ios-chrome':/FxiOS/.test(u)?'ios-firefox':'ios-safari';
  if(and)return/SamsungBrowser/.test(u)?'samsung':/Firefox/.test(u)?'firefox-android':/EdgA/.test(u)?'edge-android':'chrome-android';
  return/Firefox/.test(u)?'firefox':/Edg\//.test(u)?'edge':/Chrome/.test(u)?'chrome':/Safari/.test(u)?'safari':'other'}
const MIC_STEPS={
  'ios-safari':['Tap <b>aA</b> in the address bar','<b>Website Settings</b>','<b>Microphone</b> → <b>Allow</b>','Reload the page'],
  'ios-chrome':['Open the iPhone <b>Settings</b> app','<b>Chrome</b> → turn on <b>Microphone</b>','Come back and reload'],
  'ios-firefox':['Open the iPhone <b>Settings</b> app','<b>Firefox</b> → turn on <b>Microphone</b>','Come back and reload'],
  'chrome-android':['Tap the icon left of the address','<b>Permissions</b> → <b>Microphone</b> → <b>Allow</b>','Reload the page','Still blocked? Android <b>Settings → Apps → Chrome → Permissions → Microphone → Allow</b>'],
  'edge-android':['Tap the lock icon left of the address','<b>Permissions</b> → <b>Microphone</b> → <b>Allow</b>','Reload the page'],
  'samsung':['Tap <b>☰</b> (menu) → <b>Settings</b>','<b>Sites and downloads</b> → <b>Site permissions</b> → <b>Microphone</b>','Find this site and set it to <b>Allow</b>, then reload','Still blocked? Android <b>Settings → Apps → Samsung Internet → Permissions → Microphone → Allow</b>'],
  'firefox-android':['Tap the lock icon left of the address','Turn on <b>Microphone</b> (or clear “Blocked”)','Reload the page'],
  'chrome':['Click the icon left of the address','Set <b>Microphone</b> to <b>Allow</b>','Reload the page'],'edge':['Click the lock icon left of the address','<b>Permissions</b> → <b>Microphone</b> → <b>Allow</b>','Reload the page'],
  'firefox':['Click the mic/lock icon left of the address','Remove the “Blocked” microphone permission','Reload the page'],
  'safari':['Safari menu → <b>Settings for this website</b>','<b>Microphone</b> → <b>Allow</b>','Reload the page'],
  'other':['Open your browser’s site settings for this page','Allow the <b>Microphone</b>','Reload the page']};
let micPerm=null;
async function micState(){try{if(!navigator.permissions?.query)return null;micPerm=micPerm||await navigator.permissions.query({name:'microphone'});
  micPerm.onchange=()=>{if(micPerm.state==='granted'&&!$('#micHelp').hidden){hideMicHelp();say('Mic allowed! Tap the cushion and let it rip.')}};return micPerm.state}catch{return null}}
function hideMicHelp(){const h=$('#micHelp');h.hidden=true;h.innerHTML=''}
async function micHelp(e){const k=browserKind(),inapp=['Instagram','Facebook','Messenger','inapp'].includes(k),st=await micState(),h=$('#micHelp');
  const up='<p class="mh-up">Or skip the mic: <button type="button" class="linkish" id="mhUp">upload a recording</button> (voice memo or video, up to 30s).</p>';
  let head,body='';
  if(inapp){head=`${k==='inapp'?'This in-app browser':k+'’s built-in browser'} usually can’t use the mic.`;
    body=`<ol><li>Tap <b>⋯</b> or <b>⋮</b> (top/bottom corner)</li><li><b>Open in ${/iPhone|iPad|iPod/.test(navigator.userAgent)?'Safari':'Chrome'}</b> (or “Open in browser”)</li><li>Tap the cushion there</li></ol>`}
  else if(e.name==='NotAllowedError'||e.name==='SecurityError'||st==='denied'){
    if(st==='prompt'){head='You dismissed the mic prompt.';body='<p>Tap <b>Try again</b> and choose <b>Allow</b>.</p>'}
    else{head='Mic access is blocked for this site. To re-allow it:';body='<ol>'+(MIC_STEPS[k]||MIC_STEPS.other).map(x=>`<li>${x}</li>`).join('')+'</ol>'}}
  else if(e.name==='NotFoundError'||e.name==='OverconstrainedError'){head='No microphone found on this device.'}
  else if(e.name==='NotReadableError'||e.name==='AbortError'){head='The mic is busy. Close other apps using it (calls, recorders) and try again.'}
  else if(e.name==='Unsupported'){head="This browser can't record audio here.";body=`<p>Open the page in ${/iPhone|iPad|iPod/.test(navigator.userAgent)?'Safari':'Chrome'}.</p>`}
  else head="Couldn't open the mic: "+esc(e.message||e.name);
  say('🎤 Mic problem. See below.',1);
  h.innerHTML=`<p class="mh-head">${head}</p>${body}<div class="mh-btns"><button type="button" class="btn" id="mhRetry">Try again</button>${inapp?'<button type="button" class="btn ghost" id="mhCopy">Copy link</button>':''}</div>${up}`;h.hidden=false;
  $('#mhRetry').onclick=()=>{hideMicHelp();say('Asking for the mic…');start()};$('#mhUp').onclick=()=>upIn.click();
  const c=$('#mhCopy');if(c)c.onclick=async()=>{try{await navigator.clipboard.writeText(location.href);c.textContent='Copied! Paste in your browser'}catch{c.textContent=location.href}};
  h.scrollIntoView({behavior:'smooth',block:'nearest'})}

// ---------- recording ----------
rec.onclick=()=>mr&&mr.state==='recording'?stop():start();
async function start(){
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){micHelp({name:'Unsupported'});return}
  try{stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:1}})}
  catch(e){micHelp(e);return}
  hideMicHelp();
  resetAudio();
  actx=new (window.AudioContext||window.webkitAudioContext)();analyser=actx.createAnalyser();analyser.fftSize=1024;actx.createMediaStreamSource(stream).connect(analyser);
  const d=new Float32Array(analyser.fftSize);const stink=$('#stinkMeter');
  (function loop(){analyser.getFloatTimeDomainData(d);let m=0;for(const v of d)m=Math.max(m,Math.abs(v));
    const lvl=Math.min(100,m*140);
    bar.style.width=lvl+'%';
    if(stink){stink.style.setProperty('--stink',(lvl/100).toFixed(2));stink.classList.toggle('hot',lvl>60)}
    raf=requestAnimationFrame(loop)})();
  chunks=[];mr=new MediaRecorder(stream);mr.ondataavailable=e=>e.data.size&&chunks.push(e.data);mr.onstop=analyze;mr.start();startT=performance.now();
  rec.classList.add('on');label.textContent='Tap to stop';say('Recording… let it rip.');timer=setTimeout(stop,MAX*1000);
}
function stop(){clearTimeout(timer);cancelAnimationFrame(raf);bar.style.width='0';const stink=$('#stinkMeter');if(stink){stink.style.setProperty('--stink','0');stink.classList.remove('hot')}rec.classList.remove('on');label.textContent='Tap to record';if(mr&&mr.state==='recording')mr.stop();stream?.getTracks().forEach(t=>t.stop())}
async function analyze(){const wall=(performance.now()-startT)/1000;actx.close();
  if(wall<MIN){say('Too short. Even a squeaker needs half a second.',1);return}
  await processBlob(new Blob(chunks,{type:mr.mimeType}),'mic')}
function resetAudio(){if(audioUrl){player.pause();URL.revokeObjectURL(audioUrl);audioUrl=null}$('#loadPlay').hidden=true}
upBtn.onclick=()=>upIn.click();
function onUpload(){const f=upIn.files[0];if(f)hideMicHelp();upIn.value='';if(!f||(mr&&mr.state==='recording'))return;
  if(!/^(audio|video)\//.test(f.type)&&!/\.(m4a|mp3|wav|aac|ogg|oga|opus|webm|mp4|mov|caf|flac)$/i.test(f.name)){say("That doesn't look like audio or video.",1);return}
  if(f.size>MAXB){say(`That's ${(f.size/1048576).toFixed(1)} MB — max is 20 MB.`,1);return}
  resetAudio();processBlob(f,'file')}
upIn.onchange=onUpload;
async function processBlob(blob,src){
  rec.disabled=upBtn.disabled=true;say(src==='file'?'Unwrapping your upload…':'Sniffing the bouquet…');
  try{
    trimS=0;trimE=0;
    const buf=await decodeFull(blob);
    if(buf.duration>MAXS+0.5)throw new Error(`That's ${Math.round(buf.duration)}s — max is ${MAXS}s. Trim it to the main event.`);
    const t=trimLoud(buf);curClip=null;try{const w=await toWav(t.buf);if(await isCleanWav(w))curClip=w}catch{}
    if(!curClip)throw new Error("Couldn't convert this recording into a clean clip, so it can't be reviewed or posted. Try again, or update your browser.");
    curBlob=curClip;audioUrl=URL.createObjectURL(curClip);player.src=audioUrl;const lp=$('#loadPlay');lp.hidden=false;wirePlay(lp);
    const f=features(t.buf);
    if(f.peakDb<-50)throw new Error(src==='file'?'That file is basically silent. Ninja fart?':'Silence detected. Ninja fart? Get closer to the mic.');
    if(f.durationSec<MIN)throw new Error('Too short to judge. Commit to it.');
    say('The AI critic is deliberating…');
    const clipHash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await curClip.arrayBuffer()))].map(b=>b.toString(16).padStart(2,'0')).join('');
    const r=await fetch('/api/review',{method:'POST',headers:{'content-type':'application/json',...VH},body:JSON.stringify({...f,clipHash})});
    const j=softenFake(await r.json().catch(()=>({error:'Weird response'})));
    if(r.status===426)showUpdate(true);if(!r.ok)throw new Error(j.error||'Error '+r.status);
    j.date=Date.now();j._local=true;j._clip=curClip;$('#loadPlay').hidden=true;show(j);save(j);bumpStreak();renderNickBar();say('Review complete.');
  }catch(e){say(e.message||'Something went wrong',1)}finally{rec.disabled=upBtn.disabled=false}
}

// ---------- playback ----------
function wirePlay(b){b.onclick=()=>{if(!audioUrl)return;if(!player.paused){player.pause();player.currentTime=0;return}lbStop();player.currentTime=0;player.play().catch(()=>say('Playback blocked — tap again.',1))}}
const syncBtns=()=>$$('.play').forEach(b=>{b.classList.toggle('playing',!player.paused);b.textContent=player.paused?(player.played.length?'Replay':'Play it back'):'Stop'});
['play','pause','ended'].forEach(e=>player.addEventListener(e,syncBtns));
const p2=new Audio();let p2Stop=0,p2Btn=null;p2.addEventListener('timeupdate',()=>{if(p2Stop&&p2.currentTime>=p2Stop)p2.pause()});
p2.addEventListener('pause',()=>{if(p2Btn)p2Btn.classList.remove('on')});
function lbStop(){p2.pause()}
const clipUrlCache=new Map();
function loadClipUrl(id){
  if(clipUrlCache.has(id))return clipUrlCache.get(id);
  const p=fetch('/api/clip?id='+encodeURIComponent(id)).then(async r=>{if(!r.ok)throw new Error('clip');let b=await r.blob();if(!b.type||b.type.indexOf('audio/')!==0)b=new Blob([await b.arrayBuffer()],{type:'audio/wav'});return URL.createObjectURL(b)});
  clipUrlCache.set(id,p);p.catch(()=>clipUrlCache.delete(id));return p;
}
function playUrl(url,btn,s0=0,s1=0){player.pause();if(p2Btn===btn&&!p2.paused&&p2.src===url){p2.pause();return}p2.pause();p2.muted=false;p2Btn=btn;p2Stop=s1;p2.src=url;
  const start=()=>{try{if(s0>0)p2.currentTime=s0}catch{}const pr=p2.play();if(pr)pr.then(()=>btn&&btn.classList.add('on')).catch(()=>say("Couldn't play that clip.",1))};
  if(s0>0)p2.addEventListener('loadedmetadata',start,{once:true});else start()}
function playOther(src,btn,s0=0,s1=0){const m=typeof src==='string'&&src.match(/\/api\/clip\?id=([^&]+)/);if(m){loadClipUrl(decodeURIComponent(m[1])).then(url=>playUrl(url,btn,s0,s1)).catch(()=>say("Couldn't play that clip.",1));return}playUrl(src,btn,s0,s1)}
function unlockAudio(){try{const prev=p2.src;p2.src='data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';const p=p2.play();p&&p.then(()=>{p2.pause();if(prev)p2.src=prev}).catch(()=>{})}catch{}}
function playClipUntilEnd(id,btn,already){return new Promise(resolve=>{let done=false;const finish=()=>{if(done)return;done=true;p2.removeEventListener('ended',finish);p2.removeEventListener('error',finish);resolve()};player.pause();
  loadClipUrl(id).then(url=>{if(already&&!p2.paused&&p2.src===url){p2Btn=btn||null;p2Stop=0;p2.muted=false;if(btn)btn.classList.add('on');p2.addEventListener('ended',finish);p2.addEventListener('error',finish);return}p2.pause();p2Btn=btn||null;p2Stop=0;p2.muted=false;p2.src=url;p2.addEventListener('ended',finish);p2.addEventListener('error',finish);const pr=p2.play();if(pr)pr.then(()=>btn&&btn.classList.add('on')).catch(finish);else finish()}).catch(finish)})}

// ---------- results card ----------
const ROWS=[['Volume','volume'],['Duration','duration'],['Pitch','pitch'],['Texture','texture']];
// Old entries stored the Pitch score as 'musicality'.
const sc=(s,k)=>k==='pitch'?(s?.pitch??s?.musicality??0):(s?.[k]??0);
function gaugeSvg(v, extra){const a=-90+Math.max(0,Math.min(10,v))/10*180;let ticks='';for(let i=0;i<=10;i++){const t=(-180+i*18)*Math.PI/180,r1=i%5?78:72;ticks+=`<line x1="${100+Math.cos(t)*r1}" y1="${100+Math.sin(t)*r1}" x2="${100+Math.cos(t)*86}" y2="${100+Math.sin(t)*86}"/>`}
  return `<svg class="gauge ${extra||''}" viewBox="0 0 200 118" aria-hidden="true"><path d="M14 100a86 86 0 0 1 172 0" class="arc"/><path d="M14 100a86 86 0 0 1 172 0" class="arcfill" pathLength="100" style="--v:${v*10}"/><g class="ticks">${ticks}</g>
  <text x="22" y="116" class="ef">E</text><text x="170" y="116" class="ef">F</text><g class="needle" style="--a:${a}deg"><path d="M97 100L100 26L103 100z"/><circle cx="100" cy="100" r="9"/></g></svg>`}
// Gauge, category bars, verdict and review: shared by the result card and the leaderboard detail view.
const VERDICTS=['Legit','Suspicious','Fake'];
const vOf=v=>VERDICTS.includes(v)?v:'Legit';
const ECHO=/echo|reverb|bathroom|toilet|stall|tile|hollow|resonance|room|bounce|cavern/i;
function softenFake(j){
  if(!j||j.error)return j;
  if(j._soft&&j.rawFake!=null)return j;
  let raw=Number(j.fakeLikelihood);
  if(!Number.isFinite(raw))raw=j.verdict==='Fake'?80:j.verdict==='Suspicious'?50:8;
  let cut=30;
  if(ECHO.test(`${j.fakeLine||''} ${j.review||''}`))cut+=25;
  const p=Math.max(0,Math.round(raw-cut));
  const verdict=p>=74?'Fake':p>=50?'Suspicious':'Legit';
  return {...j,_soft:true,rawFake:raw,fakeLikelihood:p,verdict};
}
function headVerdict(j){
  const raw=Number(j.rawFake);
  const n=Number.isFinite(raw)?Math.max(0,Math.round(raw)):0;
  const v=n>=74?'Fake':n>=50?'Suspicious':'Legit';
  return `<span class="head-verdict ${v}"><b>${n}% fake</b></span>`;
}
function clipBtn(e){if(!e||!e.id)return'';return `<button type="button" class="ico tiny" data-clip="${esc(e.id)}" aria-label="Play ${esc(e.title||'clip')}">▶</button> `}
function cardCore(j, opt){
  const critic=Number(j.overall)||0;
  const vote=!!(opt&&opt.vote&&j.id);
  const shown=vote?(opt.mine!=null?Number(opt.mine):(j.audienceScore!=null?Number(j.audienceScore):7)):(j.audienceScore!=null?Number(j.audienceScore):null);
  const audLabel=shown!=null?`${fmt1(shown)}<small>/10</small>`:'—';
  const audNote=vote?'drag to vote':(j.audienceVotes?`${j.audienceVotes} votes`:'No votes yet');
  const audGauge=(vote||shown!=null)?gaugeSvg(shown||0, vote?'vote':''):'';
  const verdict=opt&&opt.hideVerdict?'':`<div class="verdict"><span class="stamp ${vOf(j.verdict)}">${vOf(j.verdict)}</span><span class="fl">${j.fakeLikelihood??'?'}% fake</span></div>`;
  return `<div class="scores">
    <div class="score critic"><div class="slabel">AI critic</div><div class="snum">${fmt1(critic)}<small>/10</small></div><div class="snote"></div>${gaugeSvg(critic)}</div>
    <div class="score audience"><div class="slabel">Audience</div><div class="snum aud-live">${audLabel}</div><div class="snote">${audNote}</div>${audGauge}</div>
  </div>
  <div class="bars">${ROWS.map(([n,k])=>`<div class="bar"><span class="bl">${n}</span><div class="track"><div class="fill" data-w="${sc(j.scores,k)*10}"></div><i></i><i></i><i></i><i></i></div><b>${sc(j.scores,k)}</b></div>`).join('')}</div>
  ${opt&&opt.afterBars?opt.afterBars:''}
  ${verdict}
  ${j.fakeLine?`<p class="fakeline">${esc(j.fakeLine)}</p>`:''}
  ${j.review?`<p class="review">${esc(j.review)}</p>`:''}`
}
function show(j){window._cardDate=j.date;
  const canPost=j.token&&j._clip&&!j.posted;
  resultEl.hidden=false;resultEl.innerHTML=`<div class="card">
  <div class="card-head"><h3><span id="cardTitle">${esc(j.title)}</span></h3><button class="pencil" id="editTitle" aria-label="Edit title" title="Rename">✎</button></div>
  <p class="byline" id="cardBy">by ${esc(displayNick(j.nick||getNick()))}</p>
  ${cardCore(j)}
  <div class="actions">
   ${j._local&&audioUrl?'<button class="btn play" id="cardPlay">Play it back</button>':''}
   ${j._local&&curBlob?'<button class="btn save" id="saveBtn">Save to my phone <small>(private)</small></button>':''}
  </div>
  ${canPost?postFormHtml():''}
  <div class="actions two"><button class="btn" id="shareImg">Share score card</button><button class="btn ghost" id="share">Share text</button></div>
  <button class="btn ghost" id="again">Do another</button></div>`;
  puff(resultEl.querySelector('.card'));
  requestAnimationFrame(()=>requestAnimationFrame(()=>{resultEl.querySelectorAll('.fill').forEach(e=>e.style.width=e.dataset.w+'%');resultEl.querySelector('.card').classList.add('in')}));
  $('#share').onclick=()=>shareText(j);$('#shareImg').onclick=()=>shareImage(j);
  $('#editTitle').onclick=async()=>{const t=askTitle(j.title,j.aiTitle);if(!t)return;j.aiTitle=j.aiTitle||j.title;j.title=t;$('#cardTitle').textContent=t;await renameEverywhere(j.date,t)};
  const cp=$('#cardPlay');if(cp)wirePlay(cp);
  const sb=$('#saveBtn');if(sb){const blob=curBlob,ts=trimS,te=trimE;sb.onclick=()=>saveFart(j,blob,ts,te,sb)}
  const sf=$('#subForm');if(sf){wirePostForm(sf);sf.onsubmit=e=>{e.preventDefault();submitLb(j,sf)}}
  $('#again').onclick=()=>window.scrollTo({top:0,behavior:'smooth'});resultEl.scrollIntoView({behavior:'smooth'});
}
function puff(card){const w=document.createElement('div');w.className='puffs';w.setAttribute('aria-hidden','true');
  for(let i=0;i<7;i++){const p=document.createElement('span');p.style.left=(10+Math.random()*80)+'%';p.style.top=(Math.random()*30)+'%';p.style.animationDelay=(i*60)+'ms';p.style.setProperty('--s',(0.7+Math.random()*0.8).toFixed(2));w.appendChild(p)}
  card.appendChild(w);setTimeout(()=>w.remove(),1800)}
function postFormHtml(){const gs=getGroups(),saved=getNick();
  const nickBlock=saved
    ?`<p class="aswho">Posting as <b id="asNick">${esc(saved)}</b> <button type="button" class="linkish" id="nickEdit">change</button><input type="hidden" id="nick" value="${esc(saved)}"></p>`
    :`<label class="fld">Pick a nickname <small>(saved for next time)</small><input id="nick" maxlength="20" placeholder="e.g. Captain Toot" autocomplete="nickname" required></label>`;
  return `<form class="post" id="subForm">${nickBlock}
  <fieldset><legend>Post to</legend><label class="chk"><input type="checkbox" name="t" value="public" checked> <b>Public leaderboard</b> <small>anyone can see &amp; play</small></label>
  ${gs.map(g=>`<label class="chk"><input type="checkbox" name="t" value="${esc(g.code)}"> <b>${esc(g.name)}</b> <small>private group · ${esc(g.code)}</small></label>`).join('')}
  ${gs.length?'':'<p class="sub small">Want a private board for friends? Create or join a group below.</p>'}</fieldset>
  <button class="btn post-btn">Post to Leaderboard (public)</button><p class="pubnote"></p></form>`}
function wirePostForm(f){const upd=()=>{const v=[...f.querySelectorAll('input[name=t]:checked')].map(x=>x.value),pubOn=v.includes('public'),n=v.length-(pubOn?1:0),b=f.querySelector('.post-btn'),note=f.querySelector('.pubnote');
  b.disabled=!v.length;b.textContent=!v.length?'Pick a board':pubOn?(n?`Post to Public + ${n} group${n>1?'s':''}`:'Post to Leaderboard (public)'):`Post to ${n} private group${n>1?'s':''}`;
  note.innerHTML=pubOn?'<b>Public:</b> your nickname, title, scores and the audio clip can be seen and played by <b>anyone</b>.':(n?'<b>Private group:</b> only people with the group code can see and play your clip.':'')};
  f.querySelectorAll('input[name=t]').forEach(x=>x.onchange=upd);upd();
  const ed=f.querySelector('#nickEdit');if(ed)ed.onclick=()=>openNickDialog(getNick(),c=>{const h=f.querySelector('#nick'),a=f.querySelector('#asNick');if(h)h.value=c;if(a)a.textContent=c});
}


// ---------- sharing ----------
async function shareText(j){const who=displayNick(j.nick||getNick());const text=`${who}'s fart "${j.title}" scored ${j.overall}/10 on the Rip-Rater 5000™.\n"${j.review}"`,url=location.origin;
  if(navigator.share){try{await navigator.share({title:'Rip-Rater 5000',text,url});return}catch(e){if(e.name==='AbortError')return}}
  try{await navigator.clipboard.writeText(text+'\n'+url);say('Copied to clipboard.')}catch{prompt('Copy this:',text+'\n'+url)}}
async function shareImage(j){say('Painting your score card…');
  try{const blob=await drawCard(j),file=new File([blob],'fart-review.png',{type:'image/png'});
    if(navigator.canShare&&navigator.canShare({files:[file]})){try{await navigator.share({files:[file],title:'Rip-Rater 5000',text:`"${j.title}" — ${j.overall}/10 · ${SITE}`});say('Shared.');return}catch(e){if(e.name==='AbortError'){say('');return}}}
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='fart-review.png';document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},2000);say('Score card downloaded.')
  }catch(e){say("Couldn't make the image: "+e.message,1)}}
function wobblyRect(c,x,y,w,h,j=5){c.beginPath();const pts=[];const seg=14;
  for(let i=0;i<=seg;i++)pts.push([x+w*i/seg,y+(Math.random()-.5)*j]);for(let i=1;i<=seg;i++)pts.push([x+w+(Math.random()-.5)*j,y+h*i/seg]);
  for(let i=1;i<=seg;i++)pts.push([x+w-w*i/seg,y+h+(Math.random()-.5)*j]);for(let i=1;i<seg;i++)pts.push([x+(Math.random()-.5)*j,y+h-h*i/seg]);
  c.moveTo(...pts[0]);pts.forEach(p=>c.lineTo(...p));c.closePath()}
function wrap(c,t,maxW){const w=t.split(' '),out=[];let line='';for(const x of w){const tryL=line?line+' '+x:x;if(c.measureText(tryL).width>maxW&&line){out.push(line);line=x}else line=tryL}if(line)out.push(line);return out}
async function drawCard(j){await Promise.all([document.fonts.load('80px "Marker"'),document.fonts.load('40px "Hand"')]);
  const W=1080,H=1350,cv=document.createElement('canvas');cv.width=W;cv.height=H;const c=cv.getContext('2d');
  c.fillStyle='#ece6d4';c.fillRect(0,0,W,H);c.strokeStyle='#d3cab2';c.lineWidth=6;for(let x=0;x<=W;x+=135){c.beginPath();c.moveTo(x,0);c.lineTo(x,H);c.stroke()}for(let y=0;y<=H;y+=135){c.beginPath();c.moveTo(0,y);c.lineTo(W,y);c.stroke()}
  c.save();c.translate(W/2,H/2);c.rotate(-0.012);c.translate(-W/2,-H/2);wobblyRect(c,70,90,W-140,H-200,7);c.fillStyle='#fbf8ef';c.fill();c.lineWidth=8;c.strokeStyle='#2b2418';c.stroke();c.restore();
  c.fillStyle='#5b6b2f';c.font='64px Marker';c.fillText('RIP-RATER 5000™',120,200);
  c.strokeStyle='#7d8a3c';c.lineWidth=7;c.lineCap='round';for(let k=0;k<3;k++){c.beginPath();const x0=860+k*32;c.moveTo(x0,215);for(let s=0;s<4;s++)c.quadraticCurveTo(x0+(s%2?-18:18),190-s*28,x0,175-s*28);c.stroke()}
  c.fillStyle='#2b2418';c.font='68px Marker';let y=310;for(const l of wrap(c,j.title,840).slice(0,3)){c.fillText(l,120,y);y+=78}
  c.fillStyle='#6b4a2b';c.font='40px Hand';c.fillText('by '+displayNick(j.nick||getNick()),120,y+8);y+=36;
  y+=20;c.font='190px Marker';c.lineWidth=12;c.strokeStyle='#2b2418';c.strokeText(String(j.overall),120,y+160);c.fillStyle='#d4a017';c.fillText(String(j.overall),120,y+160);
  const nw=c.measureText(String(j.overall)).width;c.font='70px Marker';c.fillStyle='#6b4a2b';c.fillText('/10',140+nw,y+160);
  const vc={Legit:'#5b6b2f',Suspicious:'#c08a12',Fake:'#a33a2a'}[j.verdict]||'#5b6b2f';c.save();c.translate(760,y+95);c.rotate(-0.16);c.strokeStyle=vc;c.lineWidth=9;wobblyRect(c,-150,-60,300,120,6);c.stroke();
  c.fillStyle=vc;c.font='60px Marker';c.textAlign='center';c.fillText(String(j.verdict||'Legit').toUpperCase(),0,22);c.restore();c.fillStyle='#6b4a2b';c.font='34px Hand';c.textAlign='center';c.fillText(`${j.fakeLikelihood??0}% fake`,760,y+200);c.textAlign='left';
  y+=230;for(const [n,k] of ROWS){const v=sc(j.scores,k);c.fillStyle='#2b2418';c.font='44px Hand';c.fillText(n,120,y+36);
    const tx=380,tw=500;c.fillStyle='#efe9d8';wobblyRect(c,tx,y,tw,46,3);c.fill();c.fillStyle='#7d8a3c';wobblyRect(c,tx,y,tw*v/10,46,3);c.fill();
    c.strokeStyle='#2b2418';c.lineWidth=5;wobblyRect(c,tx,y,tw,46,3);c.stroke();c.lineWidth=3;for(let i=1;i<4;i++){c.beginPath();c.moveTo(tx+tw*i/4,y+30);c.lineTo(tx+tw*i/4,y+46);c.stroke()}
    c.fillStyle='#2b2418';c.font='44px Marker';c.fillText(String(v),tx+tw+22,y+40);y+=86}
  c.fillStyle='#4a3f2d';c.font='italic 36px Hand';y+=14;if(j.review){const ls=wrap(c,'“'+j.review+'”',840);const sh=ls.slice(0,4);if(ls.length>4){let l=sh[3];while(c.measureText(l+'…”').width>840)l=l.slice(0,-1);sh[3]=l.replace(/[\s,.;:—-]+$/,'')+'…”'}for(const l of sh){c.fillText(l,120,y);y+=46}}
  c.fillStyle='#6b4a2b';c.font='40px Marker';c.textAlign='center';c.fillText(SITE,W/2,H-150);
  return new Promise((res,rej)=>cv.toBlob(b=>b?res(b):rej(new Error('canvas failed')),'image/png'))}

// ---------- history ----------
const load=()=>{try{return JSON.parse(localStorage.getItem(KEY))||[]}catch{return[]}};
function save(j){if(j._clip)putClip(j.date,j._clip);const nick=j.nick||getNick()||'';const h=load();h.unshift({token:j.token,posted:false,aiTitle:j.aiTitle,title:j.title,overall:j.overall,review:j.review,scores:j.scores,date:j.date,verdict:j.verdict,fakeLikelihood:j.fakeLikelihood,fakeLine:j.fakeLine,nick:nick||undefined});localStorage.setItem(KEY,JSON.stringify(h.slice(0,30)));renderHist()}
async function renderHist(){const h=load();let clips=new Set();try{clips=new Set((await idbAll('clips')).map(c=>c.date))}catch{}
  $('#history').innerHTML=h.length?h.map((x,i)=>{const ps=postState(x,clips.has(x.date));return `<li data-i="${i}"><span class="it"><b class="t">${esc(x.title)}</b> <span class="sc">${x.overall}/10</span><br><small>${new Date(x.date).toLocaleString()}${x.verdict?' · '+esc(x.verdict):''}</small></span><span class="postcol"><button class="btn mini-post" data-post="${i}" ${ps.ok?'':'disabled'}>Post…</button>${ps.ok?'':`<small class="why">${esc(ps.why)}</small>`}</span></li>`}).join(''):'<li class="empty">Nothing yet. Be brave.</li>';
  $$('#history li[data-i]').forEach(li=>li.onclick=e=>{if(e.target.closest('.mini-post'))return;show(h[li.dataset.i])});
  $$('#history [data-post]').forEach(b=>b.onclick=async()=>{const x=h[b.dataset.post];const c=await idbGet('clips',x.date);if(!c){say('The audio for that one is gone.',1);return}postLater({...x,_clip:c.clip})})}
$('#clear').onclick=()=>{if(confirm('Erase your history on this phone?')){localStorage.removeItem(KEY);renderHist()}};

// ---------- IndexedDB (saved farts + recent clips) ----------
var idb=()=>new Promise((res,rej)=>{const r=indexedDB.open('fartReviewer',2);r.onupgradeneeded=()=>{const d=r.result;if(!d.objectStoreNames.contains('farts'))d.createObjectStore('farts',{keyPath:'id'});if(!d.objectStoreNames.contains('clips'))d.createObjectStore('clips',{keyPath:'date'})};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
var tx=async(mode,fn,store='farts')=>{const d=await idb();return new Promise((res,rej)=>{const t=d.transaction(store,mode),st=t.objectStore(store),q=fn(st);t.oncomplete=()=>res(q&&q.result);t.onerror=()=>rej(t.error)})};
var idbAll=st=>tx('readonly',s=>s.getAll(),st).then(a=>a||[]),idbGet=(st,k)=>tx('readonly',s=>s.get(k),st);
const allSaved=async()=>(await idbAll('farts')).sort((a,b)=>b.date-a.date);
async function putClip(date,clip){try{await tx('readwrite',s=>s.put({date,clip}),'clips');const all=(await idbAll('clips')).sort((a,b)=>b.date-a.date);for(const c of all.slice(KEEP_CLIPS))await tx('readwrite',s=>s.delete(c.date),'clips');renderHist()}catch(e){console.warn(e)}}
async function saveFart(j,blob,ts,te,btn){try{if((await allSaved()).length>=MAXSAVE){say(`Your phone shelf is full (${MAXSAVE}). Delete one first.`,1);return}
  const {_local,_clip,features,...review}=j;await tx('readwrite',st=>st.put({id:j.date+'-'+Math.random().toString(36).slice(2,7),date:j.date,blob,clip:_clip||null,trimS:ts,trimE:te,review}));
  btn.innerHTML='Saved on this phone ✓';btn.disabled=true;renderSaved()}catch(e){say('Could not save: '+e.message,1)}}
let savedUrl=null;
async function renderSaved(){const el=$('#saved');let a=[];try{a=await allSaved()}catch{el.innerHTML='<li class="empty">Storage unavailable on this browser.</li>';return}
  $('#savedCount').textContent=`${a.length}/${MAXSAVE}`;
  el.innerHTML=a.length?a.map(x=>{const ps=postState(x.review,!!x.clip);return `<li><span class="it"><b class="t">${esc(x.review.title)}</b> <span class="sc">${x.review.overall}/10</span><br><small>${new Date(x.date).toLocaleString()} · ${esc(x.review.verdict||'')}</small></span>
   <span class="acts"><button class="ico" data-p="${x.id}" aria-label="Play">▶</button><button class="ico" data-e="${x.id}" aria-label="Rename">✎</button><button class="ico del" data-d="${x.id}" aria-label="Delete">✕</button></span>
   <span class="postrow"><button class="btn mini-post" data-sp="${x.id}" ${ps.ok?'':'disabled'}>Post to a leaderboard…</button>${ps.ok?'':`<small class="why">${esc(ps.why)}</small>`}</span></li>`}).join(''):'<li class="empty">Nothing saved. Tap “Save to my phone” on a review — it stays on this device only.</li>';
  el.querySelectorAll('[data-p]').forEach(b=>b.onclick=()=>{const x=a.find(y=>y.id===b.dataset.p);if(savedUrl)URL.revokeObjectURL(savedUrl);savedUrl=URL.createObjectURL(x.clip||x.blob);playOther(savedUrl,b,x.clip?0:(x.trimS||0),x.clip?0:(x.trimE||0))});
  el.querySelectorAll('[data-sp]').forEach(b=>b.onclick=()=>{const x=a.find(y=>y.id===b.dataset.sp);postLater({...x.review,_clip:x.clip})});
  el.querySelectorAll('[data-e]').forEach(b=>b.onclick=async()=>{const x=a.find(y=>y.id===b.dataset.e);const t=askTitle(x.review.title,x.review.aiTitle);if(t)await renameEverywhere(x.review.date,t)});
  el.querySelectorAll('[data-d]').forEach(b=>b.onclick=async()=>{if(!confirm('Delete this one from your phone?'))return;await tx('readwrite',st=>st.delete(b.dataset.d));renderSaved()})}

// ---------- post later ----------
function postState(x,hasClip){if(x.posted)return{ok:false,why:'Already posted ✓'};
  if(!x.token)return{ok:false,why:'No post ticket (reviewed before this feature)'};if(Date.now()-x.date>TOKEN_DAYS*864e5)return{ok:false,why:'Expired — must post within 7 days'};
  if(!hasClip)return{ok:false,why:'Audio no longer kept (only the last 10)'};return{ok:true}}
function postLater(j){show(j);say(getNick()?'Pick where to post it.':'Pick a nickname and where to post it.');setTimeout(()=>{const n=$('#nick'),f=$('#subForm');(n&&n.type!=='hidden'?n:f||n)?.scrollIntoView?.({block:'center'});if(n&&n.type!=='hidden')n.focus()},400)}
async function markPosted(date){const h=load();h.forEach(x=>{if(x.date===date){x.posted=true;x.token=null}});localStorage.setItem(KEY,JSON.stringify(h));
  try{for(const x of await allSaved())if(x.review.date===date){x.review.posted=true;x.review.token=null;await tx('readwrite',st=>st.put(x))}await tx('readwrite',s=>s.delete(date),'clips')}catch{}
  renderHist();renderSaved()}
async function submitLb(j,form){const raw=form.querySelector('#nick').value.trim(),nick=cleanNickLocal(raw)||setNick(raw);const btn=form.querySelector('.post-btn');if(!nick){say('Pick a nickname first (1–20 characters).',1);return}
  setNick(nick);j.nick=nick;const by=$('#cardBy');if(by)by.textContent='by '+nick;
  const sel=[...form.querySelectorAll('input[name=t]:checked')].map(x=>x.value);if(!sel.length){say('Pick at least one board.',1);return}
  const targets={public:sel.includes('public'),groups:sel.filter(x=>x!=='public')};
  btn.disabled=true;try{const fd=new FormData();fd.append('token',j.token);fd.append('nickname',nick);fd.append('title',j.title);fd.append('targets',JSON.stringify(targets));if(j.review)fd.append('review',j.review);if(j.fakeLine)fd.append('fakeLine',j.fakeLine);if(j._clip){if(!(await isCleanWav(j._clip)))throw new Error('This one was saved by an older version of the app, so its clip would play back choppy. Record a fresh one to post.');fd.append('clip',j._clip,'clip')}
    const r=await fetch('/api/leaderboard',{method:'POST',headers:VH,body:fd});const d=await r.json();
    if(!r.ok){if(r.status===426||d.update)showUpdate(true);if(r.status===409)await markPosted(j.date);throw new Error(d.error||'Post failed')}
    const gs=getGroups(),parts=Object.entries(d.ranks||{}).map(([k,v])=>k==='public'?`#${v} on Public`:`#${v} in ${esc((gs.find(g=>g.code===k)||{}).name||k)}`);
    form.outerHTML=`<p class="posted">Posted! ${parts.join(' · ')}</p>`;j.token=null;j.posted=true;j.nick=nick;const h=load();h.forEach(x=>{if(x.date===j.date)x.nick=nick});localStorage.setItem(KEY,JSON.stringify(h));await markPosted(j.date);
    if(!targets.public&&targets.groups.length){lbGroup=targets.groups[0];setTab('friends')}else setTab('lb');$('#tabbar').scrollIntoView({behavior:'smooth'})
  }catch(e){say(e.message,1);btn.disabled=false}}

// ---------- titles ----------
function askTitle(cur,ai){const v=prompt(`Rename your fart (max 40 characters)${ai&&ai!==cur?`\nAI's original: “${ai}”`:''}`,cur);if(v===null)return null;
  const t=v.normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g,'').replace(/\s+/g,' ').trim();if(!t||[...t].length>40){say('Title must be 1–40 characters.',1);return null}return t}
async function renameEverywhere(date,t){const h=load();h.forEach(x=>{if(x.date===date){x.aiTitle=x.aiTitle||x.title;x.title=t}});localStorage.setItem(KEY,JSON.stringify(h));renderHist();
  try{for(const x of await allSaved())if(x.review.date===date){x.review.aiTitle=x.review.aiTitle||x.review.title;x.review.title=t;await tx('readwrite',st=>st.put(x))}renderSaved()}catch{}
  const c=$('#cardTitle');if(c&&window._cardDate===date)c.textContent=t;say('Renamed.')}

// ---------- groups ----------
const getGroups=()=>{try{return JSON.parse(localStorage.getItem(GKEY))||[]}catch{return[]}};
const setGroups=g=>{localStorage.setItem(GKEY,JSON.stringify(g));renderGroups();syncTabs();if(curTab==='friends'&&!g.find(x=>x.code===lbGroup))loadLb()};
function addGroup(g){const a=getGroups().filter(x=>x.code!==g.code);a.unshift({code:g.code,name:g.name});lbGroup=g.code;setGroups(a);if(curTab==='friends')loadLb()}
function renderGroups(){const a=getGroups();$('#groups').innerHTML=a.length?a.map(g=>`<li><span class="it"><b class="t">${esc(g.name)}</b><br><small>Code <b class="code">${esc(g.code)}</b></small></span><span class="acts"><button class="btn mini-post" data-cp="${esc(g.code)}">Invite link</button><button class="ico del" data-lv="${esc(g.code)}" aria-label="Leave">✕</button></span></li>`).join(''):'<li class="empty">No groups yet.</li>';
  $$('#groups [data-cp]').forEach(b=>b.onclick=async()=>{const g=a.find(x=>x.code===b.dataset.cp),url=`${location.origin}/?group=${g.code}`,text=`Join my Rip-Rater 5000 board “${g.name}” — code ${g.code}`;
    if(navigator.share){try{await navigator.share({title:'Rip-Rater 5000 group',text,url});return}catch(e){if(e.name==='AbortError')return}}
    try{await navigator.clipboard.writeText(text+'\n'+url);say('Invite link copied.')}catch{prompt('Copy this invite:',url)}});
  $$('#groups [data-lv]').forEach(b=>b.onclick=()=>{if(confirm('Leave this group on this phone? (You can rejoin with the code.)'))setGroups(getGroups().filter(x=>x.code!==b.dataset.lv))})}
async function joinCode(code,quiet){code=String(code||'').toUpperCase().replace(/[^A-Z0-9]/g,'');if(code.length!==6){say('Codes are 6 characters.',1);return false}
  const r=await fetch('/api/group?code='+code);const d=await r.json().catch(()=>({}));if(!r.ok){say(d.error||'No group with that code.',1);return false}
  addGroup(d);if(!quiet)say(`Joined “${d.name}”.`);return d}
$('#mkGroup').onsubmit=async e=>{e.preventDefault();const name=$('#gName').value.trim();if(!name){say('Give your group a name.',1);return}
  const r=await fetch('/api/group',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name})});const d=await r.json().catch(()=>({}));
  if(!r.ok){say(d.error||'Could not create group',1);return}addGroup(d);$('#gName').value='';say(`Created “${d.name}” — code ${d.code}. Send friends the invite link.`)};
$('#joinGroup').onsubmit=async e=>{e.preventDefault();if(await joinCode($('#gCode').value))$('#gCode').value=''};

// ---------- leaderboard ----------
let lbData=null,lbScope='public',lbGroup=null,lbPeriod=localStorage.getItem('lbPeriodV2')||'all',lbRank=localStorage.getItem('lbRank')==='audience'?'audience':'ai',lbAud={},lbShown=10;
function audOf(e){const a=lbAud[e.id];return a&&a.votes?a:{avg:e.audienceScore,votes:e.audienceVotes||0,mine:null}}
function fmt1(n){const x=Number(n);return Number.isFinite(x)?x.toFixed(1):'—'}
function syncTabs(){const gs=getGroups();if(!gs.find(g=>g.code===lbGroup))lbGroup=gs[0]?.code||null;
  $$('.ptab[data-p]').forEach(t=>t.classList.toggle('on',t.dataset.p===lbPeriod));
  $$('.ptab[data-rank]').forEach(t=>t.classList.toggle('on',t.dataset.rank===lbRank));
  $('#groupPick').hidden=!gs.length;$('#groupSel').innerHTML=gs.map(g=>`<option value="${esc(g.code)}" ${g.code===lbGroup?'selected':''}>${esc(g.name)} (${esc(g.code)})</option>`).join('')}
async function loadAudience(ids){if(!ids.length){lbAud={};return}try{const r=await fetch('/api/audience?voter='+encodeURIComponent(voterId())+'&ids='+ids.map(encodeURIComponent).join(','),{cache:'no-store'});const j=await r.json();if(r.ok)lbAud=j.scores||{}}catch{}}
async function loadLb(){syncTabs();const el=$(lbScope==='public'?'#lb':'#glb');
  if(lbScope==='groups'&&!lbGroup){lbData=null;el.innerHTML='<li class="empty">Create or join a friends-only board below.</li>';return}
  const sc=lbScope+(lbScope==='groups'?lbGroup:'');try{const r=await fetch('/api/leaderboard'+(lbScope==='groups'?'?group='+lbGroup:''),{cache:'no-store'});const d=await r.json();if(sc!==lbScope+(lbScope==='groups'?lbGroup:''))return;lbData=d;if(!r.ok)throw new Error(lbData.error);const ids=[...(d.allTime||[]),...(d.week||[])].map(e=>e.id).filter(Boolean);await loadAudience(ids);if(sc!==lbScope+(lbScope==='groups'?lbGroup:''))return;
    if(lbPeriod==='week'&&!(d.week||[]).length&&(d.allTime||[]).length)lbPeriod='all';
    drawLb()}catch(e){el.innerHTML=`<li class="empty">${esc(e.message||'Leaderboard unavailable.')}</li>`}}
function rankedList(){
  const a=(lbData[lbPeriod==='week'?'week':'allTime']||[]).map(softenFake);
  if(lbRank==='audience')a.sort((x,y)=>((audOf(y).votes?Number(audOf(y).avg):-1)-(audOf(x).votes?Number(audOf(x).avg):-1))||((Number(y.overall)||0)-(Number(x.overall)||0)));
  else a.sort((x,y)=>(Number(y.overall)||0)-(Number(x.overall)||0));
  return a;
}
function scorePair(e){
  const aud=audOf(e);
  const ai=`<span class="scorebit"><small>AI</small><b class="pts critic">${fmt1(e.overall)}</b></span>`;
  const au=`<span class="scorebit"><small>Audience</small><b class="pts audience">${aud.votes?fmt1(aud.avg):'—'}</b></span>`;
  return `<span class="dual">${lbRank==='audience'?au+ai:ai+au}</span>`;
}
function drawLb(){if(!lbData)return;const a=rankedList(),shown=a.slice(0,lbShown),el=$(lbScope==='public'?'#lb':'#glb');
  el.innerHTML=shown.length?shown.map((e,i)=>`<li class="lbrow${e.verdict==='Fake'?' isfake':''}" data-id="${esc(e.id)}" tabindex="0" role="button" aria-label="Open ${esc(e.title)} by ${esc(displayNick(e.nick))}"><span class="rk r${i+1}">${i+1}</span><span class="nm"><b>${esc(displayNick(e.nick))}</b><small class="ttl">${clipBtn(e)}“${esc(e.title)}”</small></span>${scorePair(e)}<span class="chev" aria-hidden="true">›</span></li>`).join(''):'<li class="empty">No entries yet. Be the first legend.</li>';
  const moreId=el.id+'More';let more=document.getElementById(moreId);
  if(!more){more=document.createElement('button');more.id=moreId;more.type='button';more.className='btn ghost showmore';el.insertAdjacentElement('afterend',more)}
  const other=document.getElementById((el.id==='lb'?'glb':'lb')+'More');if(other)other.hidden=true;
  if(a.length>shown.length){more.hidden=false;more.textContent='Show more';more.onclick=()=>{lbShown+=10;drawLb()}}else more.hidden=true;
  el.querySelectorAll('[data-clip]').forEach(b=>b.onclick=ev=>{ev.stopPropagation();playOther('/api/clip?id='+b.dataset.clip,b)});
  el.querySelectorAll('li[data-id]').forEach(li=>{const item=a.find(x=>x.id===li.dataset.id);const open=()=>openDetail(item,a.indexOf(item)+1);li.onclick=open;li.onkeydown=ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();open()}}});
}
function openAudSeed(){
  if(localStorage.getItem('audIntro')||!lbData)return;
  const pool=[...(lbData.allTime||[]),...(lbData.week||[])].map(softenFake).filter(e=>e.hasClip&&e.id).sort((x,y)=>(Number(y.overall)||0)-(Number(x.overall)||0));
  const top=[];for(const e of pool){if(top.some(t=>t.id===e.id))continue;top.push(e);if(top.length===3)break}
  if(!top.length)return;
  const body=$('#seedBody');if(!body)return;
  body.innerHTML=top.map(e=>`<div class="seedrow"><div class="ttl">${clipBtn(e)}“${esc(e.title)}”</div><div class="who">${esc(displayNick(e.nick))} · AI ${fmt1(e.overall)}</div><div class="aud-pick" data-id="${esc(e.id)}"><input class="aud-range" type="range" min="0" max="10" step="0.1" value="7" aria-label="Rate ${esc(e.title)}"><b class="aud-num">7.0</b></div></div>`).join('');
  body.querySelectorAll('[data-clip]').forEach(b=>b.onclick=ev=>{ev.stopPropagation();playOther('/api/clip?id='+b.dataset.clip,b)});
  body.querySelectorAll('.aud-pick').forEach(row=>{const range=row.querySelector('.aud-range'),num=row.querySelector('.aud-num');range.oninput=()=>{num.textContent=fmt1(range.value)};range.onchange=async()=>{try{const r=await fetch('/api/audience',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({voter:voterId(),entryId:row.dataset.id,score:Number(range.value)})});const j=await r.json();if(!r.ok)throw new Error(j.error||'Vote failed');lbAud[row.dataset.id]=j.score;drawLb()}catch(err){say(err.message||'Vote failed',1)}}});
  const exit=$('#seedExit'), done=$('#seedDone'); if(exit)exit.onclick=closeSeed; if(done)done.onclick=closeSeed;
  const dlg=$('#seedDialog');if(dlg&&dlg.showModal&&!dlg.open)dlg.showModal();
}
function closeSeed(){localStorage.setItem('audIntro','1');lbStop();const dlg=$('#seedDialog');if(dlg&&dlg.open&&dlg.close)dlg.close()}

function fakeBadge(e){const p=e.fakeLikelihood,v=vOf(e.verdict);if(p==null&&v==='Legit')return'';
  const ic={Legit:'',Suspicious:'🤨 ',Fake:'🤥 '}[v];return `<span class="fb ${v}">${ic}${p==null?esc(v.toLowerCase()):p+'% fake'}</span>`}
// ---------- leaderboard detail view ----------
let dlg=$('#detail');let dlgId=null;
function fmtDur(x){return x==null?'':(Math.round(x*10)/10)+'s'}
function wireAudGauge(root, entryId){
  const svg=root.querySelector('.gauge.vote'); if(!svg||!entryId)return;
  const needle=svg.querySelector('.needle'), arc=svg.querySelector('.arcfill'), num=root.querySelector('.aud-live');
  let dragging=false, last=7;
  const read=ev=>{
    const r=svg.getBoundingClientRect();
    const cx=r.left+r.width*0.5, cy=r.top+r.height*(100/118);
    let ang=Math.atan2(ev.clientX-cx, -(ev.clientY-cy))*180/Math.PI;
    ang=Math.max(-90, Math.min(90, ang));
    const score=Math.round(((ang+90)/18)*10)/10;
    return {ang, score:Math.max(0, Math.min(10, score))};
  };
  const paint=({ang, score})=>{last=score; if(needle)needle.style.transform=`rotate(${ang}deg)`; if(arc)arc.style.strokeDasharray=`${score*10} 100`; if(num)num.innerHTML=`${fmt1(score)}<small>/10</small>`};
  const move=ev=>{if(dragging)paint(read(ev))};
  const up=async ev=>{
    if(!dragging)return; dragging=false;
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
    const got=read(ev); paint(got);
    try{const r=await fetch('/api/audience',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({voter:voterId(),entryId,score:got.score})});const j=await r.json();if(!r.ok)throw new Error(j.error||'Vote failed');lbAud[entryId]=j.score;if(curTab==='lb'||curTab==='friends')drawLb()}catch(err){say(err.message||'Vote failed',1)}
  };
  svg.addEventListener('pointerdown', ev=>{ev.preventDefault(); dragging=true; try{svg.setPointerCapture(ev.pointerId)}catch{} paint(read(ev)); window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)});
}
function renderDetail(e,pos,more){const d=softenFake({...e,...(more||{})}),board=lbScope==='public'?'Public':((getGroups().find(g=>g.code===lbGroup)||{}).name||'Group');
  const aud=audOf(d);if(aud.votes){d.audienceScore=aud.avg;d.audienceVotes=aud.votes}const mine=aud.mine!=null?aud.mine:(d.audienceScore!=null?d.audienceScore:7);
  const facts=[`#${pos} ${lbPeriod==='week'?'this week':'all-time'} on ${esc(board)}`,new Date(d.date).toLocaleString([], {dateStyle:'medium',timeStyle:'short'}),d.durationSec!=null?fmtDur(d.durationSec)+' long':'',d.peakDb!=null?`peak ${Math.round(d.peakDb)} dB`:'',d.pitchHz?`~${Math.round(d.pitchHz)} Hz`:''].filter(Boolean);
  const actions=`<div class="actions two detail-actions">${d.id?`<button class="btn play2" id="dPlay">▶ Play it</button>`:'<span></span>'}<button class="btn ghost" id="dShare">Share card</button></div>`;
  $('#dBody').innerHTML=`<div class="card in detail${d.verdict==='Fake'?' isfake':''}">
   <div class="card-head"><h3 id="dTitle">${clipBtn(d)}${esc(d.title)}</h3>${headVerdict(d)}</div>
   <p class="byline">by ${esc(displayNick(d.nick))}${d.aiTitle&&d.aiTitle!==d.title?` · <small>AI named it “${esc(d.aiTitle)}”</small>`:''}</p>
   ${cardCore(d,{vote:!!d.id,mine,hideVerdict:true,afterBars:actions})}
   ${more===undefined?'<p class="sub dload">Loading the full review…</p>':more===null?'<p class="sub dload">Couldn’t load the full review.</p>':!more.full&&!d.review?'<p class="sub dload">Posted before reviews were saved to the board, so only the scores survive.</p>':''}
   <p class="dfacts">${facts.join(' · ')}</p></div>`;
  requestAnimationFrame(()=>$('#dBody').querySelectorAll('.fill').forEach(x=>x.style.width=x.dataset.w+'%'));
  const pb=$('#dPlay');if(pb)pb.onclick=()=>playOther('/api/clip?id='+d.id,pb);
  $('#dBody').querySelectorAll('[data-clip]').forEach(b=>b.onclick=ev=>{ev.stopPropagation();playOther('/api/clip?id='+b.dataset.clip,b)});
  $('#dShare').onclick=()=>shareImage(d);
  if(d.id)wireAudGauge($('#dBody'), d.id);
}
async function openDetail(e,pos){if(!e)return;dlgId=e.id;renderDetail(e,pos);if(!dlg.open){dlg.showModal?dlg.showModal():dlg.setAttribute('open','')}
  try{const q=new URLSearchParams({id:e.id});if(lbScope==='groups'&&lbGroup)q.set('group',lbGroup);const r=await fetch('/api/leaderboard?'+q,{cache:'no-store'});const j=await r.json();if(dlgId!==e.id)return;if(!r.ok)throw 0;renderDetail(e,pos,j.entry)}catch{if(dlgId===e.id)renderDetail(e,pos,null)}}
function closeDetail(){lbStop();dlgId=null;if(dlg.close)dlg.close();else dlg.removeAttribute('open')}
function bindStatic(){
  rec=$('#rec');label=$('#recLabel');statusEl=$('#status');bar=$('#bar');resultEl=$('#result');upBtn=$('#upBtn');upIn=$('#upIn');dlg=$('#detail');
  if(rec)rec.onclick=()=>mr&&mr.state==='recording'?stop():start();
  if(upBtn&&upIn){upBtn.onclick=()=>upIn.click();upIn.onchange=onUpload}
  const clear=$('#clear');if(clear)clear.onclick=()=>{if(confirm('Erase your history on this phone?')){localStorage.removeItem(KEY);renderHist()}};
  const dClose=$('#dClose');if(dClose)dClose.onclick=closeDetail;
  if(dlg&&dlg.dataset.bound!=='1'){dlg.dataset.bound='1';dlg.addEventListener('click',ev=>{if(ev.target===dlg)closeDetail()});dlg.addEventListener('close',()=>{lbStop();dlgId=null})}
  $$('.ptab[data-p]').forEach(t=>t.onclick=()=>{lbPeriod=t.dataset.p;lbShown=10;localStorage.setItem('lbPeriodV2',lbPeriod);syncTabs();drawLb()});
  $$('.ptab[data-rank]').forEach(t=>t.onclick=()=>{lbRank=t.dataset.rank;lbShown=10;localStorage.setItem('lbRank',lbRank);syncTabs();drawLb()});
  const groupSel=$('#groupSel');if(groupSel)groupSel.onchange=e=>{lbGroup=e.target.value;loadLb()};
  const mk=$('#mkGroup');if(mk)mk.onsubmit=async e=>{e.preventDefault();const name=$('#gName').value.trim();if(!name){say('Give your group a name.',1);return}
    const r=await fetch('/api/group',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name})});const d=await r.json().catch(()=>({}));
    if(!r.ok){say(d.error||'Could not create group',1);return}addGroup(d);$('#gName').value='';say(`Created “${d.name}” — code ${d.code}. Send friends the invite link.`)};
  const jn=$('#joinGroup');if(jn)jn.onsubmit=async e=>{e.preventDefault();if(await joinCode($('#gCode').value))$('#gCode').value=''};
  $$('.tb').forEach(b=>b.onclick=()=>{if(b.dataset.tab==='wars'){armWarsAudio();const f=openingClip(warsCache);if(f&&f.id){warsStartedId=f.id;loadClipUrl(f.id).then(url=>{p2.muted=false;p2.src=url;const pr=p2.play();if(pr)pr.catch(()=>{warsStartedId=null})}).catch(()=>{warsStartedId=null})}}setTab(b.dataset.tab);const tb=$('#tabbar');if(tb.getBoundingClientRect().top<0||tb.getBoundingClientRect().top>innerHeight*.6)tb.scrollIntoView({behavior:'smooth'})});
  const seedDone=$('#seedDone');if(seedDone)seedDone.onclick=closeSeed;
  const seedExit=$('#seedExit');if(seedExit)seedExit.onclick=closeSeed;
  const home=$('#homeSave');if(home)home.onclick=openInstall;
  const installClose=$('#installClose');if(installClose)installClose.onclick=()=>{const d=$('#installHelp');if(d&&d.close)d.close()};
  const adminOpen=$('#adminOpen');if(adminOpen)adminOpen.onclick=openAdmin;
  const adminClose=$('#adminClose');if(adminClose)adminClose.onclick=()=>{const d=$('#adminDialog');if(d&&d.close)d.close()};
  const adminLogin=$('#adminLogin');if(adminLogin&&adminLogin.dataset.bound!=='1'){adminLogin.dataset.bound='1';adminLogin.onsubmit=onAdminLogin}
  const seedDlg=$('#seedDialog');if(seedDlg&&seedDlg.dataset.bound!=='1'){seedDlg.dataset.bound='1';seedDlg.addEventListener('close',()=>{localStorage.setItem('audIntro','1');lbStop()})}
  renderNickBar();
}
window.__raterBind=bindStatic;

// ---------- tabs ----------
var TABS=['lb','wars','friends','saved','history'],TKEY='frTab',curTab=null;
function setTab(t,noSave){if(!TABS.includes(t))t='lb';curTab=t;if(!noSave)localStorage.setItem(TKEY,t);else localStorage.setItem(TKEY,t);
  $$('.tb').forEach(b=>{const on=b.dataset.tab===t;b.classList.toggle('on',on);b.setAttribute('aria-selected',on)});
  $$('.tp').forEach(p=>p.hidden=p.dataset.pan!==t);
  if(t==='lb'){lbScope='public';loadLb()}else if(t==='friends'){lbScope='groups';loadLb()}else if(t==='saved')renderSaved();else if(t==='wars')renderWars();else renderHist()}
$$('.tb').forEach(b=>b.onclick=()=>{if(b.dataset.tab==='wars')unlockAudio();setTab(b.dataset.tab);const tb=$('#tabbar');if(tb.getBoundingClientRect().top<0||tb.getBoundingClientRect().top>innerHeight*.6)tb.scrollIntoView({behavior:'smooth'})});

// ---------- fart wars ----------
function voterId(){let id=localStorage.getItem('warsVoter');if(!id){id=(crypto.randomUUID&&crypto.randomUUID())||(Date.now().toString(36)+Math.random().toString(36).slice(2));localStorage.setItem('warsVoter',id)}return id}
function warsSleep(ms){return new Promise(r=>setTimeout(r,ms))}
function warsWait(el,ms,nextId){return new Promise(res=>{const t=setTimeout(res,ms);const host=el.querySelector('.intro-stage')||el;const b=document.createElement('button');b.type='button';b.className='btn ghost skipwars';b.textContent='Continue';b.onclick=()=>{clearTimeout(t);if(nextId){warsStartedId=nextId;loadClipUrl(nextId).then(url=>{p2.muted=false;p2.src=url;const pr=p2.play();if(pr)pr.catch(()=>{if(warsStartedId===nextId)warsStartedId=null})}).catch(()=>{if(warsStartedId===nextId)warsStartedId=null})}res()};host.appendChild(b)})}
function armWarsAudio(){try{p2.muted=true;if(!p2.src)p2.src='data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';const p=p2.play();if(p)p.catch(()=>{})}catch{}}
function openingClip(d){if(!d||d.myVote||d.phase==='results')return null;if(d.lastWeek&&(d.lastWeek.votes.a+d.lastWeek.votes.b)>0)return null;return d.a&&d.a.id?d.a:null}
function leadOf(card){const a=card.votes.a,b=card.votes.b;if(a===b)return null;return a>b?card.a:card.b}
function marginLine(card){const a=card.votes.a,b=card.votes.b,diff=Math.abs(a-b);if(!diff)return `Tie, ${a}–${b}.`;const w=leadOf(card);return `${esc(w.title)} won by ${diff} vote${diff===1?'':'s'} (${Math.max(a,b)}–${Math.min(a,b)}).`}
function paintChamp(d){const champ=$('#championBanner');if(!champ)return;const src=d.phase==='results'?d:d.lastWeek;const lead=src&&leadOf(src);if(!lead){champ.hidden=true;return}champ.hidden=false;const diff=Math.abs(src.votes.a-src.votes.b);$('#champName').textContent=`${displayNick(lead.nick)} — “${lead.title}” by ${diff}`}
function weeksLabel(n){return `${n} week${n===1?'':'s'} won`}
function paintWeeks(d){const el=$('#weeksWon');if(!el)return;const n=Number(d&&d.weeksWon)||0;if(!d||!d.winnerId||n<1){el.hidden=true;return}el.hidden=false;el.textContent=weeksLabel(n)}
function fighterInner(f){const n=Number(f&&f.weeksWon)||0;const badge=n>=1?`<div class="weeks-badge">${weeksLabel(n)}</div>`:'';return `<div class="who">${esc(displayNick(f.nick))}</div><div class="ttl">${clipBtn(f)}“${esc(f.title)}”</div><div class="crit">AI critic ${esc(f.overall)}</div>${badge}`}
function fighterBlock(f){return `<div class="fighter intro-pop">${fighterInner(f)}</div>`}
function bindWarsPlays(el){el.querySelectorAll('[data-clip]').forEach(b=>b.onclick=ev=>{ev.stopPropagation();playOther('/api/clip?id='+b.dataset.clip,b)})}
function resultCard(card,label){const lead=leadOf(card);return `<div class="war-result intro-pop"><p class="war-kicker">${esc(label)}</p>${lead?`<p class="war-won">${esc(displayNick(lead.nick))}</p><p class="ttl">${clipBtn(lead)}“${esc(lead.title)}”</p><p class="war-margin">${marginLine(card)}</p>`:`<p class="war-margin">${marginLine(card)}</p>`}</div>`}
let warsGen=0, warsCache=null, warsStartedId=null;
async function renderWars(skipShow, ready){
  const gen=++warsGen;const el=$('#warsArena');if(!el)return;
  if(!ready)el.innerHTML='<p class="empty">Opening the ring…</p>';
  let d=ready;
  if(!d){try{const r=await fetch('/api/wars?voter='+encodeURIComponent(voterId()),{cache:'no-store'});d=await r.json();if(!r.ok)throw new Error(d.error||'Wars unavailable')}catch(e){el.innerHTML=`<p class="empty">${esc(e.message||'Wars unavailable.')}</p>`;return}}
  if(gen!==warsGen)return;warsCache=d;paintChamp(d);paintWeeks(d);
  if(d.winnerId){const mark=f=>f&&f.id===d.winnerId?{...f,weeksWon:d.weeksWon||0}:f;d.a=mark(d.a);d.b=mark(d.b);if(d.lastWeek){d.lastWeek.a=mark(d.lastWeek.a);d.lastWeek.b=mark(d.lastWeek.b)}}
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pause=async(ms,nextId)=>{if(reduced||skipShow)return;await warsWait(el,ms,nextId);};
  async function introduce(f,kicker,nextId){
    el.innerHTML=`<div class="intro-stage"><p class="war-kicker">${esc(kicker)}</p><div class="intro-one">${fighterBlock(f)}</div></div>`;
    bindWarsPlays(el);
    if(skipShow)return;
    const btn=el.querySelector('[data-clip]');
    const already=warsStartedId===f.id;
    if(already)warsStartedId=null;
    const playing=f&&f.id?playClipUntilEnd(f.id,btn,already):warsSleep(900);
    const skip=warsWait(el,reduced?900:45000,nextId);
    await Promise.race([playing,skip]);
    if(warsStartedId!==nextId)lbStop();
  }
  if(!skipShow&&d.lastWeek&&(d.lastWeek.votes.a+d.lastWeek.votes.b)>0){el.innerHTML=resultCard(d.lastWeek,'Last week');bindWarsPlays(el);await pause(2500,d.a&&d.a.id);if(gen!==warsGen)return}
  if(d.phase==='results'){el.innerHTML=resultCard(d,'Sunday night')+'<p class="sub wars-when">New pair Monday morning.</p>';bindWarsPlays(el);return}
  if(!skipShow&&!d.myVote){
    await introduce(d.a,'This fart',d.b&&d.b.id);if(gen!==warsGen)return;
    await introduce(d.b,'VS this fart');if(gen!==warsGen)return;
  }
  const my=d.myVote;
  el.innerHTML=`<div class="matchup">
    <div class="fighter ${my==='a'?'won':''}">${fighterInner(d.a)}<button type="button" class="btn vote" data-c="a" ${my?'disabled':''}>${my==='a'?'Your vote':'Vote'}</button><div class="tally">${d.votes.a} votes</div></div>
    <div class="vs">VS</div>
    <div class="fighter ${my==='b'?'won':''}">${fighterInner(d.b)}<button type="button" class="btn vote" data-c="b" ${my?'disabled':''}>${my==='b'?'Your vote':'Vote'}</button><div class="tally">${d.votes.b} votes</div></div>
  </div>${my?'<p class="war-note">Vote saved.</p>':''}`;
  bindWarsPlays(el);
  el.querySelectorAll('.vote').forEach(btn=>btn.onclick=async()=>{
    const choice=btn.dataset.c;
    if(choice!=='a'&&choice!=='b')return;
    btn.disabled=true;
    try{
      const r=await fetch('/api/wars',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({voter:voterId(),choice,weekId:d.weekId})});
      const j=await r.json();
      if(!r.ok)throw new Error(j.error||'Vote failed');
      const votes={a:Number(j.votes&&j.votes.a)||0,b:Number(j.votes&&j.votes.b)||0};
      let mine=j.myVote;
      if(mine!=='a'&&mine!=='b'){mine=choice;votes[choice]+=1}
      renderWars(true,{...j,myVote:mine,votes});
    }catch(e){
      const note=document.createElement('p');note.className='war-note err';note.textContent=e.message||'Vote failed';el.appendChild(note);btn.disabled=false;
    }
  });
}
(async()=>{try{const r=await fetch('/api/wars?voter='+encodeURIComponent(voterId()),{cache:'no-store'});if(r.ok){const d=await r.json();warsCache=d;[d.a,d.b].forEach(f=>f&&f.id&&loadClipUrl(f.id).catch(()=>{}));paintChamp(d);paintWeeks(d)}}catch{}})();

// ---------- first-visit nickname popup ----------
function maybeAskNick(){if(!getNick())openNickDialog('')}
let installEvent=null;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e});
function openInstall(){
  if(installEvent){const ev=installEvent;installEvent=null;ev.prompt();return}
  const dlg=$('#installHelp'),p=$('#installText');if(!dlg||!p)return;
  const ua=navigator.userAgent||'';
  p.textContent=/iphone|ipad|ipod/i.test(ua)?'Tap the Share button, then Add to Home Screen.':/android/i.test(ua)?'Tap the browser menu, then Add to Home screen or Install app.':'Use the browser menu and choose Install app or Add to Home Screen.';
  if(!dlg.open)dlg.showModal?dlg.showModal():dlg.setAttribute('open','');
}
async function drawAdmin(entries){
  const list=$('#adminList'),form=$('#adminLogin');if(!list)return;
  if(form)form.hidden=true;list.hidden=false;
  list.innerHTML=entries.map(e=>`<div class="admin-row${e.hidden?' gone':''}"><div><b>${esc(e.title||'(blank title)')}</b><small>${esc(e.nick||'Anonymous')} · ${esc(e.overall)}</small></div><button type="button" class="btn ghost" data-id="${esc(e.id)}" data-act="${e.hidden?'restore':'hide'}">${e.hidden?'Restore':'Delete'}</button></div>`).join('')||'<p class="empty">No posts.</p>';
  list.querySelectorAll('button[data-id]').forEach(b=>b.onclick=async()=>{
    b.disabled=true;
    try{const r=await fetch('/api/admin',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:b.dataset.act,id:b.dataset.id})});const j=await r.json();if(!r.ok)throw new Error(j.error||'Could not update');const again=await fetch('/api/admin');const data=await again.json();if(!again.ok)throw new Error(data.error||'Could not reload');drawAdmin(data.entries||[]);if(curTab==='lb'||curTab==='friends')loadLb()}catch(err){b.disabled=false;const er=$('#adminErr');if(er){er.hidden=false;er.textContent=err.message||'Could not update'}}
  });
}
async function openAdmin(){
  const dlg=$('#adminDialog');if(!dlg)return;
  if(!dlg.open)dlg.showModal?dlg.showModal():dlg.setAttribute('open','');
  const err=$('#adminErr');if(err)err.hidden=true;
  try{const r=await fetch('/api/admin');if(r.ok){const d=await r.json();drawAdmin(d.entries||[]);return}}catch{}
  const form=$('#adminLogin'),list=$('#adminList');if(form)form.hidden=false;if(list)list.hidden=true;
}
async function onAdminLogin(e){
  e.preventDefault();
  const err=$('#adminErr'),pass=$('#adminPass');
  try{const r=await fetch('/api/admin',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'login',password:pass?pass.value:''})});const j=await r.json();if(!r.ok)throw new Error(j.error||'Wrong password.');if(pass)pass.value='';openAdmin()}catch(ex){if(err){err.hidden=false;err.textContent=ex.message||'Wrong password.'}}
}
if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
bindStatic();
(async()=>{const q=new URLSearchParams(location.search).get('group');
  let start=TABS.includes(localStorage.getItem(TKEY))?localStorage.getItem(TKEY):'lb';
  if(q){const g=await joinCode(q,true);history.replaceState(null,'',location.pathname);if(g){lbGroup=g.code;say(`Joined “${g.name}”. Post a fart to its board!`)}start='friends'}
  renderNickBar();renderGroups();renderHist();renderSaved();setTab(start,true);maybeAskNick()})();
