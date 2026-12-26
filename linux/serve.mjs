// Local prototype only. No automatic deployment or provider requests.
// Set variables yourself; do not use real account keys for synthetic tests.
import {openSqlite} from './sqlite-adapter.mjs';
import {createPeerPolicy} from './peer-policy.mjs';
import {createPinnedFetch} from './pinned-fetch.mjs';
import {createRuntime,staticAssets} from './node-runtime.mjs';
import {configurePortablePeers} from '../src/portable-peer.js';
import worker from '../src/worker.js';
import {fileURLToPath} from 'node:url';
import {readFileSync,lstatSync,existsSync} from 'node:fs';
const origin=process.env.SVYAZ_CANONICAL_ORIGIN,owner=process.env.SVYAZ_OWNER_KEY,dbPath=process.env.SVYAZ_SQLITE_PATH;
if(!dbPath||!origin||!owner||owner.length<24)throw Error('Explicit canonical origin, owner key and database path required');
const approved=JSON.parse(process.env.SVYAZ_PEER_ORIGINS||'[]'),policy=createPeerPolicy(approved);
if(!policy.has(origin))throw Error('Allowlist must include self');
configurePortablePeers(approved);
process.umask(0o077);if(existsSync(dbPath)){const st=lstatSync(dbPath);if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0)throw Error('Database must be a regular private file');}
globalThis.fetch=createPinnedFetch(createPeerPolicy(approved.filter(p=>p!==origin))); // federation only; all other outbound destinations denied.
const db=openSqlite(dbPath);db.migrate(fileURLToPath(new URL('../migrations/',import.meta.url)),JSON.parse(readFileSync(new URL('./migration-manifest.json',import.meta.url),'utf8')));
const env={OWNER_KEY:owner,DB:db.binding,ASSETS:await staticAssets(fileURLToPath(new URL('../public/',import.meta.url))),...(process.env.SVYAZ_GROUPS_MVP==='1'?{SVYAZ_GROUPS_MVP:'1'}:{})};
const runtime=createRuntime(worker,{origin,env});const address=await runtime.listen();
console.log('Local prototype listening on 127.0.0.1:'+address.port); // no key or private data.
const timer=setInterval(()=>void runtime.tick().catch(()=>{}),60000);timer.unref();
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{clearInterval(timer);await runtime.close();db.close();process.exit(0);});
