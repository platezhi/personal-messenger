import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {inflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {UI_ASSET_FILES} from '../public/ui-assets.js';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const png=readFileSync(new URL('../public/composer-clay-white-v7.png',import.meta.url));
const preload=app.slice(app.indexOf('/* composer-clay-preload */'),app.indexOf('/* end composer-clay-preload */'));
const exact=css.slice(css.indexOf('/* Original supplied composer discs'),css.indexOf('/* Minimal, coherent action language'));
function fixture(w,h,decode){
 const root={dataset:{}};let instance;
 class FakeImage{constructor(){instance=this;this.naturalWidth=w;this.naturalHeight=h;if(decode)this.decode=decode;}}
 vm.runInNewContext(preload,{document:{documentElement:root},Image:FakeImage,Promise});return {root,instance};
}
test('user supplied sprite is real 432x144 RGBA PNG; preload validates dimensions and decode',async()=>{
 assert.equal(png.subarray(1,4).toString(),'PNG');assert.equal(png.readUInt32BE(16),432);assert.equal(png.readUInt32BE(20),144);assert.equal(png[25],6);
 let f=fixture(432,144,()=>Promise.resolve());assert.equal(f.instance.src,'/composer-clay-white-v7.png');assert.equal(f.root.dataset.composerClayReady,undefined);f.instance.onload();await new Promise(r=>setImmediate(r));assert.equal(f.root.dataset.composerClayReady,'true');
 f=fixture(1,1);f.instance.onload();assert.equal(f.root.dataset.composerClayReady,undefined);
 f=fixture(432,144,()=>Promise.reject(Error('decode failed')));f.instance.onload();await new Promise(r=>setImmediate(r));assert.equal(f.root.dataset.composerClayReady,undefined);
 f=fixture(432,144);f.instance.onerror();assert.equal(f.root.dataset.composerClayReady,undefined);
});
test('same exact reference buttons in all three composers, no recording selector, forced colors fallback',()=>{
 assert.match(exact,/@media\(forced-colors:none\)/);assert.match(exact,/#composer:not\(\.recording\)>:is\(#attach-media,\.send\)/);assert.match(exact,/\.ai-chat-compose>:is\(\.ai-chat-plus,\.ai-chat-attach,\.ai-chat-send\)/);assert.match(exact,/\.group-chat-compose>\.group-chat-send/);assert.match(exact,/background-size:300% 100%!important/);assert.match(exact,/background-position:0% 50%!important/);assert.match(exact,/background-position:50% 50%!important/);assert.match(exact,/background-position:100% 50%!important/);assert.match(exact,/:disabled\{opacity:\.88;box-shadow:none!important\}/);assert.doesNotMatch(exact,/#record-send|#voice-record|display:none/);
});

test('record and attachment send reuse only decoded sprite with native fallback',()=>{const deep=css.slice(css.indexOf('/* SourceAlpha interior filter'));assert.match(deep,/@media\(forced-colors:none\)/);assert.match(deep,/data-composer-clay-ready=\"true\".*#record-send/);assert.match(deep,/background-position:100% 50%!important/);assert.doesNotMatch(deep.replace(/#login \.login-card>h1\+p:not\(\.error\)\{display:none\}/,''),/display:none/);});

// Minimal decoding of these two local 8-bit noninterlaced RGBA PNG fixture
// assets. Pixel assertions distinguish the actual material from filename tests.
function rgba(bytes){
 const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20),stride=width*4,parts=[];
 assert.deepEqual([...bytes.subarray(24,29)],[8,6,0,0,0]);
 for(let i=8;i<bytes.length;){const n=bytes.readUInt32BE(i),tag=bytes.toString('ascii',i+4,i+8);if(tag==='IDAT')parts.push(bytes.subarray(i+8,i+8+n));i+=12+n;}
 const raw=inflateSync(Buffer.concat(parts)),out=Buffer.alloc(stride*height);
 assert.equal(raw.length,(stride+1)*height);
 const paeth=(a,b,c)=>{const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;};
 for(let y=0;y<height;y++){const f=raw[y*(stride+1)];assert.ok(f<=4);for(let x=0;x<stride;x++){
  const i=y*stride+x,a=x<4?0:out[i-4],b=y?out[i-stride]:0,c=y&&x>=4?out[i-stride-4]:0;
  out[i]=(raw[y*(stride+1)+1+x]+[0,a,b,Math.floor((a+b)/2),paeth(a,b,c)][f])&255;
 }}
 return out;
}
test('legacy approved v3 stays pixel-exact; original shared transparency and rim preserved',()=>{
 const before=rgba(readFileSync(new URL('../public/composer-clay-defined-v2.png',import.meta.url))),after=rgba(readFileSync(new URL('../public/composer-clay-unified-v3.png',import.meta.url)));
 for(let y=0;y<144;y++)for(let x=0;x<144;x++){
  const i=(y*432+288+x)*4;assert.deepEqual(after.subarray(i,i+4),before.subarray(i,i+4));
  const r=Math.hypot((x-71.5)/72,(y-71.5)/72);
  for(const offset of [0,144]){const j=(y*432+offset+x)*4;assert.equal(after[j+3],after[i+3]);if(r>=.79)assert.deepEqual(after.subarray(j,j+4),after.subarray(i,i+4));}
 }
 assert.notDeepEqual(after.subarray(0,144*4*432),before.subarray(0,144*4*432));
 assert.match(exact,/background-image:url\('\/composer-clay-white-v7.png'\)/);
 assert.match(css,/data-composer-clay-ready="true"\] :is\(#record-send,.attachment-sheet-actions .attachment-send\)\{[\s\S]*?background-image:url\('\/composer-clay-white-v7.png'\)/);
});

test('new white porcelain material preserves prior blue and gray source files, alpha, white molded glyphs and dark relief shadows',()=>{
 const bluePng=readFileSync(new URL('../public/composer-clay-blue-v4.png',import.meta.url));
 assert.equal(createHash('sha256').update(bluePng).digest('hex'),'3150a56809dbfd6b70e467ae242aba01ebe6bd86b0bc5c80316090f92c5517d7');
 const grayPng=readFileSync(new URL('../public/composer-clay-gray-v5.png',import.meta.url));
 assert.equal(createHash('sha256').update(grayPng).digest('hex'),'80138be91e2bd36529979a3975243cd5ee094514d3edabc4172e2f46f39ff998');
 assert.equal(createHash('sha256').update(png).digest('hex'),'7478abe662d8df89d69efbbebe0d947c7a69b75c5e103f44260f870955a2ff62');
 assert.equal(UI_ASSET_FILES.composer,'/composer-clay-white-v7.png');
 assert.match(app,/ui-assets.js\?v=6/);
 const bytes=rgba(bluePng),gray=rgba(grayPng),porcelain=rgba(png);
 let material=0,lightGray=0,whiteUnchanged=0,milk=0;const shadows=[0,0,0];
 for(let i=0;i<bytes.length;i+=4){
  const [r,g,b,a]=bytes.subarray(i,i+4),[R,G,B,A]=gray.subarray(i,i+4);assert.equal(A,a);const [L,M,N,O]=porcelain.subarray(i,i+4);assert.equal(O,A);
  if(O>250&&Math.max(L,M,N)<145)shadows[Math.floor((i/4)%432/144)]++;
  const chroma=Math.max(r,g,b)-Math.min(r,g,b),l=.2126*r+.7152*g+.0722*b;
  if(l>225&&chroma<15){assert.deepEqual(gray.subarray(i,i+4),bytes.subarray(i,i+4));assert.deepEqual(porcelain.subarray(i,i+4),gray.subarray(i,i+4));whiteUnchanged++;}
  if(a>250&&b>r+12&&g>r+5&&r<205){material++;if(B-R<20&&R>r)lightGray++;if(L>R+20&&N-L<20&&L>=190&&L<=240)milk++;}
 }
 assert.ok(whiteUnchanged>1000);assert.ok(lightGray>material*.8);assert.ok(milk>material*.7);assert.ok(shadows.every(n=>n>30));
 for(let cell=0;cell<3;cell++){
  const p=(x,y)=>[...bytes.subarray((y*432+cell*144+x)*4,(y*432+cell*144+x)*4+4)];
  for(const [x,y] of [[0,0],[143,0],[0,143],[143,143]])assert.equal(p(x,y)[3],0);
  let blue=0,white=0,opaque=0;
  for(let y=0;y<144;y++)for(let x=0;x<144;x++){
   const [r,g,b,a]=p(x,y);if(a<250)continue;opaque++;
   if(b>r+12&&g>r+5&&r<205)blue++;
   if(r>=225&&g>=225&&b>=225&&Math.hypot(x-72,y-72)<40)white++;
  }
  assert.ok(opaque>14000);assert.ok(blue>opaque*.7);assert.ok(white>350);
 }
 assert.match(css,/#app>#modal.desktop-chat-docked .group-chat-compose,#app>#modal.desktop-chat-docked .ai-chat-footer/);
 assert.match(exact,/@media\(forced-colors:none\)/);
 assert.match(exact,/data-composer-clay-ready="true"/);
 assert.doesNotMatch(exact,/composer-clay-(?:user-v1|defined-v2|unified-v3|blue-v4|gray-v5|lavender-v6)/);
});

test('idle recording sprite uses exact v7 shell and white raised glyphs, without chromatic artifacts',()=>{
 const record=readFileSync(new URL('../public/composer-record-white-v1.png',import.meta.url));
 assert.equal(record.readUInt32BE(16),288);assert.equal(record.readUInt32BE(20),144);
 assert.equal(createHash('sha256').update(record).digest('hex'),'f42fab9a693c70a1a49cf1e75179c57e14bce829b1592163e45d0856e0ba9c4c');
 assert.equal(UI_ASSET_FILES.recordComposer,'/composer-record-white-v1.png');
 const bytes=rgba(record),source=rgba(png);
 for(let cell=0;cell<2;cell++){
  let white=0,relief=0;
  for(let y=0;y<144;y++)for(let x=0;x<144;x++){
   const i=(y*288+cell*144+x)*4,j=(y*432+x)*4,r=Math.hypot(x-71.5,y-71.5);
   assert.equal(bytes[i+3],source[j+3]);
   if(r>=47)assert.deepEqual(bytes.subarray(i,i+4),source.subarray(j,j+4));
   if(r<47&&bytes[i+3]===255){
    const p=bytes.subarray(i,i+3);assert.ok(Math.max(...p)-Math.min(...p)<=25,'no magenta or colored edge');
    if(Math.min(...p)>240)white++;if(Math.max(...p)<170)relief++;
   }
  }
  assert.ok(white>250);assert.ok(relief>20);
 }
});
test('recording sprite independently preloads with decode/dimensions, fails safely and preserves native SVG fallback',async()=>{
 const code=app.slice(app.indexOf('/* record-composer-clay-preload */'),app.indexOf('/* end record-composer-clay-preload */'));
 function f(w,h,decode){const root={dataset:{}};let img;class FakeImage{constructor(){img=this;this.naturalWidth=w;this.naturalHeight=h;this.decode=decode;}}vm.runInNewContext(code,{document:{documentElement:root},Image:FakeImage,Promise});return {root,img};}
 let x=f(288,144,()=>Promise.resolve());assert.equal(x.img.src,'/composer-record-white-v1.png');x.img.onload();await new Promise(r=>setImmediate(r));assert.equal(x.root.dataset.recordComposerClayReady,'true');
 x=f(432,144,()=>Promise.resolve());x.img.onload();assert.equal(x.root.dataset.recordComposerClayReady,undefined);
 x=f(288,144,()=>Promise.reject(Error('decode')));x.img.onload();await new Promise(r=>setImmediate(r));assert.equal(x.root.dataset.recordComposerClayReady,undefined);
 const block=css.slice(css.indexOf('/* Idle recording tools'),css.indexOf('#composer{padding-inline:max(14px'));
 assert.match(block,/@media\(forced-colors:none\)/);assert.match(block,/#composer:not\(\.recording\)>:is\(#record-mode,#voice-record\)/);
 assert.match(block,/background-size:200% 100%!important/);assert.match(block,/\[data-record-glyph="audio"\]\{background-position:0% 50%!important/);assert.match(block,/\[data-record-glyph="video"\]\{background-position:100% 50%!important/);
 assert.match(block,/svg\{opacity:0\}/);assert.match(block,/:disabled\{opacity:\.88;box-shadow:none!important\}/);assert.doesNotMatch(block,/#record-pause|#record-send|chat-call|display:none/);
});
test('actual recording mode painter keeps audio/video icon, sprite cell and aria label in sync',()=>{
 const code=app.slice(app.indexOf('function paintRecordMode('),app.indexOf('function liveRecord('));
 const e={};for(const k of ['voice-record','record-mode'])e[k]={dataset:{},replaceChildren(x){this.icon=x;},setAttribute(k,v){this[k]=v;}};
 const ctx=vm.createContext({$:k=>e[k],recordIcon:k=>k,uiText:s=>s,recordingMode:'audio',inlineRecord:null,recordUpload:null,localStorage:{setItem(){}}});
 vm.runInContext(code+';globalThis.ui={paintRecordMode,toggleRecordMode}',ctx);
 ctx.ui.paintRecordMode();
 assert.equal(e['voice-record'].dataset.recordGlyph,'audio');assert.equal(e['voice-record'].icon,'audio');assert.equal(e['voice-record']['aria-label'],'Записать голосовое сообщение');
 assert.equal(e['record-mode'].dataset.recordGlyph,'video');assert.equal(e['record-mode']['aria-label'],'Переключить на видеокружок');
 ctx.ui.toggleRecordMode();assert.equal(e['voice-record'].dataset.recordGlyph,'video');assert.equal(e['voice-record']['aria-label'],'Записать видеокружок');assert.equal(e['record-mode'].dataset.recordGlyph,'audio');assert.equal(e['record-mode']['aria-label'],'Переключить на голосовое');
 ctx.inlineRecord={};ctx.ui.toggleRecordMode();assert.equal(e['voice-record'].dataset.recordGlyph,'video');
});
