import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const logoCode=app.slice(app.indexOf('function localAiLogoInitials('),app.indexOf('function paintLocalAiLogo('));
const tick=()=>new Promise(r=>setImmediate(r));
function avatar(text=''){return {textContent:text,dataset:{},children:[],replaceChildren(...xs){this.textContent='';this.children=xs;for(const x of xs)x.parentNode=this;}};}
function logoFixture(){
 const images=[],ctx=vm.createContext({document:{createElement(){}},Image:class{constructor(){images.push(this);this.naturalWidth=2048;this.naturalHeight=512;}set src(v){this._src=v;if(v==='/grok-clay-black-v1.png'){this.naturalWidth=332;this.naturalHeight=332;}}get src(){return this._src;}},localAiLogoProvider:p=>['gpt','grok','claude','gemini','deepseek'].includes(p),localAiLogoValid:v=>v==='data:image/jpeg;base64,fixture',node:()=>({})});
 vm.runInContext(logoCode+'\nglobalThis.ui={paint:paintDefaultAiLogo,apply:applyLocalAiLogo};',ctx);return {images,ui:ctx.ui};
}
test('original generic sprite bytes, four actual provider crops, separate Gemini spark, local override selector',()=>{
 const bytes=readFileSync(new URL('../public/ai-clay-sprite-v1.jpeg',import.meta.url));
 assert.equal(bytes.length,146741);assert.equal(createHash('sha256').update(bytes).digest('hex'),'25436f47bda089d316dcb7fed9b4e75e98fd213781934e52a1b438ad2344afd1');
 assert.match(css,/background-size:616\.867% 154\.217%/);
 for(const [p,x] of [['gpt','5.157'],['grok','27.855'],['deepseek','50.204'],['claude','94.784']])assert.ok(css.includes('[data-ai-default-provider="'+p+'"]{--clay-ai-x:'+x+'%}'));
 assert.match(css,/\[data-ai-default-provider="gemini"\][\s\S]*?conic-gradient\(from 16deg,[\s\S]*?clip-path:polygon/);assert.doesNotMatch(css,/\[data-ai-default-provider="gemini"\]\{--clay-ai-x/);
 assert.match(css,/\[data-ai-default-ready="true"\]:not\(\[data-local-ai-logo-present="true"\]\)/);
});
test('separate Grok and shared same-origin sprite preloads, initials on failure, local image wins, restore preserves title identity',async()=>{
 const f=logoFixture(),gpt=avatar('GPT'),grok=avatar(''),gemini=avatar('GE');grok.dataset.aiHeaderLabel='GR';
 f.ui.paint(gpt,'gpt');f.ui.paint(grok,'grok');f.ui.paint(gemini,'gemini');assert.equal(f.images.length,2);assert.equal(f.images[0].src,'/ai-clay-sprite-v1.jpeg');assert.equal(f.images[1].src,'/grok-clay-black-v1.png');assert.equal(gpt.textContent,'GPT');assert.equal(gpt.dataset.aiDefaultReady,undefined);assert.equal(gemini.dataset.aiDefaultProvider,'gemini');
 f.ui.apply(grok,'grok','data:image/jpeg;base64,fixture');assert.equal(grok.children[0].src,'data:image/jpeg;base64,fixture');assert.equal(grok.dataset.localAiLogoPresent,'true');
 f.images[0].onload();await tick();assert.equal(gpt.dataset.aiDefaultReady,'true');assert.equal(grok.dataset.aiDefaultReady,undefined);f.images[1].onload();await tick();assert.equal(grok.dataset.aiDefaultReady,'true');assert.equal(grok.dataset.localAiLogoPresent,'true');assert.equal(grok.textContent,'');
 f.ui.apply(grok,'grok',null);await tick();assert.equal(grok.dataset.localAiLogoPresent,undefined);assert.equal(grok.dataset.aiDefaultReady,'true');assert.equal(grok.textContent,'');assert.equal(grok.dataset.aiHeaderLabel,'GR');
 const fail=logoFixture(),a=avatar('GPT');fail.ui.paint(a,'gpt');fail.images[0].onerror();await tick();assert.equal(a.dataset.aiDefaultReady,undefined);assert.equal(a.textContent,'GPT');
 const wrong=logoFixture(),b=avatar('GR');wrong.ui.paint(b,'grok');wrong.images[0].naturalWidth=10;wrong.images[0].onload();await tick();assert.equal(b.dataset.aiDefaultReady,undefined);
 const unknown=avatar('AI');f.ui.paint(unknown,'constructor');assert.deepEqual(unknown.dataset,{});
});
test('stable pastel tone and actual photo unchanged; no clay when image exists',()=>{
 const toneCode=app.slice(app.indexOf('function clayAvatarTone('),app.indexOf('// Menu history'));
 const avatarCode=app.slice(app.indexOf('function avatarImage('),app.indexOf('function setMyProfile('));
 const fake=()=>{const e=avatar();e.classList={contains:c=>c==='avatar'};e.append=x=>e.children.push(x);return e;};
 const c=vm.createContext({document:{createElement:()=>fake()},avatarDataValid:v=>v==='data:image/jpeg;base64,photo',chatEpoch:1,avatarCache:new Map(),cachedAvatar:async()=> 'data:image/jpeg;base64,photo'});
 vm.runInContext(toneCode+avatarCode+'\nglobalThis.ui={tone:clayAvatarTone,photo:avatarImage,paint:paintAvatar,node};',c);
 const a=fake(),b=fake();c.ui.paint(a,'А','contact-a',0,false);c.ui.paint(b,'А','contact-a',0,false);assert.equal(a.dataset.clayTone,b.dataset.clayTone);assert.notEqual(c.ui.tone('contact-a'),c.ui.tone('contact-b'));
 assert.ok(c.ui.node('span','А','avatar').dataset.clayTone!==undefined);
 c.ui.photo(a,'data:image/jpeg;base64,photo','А');assert.equal(a.children[0].src,'data:image/jpeg;base64,photo');assert.equal(a.children[0].className,'avatar-photo');assert.equal(a.children[0].alt,'');
 assert.match(css,/\.avatar\[data-clay-tone\]:not\(\.ai-avatar\):not\(:has\(>img\)\)\{/);assert.match(css,/\.avatar-photo\{display:block;width:100%;height:100%;object-fit:cover\}/);
});
test('existing header actions and accessible labels; settings back arrow, close X, cancel path unchanged',()=>{
 for(const id of ['notification-button','update-button','settings','new-compose','back','close'])assert.match(html,new RegExp('id="'+id+'"[^>]*aria-label='));
 assert.match(html,/id="back"[\s\S]*?<path d="M19 12H5 M12 5l-7 7 7 7"\/>/);
 const src=app.slice(app.indexOf('function renderModalScreen('),app.indexOf('function modal(title'));
 const attrs={},path={setAttribute(k,v){attrs[k]=v;}},close={setAttribute(k,v){attrs[k]=v;},querySelector:()=>path},dialog={classList:{add(){},toggle(){}},open:true},body={replaceChildren(){}},title={};
 const ctx=vm.createContext({$:id=>({modal:dialog,'modal-body':body,'modal-title':title,close})[id],uiText:s=>s,syncGroupPickerHeader(){},syncGroupChatHeader(){}});
 vm.runInContext(src+'\nglobalThis.render=renderModalScreen;',ctx);
 ctx.render('Настройки',[]);assert.equal(attrs['aria-label'],'Назад');assert.equal(attrs.d,'M19 12H5 M12 5l-7 7 7 7');
 ctx.render('Отправить вложение',[]);assert.equal(attrs.d,'M6 6l12 12M18 6 6 18');assert.equal(attrs['aria-label'],'Закрыть и сохранить черновик');
 ctx.render('Фото',[]);assert.equal(attrs.d,'M6 6l12 12M18 6 6 18');assert.equal(attrs['aria-label'],'Закрыть');
 ctx.render('Удалить?',[]);assert.equal(attrs['aria-label'],'Отмена');assert.equal(attrs.d,'m15 18-6-6 6-6');
 assert.match(css,/#update-button\.update-available\{[\s\S]*?radial-gradient/);assert.match(css,/@media\(forced-colors:active\)/);
});

test('only Grok gets its black local crop; failed preload keeps white initials and local custom remains overriding',async()=>{
 const bytes=readFileSync(new URL('../public/grok-clay-black-v1.png',import.meta.url));
 assert.equal(bytes.readUInt32BE(16),332);assert.equal(bytes.readUInt32BE(20),332);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),'1c565b3a38150448bb3a2af8fc6f071cf289956fd562706862c306503ff2513e');
 assert.match(css,/data-ai-default-provider="grok"\]\[data-ai-default-ready="true"\]:not\(\[data-local-ai-logo-present="true"\]\)[\s\S]*?background-image:url\('\/grok-clay-black-v1\.png'\)/);
 assert.match(css,/data-ai-default-provider="grok"\]:not\(\[data-local-ai-logo-present="true"\]\)[\s\S]*?color:#fff;background:radial-gradient\(circle at 29% 23%,#55595f,#272a2e 58%,#141518\)/);
 const f=logoFixture(),a=avatar('GR'),b=avatar('GR');f.ui.paint(a,'grok');f.ui.paint(b,'grok');assert.equal(f.images.length,1);
 f.images[0].onerror();await tick();assert.equal(a.dataset.aiDefaultReady,undefined);assert.equal(a.textContent,'GR');
});
