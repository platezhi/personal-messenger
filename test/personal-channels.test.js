import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';
const migrations=new URL('../migrations/',import.meta.url);
const files=readdirSync(migrations).filter(x=>x.endsWith('.sql')).sort();
const schema=old=>files.filter(x=>!old||!x.startsWith('0032_')).map(x=>readFileSync(new URL(x,migrations),'utf8')).join('\n');
const id=n=>n.toString(16).padStart(32,'0');
function node(t,enabled=true,old=false,letter='a'){
 const local=new DatabaseSync(':memory:');local.exec('PRAGMA foreign_keys=ON;'+schema(old));
 const sql=[];
 const db={prepare(q){sql.push(q);const stmt=()=>local.prepare(q);let args=[];const wrap={bind(...v){args=v;return wrap;},first:async()=>stmt().get(...args),all:async()=>({results:stmt().all(...args)}),run:async()=>stmt().run(...args),sync:()=>stmt().run(...args)};return wrap;},batch:async stmts=>{local.exec('BEGIN');try{const result=stmts.map(x=>x.sync());local.exec('COMMIT');return result;}catch(e){local.exec('ROLLBACK');throw e;}}};
 const env={DB:db,OWNER_KEY:letter.repeat(32),...(enabled?{SVYAZ_AI_CHANNELS:'1'}:{})},origin='https://'+letter+'.fixture.workers.dev';t.after(()=>local.close());return {env,local,sql,origin};
}
async function req(n,path,body,key=n.env.OWNER_KEY,extra={}){
 return worker.fetch(new Request(n.origin+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json',...extra},...(body===undefined?{}:{body:JSON.stringify(body)})}),n.env);
}
const ok=async r=>{assert.equal(r.status,200,await r.clone().text());assert.equal(r.headers.get('cache-control'),'no-store');return r.json();};
const create=(n,i,extra={})=>req(n,'/api/channels/create',{action:'create-channel',consent:true,id:id(i),title:'Техника '+i,topic:'Личные заметки о новостях',provider:'gpt',...extra});
const post=(n,c,i,text='Owner source note',extra={})=>req(n,'/api/channels/post',{channel:id(c),id:id(i),text,consent:true,...extra});
const list=n=>req(n,'/api/channels/list');
const history=(n,c,before='')=>req(n,'/api/channels/posts?channel='+id(c)+(before?'&before='+before:''));
function prohibitFetch(t){const saved=globalThis.fetch;let calls=0;globalThis.fetch=()=>{calls++;throw Error('Unexpected outbound request');};t.after(()=>{globalThis.fetch=saved;assert.equal(calls,0);});}
test('gated owner-only additive channel route fails closed on old schema and federation, never fetches',async t=>{
 prohibitFetch(t);const old=node(t,false,true);assert.equal((await list(old)).status,404);assert.equal(old.sql.length,0);
 old.env.SVYAZ_AI_CHANNELS='1';assert.deepEqual(await ok(await list(old)),{version:1,channels:[],manualOnly:true,setupRequired:true});assert.equal((await history(old,1)).status,404);assert.equal((await post(old,1,3)).status,404);
 old.local.prepare('INSERT INTO settings(id,name,origin) VALUES(1,?,?)').run('Original owner',old.origin);
 old.local.prepare('INSERT INTO contacts(id,secret,name,created) VALUES(?,?,?,?)').run(id(901),'a'.repeat(64),'Original contact',1);
 old.local.prepare('INSERT INTO messages(contact,id,direction,body,created) VALUES(?,?,?,?,?)').run(id(901),id(902),'in','Existing personal history',1);
 old.local.prepare("INSERT INTO ai_dialog_turns(provider,id,prompt,prompt_digest,model,created,status) VALUES('gpt',?,'Existing private dialog','digest','model',1,'error')").run(id(903));
 const snapshot=()=>['settings','contacts','messages','ai_dialog_turns'].map(table=>old.local.prepare('SELECT * FROM '+table).all());
 const before=snapshot(); old.local.exec(readFileSync(new URL('0032_personal_channels.sql',migrations),'utf8'));
 assert.deepEqual(snapshot(),before);
 assert.deepEqual(await ok(await list(old)),{version:1,channels:[],manualOnly:true,avatarSupported:true});
 const n=node(t);assert.equal((await req(n,'/api/channels/list',undefined,'wrong')).status,401);assert.equal(n.sql.length,0);
 assert.equal((await req(n,'/federation/channels/create',{})).status,404);assert.equal(n.sql.length,0);
 assert.equal((await req(n,'/api/channels/create')).status,404);
 assert.equal((await req(n,'/api/channels/list?unknown=1')).status,400);
});
test('explicit typed create stores only owner local title/topic/agent; all five providers need no credentials or billing',async t=>{
 prohibitFetch(t);const n=node(t),another=node(t,true,false,'b');
 for(const [i,p] of ['gpt','grok','claude','gemini','deepseek'].entries()){
  const a=await ok(await create(n,i+1,{provider:p}));assert.equal(a.channel.provider,p);assert.equal(a.channel.posts,0);assert.equal(a.channel.created,a.channel.updated);
  assert.deepEqual(await ok(await create(n,i+1,{provider:p})),a);
 }
 assert.equal((await create(n,1,{title:'different'})).status,409);
 for(const bad of [{consent:false},{action:'send'},{provider:'telegram'},{title:' '},{title:'x'.repeat(61)},{topic:'x'.repeat(501)},{topic:'SVYAZ_E2EE1:secret'},{topic:'\ud800'},{context:['foreign chat']},{source:'provider'}])assert.equal((await create(n,9,bad)).status,400);
 assert.equal((await create(n,9,{title:'Мой канал😀',topic:'Много\nстрок'})).status,200);
 assert.equal((await ok(await list(n))).channels.length,6);assert.deepEqual((await ok(await list(another))).channels,[]);
 assert.equal((await req(another,'/api/channels/posts?channel='+id(1),undefined,n.env.OWNER_KEY)).status,401);
 assert.equal(n.local.prepare('SELECT count(*) n FROM messages').get().n,0);
 assert.equal(n.local.prepare('SELECT count(*) n FROM ai_dialog_turns').get().n,0);
 assert.equal(n.local.prepare('SELECT count(*) n FROM gpt_requests').get().n,0);
 assert.ok(n.sql.every(q=>q.includes('personal_channel')||q.includes('sqlite_master')));
});
test('manual posts, channel-scoped cursor, stable duplicate IDs, exact consent and no mixed or fake provider posts',async t=>{
 prohibitFetch(t);const n=node(t);await ok(await create(n,1));await ok(await create(n,2));
 const pair=await Promise.all([post(n,1,101,'note 😀'),post(n,1,101,'note 😀')]);
 assert.deepEqual(await ok(pair[0]),await ok(pair[1]));assert.equal((await post(n,1,101,'changed')).status,409);assert.equal((await post(n,2,101,'note 😀')).status,409);
 assert.equal((await post(n,3,101)).status,404);
 for(const bad of [{consent:false},{provider:'gpt'},{source:'provider'},{text:'SVYAZ_E2EE1:encrypted'},{text:'x'.repeat(4001)},{text:'\u0000'},{id:'bad'}])assert.equal((await post(n,1,103,'note',bad)).status,400);
 assert.equal((await post(n,1,103,'note')).status,200);
 for(let i=104;i<147;i++)n.local.prepare('INSERT INTO personal_channel_posts(id,channel,text,created) VALUES(?,?,?,?)').run(id(i),id(1),'note '+i,1000);
 const page=await ok(await history(n,1));assert.equal(page.posts.length,40);assert.equal(page.more,true);assert.ok(page.posts.every(p=>p.source==='owner'&&p.channel===id(1)));
 const earlier=await ok(await history(n,1,page.nextBefore));assert.equal(earlier.posts.length,5);assert.equal(earlier.more,false);assert.equal(new Set([...page.posts,...earlier.posts].map(p=>p.id)).size,45);
 assert.equal((await history(n,2,page.nextBefore)).status,400);assert.equal((await history(n,1,'bad')).status,400);
 assert.equal((await req(n,'/api/channels/posts?channel='+id(1)+'&channel='+id(2))).status,400);
 assert.equal((await ok(await history(n,2))).posts.length,0);
 assert.equal((await ok(await list(n))).channels.find(x=>x.id===id(1)).posts,45);
 assert.equal((await req(n,'/api/channels/post',{channel:id(1),id:id(999),text:'x'.repeat(20000),consent:true})).status,413);
});
test('serialized caps prevent concurrent overflow, exact retries still succeed at cap, no rows deleted',async t=>{
 prohibitFetch(t);const n=node(t);
 for(let i=1;i<=29;i++)n.local.prepare('INSERT INTO personal_channels(id,title,topic,provider,created) VALUES(?,?,?,?,?)').run(id(i),'Техника '+i,'Личные заметки о новостях','gpt',1000);
 const res=await Promise.all([create(n,30),create(n,31)]);assert.deepEqual(res.map(x=>x.status).sort(),[200,409]);
 assert.equal(n.local.prepare('SELECT count(*) n FROM personal_channels').get().n,30);assert.equal((await create(n,1)).status,200);
 for(let c=1;c<=5;c++)for(let i=1;i<=(c===5?199:200);i++)n.local.prepare('INSERT INTO personal_channel_posts(id,channel,text,created) VALUES(?,?,?,?)').run(id(c*1000+i),id(c),'Owner source note',1000);
 assert.equal((await post(n,1,7000)).status,409);assert.equal((await post(n,1,1001)).status,200);
 const final=await Promise.all([post(n,5,8001),post(n,6,8002)]);assert.deepEqual(final.map(x=>x.status).sort(),[200,409]);
 assert.equal(n.local.prepare('SELECT count(*) n FROM personal_channel_posts').get().n,1000);
 assert.equal((await ok(await list(n))).channels.reduce((sum,c)=>sum+c.posts,0),1000);
});

test('first valid confirmed Create may bootstrap identical fixed 0032 DDL; no invalid/disabled/partial writes',async t=>{
 prohibitFetch(t);const n=node(t,false,true);
 n.local.prepare('INSERT INTO settings(id,name,origin) VALUES(1,?,?)').run('Original owner',n.origin);
 const existing=()=>n.local.prepare('SELECT * FROM settings').all(),before=existing();
 assert.equal((await create(n,1)).status,404);n.env.SVYAZ_AI_CHANNELS='1';
 assert.equal((await req(n,'/api/channels/create',{action:'create-channel',consent:true,id:id(1),title:'x',topic:'y',provider:'gpt'},'wrong')).status,401);
 assert.equal((await create(n,1,{consent:false})).status,400);assert.equal((await create(n,1,{title:''})).status,400);
 assert.equal((await ok(await list(n))).setupRequired,true);assert.ok(!n.sql.some(q=>q.startsWith('CREATE')));
 const result=await Promise.all([create(n,1),create(n,1),create(n,2)]);for(const r of result)await ok(r);
 assert.equal(n.local.prepare('SELECT count(*) n FROM personal_channels').get().n,2);assert.deepEqual(existing(),before);
 const ddl=readFileSync(new URL('0032_personal_channels.sql',migrations),'utf8').split('\n').filter(x=>!x.startsWith('--')).join('\n').split(';').map(x=>x.trim()).filter(Boolean);
 assert.deepEqual(new Set(n.sql.filter(q=>q.startsWith('CREATE'))),new Set(ddl));
 n.local.exec(readFileSync(new URL('0032_personal_channels.sql',migrations),'utf8'));assert.equal(n.local.prepare('SELECT count(*) n FROM personal_channels').get().n,2);
 const partial=node(t,true,true);partial.local.exec('CREATE TABLE personal_channels(id TEXT)');
 assert.equal((await list(partial)).status,404);assert.equal((await create(partial,1)).status,404);assert.ok(!partial.sql.some(q=>q.startsWith('CREATE')));
 const failure=node(t,true,true);failure.env.DB.batch=async()=>{throw Error('synthetic DDL failure');};assert.equal((await create(failure,1)).status,503);assert.equal((await ok(await list(failure))).setupRequired,true);
});

 test('channel avatars are owner-only bounded local JPEG/PNG data, no fetch or paid/provider path',async t=>{
 prohibitFetch(t);const n=node(t),other=node(t,true,false,'b');await ok(await create(n,1));await ok(await create(n,2));
 const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+Xo+QAAAAASUVORK5CYII=',jpeg='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCnRRRX0x88f//Z';
 const save=(avatar,extra={})=>req(n,'/api/channels/avatar',{channel:id(1),avatar,consent:true,...extra});
 const oversized=Buffer.from(png.split(',')[1],'base64');oversized.writeUInt32BE(513,16);
 for(const bad of ['https://source.invalid/logo.png','data:image/svg+xml;base64,PHN2Zz4=','data:image/png;base64,YQ==','data:image/png;base64,'+oversized.toString('base64'),png+'AAAA'])assert.equal((await save(bad)).status,400);
 assert.equal((await save(png,{consent:false})).status,400);assert.equal((await save(png,{provider:'gpt'})).status,400);assert.equal((await save(png,{channel:id(99)})).status,404);
 assert.equal((await req(n,'/api/channels/avatar',{channel:id(1),avatar:png,consent:true},'wrong')).status,401);
 assert.equal((await req(n,'/federation/channels/avatar',{channel:id(1),avatar:png,consent:true})).status,404);
 assert.deepEqual(await ok(await save(png)),{channel:id(1),avatar:png});
 assert.deepEqual(await ok(await save(png)),{channel:id(1),avatar:png});
 assert.equal(n.local.prepare('SELECT count(*) n FROM personal_channel_avatars').get().n,1);
 const catalog=await ok(await list(n));assert.equal(catalog.avatarSupported,true);assert.equal(catalog.channels.find(c=>c.id===id(1)).avatar,png);assert.equal(catalog.channels.find(c=>c.id===id(2)).avatar,null);
 assert.equal((await ok(await history(n,1))).channel.avatar,png);assert.equal((await ok(await history(n,2))).channel.avatar,null);
 assert.equal((await ok(await list(other))).channels.length,0);
 assert.equal((await save(jpeg)).status,200);assert.equal((await ok(await history(n,1))).channel.avatar,jpeg);
 await ok(await post(n,1,10,'Source text https://example.org/report'));
 assert.deepEqual(await ok(await save(null)),{channel:id(1),avatar:null});assert.equal((await ok(await history(n,1))).posts.length,1);
 n.local.exec('DROP TABLE personal_channel_avatars');assert.equal((await ok(await list(n))).avatarSupported,undefined);assert.equal((await save(png)).status,404);
 assert.equal((await ok(await history(n,1))).posts.length,1);assert.equal(n.local.prepare('SELECT count(*) n FROM gpt_requests').get().n,0);
 });

const photoJPEG='/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCnRRRX0x88f//Z';

test('owner-only JPEG photo posts are atomic, idempotent, bounded, and readable only in their own channel',async t=>{
 prohibitFetch(t);const n=node(t),other=node(t,true,false,'b');await ok(await create(n,1));await ok(await create(n,2));await ok(await create(other,1));
 const body={channel:id(1),id:id(501),text:'Photo source note https://example.org/source',jpeg:photoJPEG,consent:true};
 const write=(fields={})=>req(n,'/api/channels/photo-post',{...body,...fields});
 const read=(channel,post,key=n.env.OWNER_KEY)=>req(n,'/api/channels/photo?channel='+id(channel)+'&id='+id(post),undefined,key);
 for(const bad of [{jpeg:'https://example.org/image.jpg'},{jpeg:'data:image/jpeg;base64,'+photoJPEG},{jpeg:'a'.repeat(699052)},{jpeg:'iVBORw0KGgo='},{jpeg:photoJPEG.slice(0,-8)},{consent:false},{provider:'gpt'},{text:''}])assert.ok([400,413].includes((await write(bad)).status));
 assert.equal((await req(n,'/api/channels/photo-post',body,'wrong')).status,401);assert.equal((await req(n,'/federation/channels/photo-post',body)).status,404);
 assert.equal((await write({channel:id(99)})).status,404);assert.equal(n.local.prepare('SELECT count(*) n FROM personal_channel_posts').get().n,0);
 const pair=await Promise.all([write(),write()]);const a=await ok(pair[0]),b=await ok(pair[1]);assert.deepEqual(a,b);assert.equal(a.post.photo,1);assert.equal(a.post.text,body.text);
 assert.equal((await write({text:'Changed'})).status,409);assert.equal((await write({channel:id(2)})).status,409);assert.equal((await post(n,1,501,body.text)).status,409);
 await ok(await post(n,1,502,body.text));assert.equal((await write({id:id(502)})).status,409);
 const feed=await ok(await history(n,1));assert.equal(feed.photoSupported,true);assert.equal(feed.posts.find(x=>x.id===id(501)).photo,1);assert.equal(feed.posts.find(x=>x.id===id(502)).photo,0);assert.ok(feed.posts.every(x=>!('jpeg' in x)&&!('data' in x)));
 const photo=await read(1,501);assert.equal(photo.status,200);assert.equal(photo.headers.get('content-type'),'image/jpeg');assert.equal(photo.headers.get('cache-control'),'no-store');assert.deepEqual(Buffer.from(await photo.arrayBuffer()),Buffer.from(photoJPEG,'base64'));
 assert.equal((await read(2,501)).status,404);assert.equal((await read(1,501,'wrong')).status,401);assert.equal((await req(other,'/api/channels/photo?channel='+id(1)+'&id='+id(501))).status,404);assert.equal((await req(n,'/api/channels/photo?channel='+id(1)+'&id='+id(501)+'&id='+id(502))).status,400);
 n.local.exec('DROP TRIGGER personal_channel_photo_quota');assert.equal((await ok(await history(n,1))).photoSupported,undefined);assert.equal((await write({id:id(503)})).status,404);assert.equal((await read(1,501)).status,404);assert.equal((await post(n,1,504)).status,200);
});
test('photo quota and total post cap roll back atomically without deleting old rows',async t=>{
 prohibitFetch(t);const n=node(t);await ok(await create(n,1));await ok(await create(n,2));
 const raw=Buffer.alloc(524288),addPost=n.local.prepare('INSERT INTO personal_channel_posts(id,channel,text,created) VALUES(?,?,?,1)'),addImage=n.local.prepare('INSERT INTO personal_channel_post_photos(post,size,digest,data) VALUES(?,?,?,?)');
 for(let i=0;i<40;i++){addPost.run(id(1000+i),id(1),'old');addImage.run(id(1000+i),raw.length,'0'.repeat(64),raw);}
 const submit=(channel,i)=>req(n,'/api/channels/photo-post',{channel:id(channel),id:id(i),text:'a picture',jpeg:photoJPEG,consent:true});
 assert.equal((await submit(1,9000)).status,409);assert.equal(n.local.prepare('SELECT count(*) n FROM personal_channel_posts WHERE id=?').get(id(9000)).n,0);
 assert.equal((await submit(2,9001)).status,200);assert.equal(n.local.prepare('SELECT count(*) n FROM personal_channel_post_photos').get().n,41);
 for(let i=0;i<199;i++)addPost.run(id(2000+i),id(2),'old');
 assert.equal((await submit(2,9002)).status,409);assert.equal(n.local.prepare('SELECT count(*) n FROM personal_channel_posts WHERE id=?').get(id(9002)).n,0);
 assert.equal((await submit(2,9001)).status,200);
});
