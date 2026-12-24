// Audio analysis — runs entirely in the browser.
function trimLoud(buf){const x=buf.getChannelData(0),sr=buf.sampleRate,H=1024;let pk=0;for(const v of x)pk=Math.max(pk,Math.abs(v));const g=pk*0.1;let st=-1,en=-1;
  for(let s=0;s<x.length;s+=H){let e=0;const n=Math.min(H,x.length-s);for(let i=0;i<n;i++)e+=x[s+i]**2;if(Math.sqrt(e/n)>=g){if(st<0)st=s;en=s+n}}
  if(st<0)return{buf,s:0,e:buf.duration};st=Math.max(0,st-sr*0.1|0);en=Math.min(x.length,en+(sr*0.1|0));
  const out=new AudioBuffer({length:en-st,numberOfChannels:1,sampleRate:sr});out.copyToChannel(x.slice(st,en),0);return{buf:out,s:st/sr,e:en/sr}}
function fftMag(x){const n=x.length,re=Float64Array.from(x),im=new Float64Array(n);
  for(let i=1,j=0;i<n;i++){let b=n>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j){[re[i],re[j]]=[re[j],re[i]]}}
  for(let len=2;len<=n;len<<=1){const a=-2*Math.PI/len;for(let i=0;i<n;i+=len)for(let k=0;k<len/2;k++){const c=Math.cos(a*k),s=Math.sin(a*k),p=i+k,q=p+len/2,tr=re[q]*c-im[q]*s,ti=re[q]*s+im[q]*c;re[q]=re[p]-tr;im[q]=im[p]-ti;re[p]+=tr;im[p]+=ti}}
  const m=new Float64Array(n/2);for(let i=0;i<n/2;i++)m[i]=Math.hypot(re[i],im[i]);return m}
const db=v=>Math.max(-100,20*Math.log10(v||1e-10));
const sd=a=>{if(!a.length)return 0;const m=a.reduce((x,y)=>x+y,0)/a.length;return Math.sqrt(a.reduce((x,y)=>x+(y-m)**2,0)/a.length)};
function features(buf){
  const x=buf.getChannelData(0),sr=buf.sampleRate,N=2048,H=1024;let peak=0,sum=0,clip=0;for(const v of x){const a=Math.abs(v);if(a>peak)peak=a;if(a>0.98)clip++;sum+=v*v}
  const gRms=Math.sqrt(sum/x.length),gate=Math.max(peak*0.05,1e-4);
  const harm=[],spb=[],pur=[];let fi=0;const rmsF=[],cents=[],pitches=[],flat=[],zcr=[];let active=0,frames=0,crack=0,prev=0;
  const win=new Float64Array(N);for(let i=0;i<N;i++)win[i]=.5-.5*Math.cos(2*Math.PI*i/N);
  for(let s=0;s+N<=x.length;s+=H){frames++;const fr=x.subarray(s,s+N);let e=0,z=0;for(let i=0;i<N;i++){e+=fr[i]*fr[i];if(i&&(fr[i]>=0)!==(fr[i-1]>=0))z++}
    const r=Math.sqrt(e/N);if(r<gate){prev=r;continue}active++;rmsF.push(db(r));zcr.push(z/N);if(prev>0&&r/prev>2.5)crack++;prev=r;
    const m=fftMag(Array.from(fr,(v,i)=>v*win[i]));let ws=0,ms=0,ms2=0,ls=0,best=0,bi=0;const lo=Math.floor(40*N/sr),hi=Math.floor(1000*N/sr);
    for(let i=1;i<m.length;i++){const f=i*sr/N;if(f<=8000){ws+=f*m[i];ms+=m[i]}ls+=Math.log(m[i]+1e-12);ms2+=m[i];if(i>=lo&&i<=hi&&m[i]>best){best=m[i];bi=i}}
    {let tp=0,sb=0,mx=0;for(let i=1;i<m.length;i++){const f=i*sr/N,p2=m[i]*m[i];if(f<20||f>8000)continue;tp+=p2;if(f>=500&&f<=3000)sb+=p2;if(p2>mx)mx=p2}
     let mx3=0;for(let i=1;i<m.length-1;i++){const f=i*sr/N;if(f<20||f>8000)continue;const v=m[i-1]**2+m[i]**2+m[i+1]**2;if(v>mx3)mx3=v}
     spb.push(sb/(tp||1));pur.push(Math.min(1,mx3/(tp||1)));
     if((fi++)%Math.max(1,Math.ceil(x.length/H/150))===0){const L0=Math.floor(sr/500),L1=Math.floor(sr/60);let e0=0;for(let i=0;i<N;i+=2)e0+=fr[i]*fr[i];let bestR=0;
       for(let L=L0;L<=L1&&L<N/2;L++){let c=0,e1=0;for(let i=0;i+L<N;i+=2){c+=fr[i]*fr[i+L];e1+=fr[i+L]*fr[i+L]}const r=c/Math.sqrt(e0*e1+1e-12);if(r>bestR)bestR=r}harm.push(bestR)}}
    cents.push(ws/(ms||1));flat.push(Math.exp(ls/(m.length-1))/((ms2/(m.length-1))||1));pitches.push(bi*sr/N)}
  const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0,r1=v=>Math.round(v*100)/100;
  return{durationSec:r1(active*H/sr||buf.duration),totalSec:r1(buf.duration),peakDb:r1(db(peak)),rmsDb:r1(db(gRms)),centroidHz:Math.round(avg(cents)),pitchHz:Math.round(avg(pitches)),
    loudnessVariation:r1(Math.min(10,sd(rmsF)/2)),pitchVariation:r1(Math.min(10,sd(pitches)/30)),harmonicity:r1(avg(harm)),speechBand:r1(avg(spb)),tonePurity:r1(avg(pur)),clipping:r1(Math.min(1,clip/x.length*20)),transient:r1(Math.min(1,Math.max(0,(db(peak)-db(gRms)-14)/12))),noisiness:r1(Math.min(1,avg(flat)*2+avg(zcr))),crackle:r1(Math.min(1,crack/Math.max(1,active)*4))}
}
// Clean, trimmed PCM WAV for playback and posting.
// Highest sample rate that keeps the file under ~1 MB; 15 ms fades stop clicks at the trim points.
// (We never post the raw MediaRecorder file: Chrome's WebM/Opus has jittery packet timestamps
//  — alternating ±20 ms gaps/overlaps — which timestamp-honouring players like iOS Safari
//  render as a rhythmic "helicopter" chop.)
const CLIP_MAX=2950000,RATES=[48000,44100];
async function toWav(buf){const sr=buf.sampleRate===44100?44100:48000;if(44+Math.ceil(buf.duration*sr)*2>CLIP_MAX)throw new Error('Clip too long to convert.');
  let r;if(buf.sampleRate===sr&&buf.numberOfChannels===1)r=buf.getChannelData(0).slice();
  else{const len=Math.ceil(buf.duration*sr),oc=new OfflineAudioContext(1,len,sr),src=oc.createBufferSource();src.buffer=buf;src.connect(oc.destination);src.start();r=(await oc.startRendering()).getChannelData(0)}
  const f=Math.min(Math.floor(sr*0.015),r.length>>2);for(let i=0;i<f;i++){const g=i/f;r[i]*=g;r[r.length-1-i]*=g}
  const ab=new ArrayBuffer(44+r.length*2),v=new DataView(ab),w=(o,s)=>[...s].forEach((c,i)=>v.setUint8(o+i,c.charCodeAt(0)));
  w(0,'RIFF');v.setUint32(4,36+r.length*2,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,r.length*2,true);
  for(let i=0;i<r.length;i++){const x=Math.max(-1,Math.min(1,r[i]));v.setInt16(44+i*2,x<0?x*32768:x*32767,true)}return new Blob([ab],{type:'audio/wav'})}

// Decode the WHOLE recorded/uploaded file in one go. Works on iOS Safari (callback-style decodeAudioData,
// webkitAudioContext) and Android/desktop. Falls back to an OfflineAudioContext decoder. Throws if both fail.
async function decodeFull(blob){const ab=await blob.arrayBuffer();
  const viaCtx=async()=>{const C=window.AudioContext||window.webkitAudioContext;const c=new C();
    try{return await new Promise((res,rej)=>{const p=c.decodeAudioData(ab.slice(0),res,rej);if(p&&p.then)p.then(res,rej)})}finally{c.close&&c.close()}};
  const viaOffline=async()=>{const O=window.OfflineAudioContext||window.webkitOfflineAudioContext;const c=new O(1,1,48000);
    return await new Promise((res,rej)=>{const p=c.decodeAudioData(ab.slice(0),res,rej);if(p&&p.then)p.then(res,rej)})};
  let b;try{b=await viaCtx()}catch{try{b=await viaOffline()}catch{b=null}}
  if(!b||!b.length||!isFinite(b.duration))throw new Error("Couldn't decode that audio. Try MP3, M4A, WAV or MP4 (voice memos and videos work).");return b}
// Sanity-check our own output before it is hashed/posted: 16-bit mono PCM WAV at 44.1/48 kHz.
async function isCleanWav(blob){const v=new DataView(await blob.slice(0,44).arrayBuffer());const t=o=>String.fromCharCode(v.getUint8(o),v.getUint8(o+1),v.getUint8(o+2),v.getUint8(o+3));
  return blob.size>46&&t(0)==='RIFF'&&t(8)==='WAVE'&&t(12)==='fmt '&&v.getUint16(20,true)===1&&v.getUint16(22,true)===1&&v.getUint16(34,true)===16&&[44100,48000].includes(v.getUint32(24,true))&&t(36)==='data'&&v.getUint32(40,true)===blob.size-44}
