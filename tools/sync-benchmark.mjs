// Synthetic in-process benchmark; no network, no real D1 meta or billing.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
const worker=(await import(process.env.SYNC_BENCH_WORKER||'../src/worker.js')).default;
const modern=process.argv.includes('--sync'),schemaDir=new URL('../migrations/',import.meta.url);
const schema=readdirSync(schemaDir).filter(x=>x.endsWith('.sql')&&(!process.env.SYNC_BENCH_WORKER||x<'0022_')).sort().map(x=>readFileSync(new URL(x,schemaDir),'utf8')).join('\n');
globalThis.fetch=async()=>{throw Error('No external requests in benchmark');};
const uid=n=>n.toString(16).padStart(32,'0');
for(const count of [1,10,25]){
 const local=new DatabaseSync(':memory:');local.exec(schema);
 const now=Date.now();local.prepare('INSERT INTO settings(id,name,origin) VALUES(1,?,?)').run('Owner','https://bench.synthetic.workers.dev');
 for(let i=1;i<=count;i++){
  local.prepare('INSERT INTO contacts(id,secret,peer,name,created,profile_checked) VALUES(?,?,?,?,?,?)').run(uid(i),'s'.repeat(64),'https://peer'+i+'.synthetic.workers.dev','Contact '+i,now-i,now);
  for(let j=1;j<=120;j++)local.prepare('INSERT INTO messages(contact,id,direction,body,created,delivered,read_at) VALUES(?,?,?,?,?,1,?)').run(uid(i),uid(j),j%2?'out':'in','Synthetic body '+j,now-100000+j,now);
 }
 let metrics={},bucket;const get=()=>metrics[bucket]??=( {requests:0,statements:0,rowsReturned:0,rowsWrittenSQLite:0,responseBytes:0,elapsedMs:0} );
 const DB={prepare(q){const stmt=local.prepare(q);return {bind(...args){return {first:async()=>{const m=get();m.statements++;const r=stmt.get(...args);m.rowsReturned+=r?1:0;return r;},all:async()=>{const m=get();m.statements++;const r=stmt.all(...args);m.rowsReturned+=r.length;return {results:r};},run:async()=>{const m=get();m.statements++;const n=local.prepare('SELECT total_changes() n').get().n,r=stmt.run(...args);m.rowsWrittenSQLite+=local.prepare('SELECT total_changes() n').get().n-n;return r;}};}}},batch:async s=>Promise.all(s.map(x=>x.run()))};
 const env={DB,OWNER_KEY:'b'.repeat(32)},origin='https://bench.synthetic.workers.dev';
 async function api(path,body){bucket=path.split('?')[0];const m=get();m.requests++;const start=performance.now();const r=await worker.fetch(new Request(origin+'/api/'+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+env.OWNER_KEY,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),env);const t=await r.text();m.elapsedMs+=performance.now()-start;m.responseBytes+=Buffer.byteLength(t);if(!r.ok)throw Error(path+': '+r.status+' '+t);return JSON.parse(t);}
 // Warm-up is deliberately separated from timed steady state.
 async function full(){await api('state');await api('messages?contact='+uid(1)+'&limit=60');}
 let token=null;
 async function refresh(force=false){if(!modern){await full();return false;}const d=await api('sync'+(token?'?since='+encodeURIComponent(token):''));if(d.unchanged&&!force)return true;await full();const after=await api('sync?since='+encodeURIComponent(d.token));token=after.unchanged?after.token:null;return false;}
 await refresh(true);await api('chat-storage');await api('call-usage');await api('call-events');console.log(JSON.stringify({count,phase:'first-load',metrics}));
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),delayLine=app.match(/function pollDelay\([^\n]+/);
 const pollDelay=modern?new Function(delayLine[0]+';return pollDelay')():()=>2500;
 // Timers are deterministic workload models, not measured device wakeups. Each request is a real
 // Worker invocation with a SQLite database; no HTTP network, Cloudflare D1 or billing.
 for(const phase of ['warm-visible-idle','warm-recently-active','hidden-idle','hidden-active-call','two-tabs-visible-idle']){
  metrics={};
  const hidden=phase.startsWith('hidden'),activeCall=phase==='hidden-active-call',tabs=phase.startsWith('two-tabs')?2:1,activity=phase==='warm-recently-active'?0:-60000;
  for(let tab=0;tab<tabs;tab++){
   let due=0,idle=0; // both tabs independent; no cross-tab leader
   for(let ms=0;ms<60000;ms+=500){
    if(!hidden&&ms%30000===0)await api('chat-storage');
    if((!hidden||activeCall)&&ms===0)await api('call-usage');
    if((!hidden||activeCall)&&ms%4000===0)await api('call-events');
    if(hidden)continue;
    if(ms%12000===0){await api('retry',{});const same=await refresh();if(modern){idle=same?Math.min(idle+1,3):0;due=ms+pollDelay(ms,activity,idle,0);}}
    if(!modern&&ms%2500===0)await refresh();
    else if(modern&&ms>=due){const same=await refresh();idle=same?Math.min(idle+1,3):0;due=ms+pollDelay(ms,activity,idle,0);}
   }
  }
  const totals=Object.values(metrics).reduce((a,m)=>{for(const k of ['requests','statements','rowsReturned','rowsWrittenSQLite','responseBytes','elapsedMs'])a[k]=(a[k]||0)+m[k];return a;},{requests:0,statements:0,rowsReturned:0,rowsWrittenSQLite:0,responseBytes:0,elapsedMs:0});
  console.log(JSON.stringify({count,phase:phase+'-60s',totals,metrics,notes:'No D1 meta; rowsReturned is returned rows, not rows scanned. SQLite writes include trigger effects. No real browser timing, push, update, avatar, or external federation. Simulated simultaneous work counted sequentially; real coalescing may reduce baseline.'}));
 }
 metrics={};await api('send',{contact:uid(1),id:uid(9999),text:'Synthetic offline outgoing'});await refresh();console.log(JSON.stringify({count,phase:'one-offline-send',metrics}));
 local.close();
}
