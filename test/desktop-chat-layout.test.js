import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const app=fs.readFileSync('public/app.js','utf8');
const css=fs.readFileSync('public/style.css','utf8');
const source=app.slice(app.indexOf('const modalHistory=[];'),app.indexOf('function sheetCard('));
function fixture(){
 let wide=true,focused=null;const closeEvents=[],events={},sidebarEvents={},calls=[];
 function el(className=''){const classes=new Set(className.split(' ').filter(Boolean));return {className,dataset:{},children:[],classList:{contains:k=>classes.has(k),add:k=>classes.add(k),toggle(k,on){if(on)classes.add(k);else classes.delete(k);return !!on;}},scrollTop:0,isConnected:true,textContent:'',append(...nodes){for(const n of nodes){if(n.parentNode)n.parentNode.children=n.parentNode.children.filter(x=>x!==n);n.parentNode=this;this.children.push(n);}},replaceChildren(...nodes){this.children=[];this.append(...nodes);},get childNodes(){return this.children;},querySelector(){return null;},querySelectorAll(){return [];},setAttribute(k,v){this[k]=v;},contains(n){return n===this||this.children.some(x=>x.contains?.(n));},focus(){focused=this;}};}
 const page=el(),host=el(),sidebar=el(),dialog=el('detail-sheet'),body=el(),title=el(),close=el(),heading=el(),count=el(),next=el();host.hidden=false;page.append(host,dialog);host.append(sidebar);dialog.append(title,body,close,heading,count,next);
 dialog.open=false;dialog.mode='closed';dialog.showModal=()=>{assert.equal(dialog.open,false);dialog.open=true;dialog.mode='modal';calls.push('modal');};dialog.show=()=>{assert.equal(dialog.open,false);dialog.open=true;dialog.mode='nonmodal';calls.push('dock');};
 dialog.close=()=>{dialog.open=false;dialog.mode='closed';closeEvents.push(()=>{if(!dialog.open)calls.push('genuine-close');});};
 sidebar.addEventListener=(k,fn,capture)=>{assert.equal(capture,true);sidebarEvents[k]=fn;};
 const list=el();sidebar.append(list);const nodes={contacts:list,app:host,sidebar,modal:dialog,'modal-body':body,'modal-title':title,close,'group-chat-heading':heading,'group-picker-count':count,'group-picker-next':next};
 let clears=0,scrubs=0,groupScreen=0,aiView=0,active='person',homeSection='chats';
 const ctx=vm.createContext({$:k=>nodes[k],uiText:s=>s,window:{matchMedia:()=>({matches:wide}),addEventListener:(k,fn)=>events[k]=fn},document:{body:page,get activeElement(){return focused;}},cleanupMediaModal(){},clearOwnerKeyView(){clears++;},clearTimeout(){},groupsMvpOpen:()=>false,get active(){return active;},get homeSection(){return homeSection;},aiDialogFilter:'personal',aiDialogEntry:true,groupsMvpBackGroup:null,groupsMvpTimer:0,get groupsMvpScreen(){return groupScreen;},set groupsMvpScreen(v){groupScreen=v;},get aiDialogView(){return aiView;},set aiDialogView(v){aiView=v;},toast(){},showSettings(){},createUiGlyph(key){const glyph=el();glyph.catalogKey=key;return glyph;},node:el,btn(){},groupsMvpView:async id=>calls.push('group:'+id),showAiDialog:async p=>calls.push('ai:'+p)});
 vm.runInContext(source+'\nglobalThis.ui={modal,modalBack,closeModal,desktopChatNavigation,desktopChatResize,history:modalHistory,syncHomeChatSelection};',ctx);
 function screen(kind){const x=el(kind==='group'?'group-chat-screen':'ai-chat-screen'),h=el(),field=el();if(kind==='group')x.dataset.groupChatId='group-a';else x.dataset.aiChatProvider='grok';field.value='draft';field.selectionStart=2;field.selectionEnd=4;h.scrollTop=81;x.append(h,field);x.querySelector=()=>h;return {x,h,field};}
 return {ui:ctx.ui,nodes,dialog,host,page,body,screen,calls,events,sidebarEvents,list,row(kind,id){const row=el('contact');row.dataset.homeChatSelection=kind+':'+id;list.append(row);return row;},setSection(v){homeSection=v;},size(v){wide=v;events.resize();},get focused(){return focused;},get clears(){return clears;},get serials(){return [groupScreen,aiView];},flush(){closeEvents.splice(0).forEach(f=>f());}};
}
test('wide group and AI screens dock into the existing right column, sidebar stays available, ordinary selection closes dock',()=>{
 const f=fixture(),g=f.screen('group'),a=f.screen('ai');
 f.ui.modal('Группы · чат',g.x);assert.equal(f.dialog.mode,'nonmodal');assert.equal(f.dialog.parentNode,f.host);assert.equal(f.host.classList.contains('desktop-chat-open'),true);
 f.sidebarEvents.click({target:{closest:s=>s==='#contacts button'}});assert.equal(f.dialog.open,false);assert.equal(f.dialog.parentNode,f.page);assert.equal(f.host.classList.contains('desktop-chat-open'),false);assert.ok(f.serials.every(x=>x>0));
 f.ui.modal('Grok',a.x);assert.equal(f.dialog.mode,'nonmodal');assert.equal(f.body.children[0],a.x);
 const before=f.serials;f.ui.desktopChatNavigation(false);assert.deepEqual(f.serials,before);assert.equal(f.dialog.open,true);
 f.ui.desktopChatNavigation();assert.equal(f.dialog.open,false);assert.equal(f.dialog.parentNode,f.page);assert.equal(f.body.children.length,0);
 assert.match(app,/function select\(c,open=true\)\{if\(open&&typeof desktopChatNavigation==='function'\)desktopChatNavigation\(\)/);
 assert.match(css,/#app\.desktop-chat-open>#chat\{display:none\}/);assert.match(css,/#app>#modal\.desktop-chat-docked\[open\][^}]*grid-column:2[^}]*height:100%/);
});
test('resize crosses desktop and phone with same DOM, draft, selection, history scroll and focus; queued close events are not destructive',()=>{
 const f=fixture(),g=f.screen('group');f.ui.modal('Группы · чат',g.x);g.field.focus();
 f.size(false);assert.equal(f.dialog.mode,'modal');assert.equal(f.dialog.parentNode,f.page);assert.equal(f.body.children[0],g.x);assert.equal(f.focused,g.field);assert.equal(g.field.value,'draft');assert.equal(g.field.selectionStart,2);assert.equal(g.field.selectionEnd,4);assert.equal(g.h.scrollTop,81);
 f.size(true);assert.equal(f.dialog.mode,'nonmodal');assert.equal(f.body.children[0],g.x);assert.equal(f.focused,g.field);f.flush();assert.ok(!f.calls.includes('genuine-close'));
});
test('nested profile/settings/attachment/confirmation remain true overlays and Back rebuilds underlying AI/group rather than duplicate polling',async()=>{
 const f=fixture(),a=f.screen('ai');f.ui.modal('Grok',a.x);const clears=f.clears;
 f.ui.modal('Профиль ИИ',{className:'ai-profile'});assert.equal(f.dialog.mode,'modal');assert.equal(f.dialog.parentNode,f.page);assert.equal(f.host.classList.contains('desktop-chat-open'),false);assert.ok(f.clears>clears);
 f.ui.modalBack();assert.equal(f.dialog.mode,'nonmodal');assert.ok(f.calls.includes('ai:grok'));f.ui.closeModal();
 const g=f.screen('group');f.ui.modal('Группы · чат',g.x);f.ui.modal('Настройки',{className:'settings'});assert.equal(f.dialog.mode,'modal');
 f.ui.modalBack();assert.ok(f.calls.includes('group:group-a'));f.ui.modal('Отправить вложение',{className:'attachment'});assert.equal(f.dialog.mode,'modal');
 f.size(false);assert.equal(f.dialog.mode,'modal');f.size(true);assert.equal(f.dialog.mode,'modal');f.ui.modal('Удалить?',{className:'confirm'});assert.equal(f.dialog.mode,'modal');
});
test('ordinary unread ACK remains blocked while dock visible; mobile and desktop share porcelain nav and forced-colors',()=>{
 assert.match(app,/async function markRead\(\)\{if\([^\n]*\$\('modal'\)\.open/);
 assert.match(app,/if\(!\$\('modal'\)\.open\)\{syncChatPresentation\(\[\],true\);clearModalHistory\(\)/);
 assert.match(css,/#sidebar>\.bottom-nav\{[^}]*border-radius:999px[^}]*box-shadow:inset/);
 assert.match(css,/#sidebar>\.bottom-nav\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}/);
 assert.match(css,/@media\(forced-colors:active\)\{#sidebar>\.bottom-nav/);
});

test('desktop top-level Settings closes with a catalog X; nested Back and mobile semantics are retained',()=>{
 const f=fixture();f.ui.modal('Настройки',f.screen('ai').h);assert.equal(f.nodes.close['aria-label'],'Закрыть');assert.equal(f.nodes.close.children[0].catalogKey,'action.close');
 f.ui.modal('Мой профиль',{className:'profile'});assert.equal(f.nodes.close['aria-label'],'Назад');
 f.ui.modalBack();assert.equal(f.nodes.close['aria-label'],'Закрыть');
 f.size(false);assert.equal(f.nodes.close['aria-label'],'Назад');
 f.size(true);assert.equal(f.nodes.close['aria-label'],'Закрыть');
 f.ui.modal('Удалить?',{className:'confirm'});assert.equal(f.nodes.close['aria-label'],'Отмена');
});

test('separate top-layer overlay prevents read ACK for occluded desktop messages',()=>{
 const code=app.slice(app.indexOf('function homeVisibleUnreadRows('),app.indexOf('function homeScheduleVisibleRead('));
 const rect={left:350,right:900,top:100,bottom:140},row={isConnected:true,getBoundingClientRect:()=>rect,contains:hit=>hit===row};
 const area={isConnected:true,closest:()=>true,getBoundingClientRect:()=>({left:320,right:1000,top:80,bottom:700}),querySelectorAll:()=>[row]};
 let hit={};const context=vm.createContext({document:{hidden:false,elementFromPoint:()=>hit},window:{innerHeight:800,innerWidth:1280}});
 vm.runInContext(code+';globalThis.visible=homeVisibleUnreadRows',context);
 assert.equal(context.visible(area,'data-home-unread-id').length,0);hit=row;
 assert.equal(context.visible(area,'data-home-unread-id').length,1);
});

test('desktop sidebar selection follows the actual docked conversation, filtered/rebuilt rows, close and resize',()=>{
 const f=fixture(),direct=f.row('direct','person'),grok=f.row('ai','grok'),group=f.row('group','group-a');
 const chosen=()=>f.list.children.filter(r=>r.classList.contains('selected')).map(r=>r.dataset.homeChatSelection);
 f.ui.syncHomeChatSelection();assert.deepEqual(chosen(),['direct:person']);
 f.ui.modal('Grok',f.screen('ai').x);assert.deepEqual(chosen(),['ai:grok']);
 f.ui.modal('Группы · чат',f.screen('group').x);assert.deepEqual(chosen(),['group:group-a']);
 f.list.replaceChildren(direct,grok);f.ui.syncHomeChatSelection();assert.deepEqual(chosen(),[]);
 f.list.replaceChildren(group);f.ui.syncHomeChatSelection();assert.deepEqual(chosen(),['group:group-a']);
 f.list.replaceChildren(direct,grok,group);f.size(false);assert.deepEqual(chosen(),['direct:person']);f.size(true);assert.deepEqual(chosen(),['group:group-a']);
 f.ui.closeModal();assert.deepEqual(chosen(),['direct:person']);
 assert.match(app,/row.dataset.homeChatSelection='ai:'\+d.provider/);assert.match(app,/row.dataset.homeChatSelection='group:'\+g.id/);assert.match(app,/row.dataset.homeChatSelection='direct:'\+c.id/);
});
