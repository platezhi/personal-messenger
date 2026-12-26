import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {UI_ASSET_FILES,UI_AVATAR_INITIALS,UI_AVATAR_TONES,UI_ICON_SPECS,UI_MESSAGE_ACTION_SPECS,UI_NAV_RECESS,UI_COMPONENTS,createUiGlyph,uiAvatarInitialKey,markUiAvatarInitial,preloadUiAvatarAtlas} from '../public/ui-assets.js';
const read=n=>fs.readFileSync(new URL('../public/'+n,import.meta.url),'utf8'),app=read('app.js'),css=read('style.css'),atlas=read('ui-avatar-glyphs-v1.svg'),coords=read('ui-assets.css'),html=read('index.html');
const expected='ABCDEFGHIJKLMNOPQRSTUVWXYZАБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ0123456789?';
test('all 70 immutable offline outlined letters, Ё and digits, no per-contact generated image or missing glyphs',()=>{
 assert.equal(Object.keys(UI_AVATAR_INITIALS).length,70);assert.deepEqual(new Set(Object.keys(UI_AVATAR_INITIALS)),new Set(expected));
 assert.equal(new Set(Object.values(UI_AVATAR_INITIALS)).size,70);assert.ok(Object.isFrozen(UI_AVATAR_INITIALS));
 assert.notEqual(uiAvatarInitialKey('A'),uiAvatarInitialKey('А'));assert.equal(uiAvatarInitialKey('ё'),UI_AVATAR_INITIALS['Ё']);assert.equal(uiAvatarInitialKey('Е\u0308'),UI_AVATAR_INITIALS['Ё']);assert.equal(uiAvatarInitialKey('z'),UI_AVATAR_INITIALS.Z);assert.equal(uiAvatarInitialKey('9'),UI_AVATAR_INITIALS['9']);assert.equal(uiAvatarInitialKey('👩‍💻'),UI_AVATAR_INITIALS['?']);assert.equal(uiAvatarInitialKey('漢'),UI_AVATAR_INITIALS['?']);assert.equal(uiAvatarInitialKey('+'),null);
 const ids=[...atlas.matchAll(/id="glyph-([0-9a-f]+)"/g)].map(x=>x[1]);assert.deepEqual(new Set(ids),new Set(Object.values(UI_AVATAR_INITIALS)));assert.equal(ids.length,70);assert.equal((atlas.match(/<path /g)||[]).length,70);assert.equal((atlas.match(/<clipPath /g)||[]).length,70);assert.doesNotMatch(atlas,/<text|<script|<image|https?:\/\/(?!www.w3.org)/);assert.ok(Buffer.byteLength(atlas)<48000);
 const cells=[...coords.matchAll(/\[data-ui-initial="([^"]+)"\]\{--ui-initial-x:([^;]+);--ui-initial-y:([^}]+)\}/g)];assert.equal(cells.length,70);assert.equal(new Set(cells.map(x=>x[2]+' '+x[3])).size,70);
 assert.equal(UI_AVATAR_TONES.length,5);for(const [i,colors] of UI_AVATAR_TONES.entries())assert.ok(css.includes('.avatar[data-clay-tone="'+i+'"]{--clay-avatar-light:'+colors[0]+';--clay-avatar-mid:'+colors[1]+';--clay-avatar-edge:'+colors[2]+'}'));
 assert.match(coords,/data-ui-avatar-atlas="ready"/);assert.match(coords,/@media\(forced-colors:active\)[\s\S]*content:none/);assert.match(html,/ui-assets.css\?v=1/);
});
test('startup requests only one same-origin atlas per root, waits for validated decode, fallback on invalid dimensions/error/timeout',async()=>{
 const root={dataset:{}},images=[],timers=[],cleared=[];let resolve;
 class I{constructor(){this.naturalWidth=640;this.naturalHeight=448;images.push(this);}decode(){return new Promise(r=>resolve=r);}}
 const timeout=(fn,ms)=>{assert.equal(ms,4000);timers.push(fn);return timers.length;};
 const a=preloadUiAvatarAtlas(root,I,timeout,id=>cleared.push(id)),b=preloadUiAvatarAtlas(root,I,timeout,()=>{});assert.equal(a,b);assert.equal(images.length,1);assert.equal(images[0].src,UI_ASSET_FILES.avatarGlyphs);images[0].onload();assert.equal(root.dataset.uiAvatarAtlas,undefined);resolve();assert.equal(await a,true);assert.equal(root.dataset.uiAvatarAtlas,'ready');
 for(const mode of ['dimensions','error','timeout']){
  const r={dataset:{}},q=preloadUiAvatarAtlas(r,I,timeout,()=>{}),im=images.at(-1);if(mode==='dimensions'){im.naturalWidth=1;im.onload();}else if(mode==='error')im.onerror();else timers.at(-1)();assert.equal(await q,false);assert.equal(r.dataset.uiAvatarAtlas,undefined);assert.equal(im.onload,null);
 }
});
function element(tag,text='',cl=''){
 const attrs={};return {tag,textContent:text??'',className:cl,dataset:{},get classList(){return {contains:x=>this.className.split(/\s+/).includes(x)};},children:[],attrs,append(...x){for(const el of x){if(el.parentNode)el.parentNode.children=el.parentNode.children.filter(y=>y!==el);el.parentNode=this;this.children.push(el);}},replaceChildren(...x){this.children=[];this.textContent='';this.append(...x);},setAttribute(k,v){attrs[k]=String(v);},getAttribute:k=>attrs[k]??null,get attributes(){return Object.entries(attrs).map(([name,value])=>({name,value}));},querySelectorAll(){return this.children.flatMap(v=>[v,...v.querySelectorAll()]);},cloneNode(){const el=element(tag,this.textContent,this.className);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);el.append(...this.children.map(c=>c.cloneNode(true)));return el;}};
}
const document={createElementNS:(_,tag)=>element(tag),createElement:tag=>element(tag)};
const find=(el,p)=>p(el)?el:el.children.map(c=>find(c,p)).find(Boolean);
test('catalog clones existing shapes independently; molded filter IDs unique and all links point within their instance',()=>{
 for(const path of Object.values(UI_ASSET_FILES))assert.ok(fs.existsSync(new URL('../public/'+path.slice(1),import.meta.url)),path);
 assert.ok(Object.isFrozen(UI_ICON_SPECS));assert.ok(Object.isFrozen(UI_ICON_SPECS['action.phone'].children[0].attrs));assert.ok(Object.keys(UI_ICON_SPECS).length>=50);assert.ok(UI_COMPONENTS.composer.keys.includes('send'));
 const a=createUiGlyph('action.close',23,document),b=createUiGlyph('action.close',28,document);assert.notEqual(a,b);assert.equal(a.attrs.width,'23');assert.equal(b.attrs.width,'28');a.children[0].setAttribute('d','changed');assert.notEqual(b.children[0].attrs.d,'changed');assert.equal(createUiGlyph('invented',23,document),null);
 for(const name of ['install','storage','lock']){const one=createUiGlyph('settings.molded.'+name,30,document),two=createUiGlyph('settings.molded.'+name,30,document),ids=e=>new Set(e.querySelectorAll('*').map(x=>x.getAttribute('id')).filter(Boolean));const i=ids(one),j=ids(two);assert.ok(i.size>=2);assert.ok([...i].every(x=>!j.has(x)));for(const x of one.querySelectorAll('*'))for(const attr of x.attributes)for(const m of attr.value.matchAll(/url\(#([^)]*)\)/g))assert.ok(i.has(m[1]));}
});
test('actual profile phone/chat share nav contour, fill, stroke and SourceAlpha shadow parameters; no key mutation',()=>{
 for(const [action,shell] of [['phone','nav-calls'],['chat','nav-chats']])assert.deepEqual(UI_ICON_SPECS['action.'+action].children,UI_ICON_SPECS['shell.'+shell].children[0].children);
 assert.deepEqual(UI_ICON_SPECS['action.phone'].children,UI_ICON_SPECS['shell.chat-call-audio'].children);assert.deepEqual(UI_ICON_SPECS['action.video'].children,UI_ICON_SPECS['shell.chat-call-video'].children);for(const shape of UI_ICON_SPECS['action.video'].children)assert.equal(shape.attrs['stroke-width'],UI_ICON_SPECS['action.phone'].children[0].attrs['stroke-width']);assert.equal(UI_ICON_SPECS['action.phone'].children[0].attrs.fill,'none');assert.equal(UI_ICON_SPECS['action.phone'].children[0].attrs['stroke-width'],'1.5');assert.equal(UI_ICON_SPECS['shell.nav-contacts'].children[0].children[0].attrs.fill,'none');for(const name of ['contacts','calls','chats'])assert.equal(UI_ICON_SPECS['shell.nav-'+name].attrs['stroke-width'],'1.5');assert.equal(UI_ICON_SPECS['action.phone'].children[0].attrs.transform,'translate(0.2 -1.1)');assert.equal(UI_ICON_SPECS['action.chat'].children[1].attrs.d,'M8 10h8M8 14h5');
 const ctx=vm.createContext({document,createUiGlyph:(key,size)=>createUiGlyph(key,size,document),UI_NAV_RECESS});
 vm.runInContext(app.split('\n').find(x=>x.startsWith('function uiIcon('))+'\n'+app.slice(app.indexOf('let profileRecessSerial=0;'),app.indexOf('// Actual action glyphs')),ctx);
 for(const icon of ['phone','chat','video','search']){const svg=ctx.profileRecessIcon(icon),f=find(svg,x=>x.tag==='filter');assert.equal(svg.attrs.fill,'none');const group=find(svg,x=>x.tag==='g'&&x.attrs.filter);assert.ok(group.children.every(shape=>shape.attrs.fill===undefined||shape.attrs.fill==='none'));assert.equal(svg.attrs['stroke-width'],'1.5');assert.ok(group.children.every(shape=>shape.attrs['stroke-width']==='1.5'));assert.ok(f);assert.equal(find(f,x=>x.attrs.result==='ShadeOffset').attrs.dx,'0.5');assert.equal(find(f,x=>x.attrs.result==='LightOffset').attrs.dy,'-0.45');assert.equal(find(f,x=>x.attrs.result==='lipMask'),undefined);assert.equal(find(f,x=>x.tag==='feMerge').children.length,3);}
});
test('real node/avatarImage path marks only local initials, real photo and provider brand unaffected, deterministic tone unchanged',()=>{
 const ctx=vm.createContext({document,markUiAvatarInitial,avatarDataValid:x=>x==='photo'});
 vm.runInContext(app.slice(app.indexOf('function clayAvatarTone('),app.indexOf('// Menu history'))+'\n'+app.slice(app.indexOf('function avatarImage('),app.indexOf('function paintAvatar(')),ctx);
 const a=ctx.node('span','Ё','avatar');assert.equal(a.dataset.uiInitial,UI_AVATAR_INITIALS['Ё']);const tone=a.dataset.clayTone;assert.match(tone,/^[0-4]$/);
 ctx.avatarImage(a,'photo','Ё');assert.equal(a.dataset.uiInitial,undefined);assert.equal(a.children[0].tag,'img');ctx.avatarImage(a,null,'Ё');assert.equal(a.dataset.uiInitial,UI_AVATAR_INITIALS['Ё']);assert.equal(a.dataset.clayTone,tone);
 for(const [name,cl] of [['GPT','avatar ai-avatar'],['?','brand-cloud logo'],['+','avatar']])assert.equal(ctx.node('span',name,cl).dataset.uiInitial,undefined);
 const other=ctx.node('span','é','avatar');assert.equal(other.dataset.uiInitial,UI_AVATAR_INITIALS['?']);
});

test('personal key row uses one reusable standalone molded lock with original action and forced-colors outline',()=>{
 const lock=UI_ICON_SPECS['settings.molded.lock'],storage=UI_ICON_SPECS['settings.molded.storage'];
 assert.deepEqual(lock.children[0],storage.children[0]);assert.equal(lock.attrs.class,'settings-molded-icon');
 assert.equal(lock.children[1].children[0].tag,'path');assert.equal(lock.children[1].children[1].tag,'rect');assert.equal(lock.children[1].children[1].attrs.rx,'5.8');assert.equal(lock.children[1].children[2].tag,'path');
 assert.ok(UI_COMPONENTS.settingsMolded.keys.includes('lock'));
 const ctx=vm.createContext({document,createUiGlyph:(key,size)=>createUiGlyph(key,size,document),node:element,btn:(text,fn,cl)=>Object.assign(element('button',text,cl),{onclick:fn})});
 vm.runInContext(app.slice(app.indexOf('function settingsIcon('),app.indexOf('async function showVersionInfo(')),ctx);
 let clicks=0;const row=ctx.settingsRow('Personal key','lock','blue',()=>clicks++),tile=row.children[0];
 assert.equal(tile.dataset.settingsClayKind,'lock');assert.equal(tile.dataset.settingsMolded,'true');assert.equal(tile.children.length,2);
 assert.equal(tile.children[0].attrs['aria-hidden'],'true');assert.equal(tile.children[1].attrs.class,'settings-molded-icon');assert.equal(tile.children[1].attrs.width,'30');
 assert.equal(row.children[1].textContent,'Personal key');row.onclick();assert.equal(clicks,1);
 assert.match(css,/@media\(forced-colors:active\)\{[\s\S]*?\[data-settings-molded="true"\]>svg:not\(\.settings-molded-icon\)\{display:block\}[\s\S]*?\[data-settings-molded="true"\]>\.settings-molded-icon\{display:none\}/);
});

test('profile magnifier uses the existing exact shell search circle and handle',()=>{
 const ctx=vm.createContext({document,createUiGlyph:(key,size)=>createUiGlyph(key,size,document),UI_NAV_RECESS});
 vm.runInContext(app.split('\n').find(x=>x.startsWith('function uiIcon('))+'\n'+app.slice(app.indexOf('let profileRecessSerial=0;'),app.indexOf('// Actual action glyphs')),ctx);
 const plain=ctx.uiIcon('search'),source=createUiGlyph('shell.chat-search-toggle',19,document);
 assert.deepEqual(plain.children.map(x=>x.attrs),source.children.map(x=>x.attrs));
 const engraved=ctx.profileRecessIcon('search');const g=find(engraved,x=>x.tag==='g'&&x.attrs.filter);
 assert.deepEqual(g.children.map(x=>x.attrs),source.children.map(x=>({...x.attrs,'stroke-width':'1.5'})));
});

test('three new shared message action outlines are immutable, thin, and clone without external content',()=>{
 assert.ok(Object.isFrozen(UI_MESSAGE_ACTION_SPECS));
 for(const key of ['action.reply','action.forward','action.copy']){const glyph=createUiGlyph(key,19,document);assert.equal(glyph.attrs['stroke-width'],'1.5');assert.equal(glyph.attrs.fill,'none');assert.equal(glyph.attrs['aria-hidden'],'true');assert.ok(glyph.children.length);assert.ok(glyph.children.every(x=>['path','rect'].includes(x.tag)));assert.ok(Object.isFrozen(UI_MESSAGE_ACTION_SPECS[key].children));}
});
