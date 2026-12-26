// Narrow D1-compatible adapter for the actual 1.9.193 SQL surface.
// Single process and single connection; no asynchronous work inside a transaction.
import {DatabaseSync,backup} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const digest=b=>createHash('sha256').update(b).digest('hex');
const arg=x=>x instanceof ArrayBuffer?new Uint8Array(x):ArrayBuffer.isView(x)?new Uint8Array(x.buffer,x.byteOffset,x.byteLength):x;
const row=x=>x===undefined?null:Object.fromEntries(Object.entries(x).map(([k,v])=>[k,v instanceof Uint8Array?v.buffer.slice(v.byteOffset,v.byteOffset+v.byteLength):v]));
export function openSqlite(path=':memory:'){
 const db=new DatabaseSync(path,{enableForeignKeyConstraints:true,allowExtension:false});
 db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA trusted_schema=ON;');
 if(path!==':memory:')db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
 const identity=Symbol('sqlite-connection'),execute=Symbol('execute');
 function statement(sql,args=[]){
  if(typeof sql!=='string'||!sql.trim()||args.length>100)throw Error('Invalid statement');
  const prepared=()=>db.prepare(sql),bound=args.map(arg);
  const result=()=>{const p=prepared();if(p.columns().length)return {success:true,results:p.all(...bound).map(row),meta:{changes:0}};const out=p.run(...bound);return {success:true,results:[],meta:{changes:Number(out.changes),last_row_id:Number(out.lastInsertRowid)}};};
  return Object.freeze({[identity]:true,[execute]:result,bind:(...values)=>statement(sql,values),first:async(column)=>{const r=row(prepared().get(...bound));if(column!==undefined){if(r===null)return null;if(!Object.hasOwn(r,column))throw Error('Unknown column');return r[column];}return r;},all:async()=>({success:true,results:prepared().all(...bound).map(row),meta:{changes:0}}),run:async()=>result()});
 }
 const binding=Object.freeze({prepare:sql=>statement(sql),batch:async statements=>{
  if(!Array.isArray(statements)||!statements.length||statements.some(s=>s?.[identity]!==true))throw Error('Invalid batch');
  db.exec('BEGIN IMMEDIATE');try{const results=statements.map(s=>s[execute]());db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}
 }});
 function migrate(directory,expected=null){
  // Migration names and SHA are immutable. Missing older applied files or changed
  // bytes fail closed. Numeric gaps are legal and a later additive file can fill one.
  const ledger=db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='linux_migrations'").get();
  if(!ledger&&db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' LIMIT 1").get())throw Error('Existing database requires verified adoption before migrations');
  const local=readdirSync(directory).filter(n=>/^\d{4}_[a-z0-9_]+\.sql$/.test(n)).sort(),files=new Map(local.map(n=>[n,readFileSync(join(directory,n))]));
  if(expected&&(Object.keys(expected).length!==files.size||local.some(n=>expected[n]!==digest(files.get(n)))))throw Error('Release migration manifest mismatch');
  db.exec('CREATE TABLE IF NOT EXISTS linux_migrations(name TEXT PRIMARY KEY, sha256 TEXT NOT NULL, applied_at INTEGER NOT NULL)');
  const applied=db.prepare('SELECT name,sha256 FROM linux_migrations').all();
  if(applied.some(r=>!files.has(r.name)||digest(files.get(r.name))!==r.sha256))throw Error('Migration ledger differs from release');
  const seen=new Set(applied.map(r=>r.name));
  for(const name of local){if(seen.has(name))continue;const bytes=files.get(name);db.exec('BEGIN IMMEDIATE');try{db.exec(bytes.toString('utf8'));db.prepare('INSERT INTO linux_migrations VALUES(?,?,?)').run(name,digest(bytes),Date.now());db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}
  if(db.prepare('PRAGMA integrity_check').all().some(x=>Object.values(x)[0]!=='ok')||db.prepare('PRAGMA foreign_key_check').all().length)throw Error('Database integrity check failed');
  return local.length;
 }
 return {db,binding,migrate,backup:destination=>backup(db,destination),close:()=>db.close()};
}
