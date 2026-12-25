import {translateUi,translateAgentError,localeCode} from '../public/i18n.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {deflateSync} from 'node:zlib';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';
const dir=new URL('../migrations/',import.meta.url),schema=readdirSync(dir).filter(x=>x.endsWith('.sql')).sort().map(x=>readFileSync(new URL(x,dir),'utf8')).join('\n');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGN0aDjAwMDAxMDAwMDAAAARqgGEeltW3QAAAABJRU5ErkJggg==','base64');
const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCnRRRX0x88f//Z','base64');
const id=n=>n.toString(16).padStart(32,'0'),a=id(100),b=id(101),owner='fixture-owner-'+ 'x'.repeat(32),secret='s'.repeat(64),key='sk-fixture-'+ 'z'.repeat(32),origin='https://vision.synthetic.workers.dev';
const sha=async data=>Buffer.from(await crypto.subtle.digest('SHA-256',data)).toString('hex');
async function fixture(t,{configured=true,providerError=false,provider='gpt'}={}){
 const db=new DatabaseSync(':memory:');db.exec(schema);const real=fetch,calls=[];let hook=null;
 const providers={gpt:['https://api.openai.com/v1/responses',key,'gpt-6-luna'],grok:['https://api.grok.com/v1/responses','xai-'+ 'x'.repeat(32),'grok-4.7'],claude:['https://api.anthropic.com/v1/messages','sk-ant-'+ 'x'.repeat(32),'claude-haiku-5-5'],gemini:['https://generativelanguage.googleapis.com/v1beta/interactions','aq'+ 'x'.repeat(32),'gemini-helium'],deepseek:['https://api.deepseek.com/chat/completions','sk-'+ 'd'.repeat(32),'deepseek-flash']},[host,providerKey,model]=providers[provider];
 globalThis.fetch=async(url,init)=>{assert.equal(String(url),host);assert.equal(init.redirect,'error');assert.equal(provider==='claude'?init.headers['x-api-key']:provider==='gemini'?init.headers['x-goog-api-key']:init.headers.Authorization,'Bearer '+providerKey===init.headers.Authorization?'Bearer '+providerKey:providerKey);calls.push(JSON.parse(init.body));const output={output:[{type:'message',content:[{type:'output_text',text:'Разобрано'}]}]},content=[{type:'text',text:'Разобрано'}];return providerError?Response.json({error:'private detail'},{status:429}):Response.json(provider==='claude'?{content}:provider==='gemini'?{steps:[{type:'model_output',content}]}:provider==='deepseek'?{choices:[{message:{content:'Разобрано'}}]}:output);};
 t.after(()=>{globalThis.fetch=real;db.close();});
 const env={OWNER_KEY:owner,DB:{prepare(q){const st=db.prepare(q);return {bind(...args){args=args.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x);return {first:async()=>st.get(...args),all:async()=>({results:st.all(...args)}),run:async()=>{if(hook)await hook(q);return st.run(...args);}};}}},batch:async list=>Promise.all(list.map(x=>x.run()))}};
 const exec=(q,...args)=>db.prepare(q).run(...args),call=(path,body,auth=owner,signal)=>worker.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+auth,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal}),env),ok=async(path,body)=>{const r=await call(path,body);assert.equal(r.status,200,await r.clone().text());return r.json();};
 exec('INSERT INTO settings(id,name,origin) VALUES(1,?,?)','Owner',origin);for(const cid of [a,b])exec('INSERT INTO contacts(id,secret,peer,name,created) VALUES(?,?,?,?,1)',cid,secret,'https://'+cid+'.fixture.workers.dev',cid);
 const text=(contact,message,body)=>exec("INSERT INTO messages(contact,id,direction,body,created) VALUES(?,?,'in',?,10)",contact,message,body);
 const photo=async(contact,message,data,mime,created=20,complete=1)=>{const digest=await sha(data);exec("INSERT INTO media_items(contact,id,direction,name,mime,size,digest,created,complete) VALUES(?,?,'in',?,?,?,?,?,?)",contact,message,'PRIVATE-NAME',mime,data.length,digest,created,complete);for(let n=0;n<Math.ceil(data.length/(512*1024));n++){const part=data.subarray(n*512*1024,(n+1)*512*1024);exec('INSERT INTO media_parts(contact,id,part,digest,data) VALUES(?,?,?,?,?)',contact,message,n,await sha(part),part);}if(complete)exec("INSERT INTO messages(contact,id,direction,body,created) VALUES(?,?,'in','PRIVATE MEDIA LABEL',?)",contact,message,created);return {id:message,digest,size:data.length,mime};};
 if(configured)await ok(provider==='gpt'?'/api/gpt-config':'/api/agent-config',{model,instructions:'Кратко',limit:10,key:providerKey,...(provider==='gpt'?{}:{provider})});
 return {db,exec,call,ok,calls,photo,text,hook:v=>hook=v};
}
const vision=(images,extra={})=>({contact:a,id:id(500),prompt:'Что на фото?',images,visionConsent:true,...extra});
const inline=(extra={})=>({contact:a,id:id(600),questionId:id(200),prompt:'Что здесь?',inlineConsent:true,noHistory:false,...extra});
test('photo vision: owner only, explicit choice, local PNG/JPEG, exact scoped data URLs and no history',async t=>{
 const f=await fixture(t),x=await f.photo(a,id(1),png,'image/png',21),y=await f.photo(a,id(2),jpeg,'image/jpeg',30),foreign=await f.photo(b,id(3),png,'image/png',60);await f.photo(b,id(1),jpeg,'image/jpeg');await f.photo(a,id(4),png,'image/webp');await f.photo(a,id(5),png,'image/png',80,0);f.text(a,id(20),'CURRENT-TEXT');f.text(b,id(20),'OTHER-CHAT');
 assert.equal((await f.call('/api/gpt-photos?contact='+a,undefined,secret)).status,401);assert.deepEqual((await f.ok('/api/gpt-photos?contact='+a)).photos.map(x=>x.id),[y.id,x.id]);
 for(const z of [vision([x],{visionConsent:false}),vision([x],{context:{}}),vision([x],{image_url:'http://169.254.169.254'}),vision([x,x]),vision([]),vision([x,y,{...x,id:id(9),size:4*1024*1024}])])assert.equal((await f.call('/api/gpt-vision',z)).status,400);
 for(const z of [vision([foreign]),vision([{...x,digest:'f'.repeat(64)}]),vision([{...x,size:x.size+1}]),vision([{...x,mime:'image/jpeg'}])])assert.equal((await f.call('/api/gpt-vision',z)).status,409);
 assert.equal((await f.call('/api/gpt-vision',vision([x]),secret)).status,401);assert.equal((await f.call('/api/gpt',vision([x]))).status,400);assert.equal((await f.call('/api/agent',{...vision([x]),provider:'grok'})).status,400);assert.equal(f.calls.length,0);
 assert.equal((await f.ok('/api/gpt-vision',vision([y,x],{prompt:'Сравни '+owner+' '+key+' #invite=secret'}))).answer,'Разобрано');
 const r=f.calls[0],c=r.input[0].content;assert.equal(r.store,false);assert.deepEqual(c.map(x=>x.type),['input_text','input_image','input_image']);assert.equal(c[1].image_url,'data:image/jpeg;base64,'+jpeg.toString('base64'));assert.equal(c[2].image_url,'data:image/png;base64,'+png.toString('base64'));
 for(const mark of [owner,key,'OTHER-CHAT','CURRENT-TEXT','PRIVATE-NAME','PRIVATE MEDIA LABEL','#invite=secret',secret,a,b])assert.ok(!JSON.stringify(r).includes(mark));
 assert.equal((await f.call('/api/gpt-vision',vision([x]))).status,429);assert.equal(f.calls.length,1);
});
test('photo vision: protected/archive, unsupported model, MIME mismatch, corruption, pixel and byte limit, abort',async t=>{
 const f=await fixture(t),x=await f.photo(a,id(1),png,'image/png'),bad=await f.photo(a,id(2),jpeg,'image/png');f.exec('INSERT INTO e2ee_keys(contact,secure) VALUES(?,1)',a);
 assert.equal((await f.call('/api/gpt-photos?contact='+a)).status,409);assert.equal((await f.call('/api/gpt-vision',vision([x]))).status,409);f.exec('DELETE FROM e2ee_keys WHERE contact=?',a);
 f.exec('UPDATE contacts SET archived=1 WHERE id=?',a);assert.equal((await f.call('/api/gpt-vision',vision([x]))).status,409);f.exec('UPDATE contacts SET archived=0 WHERE id=?',a);
 f.exec("UPDATE gpt_config SET model='old-text'");assert.equal((await f.call('/api/gpt-vision',vision([x]))).status,409);f.exec("UPDATE gpt_config SET model='gpt-6-luna'");
 assert.equal((await f.call('/api/gpt-vision',vision([bad]))).status,409);const p=Buffer.from(png);p.writeUInt32BE(9000,16);const tooBig=await f.photo(a,id(3),p,'image/png');assert.equal((await f.call('/api/gpt-vision',vision([tooBig]))).status,409);
 assert.equal((await f.call('/api/gpt-vision',vision([{...x,size:4*1024*1024+1}]))).status,400);const abort=new AbortController();abort.abort();assert.equal((await f.call('/api/gpt-vision',vision([x]),owner,abort.signal)).status,409);
 f.exec('UPDATE media_parts SET data=? WHERE contact=? AND id=?',Buffer.alloc(png.length),a,x.id);assert.equal((await f.call('/api/gpt-vision',vision([x]))).status,409);assert.equal(f.calls.length,0);
});
test('race: photo deleted during one-use claim is not sent',async t=>{const f=await fixture(t),x=await f.photo(a,id(1),png,'image/png');f.hook(q=>{if(q.startsWith('INSERT OR IGNORE INTO gpt_requests'))f.exec('DELETE FROM media_items WHERE contact=? AND id=?',a,x.id);});assert.equal((await f.call('/api/gpt-vision',vision([x]))).status,409);assert.equal(f.calls.length,0);});
test('inline GPT: current chat only, excludes sent question/media/ciphertext/other chats, no owner bypass or implicit publication',async t=>{
 const f=await fixture(t);f.text(a,id(200),'QUESTION-ALREADY-SAVED');f.text(a,id(201),'HERE-TEXT');f.text(b,id(201),'OTHER-CHAT');f.text(a,id(202),'SVYAZ_E2EE1:ENCRYPTED');await f.photo(a,id(203),png,'image/png');f.text(a,id(204),'Bearer '+key);
 for(const extra of [{inlineConsent:false},{context:{}},{images:[]},{questionId:'bad'}])assert.equal((await f.call('/api/gpt-inline',inline(extra))).status,400);
 assert.equal((await f.call('/api/gpt-inline',inline(),secret)).status,401);const count=f.db.prepare('SELECT count(*) n FROM messages').get().n;
 assert.equal((await f.ok('/api/gpt-inline',inline())).answer,'Разобрано');assert.equal(f.db.prepare('SELECT count(*) n FROM messages').get().n,count);
 const r=f.calls[0],input=JSON.parse(r.input);assert.ok(input.current_chat_history.some(x=>x.text==='HERE-TEXT'));for(const m of ['QUESTION-ALREADY-SAVED','OTHER-CHAT','ENCRYPTED','PRIVATE MEDIA',key])assert.ok(!JSON.stringify(r).includes(m));
});
test('protected text sends only typed question and provider error remains error',async t=>{const f=await fixture(t,{providerError:true});f.text(a,id(201),'HISTORICAL-TEXT');f.exec('INSERT INTO e2ee_keys(contact,secure) VALUES(?,1)',a);const out=await f.call('/api/gpt-inline',inline());assert.equal(out.status,502);assert.match((await out.json()).error,/лимит/);assert.deepEqual(JSON.parse(f.calls[0].input).current_chat_history,[]);assert.equal(f.calls.length,1);});
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),mentions=app.slice(app.indexOf('const gptMention='),app.indexOf('function parseAgentLabel')),client=app.slice(app.indexOf('// Inline @GPT:'),app.indexOf("$('message').onkeydown",app.indexOf('// Inline @GPT:'))),redact=app.slice(app.indexOf('function hideGptSecrets'),app.indexOf('function gptContextText'));
function el(tag,initial='',cl=''){let value=initial??'';return {tag,cl,children:[],events:{},attrs:{},value:'',hidden:false,checked:false,get textContent(){return value+this.children.map(x=>typeof x==='string'?x:x.textContent).join('');},set textContent(v){value=String(v);this.children=[];},append(...x){this.children.push(...x);},replaceChildren(...x){value='';this.children=x;},before(...x){this.beforeNodes=x;},setAttribute(k,v){this.attrs[k]=v;},addEventListener(k,f){this.events[k]=f;},focus(){},async decode(){}};}
function clientFixture(t,{fail=false,waitProvider=false,waitQuestion=false,language="ru"}={}){
 const nodes=new Map(),get=x=>nodes.get(x)||nodes.set(x,el(x)).get(x),trace=[],revoked=[],modals=[],toasts=[];let photos=[],urlCount=0,resizeCalls=[],releaseProvider,releaseQuestion,startProvider,startQuestion;const startedProvider=new Promise(r=>startProvider=r),startedQuestion=new Promise(r=>startQuestion=r);
 const api=async(path,data)=>{trace.push(['local',path,data]);if(path==='gpt-config'||path.startsWith('agent-config?'))return {configured:true,visionAvailable:true,inlineAvailable:true};if(path.startsWith('gpt-photos?'))return {photos,maxPhotos:3,maxBytes:4*1024*1024};if(path==='send'){if(waitQuestion&&!trace.some(x=>x[0]==='provider')){startQuestion();await new Promise(r=>releaseQuestion=r);}return {delivered:true};}throw Error(path);};
 const fetch=async(path,opts)=>{trace.push(['provider',path,JSON.parse(opts.body)]);startProvider();if(waitProvider)await new Promise(r=>releaseProvider=r);return fail?Response.json({error:'Недоступен GPT'},{status:502}):Response.json({answer:'Результат'});};
 const u={createObjectURL:()=>('blob:fixture-'+(++urlCount)),revokeObjectURL:x=>revoked.push(x)};
 const pre="let key='fixture-session',active='"+a+"',busy=false,inlineRecord=null,recordUpload=null,me='Owner',contacts=[{id:'"+a+"',peer:'peer'},{id:'"+b+"',peer:'other'}];const composerHasObject=x=>x.includes('\uFFFC'),composerObjectHint='Стикер не передался';const agentInfo={gpt:{name:'GPT'},grok:{name:'Grok'},claude:{name:'Claude'},gemini:{name:'Gemini'},deepseek:{name:'DeepSeek'}};let rev=0;const currentChatTag=c=>c?c+':tag:'+rev:null;const setComposerText=value=>{$('message').value=value;resizeCalls.push(value);};let seq=0;const id=()=>String(++seq).padStart(32,'0');";
 const ret="ordinarySelect(contacts[0]);resizeCalls.length=0;return {renderInlineGptTools,currentInlineGptDraft,chooseInlineGptLatest,chooseInlineGptPhotos,clearInlineGptDraft,gptInlineArea,gptInlineStatus,gptInlinePhotos,latestPhotoPrompt,setActive:v=>active=v,advanceTag:()=>rev++};";
 const c=new Function('uiText','uiAgentError','uiLocale','$','node','btn','api','fetch','URL','window','validMediaDescriptor','fetchVerifiedMedia','e2eeRequiresProtection','safeMediaName','mediaSize','modal','closeModal','modalBack','toast','showGptRequest','prepareE2eeText','refresh','scrollLatest','resizeCalls',pre+'\n'+app.slice(app.indexOf('// Ordinary text drafts'),app.indexOf('// End ordinary draft helpers.'))+'\n'+mentions+'\n'+redact+'\n'+client+'\n'+ret)(x=>translateUi(language,x),x=>translateAgentError(language,x),()=>localeCode(language),get,el,(text,fn,cl)=>Object.assign(el('button',text,cl),{onclick:fn}),api,fetch,u,{addEventListener(){}},m=>m.media?.size>0&&m.media?.size<=4*1024*1024&&/^[a-f0-9]{64}$/.test(m.media.digest),async(contact,m)=>{trace.push(['preview',contact,m.id]);return {mime:m.media.mime,blob:new Blob([png])};},async()=>false,x=>x,n=>String(n),(title,...children)=>modals.push({title,children}),()=>{},()=>{},x=>toasts.push(x),async(text,c)=>trace.push(['private',text,c]),async(contact,id,text)=>text,async()=>{},()=>{},resizeCalls);
 t.after(()=>c.clearInlineGptDraft());return {c,trace,revoked,modals,toasts,resizeCalls,startedProvider,startedQuestion,releaseProvider:()=>releaseProvider?.(),releaseQuestion:()=>releaseQuestion?.(),read:()=>get('message').value,write:text=>{get('message').value=text;c.renderInlineGptTools(false);},send:()=>get('composer').onsubmit({preventDefault(){}}),photos:v=>photos=v};
}
const uiPhoto=(n,mime='image/png',size=png.length)=>({id:id(n),created:n,media:{digest:'d'.repeat(64),mime,size,name:'photo-'+n}});
test('actual composer: ordinary send no GPT; explicit latest preview before one send -> owner question and GPT answer directly',async t=>{
 const h=clientFixture(t),m=uiPhoto(3);h.write('Привет');assert.equal(h.c.gptInlineArea.hidden,true);await h.send();assert.deepEqual(h.trace.map(x=>x[1]),['send']);h.trace.length=0;
 h.write('@GPT что на последней фото тут');assert.ok(h.c.latestPhotoPrompt('что на последней фото тут'));h.photos([m,uiPhoto(2)]);await h.c.chooseInlineGptLatest();assert.equal(h.c.currentInlineGptDraft().items[0].m.id,m.id);assert.equal(h.c.gptInlinePhotos.children[0].children[0].tag,'img');assert.ok(h.trace.every(x=>x[0]!=='provider'));
 await h.send();assert.deepEqual(h.trace.map(x=>x[1]),['gpt-photos?contact='+a,a,'gpt-config','send','/api/gpt-vision','send']);const req=h.trace.find(x=>x[0]==='provider')[2];assert.deepEqual(req.images.map(x=>x.id),[m.id]);assert.equal(req.visionConsent,true);assert.match(h.trace.at(-1)[2].text,/^GPT \(Owner\): Результат$/);assert.equal(h.modals.length,0);assert.ok(h.revoked.length>=1);assert.deepEqual(h.resizeCalls,['','']);
});
test('multi photo picker caps bytes and sends no image until explicit composer send; switch clears preview',async t=>{
 const h=clientFixture(t),x=uiPhoto(1),y=uiPhoto(2,'image/jpeg'),big=uiPhoto(3,'image/png',4*1024*1024);h.write('@GPT сравни фотографии');h.photos([x,y,big]);await h.c.chooseInlineGptPhotos();
 const modal=h.modals[0],options=modal.children[1].children;for(const label of options){label.children[0].checked=true;label.children[0].onchange();}
 assert.equal(options[2].children[0].checked,false);assert.match(h.toasts.at(-1),/4 МБ/);await modal.children[3].onclick();assert.equal(h.c.currentInlineGptDraft().items.length,2);assert.equal(h.trace.filter(x=>x[0]==='provider').length,0);
 await h.send();assert.deepEqual(h.trace.find(x=>x[0]==='provider')[2].images.map(x=>x.id),[x.id,y.id]);h.write('@GPT что на последнем фото');await h.c.chooseInlineGptLatest();h.c.setActive(b);h.c.renderInlineGptTools(false);assert.equal(h.c.currentInlineGptDraft().items.length,0);
});
test('GPT provider error is local visible error, no fabricated reply or automatic retry; all agents use inline path',async t=>{const h=clientFixture(t,{fail:true});h.write('@GPT вопрос');await h.send();assert.equal(h.trace.filter(x=>x[1]==='send').length,1);assert.match(h.c.gptInlineStatus.textContent,/Недоступен GPT/);assert.match(h.c.gptInlineStatus.textContent,/Не повторяем автоматически/);h.write('@Grok вопрос');await h.send();assert.equal(h.trace.filter(x=>x[0]==='provider').at(-1)[1],'/api/agent-inline');assert.equal(h.modals.length,0);});

test('real generated ~3.4 MiB PNG is assembled from chunks with exact base64 and capped before provider request',async t=>{
 const w=1200,h=990,raw=Buffer.alloc((w*3+1)*h);let x=123456789;for(let y=0;y<h;y++){for(let j=1;j<=w*3;j++){x^=x<<13;x^=x>>>17;x^=x<<5;raw[y*(w*3+1)+j]=x&255;}}
 const chunk=(type,data)=>{const name=Buffer.from(type),head=Buffer.alloc(4),crc=Buffer.alloc(4);head.writeUInt32BE(data.length);let c=-1;for(const b of Buffer.concat([name,data])){c^=b;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);}crc.writeUInt32BE((c^-1)>>>0);return Buffer.concat([head,name,data,crc]);};
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=2;
 const image=Buffer.concat([png.subarray(0,8),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);assert.ok(image.length>3.3*1024*1024&&image.length<3.5*1024*1024);
 const f=await fixture(t),p=await f.photo(a,id(555),image,'image/png');assert.equal((await f.call('/api/gpt-vision',vision([p,{...p,id:id(556)}]))).status,400);assert.equal(f.calls.length,0);
 await f.ok('/api/gpt-vision',vision([p]));assert.equal(f.calls[0].input[0].content[1].image_url,'data:image/png;base64,'+image.toString('base64'));
});

test('pending inline GPT after switching personal chats still replies exclusively to original contact and never clears new draft',async t=>{
 const h=clientFixture(t,{waitProvider:true});h.write('@GPT вопрос');const pending=h.send();await h.startedProvider;
 h.c.setActive(b);h.write('Новый черновик в другом чате');h.releaseProvider();await pending;
 const sends=h.trace.filter(x=>x[1]==='send');assert.deepEqual(sends.map(x=>x[2].contact),[a,a]);assert.match(sends[1][2].text,/^GPT/);assert.equal(h.read(),'Новый черновик в другом чате');assert.deepEqual(h.resizeCalls,['']);
});
test('history/protection identity change while waiting for GPT blocks answer publication instead of using stale context',async t=>{
 const h=clientFixture(t,{waitProvider:true});h.write('@GPT вопрос');const pending=h.send();await h.startedProvider;
 h.c.advanceTag();h.c.renderInlineGptTools(false);h.releaseProvider();await pending;
 assert.equal(h.trace.filter(x=>x[1]==='send').length,1);assert.match(h.c.gptInlineStatus.textContent,/Чат или сеанс изменился/);
});
test('removing selected photo during initial local question save cancels provider request without silent fallback',async t=>{
 const h=clientFixture(t,{waitQuestion:true}),m=uiPhoto(3);h.write('@GPT что на последней фото тут');h.photos([m]);await h.c.chooseInlineGptLatest();const p=h.send();await h.startedQuestion;
 h.c.gptInlinePhotos.children[0].children[1].onclick();h.releaseQuestion();await p;
 assert.equal(h.trace.filter(x=>x[0]==='provider').length,0);assert.equal(h.trace.filter(x=>x[1]==='send').length,1);assert.match(h.c.gptInlineStatus.textContent,/Выбор фото изменился/);assert.equal(h.read(),'@GPT что на последней фото тут');
});
test('server-side peer identity changes at local request claim: GPT does not receive stale context',async t=>{
 const f=await fixture(t);f.text(a,id(201),'CURRENT-TEXT');f.hook(q=>{if(q.startsWith('INSERT OR IGNORE INTO gpt_requests'))f.exec("UPDATE contacts SET peer='https://changed.fixture.workers.dev' WHERE id=?",a);});
 assert.equal((await f.call('/api/gpt-inline',inline())).status,409);assert.equal(f.calls.length,0);
});

test('each non-GPT provider inline: owner scope, exact endpoint, exclusive chat context, protected history blocked',async t=>{
 for(const provider of ['grok','claude','gemini','deepseek'])await t.test(provider,async t=>{
  const f=await fixture(t,{provider});f.text(a,id(201),'HERE-TEXT');f.text(b,id(201),'OTHER-CHAT');f.text(a,id(202),'SVYAZ_E2EE1:ENCRYPTED');await f.photo(a,id(203),png,'image/png');
  const p='/api/agent-inline',body=inline({provider});
  assert.equal((await f.call(p,body,secret)).status,401);
  for(const extra of [{inlineConsent:false},{context:{}},{images:[]},{provider:'invalid'}])assert.equal((await f.call(p,{...body,...extra})).status,400);
  assert.equal((await f.ok('/api/agent-config?provider='+provider)).inlineAvailable,true);
  assert.equal((await f.ok(p,body)).answer,'Разобрано');const sent=JSON.stringify(f.calls[0]);assert.ok(sent.includes('HERE-TEXT'));for(const mark of ['OTHER-CHAT','ENCRYPTED','PRIVATE MEDIA'])assert.ok(!sent.includes(mark));
  f.exec('DELETE FROM agent_requests');f.exec('INSERT INTO e2ee_keys(contact,secure) VALUES(?,1)',a);assert.equal((await f.ok(p,{...body,id:id(601)})).answer,'Разобрано');assert.ok(!JSON.stringify(f.calls[1]).includes('HERE-TEXT'));
 });
});
test('each agent composer sends question then reply without modal; optional private review remains',async t=>{
 for(const provider of ['GPT','Grok','Claude','Gemini','DeepSeek']){
  const h=clientFixture(t);h.write('@'+provider+' вопрос');await h.send();assert.equal(h.modals.length,0);const calls=h.trace.filter(x=>x[0]==='provider'),sent=h.trace.filter(x=>x[1]==='send');assert.equal(calls.length,1);assert.equal(sent.length,2);assert.match(sent[1][2].text,new RegExp('^'+provider+' '));assert.equal(sent[0][2].contact,a);assert.equal(sent[1][2].contact,a);if(provider!=='GPT')assert.equal(calls[0][2].provider,provider.toLowerCase());
  h.write('@'+provider+' ещё вопрос');await h.c.gptInlineArea.children[1].children.at(-1).onclick();assert.equal(h.trace.at(-1)[0],'private');
 }
});

test('placeholder is never passed to AI or sent as text, including direct private button',async t=>{
 const h=clientFixture(t);h.write('@Grok \uFFFC');await h.send();assert.equal(h.trace.length,0);assert.match(h.toasts.at(-1),/Стикер/);
 await h.c.gptInlineArea.children[1].children.at(-1).onclick();assert.equal(h.trace.length,0);
 const f=await fixture(t);assert.equal((await f.call('/api/gpt-inline',inline({prompt:'\uFFFC'}))).status,400);assert.equal(f.calls.length,0);
});

test('English composer localizes provider disclosure, photo tools and errors without translating messages',async t=>{
 const h=clientFixture(t,{language:'en',fail:true});h.write('@GPT вопрос');
 assert.match(h.c.gptInlineArea.children[0].textContent,/will receive your question/);
 assert.equal(h.c.gptInlineArea.children[1].children[0].textContent,'Latest PNG/JPEG photo');
 await h.send();assert.equal(h.trace.find(x=>x[1]==='send')[2].text,'@GPT вопрос');
 assert.match(h.c.gptInlineStatus.textContent,/No automatic retry/);
 h.write('@Grok \uFFFC');await h.send();assert.match(h.toasts.at(-1),/Стикер|sticker/i);assert.equal(h.trace.filter(x=>x[0]==='provider').length,1);
});
