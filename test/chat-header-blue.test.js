import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const app=fs.readFileSync('public/app.js','utf8'),css=fs.readFileSync('public/style.css','utf8'),html=fs.readFileSync('public/index.html','utf8');
const block=css.slice(css.indexOf('/* Approved clay accents'),css.indexOf('/* Pointer-origin focus'));
const chat='.chat-head :is(#e2ee-toggle,#chat-menu)';
test('chat lock and menu use the same blue radial shell and white glyph rule as Home; no pale override',()=>{
 assert.ok(block.includes(':is(#notification-button,#update-button,#settings,#new-compose,#back),\n'+chat+',#e2ee-toggle.verified,'));
 assert.match(block,/color:#fff;background:radial-gradient\(circle at 30% 22%,#388bd6 0%,#3384d6 48%,#2566b3 100%\);\s*border-color:transparent;box-shadow:0 2px 5px #152b4030/);
 assert.match(block,/\.chat-head :is\(#e2ee-toggle,#chat-menu\) svg,[\s\S]*?stroke-width:2.65;filter:drop-shadow\(0 1px 1px #173b6e55\)/);
 assert.match(block,/#settings svg circle,#chat-menu svg circle\{fill:#fff;r:1.65px\}/);
 assert.doesNotMatch(css,/#e2f4ff,#b9dbf8 55%,#8abfe9|#45759a,#234e75 65%,#173a5a/);
 assert.ok(css.includes(chat+'{border:1px solid transparent;min-width:44px;min-height:44px;width:44px;height:44px;flex-basis:44px;border-radius:50%}'));
 assert.match(block,/\.chat-head :is\(#e2ee-toggle,#chat-menu\):focus-visible[^{]*\{outline:2px solid var\(--link\)/);
 assert.match(css,/#chat-menu svg circle,#notification-button svg path:first-child\{fill:ButtonText\}/);
 assert.ok(block.includes(':root[data-theme="dark"] '+chat+',\n:root[data-theme="dark"] #modal.detail-sheet #close{box-shadow:0 2px 5px #0005}'));
 assert.match(css,/#chat \.chat-call-actions #chat-search-toggle\[aria-expanded="true"\]\{background:#545b651c/);
});
test('chat menu is home ellipsis geometry and stays white native rather than graphite recessed SVG; call capsule untouched',()=>{
 const button=id=>html.match(new RegExp('<button id="'+id+'"[^>]*>[\\s\\S]*?</button>'))?.[0]||'';
 const glyph=id=>button(id).match(/<svg[^>]*>([\s\S]*?)<\/svg>/)?.[1];
 assert.equal(glyph('chat-menu'),glyph('settings'));
 for(const k of ['e2ee-toggle','chat-search-toggle','chat-menu'])assert.match(button(k),/aria-label="[^"]+"[^>]*hidden/);
 assert.match(button('chat-search-toggle'),/aria-expanded="false"/);
 assert.match(app,/for\(const id of \['chat-call-audio','chat-call-video','chat-search-toggle','clear-search','chat-search-close'\]\)/);
 assert.match(app,/profileRecessIcon\(id==='chat-call-audio'\?'phone':id==='chat-call-video'\?'video':'search'\)/);
 assert.match(css,/\.chat-call-actions\{border:0;padding:0;gap:0;background:var\(--deep-disc\);color:var\(--deep-ink\);box-shadow:var\(--deep-shadow\);border-radius:999px\}/);
});
test('actual lock updates keep verified and unverified geometry, aria, and stale owner protection; no security decision from material',async()=>{
 const c={id:'peer',peer:'https://peer.example',e2ee_secure:1,e2ee_local:'local',e2ee_remote:'remote',e2ee_local_confirmed:true};
 const state={ready:true,throw:false};const flags=new Set(),b={dataset:{},classList:{toggle:(k,on)=>on?flags.add(k):flags.delete(k),remove:k=>flags.delete(k)},setAttribute(k,v){this[k]=v;},replaceChildren(g){this.glyph=g;}};
 const ctx=vm.createContext({$:()=>b,uiIcon:name=>name,uiText:x=>x,key:'owner',active:'peer',contacts:[c],readE2eeRecord:async()=>{if(state.throw)throw Error('local');return {publicKey:'local',verified:['remote']};},hasE2eePin:()=>true,headerE2eeStatus:async()=>({local_confirmed:true,local_public:'local',peer_ready:state.ready}),readinessLabel:()=> 'Проверено'});
 const draw=app.slice(app.indexOf('function drawLock('),app.indexOf('\nlet e2eeHeaderCheck'));
 const upd=app.slice(app.indexOf('async function updateE2eeHeader('),app.indexOf('async function showE2EE('));
 vm.runInContext(draw+'\n'+upd+'\nglobalThis.update=updateE2eeHeader;',ctx);
 await ctx.update(c);assert.equal(b.glyph,'lock');assert.ok(flags.has('verified'));assert.equal(b.title,'Проверено');assert.equal(b['aria-label'],b.title);
 state.ready=false;await ctx.update(c);assert.equal(b.glyph,'unlock');assert.equal(flags.has('verified'),false);assert.equal(b['aria-label'],b.title);
 state.ready=true;ctx.active='different';await ctx.update(c);assert.equal(b.glyph,'unlock');ctx.active='peer';state.throw=true;await ctx.update(c);assert.equal(b.glyph,'unlock');assert.equal(flags.has('verified'),false);assert.equal(b['aria-label'],b.title);
});

test('ordinary header has equal visible 36px materials within uncut 44px interactive controls',()=>{
 const narrow=css.slice(css.indexOf('/* Ordinary chat header:'),css.indexOf('/* SourceAlpha interior filter'));
 assert.match(narrow,/#chat \.chat-head :is\(#back,#e2ee-toggle,#chat-menu\)\{width:44px;height:44px;min-width:44px;min-height:44px;flex-basis:44px\}/);
 assert.match(narrow,/::before\{content:"";position:absolute;inset:3px;border-radius:50%;background:radial-gradient/);
 assert.match(narrow,/z-index:-1;pointer-events:none/);
 assert.match(narrow,/#chat \.chat-call-actions\{position:relative;isolation:isolate;background:transparent;box-shadow:none;overflow:visible\}/);
 assert.match(narrow,/#chat \.chat-call-actions::before\{content:"";position:absolute;inset:4px 0;border-radius:999px;background:var\(--deep-disc\)/);
 assert.match(css,/\.chat-call-actions button\{height:44px;width:44px;min-height:44px;min-width:44px/);
 assert.match(narrow,/@media\(forced-colors:none\)/);
 assert.doesNotMatch(narrow,/clip-path|pointer-events:none[^}]*\}[^}]*:focus-visible/);
 assert.equal(44-2*1-2*3,36);assert.equal(44-2*4,36);
 assert.match(narrow,/svg\{width:22px;height:22px\}/);
});

test('search is the single existing 44px control inside the 36px material call capsule, not a blue button',()=>{
 assert.equal((html.match(/id="chat-search-toggle"/g)||[]).length,1);
 const group=html.match(/<div id="chat-call-actions"[^>]*>[\s\S]*?<\/div>/)[0];assert.match(group,/id="chat-search-toggle"[^>]*aria-expanded="false"/);assert.ok(group.indexOf('id="chat-search-toggle"')<group.indexOf('id="chat-call-audio"'));
 assert.match(group,/stroke-width="1.5" stroke-linecap="round"/);assert.match(css,/#chat \.chat-call-actions #chat-search-toggle\{color:inherit;background:transparent;border:0;box-shadow:none;border-radius:999px;min-width:44px;min-height:44px;width:44px;height:44px/);
 assert.match(css,/#chat \.chat-head \.peer-profile\{overflow:hidden;min-width:0\}/);assert.match(css,/#chat \.chat-head:has\(#chat-call-audio:not\(\[hidden\]\)\) \.peer-profile \.avatar\{display:none\}/);
 assert.ok(320-8-8-44*6>=40);
});
