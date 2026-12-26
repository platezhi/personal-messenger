import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const source=app.slice(app.indexOf('// Ordinary direct message actions.'),app.indexOf('function renderMessages(force=false,prepend=false)'));
class E{
 constructor(tag,text='',cl=''){this.tag=tag;this.textContent=text??'';this.className=cl;this.children=[];this.attrs={};this.events={};this.value='';this.scrollTop=0;this.isConnected=true;}
 append(...n){this.children.push(...n);}
 setAttribute(k,v){this.attrs[k]=v;}
 removeAttribute(k){delete this.attrs[k];}
 addEventListener(k,fn){this.events[k]=fn;}
 focus(){this.focused=true;}
}
const node=(...x)=>new E(...x),find=(e,p)=>p(e)?e:e.children.map(c=>find(c,p)).find(Boolean);
function fixture(options={}){
 const c={id:'a',peer:'https://a.fixture',name:'A',archived:!!options.archived,...(options.protected?{e2ee_secure:1}:{})},target={id:'b',peer:'https://b.fixture',name:'B'},m={id:'m',body:'ordinary message',direction:'out',delivered:1,local_edited_at:null,...options.message};
 if(options.old)delete m.local_edited_at;
 const elements={modal:node('dialog'),'modal-title':node('h2'),'modal-body':node('div'),message:node('textarea'),messages:node('div')};elements.modal.open=false;elements.message.value=options.draft||'';
 const events=[],timers=new Map(),requests=[],toasts=[];let seq=0,selection=false,holdProtection=null;
 const drafts=new Map(options.targetDraft?[['b',{text:options.targetDraft}]]:[]),setConnected=(e,v)=>{e.isConnected=v;e.children.forEach(x=>setConnected(x,v));};
 const ctx=vm.createContext({key:'synthetic-session-not-real',syncSession:1,syncTransition:false,active:'a',contacts:[c,target],messages:[m],document:{hidden:false,getSelection:()=>({isCollapsed:!selection,toString:()=>selection?'selected':''})},$:x=>elements[x],uiText:x=>x,node,btn:(t,f,cl)=>Object.assign(node('button',t,cl),{onclick:f}),
  modal(title,...children){elements['modal-body'].children.forEach(x=>setConnected(x,false));elements['modal-body'].children=children;children.forEach(x=>setConnected(x,true));elements['modal-title'].textContent=title;elements.modal.open=true;},closeModal(){elements['modal-body'].children.forEach(x=>setConnected(x,false));elements.modal.open=false;events.push('close');},modalBack(){elements.modal.open=false;},
  ordinaryHistoryVisible:()=>true,ordinaryRemember(){drafts.set(ctx.active,{text:elements.message.value,...(drafts.get(ctx.active)?.retry?{retry:drafts.get(ctx.active).retry}:{})});},ordinaryDrafts:drafts,mediaUploadDrafts:new Map(),recordDrafts:new Map(),busy:false,inlineRecord:null,recordUpload:null,
  securePrefix:'SVYAZ_E2EE1:',parseAgentLabel:x=>/^GPT \(/.test(x),gptMention:/(^|\s)@(gpt|grok|claude|gemini|deepseek)(?=\s|$|[,.:!?])/i,hideGptSecrets:x=>x.includes('#key=')?'hidden':x,e2eeRequiresProtection:async id=>holdProtection?await holdProtection:!!(options.protected&&id==='a'),
  setComposerText:text=>{elements.message.value=text;events.push(['draft',text]);},select(contact){ctx.active=contact.id;elements.message.value=drafts.get(contact.id)?.text||'';events.push(['select',contact.id]);},
  setTimeout:(fn)=>{timers.set(++seq,fn);return seq;},clearTimeout:id=>timers.delete(id),toast:text=>toasts.push(text),
  navigator:{clipboard:{writeText:async text=>events.push(['copy',text])}},api:async(path,body)=>{requests.push({path,body});return {ok:true,scope:'local',editedAt:123};},chatCache:new Map(),chatFetches:new Map(),renderMessages(){events.push('render');},refresh:async()=>events.push('refresh')
 });
 vm.runInContext(source+'\nglobalThis.actions={install:installDirectMessageActions,context:messageActionContext,open:openDirectMessageActions,forward:openMessageForwardText};',ctx);
 const bubble=node('div');ctx.actions.install(bubble,c,m);
 const button=label=>{const b=find(elements['modal-body'],e=>e.tag==='button'&&e.textContent===label);assert.ok(b,label);return b;};
 const open=()=>ctx.actions.open(ctx.actions.context(c,m));
 const labels=()=>elements['modal-body'].children.flatMap(x=>x.children.filter(y=>y.tag==='button').map(y=>y.textContent));
 let ev={pointerId:1,isPrimary:true,button:0,pointerType:'touch',clientX:20,clientY:20,target:{closest:()=>null},preventDefault(){this.prevented=true;}};
 return {ctx,elements,c,target,m,bubble,button,open,labels,events,requests,toasts,timers,drafts,press(extra={}){bubble.events.pointerdown({...ev,...extra});},move(extra={}){bubble.events.pointermove({...ev,...extra});},fire(){for(const fn of [...timers.values()])fn();},selected:v=>selection=v,hold:p=>holdProtection=p,ev};
}
test('long hold, context menu and keyboard use compact actions; pointer movement, scroll, selected text and media controls do not intercept',()=>{
 let f=fixture();f.press();assert.equal(f.bubble.attrs['data-message-action-press'],'1');f.move({clientX:40});assert.equal(f.bubble.attrs['data-message-action-press'],undefined);f.fire();assert.equal(f.elements.modal.open,false);
 f.press();f.elements.messages.scrollTop=20;f.fire();assert.equal(f.elements.modal.open,false);f.elements.messages.scrollTop=0;
 f.selected(true);f.press();f.fire();assert.equal(f.elements.modal.open,false);f.selected(false);
 f.press({target:{closest:()=>({})}});f.fire();assert.equal(f.elements.modal.open,false);
 f.press();f.fire();assert.equal(f.elements.modal.open,true);assert.deepEqual(f.labels(),['Копировать','Ответить','Переслать','Изменить у себя','Удалить у себя']);
 f=fixture();const ev={...f.ev,pointerType:'mouse'};f.bubble.events.contextmenu(ev);assert.equal(ev.prevented,true);assert.equal(f.elements.modal.open,true);
 f=fixture();const key={target:f.bubble,key:'F10',shiftKey:true,preventDefault(){this.prevented=true;}};f.bubble.events.keydown(key);assert.equal(key.prevented,true);assert.equal(f.elements.modal.open,true);
});
test('copy and visible reply preserve draft; no paid mention, key or protected/archived quote transfer',async()=>{
 let f=fixture();f.open();await f.button('Копировать').onclick();assert.deepEqual(f.events,[['copy','ordinary message'],'close']);assert.deepEqual(f.requests,[]);
 f=fixture({draft:'existing draft'});f.open();await f.button('Ответить').onclick();assert.equal(f.elements.message.value,'> ordinary message\n\nexisting draft');assert.deepEqual(f.requests,[]);
 f=fixture({message:{body:'@GPT do something'}});f.open();assert.ok(!f.labels().includes('Переслать'));await f.button('Ответить').onclick();assert.equal(f.elements.message.value,'');
 f=fixture({protected:true});f.open();assert.deepEqual(f.labels(),['Удалить у себя']);
 f=fixture({archived:true});f.open();assert.deepEqual(f.labels(),['Копировать']);
 f=fixture({message:{media:{digest:'d',mime:'audio/mp4'},body:'voice label'}});f.open();assert.deepEqual(f.labels(),['Ответить','Удалить у себя']);await f.button('Ответить').onclick();assert.equal(f.elements.message.value,'> [Голосовое сообщение]\n\n');
});
test('forward chooses explicit recipient and preview, only prepares native draft, preserves other draft and cancels stale async',async()=>{
 let f=fixture();f.open();await f.button('Переслать').onclick();await f.button('B').onclick();assert.equal(f.elements['modal-title'].textContent,'Переслать сообщение');assert.equal(f.ctx.active,'a');assert.deepEqual(f.requests,[]);await f.button('Открыть черновик').onclick();assert.equal(f.ctx.active,'b');assert.equal(f.elements.message.value,'Пересланное сообщение:\nordinary message');assert.deepEqual(f.requests,[]);
 f=fixture({targetDraft:'do not overwrite'});f.open();await f.button('Переслать').onclick();await f.button('B').onclick();await f.button('Открыть черновик').onclick();assert.equal(f.ctx.active,'a');assert.equal(f.drafts.get('b').text,'do not overwrite');
 f=fixture();f.open();await f.button('Переслать').onclick();await f.button('B').onclick();let release;f.hold(new Promise(r=>release=r));const sending=f.button('Открыть черновик').onclick();f.ctx.closeModal();release(false);await sending;assert.equal(f.ctx.active,'a');assert.deepEqual(f.requests,[]);
});
test('local-only edit/delete require explicit final click, current source, preserve older DB behavior and show exact scope',async()=>{
 let f=fixture();f.open();await f.button('Удалить у себя').onclick();assert.deepEqual(f.requests,[]);assert.equal(f.elements['modal-title'].textContent,'Удалить у себя?');await f.button('Удалить у себя').onclick();assert.deepEqual(f.requests.map(x=>[x.path,x.body.scope,x.body.action]),[['message-local','local','delete']]);assert.equal(f.ctx.messages.length,0);
 f=fixture();f.open();await f.button('Изменить у себя').onclick();find(f.elements['modal-body'],x=>x.tag==='textarea').value='replacement';await f.button('Сохранить у себя').onclick();assert.equal(f.requests[0].body.expected,'ordinary message');assert.equal(f.ctx.messages[0].local_edited_at,123);assert.equal(f.ctx.messages[0].body,'replacement');
 f=fixture({old:true});f.open();assert.ok(!f.labels().includes('Изменить у себя'));assert.ok(f.labels().includes('Удалить у себя'));
 f=fixture();f.open();await f.button('Удалить у себя').onclick();const stale=f.button('Удалить у себя');f.ctx.active='b';await stale.onclick();assert.deepEqual(f.requests,[]);
});
