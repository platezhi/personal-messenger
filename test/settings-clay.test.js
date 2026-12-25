import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
test('supplied transparent sprite is exactly ten 96px cells, no other screen styling',()=>{
 const bytes=readFileSync(new URL('../public/settings-clay-sprite-v1.png',import.meta.url));
 assert.equal(bytes.subarray(1,4).toString(),'PNG');assert.equal(bytes.readUInt32BE(16),96);assert.equal(bytes.readUInt32BE(20),960);assert.equal(bytes[25],6);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),'23550564d881ef312cd1178bd3d6d8d4fc3025c18b6e5e506d153bab4cdec7ff');
 assert.match(css,/#modal\.settings-screen\[data-settings-clay-ready="true"\][\s\S]*?background:transparent url\('\/settings-clay-sprite-v1\.png'\)/);
 assert.match(css,/background-size:100% 1000%/);
 for(const [kind,y] of [['profile','0'],['ai','11.111111'],['link-purple','22.222222'],['link-green','33.333333'],['bell','55.555556'],['theme','66.666667'],['info','77.777778'],['update','88.888889'],['logout','100']])assert.ok(css.includes('[data-settings-clay-kind="'+kind+'"]{--settings-clay-y:'+y+'%}')||kind==='link-green'&&css.includes('[data-settings-clay-kind="link-blue"]{--settings-clay-y:'+y+'%}'),kind);
 assert.match(css,/link-blue"\]\{filter:hue-rotate\(84deg\)/);
 assert.match(css,/data-settings-molded="true"\]\{background:transparent;border:0;border-radius:0;box-shadow:none/);assert.match(app,/name!=='install'&&name!=='storage'/);
 assert.match(css,/@media\(forced-colors:active\)\{\s*#modal\.settings-screen\[data-settings-clay-ready="true"\]/);
});
test('preload once, retain fallback on failure or bad dimensions, no unrelated logo calls',async()=>{
 const src=app.slice(app.indexOf('let settingsClaySpritePromise;'),app.indexOf('function settingsRow('));
 function fixture(){const images=[],ctx=vm.createContext({Image:class{constructor(){images.push(this);this.naturalWidth=96;this.naturalHeight=960;}}});vm.runInContext(src+'\nglobalThis.preload=prepareSettingsClay;globalThis.kind=settingsClayKind;',ctx);return {images,ctx};}
 const {images,ctx}=fixture(),a={dataset:{}},b={dataset:{}},first=ctx.preload(a),second=ctx.preload(b);assert.equal(images.length,1);assert.equal(images[0].src,'/settings-clay-sprite-v1.png');assert.deepEqual(a.dataset,{});
 images[0].onload();await Promise.all([first,second]);assert.equal(a.dataset.settingsClayReady,'true');assert.equal(b.dataset.settingsClayReady,'true');assert.equal(ctx.kind('link','purple'),'link-purple');assert.equal(ctx.kind('storage','sky'),'storage');
 for(const invalid of ['onerror','onload']){const f=fixture(),d={dataset:{}},p=f.ctx.preload(d);f.images[0].naturalWidth=1;f.images[0][invalid]();await p;assert.deepEqual(d.dataset,{});}
 const settings=app.slice(app.indexOf('function showSettings(){'),app.indexOf("$('profile-button').onclick=showProfile;"));
 assert.match(settings,/prepareSettingsClay\(\$\('modal'\)\)/);assert.match(settings,/Вступить по приглашению'\),'link','purple'/);assert.match(settings,/API-приёмник'\),'link','blue'/);assert.match(settings,/Моя личная ссылка'\),'link','green'/);
});
test('pointer removes only focus ring, keyboard re-enables focus-visible, clay borders preserve geometry',()=>{
 const src=app.slice(app.indexOf('function installRoundInputMode('),app.indexOf('installRoundInputMode(document);'));
 const events={},doc={documentElement:{dataset:{}},addEventListener(name,cb,opt){events[name]=cb;assert.equal(opt.capture,true);}};
 const ctx=vm.createContext({doc});vm.runInContext(src+'\ninstallRoundInputMode(doc);',ctx);events.pointerdown();assert.equal(doc.documentElement.dataset.roundInput,'pointer');events.keydown();assert.equal(doc.documentElement.dataset.roundInput,undefined);
 assert.match(css,/html\[data-round-input="pointer"\][\s\S]*?\):focus\{outline:none!important\}/);
 assert.match(css,/#modal\.detail-sheet #close:focus-visible\{outline:2px solid/);
 const clay=css.slice(css.indexOf('/* Approved clay accents:'),css.indexOf('/* Initials only'));
 assert.match(clay,/border-color:transparent;box-shadow:0 2px 5px/);assert.doesNotMatch(clay,/box-shadow:inset/);
 assert.match(css,/\.settings-icon\{display:grid;place-items:center;flex:0 0 30px;width:30px;height:30px/);
});

test('all pointer-focused buttons/roles/rows covered, input focus exempt; white glyph contrast exceeds 3:1 even on hover',()=>{
 assert.match(css,/html\[data-round-input="pointer"\] :is\(button,a\[href\],\[role="button"\],\[role="link"\],\[tabindex\]:not\(input,textarea,select,\[contenteditable\]\)\):focus/);
 assert.match(css,/button:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible\{outline:2px solid/);
 const contrast=(hex,bright=1)=>{const linear=i=>{const c=Math.min(255,parseInt(hex.slice(i,i+2),16)*bright)/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;};return 1.05/(.2126*linear(0)+.7152*linear(2)+.0722*linear(4)+.05);};
 const clay=css.slice(css.indexOf('/* Approved clay accents:'),css.indexOf('/* Initials only'));
 for(const hex of ['388bd6','3384d6','2566b3','e35a64','d9404a','b62f39']){assert.ok(clay.includes('#'+hex));assert.ok(contrast(hex,1.06)>3,hex);}
});
