import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const code=app.slice(app.indexOf('// Owner-only manual channels;'),app.indexOf('// Owner-marked external contact schedules.'));
const cid='a'.repeat(32),pid='b'.repeat(32),draft='c'.repeat(32),created=Date.UTC(2031,2,15,12),channel={id:cid,title:'Новости',topic:'Технологии',provider:'gpt',created,updated:created,posts:1,avatar:'data:image/png;base64,AAAA'};
const digest='Обзор дня\n\n1. Первый заголовок\nПервое сообщение. https://example.com/one\n\n2. Второй заголовок\nВторое сообщение. https://example.org/two';
function el(tag,text='',className=''){return {tag,textContent:text||'',className,children:[],dataset:{},attrs:{},hidden:false,disabled:false,isConnected:true,value:'',scrollTop:0,scrollHeight:400,classList:{remove(){},toggle(){}},append(...c){for(const n of c)n.parentNode=this;this.children.push(...c);},prepend(...c){for(const n of c)n.parentNode=this;this.children.unshift(...c);},replaceChildren(...c){for(const n of this.children)n.isConnected=false;for(const n of c){n.parentNode=this;n.isConnected=true;}this.children=c;},replaceWith(n){const i=this.parentNode.children.indexOf(this);this.parentNode.children[i]=n;n.parentNode=this.parentNode;this.isConnected=false;},async decode(){},setAttribute(k,v){this.attrs[k]=v;},focus(){this.focused=true;}};}
const find=(n,p)=>p(n)?n:n.children.map(x=>find(x,p)).find(Boolean);
const all=(n,p)=>[...(p(n)?[n]:[]),...n.children.flatMap(c=>all(c,p))];
function fixture(options={}){
 const modal=el('dialog'),body=el('div'),appNode=el('main'),slot=el('div');const requests=[],opens=[],photoFetches=[],observers=[];let fail=false;
 const io=class{constructor(callback,opts){this.callback=callback;this.opts=opts;this.targets=new Set();observers.push(this);}observe(target){this.targets.add(target);}unobserve(target){this.targets.delete(target);}disconnect(){this.targets.clear();}emit(target,visible){this.callback([{target,isIntersecting:visible}]);}};
 const ctx=vm.createContext({URL,Date,encodeURIComponent,AbortController,setTimeout,clearTimeout,document:{hidden:false},...(options.photos?{IntersectionObserver:io}:{}),fetch:async(url,init)=>{photoFetches.push({url,init});return new Response(new Uint8Array([255,216,255,217]),{headers:{'content-type':'image/jpeg','content-length':'4'}});},aiAnalysisB64:raw=>Buffer.from(raw).toString('base64'),key:'owner',me:'Owner',homeSection:'chats',aiDialogFilter:'channels',contactRenderSig:'',node:el,uiText:x=>x,uiLocale:()=> 'ru',uiIcon:()=>el('svg'),agentInfo:{gpt:{name:'GPT'}},id:()=>draft,$:id=>({'app':appNode,'modal':modal,'modal-body':body,'group-chat-heading':slot})[id],window:{open:(...args)=>opens.push(args)},modal:(title,...children)=>{modal.open=true;body.replaceChildren(...children);},closeModal:()=>{modal.open=false;body.replaceChildren();},btn:(title,fn,cl)=>Object.assign(el('button',title,cl),{onclick:fn}),renderContacts(){},api:async(path,row)=>{requests.push({path,row});if(path.startsWith('channels/posts?')){if(fail)throw Error('offline');return {channel,posts:[{channel:cid,id:pid,created,text:digest,source:'owner',...(options.photos?{photo:1}:{})}],more:false,nextBefore:null,avatarSupported:true,...(options.photos?{photoSupported:true}:{})};}if(path==='channels/post')return {post:{channel:cid,id:row.id,text:row.text,created:created+1,source:'owner'}};if(path==='channels/list')return {version:1,manualOnly:true,channels:[channel]};throw Error(path);}});
 vm.runInContext(code+'\nglobalThis.f={channelOpenFeed,channelPostSections,channelPostText,channelSourceUrl,channelPhotoRead,channelHasUnread,channelReadMarkers};',ctx);
 return {ctx,body,modal,requests,opens,photoFetches,observers,setFail:v=>fail=v,find:p=>find(body,p),screen:()=>body.children[0]};
}
test('explicit digest headings become separate visual cards without rewriting or losing original source/body',()=>{
 const x=fixture(),sections=x.ctx.f.channelPostSections(digest);assert.equal(sections.length,3);assert.equal(sections[0].body,'Обзор дня');assert.equal(sections[1].title,'Первый заголовок');assert.match(sections[1].body,/https:\/\/example.com\/one/);assert.equal(sections[2].title,'Второй заголовок');
 const plain='Не делить обычный текст.\n1. пункт\n2. пункт';assert.equal(x.ctx.f.channelPostSections(plain)[0].body,plain);
 const single='Заголовок\n\nПолное сообщение без сокращений';assert.equal(x.ctx.f.channelPostSections(single)[0].title,'Заголовок');
 assert.equal(x.ctx.f.channelPostSections('Обычная короткая запись')[0].body,'Обычная короткая запись');
});
test('compact clickable source links preserve safety, never fetch and ignore stale screen',()=>{
 const x=fixture();let current=true;const body=x.ctx.f.channelPostText('https://example.com/article?x=1 https://127.0.0.1/ https://user@example.com/a https://internal.local/',()=>current);
 const links=all(body,n=>n.className==='channel-source-link');assert.equal(links.length,1);assert.equal(links[0].textContent,'Источник · example.com');assert.match(links[0].attrs['aria-label'],/https:\/\/example.com\/article/);
 assert.equal(x.opens.length,0);assert.equal(x.requests.length,0);links[0].onclick();assert.equal(x.opens.length,1);assert.equal(x.opens[0][2],'noopener,noreferrer');current=false;links[0].onclick();assert.equal(x.opens.length,1);
});
test('actual channel open shows title/avatar timestamp and feed cards; editor hidden until deliberate menu, one explicit existing post',async()=>{
 const x=fixture();await x.ctx.f.channelOpenFeed(cid);const screen=x.screen(),header=screen.channelHeader;
 assert.equal(find(header,n=>n.id==='channel-feed-title').textContent,'Новости');assert.equal(find(header,n=>n.tag==='img').src,channel.avatar);
 assert.equal(all(screen,n=>n.tag==='article').length,3);assert.equal(all(screen,n=>n.tag==='time').length,3);assert.equal(find(screen,n=>n.textContent.includes('Твоя запись')),undefined);
 const form=x.find(n=>n.className==='channel-feed-compose'),actions=x.find(n=>n.className==='channel-feed-actions'),menu=find(header,n=>n.className==='channel-feed-menu');assert.equal(form.hidden,true);assert.equal(actions.hidden,true);assert.equal(x.find(n=>n.className==='channel-feed-notice').hidden,true);
 menu.onclick();assert.equal(actions.hidden,false);assert.equal(menu.attrs['aria-expanded'],'true');const add=find(actions,n=>n.textContent==='Добавить запись');add.onclick();assert.equal(form.hidden,false);assert.equal(actions.hidden,true);
 const field=find(form,n=>n.tag==='textarea'),send=find(form,n=>n.textContent==='Добавить запись');field.value='Моя заметка';field.oninput();assert.equal(x.requests.filter(r=>r.path==='channels/post').length,0);
 await send.onclick();assert.equal(x.requests.filter(r=>r.path==='channels/post').length,1);assert.equal(x.requests.find(r=>r.path==='channels/post').row.consent,true);assert.equal(form.hidden,true);assert.equal(all(screen,n=>n.tag==='article').length,4);
 assert.equal(find(screen,n=>n.tag==='p'&&n.textContent==='Моя заметка').textContent,'Моя заметка');
});
test('initial network failure still allows deliberate retry; gated data not faked; header and feed CSS no extra editor',async()=>{
 const x=fixture();x.setFail(true);await x.ctx.f.channelOpenFeed(cid);const screen=x.screen(),menu=find(screen.channelHeader,n=>n.className==='channel-feed-menu');assert.equal(menu.disabled,false);menu.onclick();
 const actions=x.find(n=>n.className==='channel-feed-actions'),refresh=find(actions,n=>n.textContent==='Обновить');assert.equal(find(actions,n=>n.textContent==='Добавить запись').disabled,true);
 x.setFail(false);await refresh.onclick();assert.equal(all(screen,n=>n.tag==='article').length,3);
 assert.match(css,/channel-chat-modal #modal-title\{position:absolute/);assert.match(css,/channel-feed-post-title\{[^}]*font-size:18px/);assert.match(css,/channel-feed-history\{[^}]*overflow:auto/);assert.match(css,/channel-feed-menu\{[^}]*width:44px;height:44px/);
});


test('only visible real local photo loads automatically above story headline, no URL fetching, owner-only and abort on leaving',async()=>{
 const x=fixture({photos:true});await x.ctx.f.channelOpenFeed(cid);const screen=x.screen(),observer=x.observers.at(-1);
 assert.equal(observer.opts.root.className,'channel-feed-history');assert.equal(observer.opts.rootMargin,'0px');assert.equal(observer.targets.size,1);
 const target=[...observer.targets][0];assert.equal(target.parentNode.children[0],target);assert.equal(target.parentNode.children[1].textContent,'Первый заголовок');
 assert.equal(x.photoFetches.length,0);observer.emit(target,false);assert.equal(x.photoFetches.length,0);
 x.ctx.document.hidden=true;observer.emit(target,true);assert.equal(x.photoFetches.length,0);x.ctx.document.hidden=false;
 observer.emit(target,true);await new Promise(r=>setImmediate(r));assert.equal(x.photoFetches.length,1);
 const [{url,init}]=x.photoFetches;assert.equal(url,'/api/channels/photo?channel='+cid+'&id='+pid);assert.equal(init.headers.Authorization,'Bearer owner');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert.equal(init.referrerPolicy,'no-referrer');
 const image=find(screen,n=>n.className==='channel-post-photo');assert.ok(image);assert.match(image.src,/^data:image\/jpeg;base64,/);assert.equal(image.parentNode.children[0],image);assert.equal(x.opens.length,0);
 observer.emit(target,true);await new Promise(r=>setImmediate(r));assert.equal(x.photoFetches.length,1);
 screen.channelPhotoSuspend();assert.equal(observer.targets.size,0);x.modal.open=false;screen.channelPhotoResume();assert.equal(x.observers.length,1);
});
test('photo response actual byte count is checked, rejects MIME/declared length/oversized stream',async()=>{
 const x=fixture(),read=x.ctx.f.channelPhotoRead;
 await assert.rejects(read(new Response('abc',{headers:{'content-type':'text/html','content-length':'3'}})));
 await assert.rejects(read(new Response('abc',{headers:{'content-type':'image/jpeg','content-length':'524289'}})));
 await assert.rejects(read(new Response('abc',{headers:{'content-type':'image/jpeg','content-length':'2'}})));
 await assert.rejects(read(new Response('abc',{headers:{'content-type':'image/jpeg','content-length':'4'}})));
 assert.equal((await read(new Response('abc',{headers:{'content-type':'image/jpeg','content-length':'3'}}))).length,3);
});

test('channel source links are blue text on a transparent background in every state',()=>{
 const rules=[...css.matchAll(/#modal \.channel-source-link\{([^}]*)\}/g)];assert.equal(rules.length,2);for(const r of rules){assert.match(r[1],/background:transparent/);assert.match(r[1],/color:var\(--link\)/);assert.match(r[1],/box-shadow:none/);assert.match(r[1],/text-decoration:underline/);}
 assert.match(css,/#modal \.channel-source-link:focus-visible\{outline:2px solid var\(--link\)/);assert.match(css,/#modal \.channel-source-link:hover,#modal \.channel-source-link:active,#modal \.channel-source-link:focus-visible\{background:transparent;box-shadow:none\}/);
});

test('opening the resource marks the loaded channel only after successful response, not on error or hidden document',async()=>{
 const x=fixture();assert.equal(x.ctx.f.channelHasUnread(channel),true);
 x.setFail(true);await x.ctx.f.channelOpenFeed(cid);assert.equal(x.ctx.f.channelHasUnread(channel),true);
 x.setFail(false);x.ctx.document.hidden=true;await x.ctx.f.channelOpenFeed(cid);assert.equal(x.ctx.f.channelHasUnread(channel),true);
 x.ctx.document.hidden=false;await x.ctx.f.channelOpenFeed(cid);assert.equal(x.ctx.f.channelHasUnread(channel),false);
 assert.equal(x.ctx.f.channelHasUnread({...channel,updated:channel.updated+1,posts:2}),true);
});
