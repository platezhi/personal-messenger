import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const source=app.slice(app.indexOf('// Owner-selected local logos.'),app.indexOf('async function showAgentList('));
const providers=['gpt','grok','claude','gemini','deepseek'];
// A synthetic data string, never a brand asset. Real decoding is exercised by the browser's Image API.
const jpeg='data:image/jpeg;base64,/9j/AA==';
const pack={v:1,logos:Object.fromEntries(providers.map(p=>[p,jpeg]))};
function fixture(){
 const elements=[],values=new Map(),toasts=[],calls=[];
 function node(tag,text,clazz){
  const e={tag,tagName:tag.toUpperCase(),textContent:text||'',clazz,dataset:{},attrs:{},children:[],isConnected:true,
   setAttribute(k,v){this.attrs[k]=v;},append(...items){this.children.push(...items);for(const x of items)x.parentNode=this;},replaceChildren(...items){this.textContent='';this.children=[];this.append(...items);},click(){calls.push('picker');}};
  elements.push(e);return e;
 }
 const ctx=vm.createContext({key:'ownerA',crypto:webcrypto,TextEncoder,TextDecoder,btoa,atob,addressB64:bytes=>Buffer.from(bytes).toString('base64'),addressUnb64:text=>Uint8Array.from(Buffer.from(text,'base64')),agentInfo:Object.fromEntries(providers.map(p=>[p,{name:p}])),node,btn:(label,fn)=>Object.assign(node('button',label),{onclick:fn}),uiText:s=>s,$:()=>({open:true}),modalHistory:[],document:{querySelectorAll:()=>elements.filter(e=>e.dataset.localAiLogo&&e.isConnected)},toast:s=>toasts.push(s),localStorage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)},
  Image:class{naturalWidth=1320;naturalHeight=1320;async decode(){calls.push('decode');}},fetch:()=>assert.fail('network not allowed'),api:()=>assert.fail('network not allowed')
 });
 vm.runInContext(source+'\nglobalThis.ui={aiAvatar,decode:decodeLocalAiLogoPack,seal:localAiLogoSeal,open:localAiLogoOpen,control:localAiLogoControl,reset:resetLocalAiLogos,read:readLocalAiLogos}',ctx);
 return {ctx,ui:ctx.ui,values,toasts,calls,elements};
}
const file=raw=>({size:Buffer.byteLength(raw),type:'application/json',text:async()=>raw});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('single local pack validates exactly five known providers and decodes images; rejects URL, unknown fields, MIME and oversized file',async()=>{
 const f=fixture(),valid=await f.ui.decode(file(JSON.stringify(pack)));
 assert.equal(valid.logos.gpt,jpeg);assert.equal(f.calls.filter(x=>x==='decode').length,5);
 for(const bad of [{...pack,owner_key:'do not import'},{v:1,logos:{...pack.logos,unknown:jpeg}},{v:1,logos:{...pack.logos,gpt:'https://example.invalid/logo.jpg'}},{v:1,logos:{...pack.logos,grok:'data:image/svg+xml;base64,PHN2Zz4='}},{v:1,logos:{...pack.logos,gemini:'data:image/jpeg;base64,/9j/'+ 'A'.repeat(350000)}}]){
  await assert.rejects(f.ui.decode(file(JSON.stringify(bad))));
 }
 await assert.rejects(f.ui.decode({...file(JSON.stringify(pack)),size:1800001}));
 await assert.rejects(f.ui.decode({...file(JSON.stringify(pack)),type:'text/html'}));
 for(const mime of ['application/octet-stream','text/json'])assert.equal((await f.ui.decode({...file(JSON.stringify(pack)),type:mime})).logos.gpt,jpeg);
 await assert.rejects(f.ui.decode({...file(JSON.stringify(pack)),size:10,text:async()=>JSON.stringify(pack)+' '.repeat(1800000)}));
 await assert.rejects(f.ui.decode({...file(JSON.stringify(pack)),size:10,text:async()=>JSON.stringify(pack)+'я'.repeat(901000)}));
});
test('private encrypted single-pack vault round trips bytes, and a different owner cannot decrypt',async()=>{
 const f=fixture(),parsed=await f.ui.decode(file(JSON.stringify(pack)));
 const sealed=await f.ui.seal('ownerA',parsed);assert.ok(!sealed.includes(jpeg));assert.ok(!sealed.includes('ownerA'));
 const restored=await f.ui.open('ownerA',sealed);assert.equal(JSON.stringify(restored),JSON.stringify(pack));
 await assert.rejects(f.ui.open('ownerB',sealed));
});
test('Mои ИИ control explicitly imports one pack for all five, restores default logos, and blocks stale owner callback',async()=>{
 const f=fixture(),avatars=providers.map(p=>f.ui.aiAvatar(p)),control=f.ui.control(),picker=control.children.find(e=>e.tag==='input'),choose=control.children.find(e=>e.textContent==='Загрузить логотипы ИИ'),remove=control.children.find(e=>e.textContent==='Вернуть стандартные логотипы');
 await tick();assert.equal(f.values.size,0);assert.equal(avatars[0].textContent,'GPT');assert.equal(remove.hidden,true);
 choose.onclick();assert.equal(f.calls.filter(x=>x==='picker').length,1);
 picker.files=[file(JSON.stringify(pack))];await picker.onchange();assert.equal(f.values.size,1);assert.ok(![...f.values.values()][0].includes(jpeg));assert.equal(remove.hidden,false);
 for(const a of avatars){assert.equal(a.children[0].src,jpeg);assert.equal(a.children[0].alt,'');assert.equal(a.attrs.role,'img');}
 remove.onclick();assert.equal(f.values.size,0);assert.equal(avatars[0].textContent,'GPT');assert.equal(avatars[0].dataset.aiDefaultProvider,'gpt');assert.equal(avatars[0].dataset.localAiLogoPresent,undefined);
 // Delayed file read from a prior session cannot write into a new session.
 let resolve;picker.files=[{...file(JSON.stringify(pack)),text:()=>new Promise(r=>resolve=r)}];
 const pending=picker.onchange();f.ui.reset();f.ctx.key='ownerB';resolve(JSON.stringify(pack));await pending;assert.equal(f.values.size,0);
});
test('shared avatar helper remains the single entry across settings, profile, private and inline chats; brand and sizes unchanged',()=>{
 const listSource=app.slice(app.indexOf('async function showAgentList('),app.indexOf('async function showAgentConfig(',app.indexOf('async function showAgentList(')));assert.doesNotMatch(listSource,/localAiLogoControl\(/);assert.match(listSource,/btn\(uiText\('Назад в профиль'\),showProfile\)/);
 assert.match(app,/function openAiContactProfile\(provider\)[\s\S]*?aiAvatar\(provider\)/);
 assert.match(app,/function renderMessages\(force=false,prepend=false\)[\s\S]*?aiAvatar\(agent.provider\)/);
 assert.match(css,/\.ai-avatar>\.ai-local-logo\{width:100%;height:100%;[^}]*object-fit:cover/);
 assert.match(css,/\.ai-chat-header-avatar\[data-local-ai-logo-present="true"\]::before\{content:none\}/);
 assert.doesNotMatch(source,/https?:\/\/|fetch\s*\(|api\s*\(/);
});


test('ordinary My AI list keeps provider avatars, configuration and Back, but never displays technical logo import',async()=>{
 const start=app.indexOf('async function showAgentList('),end=app.indexOf('async function showAgentConfig(',start);
 const code=app.slice(start,end),screens=[],title={textContent:''},dialog={open:true},actions=[];
 function node(tag,text='',cl=''){return {tag,textContent:text,cl,children:[],append(...a){this.children.push(...a);}};}
 const ctx=vm.createContext({uiText:x=>x,node,btn:(text,fn)=>({...node('button',text),onclick:fn}),modal:(name,...children)=>{title.textContent=name;screens.push(children);},$:id=>id==='modal'?dialog:title,api:async()=>({agents:[{provider:'gpt',configured:true}]}),agentInfo:{gpt:{name:'GPT'},grok:{name:'Grok'}},aiAvatar:p=>node('span',p,'avatar'),localAiLogoControl:()=>{throw Error('technical import must stay hidden');},key:'fixture',showProfile:()=>actions.push('back'),showAgentConfig:async p=>actions.push(p),toast(){}});
 vm.runInContext(code+'\nglobalThis.list=showAgentList;',ctx);await ctx.list();
 const [info,list,back]=screens.at(-1);assert.equal(screens.at(-1).length,3);assert.equal(list.children.length,2);assert.equal(list.children[0].children[0].textContent,'gpt');await list.children[1].onclick();await back.onclick();assert.deepEqual(actions,['grok','back']);assert.equal(back.textContent,'Назад в профиль');
});
