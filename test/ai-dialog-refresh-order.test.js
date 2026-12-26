import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const source=app.slice(app.indexOf('async function aiDialogRefresh(quiet=false){'),app.indexOf('function aiDialogVisible(q)'));
function fixture(){
 const calls=[];
 const ctx=vm.createContext({key:'fixture-session',aiDialogEpoch:1,aiDialogEntry:true,aiDialogRows:[],aiDialogRefreshSeq:0,agentInfo:{gpt:{name:'GPT'}},contactRenderSig:'',aiDialogCurrent:(epoch,session)=>epoch===1&&session==='fixture-session',aiDialogFilterBar(){},renderContacts(){},uiText:x=>x,toast(){},api:()=>new Promise((resolve,reject)=>calls.push({resolve,reject}))});
 vm.runInContext(source+'\nglobalThis.refresh=aiDialogRefresh;',ctx);return {ctx,calls};
}
const data=configured=>({version:1,sources:[{id:'personal',name:'Личные'},{id:'ai',name:'ИИ'}],dialogs:[{source:'ai',provider:'gpt',configured,updated:1}]});
test('out-of-order AI list must not resurrect a removed API key or clear existing history',async()=>{
 const f=fixture(),older=f.ctx.refresh(),newer=f.ctx.refresh();
 f.calls[1].resolve(data(false));await newer;
 assert.equal(f.ctx.aiDialogRows[0].configured,false);
 f.calls[0].resolve(data(true));await older;
 assert.equal(f.ctx.aiDialogRows[0].configured,false);
 assert.equal(f.ctx.aiDialogRows[0].updated,1);
});
test('out-of-order AI listing error must not hide newer confirmed provider list',async()=>{
 const f=fixture(),older=f.ctx.refresh(),newer=f.ctx.refresh();
 f.calls[1].resolve(data(true));await newer;
 f.calls[0].reject(Object.assign(Error('stale disabled'),{status:404}));await older;
 assert.equal(f.ctx.aiDialogEntry,true);assert.equal(f.ctx.aiDialogRows[0].configured,true);
});
