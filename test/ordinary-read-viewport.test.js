import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const code=app.slice(app.indexOf('function homeVisibleUnreadRows('),app.indexOf('function homeScheduleVisibleRead('))+'\n'+app.split('\n').find(x=>x.startsWith('function visibleIncomingIds()'));
test('ordinary visible read excludes keyboard-covered, horizontal, stale/unsupported and detached rows',()=>{
 const rect=(top,bottom,left=0,right=320)=>({top,bottom,left,right,height:bottom-top});
 const row=(messageId,box,isConnected=true)=>({dataset:{messageId},isConnected,getBoundingClientRect:()=>box});
 const rows=[row('visible',rect(250,310)),row('keyboard',rect(620,680)),row('horizontal',rect(250,310,330,350)),row('sliver',rect(425,485)),row('detached',rect(250,310),false),row('unavailable',rect(250,310)),row('already',rect(250,310)),row('out',rect(250,310))];
 const area={isConnected:true,getBoundingClientRect:()=>rect(100,740),querySelectorAll:s=>{assert.equal(s,'[data-message-id]');return rows;}};
 const messages=rows.map(r=>({id:r.dataset.messageId,direction:r.dataset.messageId==='out'?'out':'in',read_at:r.dataset.messageId==='already'?1:null,e2eeDisplay:r.dataset.messageId==='unavailable'?'unavailable':null}));
 const window={visualViewport:{offsetTop:0,offsetLeft:0,height:430,width:320}},document={hidden:false};
 const ctx=vm.createContext({window,document,messages,$:()=>area});vm.runInContext(code,ctx);
 assert.deepEqual(Array.from(ctx.visibleIncomingIds()),['visible']);
 window.visualViewport.height=740;assert.deepEqual(Array.from(ctx.visibleIncomingIds()),['visible','keyboard','sliver']);
 document.hidden=true;assert.deepEqual(Array.from(ctx.visibleIncomingIds()),[]);document.hidden=false;area.isConnected=false;assert.deepEqual(Array.from(ctx.visibleIncomingIds()),[]);
});
