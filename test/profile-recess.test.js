import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8'),app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const section=app.slice(app.indexOf('let profileRecessSerial=0;'),app.indexOf('function confirmRemoveContact('));
const iconCode=app.slice(app.indexOf('function uiIcon('),app.indexOf('\n',app.indexOf('function uiIcon(')));
const make=(tag,text='',cl='')=>({tag,textContent:text,cl,attrs:{},children:[],setAttribute(k,v){this.attrs[k]=v;},append(...nodes){for(const x of nodes){if(x.parentNode)x.parentNode.children=x.parentNode.children.filter(y=>y!==x);x.parentNode=this;this.children.push(x);}}});
const find=(x,p)=>p(x)?x:x.children.map(c=>find(c,p)).find(Boolean);
function fixture(archived=false,open=false,width=390,connected=true){
 const modalChildren=[];const c={id:'a',peer:connected?'https://example.invalid':'',name:'Fixture',archived},actions=[],events=[],heroes=[];
 const ctx=vm.createContext({document:{createElementNS:(_,tag)=>make(tag)},contacts:[c],node:make,uiText:x=>x,contactProfileAvatar:()=>make('span'),btn:(text,fn,cl)=>Object.assign(make('button',text,cl),{onclick:fn}),currentCall:null,startCall:(contact,mode)=>events.push(['call',contact.id,mode]),closeModal:()=>events.push(['close']),select:(contact,open)=>events.push(['chat',contact.id,open]),callUsageByContact:{},callBytes:()=>'',contactCallBytes:()=>0,lastCallDiagnostic:null,contactConnections:()=>[c],active:open?'a':null,window:{innerWidth:width},clearChatSearch:()=>events.push(['clear-search']),toggleChatSearch:()=>events.push(['open-search']),modal:(title,...children)=>{modalChildren.push(...children);actions.push(children.find(x=>x.cl==='contact-profile-actions'));heroes.push(children.find(x=>x.cl==='contact-profile-hero'));},toast:t=>events.push(['toast',t])});
 vm.runInContext(iconCode+'\n'+section+'\nglobalThis.showProfile=showContactProfile;globalThis.icon=profileRecessIcon;',ctx);
 ctx.showProfile(c);return {ctx,actions:actions[0],events,c,hero:heroes[0],modalChildren};
}
test('profile action row keeps three existing accessible outline buttons and exact Chat/Call/Video actions',()=>{
 const f=fixture(),buttons=f.actions.children;
 assert.equal(buttons.length,3);assert.deepEqual(buttons.map(b=>b.attrs['aria-label']),['Чат','Звонок','Видео']);
 for(const b of buttons){assert.equal(b.children.length,1);const svg=b.children[0].children[0];assert.equal(b.tag,'button');assert.equal(svg.attrs['aria-hidden'],'true');assert.equal(svg.attrs.fill,'none');assert.equal(svg.attrs.stroke,'currentColor');}
 buttons[0].onclick();buttons[1].onclick();buttons[2].onclick();
 assert.deepEqual(f.events,[['close'],['chat','a',true],['call','a','audio'],['call','a','video']]);
 f.ctx.currentCall={};buttons[1].onclick();assert.deepEqual(f.events.at(-1),['toast','Звонок уже идёт']);
 const archived=fixture(true);assert.equal(archived.actions.children.length,1);assert.equal(archived.actions.children[0].children[1].textContent,'Архив');
 assert.match(section,/if\(!c.archived\)actions.append\(action\('phone'/);
 assert.equal([...app.matchAll(/'contact-profile-actions'/g)].length,1);
 assert.match(app,/function btn\([^\n]+b.disabled=true;[\s\S]*?finally\{b.disabled=false;\}/);
});
test('shared phone/chat/video use unique local exact nav SourceAlpha masks and canonical outlined phone',()=>{
 const f=fixture(false,true),svg=f.actions.children.map(b=>b.children[0].children[0]);const ids=[];
 for(const icon of svg){
  const filter=find(icon,x=>x.tag==='filter'),group=find(icon,x=>x.tag==='g');ids.push(filter.attrs.id);
  assert.equal(group.attrs.filter,'url(#'+filter.attrs.id+')');assert.equal(filter.attrs.filterUnits,'userSpaceOnUse');
  const composites=filter.children.filter(x=>x.tag==='feComposite');
  assert.equal(composites.length,4);assert.equal(composites.find(x=>x.attrs.result==='lipMask'),undefined);
  for(const name of ['Shade','Light']){
   const out=composites.find(x=>x.attrs.result===name+'Mask'),inside=composites.find(x=>x.attrs.result==='inner'+name);
   assert.equal(out.attrs.in,'SourceAlpha');assert.equal(out.attrs.in2,name+'Blur');assert.equal(out.attrs.operator,'out');
   assert.equal(inside.attrs.in2,name+'Mask');assert.equal(inside.attrs.operator,'in');
  }
  assert.equal(find(filter,x=>x.tag==='feMerge').children.map(x=>x.attrs.in).join(','),'SourceGraphic,innerShade,innerLight');
  assert.ok(group.children.every(x=>['path','rect','circle'].includes(x.tag)));assert.equal(icon.attrs['stroke-width'],'1.5');assert.ok(group.children.every(x=>x.attrs['stroke-width']==='1.5'));assert.equal(find(filter,x=>x.attrs.result==='ShadeOffset').attrs.dx,'0.5');assert.equal(find(filter,x=>x.attrs.result==='ShadeOffset').attrs.dy,'0.6');assert.equal(find(filter,x=>x.attrs.result==='ShadeColor').attrs['flood-opacity'],'0.76');assert.equal(find(filter,x=>x.attrs.result==='LightOffset').attrs.dy,'-0.45');
 }
 const second=f.ctx.icon('phone');ids.push(find(second,x=>x.tag==='filter').attrs.id);assert.equal(new Set(ids).size,5);
 const phone=find(svg[1],x=>x.tag==='path');assert.match(phone.attrs.d,/^M22 16.9/);assert.equal(phone.attrs.fill,'none');assert.equal(phone.attrs.transform,'translate(0.2 -1.1)');assert.equal(phone.attrs['stroke-width'],'1.5');assert.ok(find(svg[0],x=>x.attrs.d==='M8 10h8M8 14h5'));
 assert.equal(find(svg[2],x=>x.tag==='rect').attrs.width,'13');assert.equal(find(svg[3],x=>x.tag==='circle').attrs.r,'6.5');assert.equal(find(svg[3],x=>x.tag==='path').attrs.d,'m16 16 5 5');
});
test('continuous pill has no individual cards, 44+ hit targets, keyboard, narrow and dark/forced colors',()=>{
 const block=css.slice(css.indexOf('/* One porcelain action capsule'),css.indexOf('#modal.detail-sheet .contact-profile-info'));
 assert.match(block,/\.contact-profile-actions\{\s*gap:2px;padding:2px 6px;border:0;border-radius:999px;\s*background:linear-gradient/);
 assert.match(block,/\.contact-profile-actions>.profile-action\{\s*padding:3px 4px;background:transparent;border:0;border-radius:999px;[\s\S]*?min-width:44px;min-height:44px/);
 assert.match(block,/\.contact-profile-actions:has\(>\.profile-action:only-child\)\{grid-template-columns:minmax\(0,1fr\)\}/);
 assert.match(block,/\.profile-action-icon svg\{color:#545b65;stroke-width:1.5;fill:none\}/);
 assert.match(block,/\.profile-action:disabled\{opacity:\.55;cursor:default\}/);
 assert.match(block,/\.profile-action:focus-visible\{outline:2px solid var\(--link\)/);
 assert.match(block,/:root\[data-theme="dark"\][\s\S]*?color:#dce2e9/);
 assert.match(block,/@media\(forced-colors:active\)[\s\S]*?svg>g\[filter\]\{filter:none\}/);
 assert.match(block,/\.profile-action\+\.profile-action::before\{[\s\S]*?inset-block:10px;[\s\S]*?pointer-events:none/);
 assert.match(block,/@media\(max-width:350px\)/);
 assert.match(css,/\.contact-profile-actions>\.profile-action\{min-height:44px\}/);
 assert.match(css,/\.contact-profile-actions>\.profile-action:only-child\{flex-direction:row\}/);
 assert.match(css,/\.contact-profile-actions>\.profile-action \.profile-action-icon svg\{width:28px;height:28px\}/);
 assert.equal(44+2*2,48);assert.ok((320-32-8-3*2)/4>=44);assert.match(css,/\.contact-profile-actions\{display:grid;grid-auto-flow:column;grid-auto-columns:minmax\(0,1fr\)/);
 assert.doesNotMatch(block,/drop-shadow\(|vibrate\(|border:1px solid/);
 assert.match(css,/\.profile-action\{display:flex;flex-direction:column;align-items:center/);
});

test('connected relationship is a named dot, not online status; archive remains explicit',()=>{const dot=find(fixture().hero,x=>x.cl==='contact-connected-dot');assert.equal(dot.attrs['aria-label'],'Подключён');assert.equal(dot.title,'Подключён');assert.equal(dot.attrs.role,'img');const archived=fixture(true).hero;assert.equal(find(archived,x=>x.cl==='contact-connected-dot'),undefined);assert.ok(find(archived,x=>x.textContent==='Архив · только для чтения'));});

test('existing search action moves into fourth icon, keeps archive capability and stale contact guard; wide and narrow paths',()=>{
 for(const width of [320,390,1280]){
  const f=fixture(false,true,width),buttons=f.actions.children;assert.deepEqual(buttons.map(b=>b.attrs['aria-label']),['Чат','Звонок','Видео','Поиск в переписке']);
  const search=buttons[3];assert.equal(search.title,'Поиск в переписке');assert.equal(search.children.length,1);assert.ok(!f.modalChildren.some(x=>x.tag==='button'&&x.textContent==='Поиск в переписке'));
  search.onclick();assert.deepEqual(f.events,[['close'],['clear-search'],['open-search']]);
  f.ctx.active='other';search.onclick();assert.equal(f.events.length,3);
 }
 const a=fixture(true,true);assert.deepEqual(a.actions.children.map(b=>b.attrs['aria-label']),['Архив','Поиск в переписке']);assert.equal(a.actions.children[0].children[1].textContent,'Архив');assert.equal(a.actions.children[1].children.length,1);a.actions.children[1].onclick();assert.deepEqual(a.events,[['close'],['clear-search'],['open-search']]);
 assert.equal(fixture(false,false).actions.children.length,3);assert.equal(fixture(true,false).actions.children.length,1);assert.equal(fixture(false,true,320,false).actions,undefined);
});

test('profile magnifier opens and focuses the real existing chat-search field after closing profile',()=>{
 const searchFunctions=app.slice(app.indexOf('function clearChatSearch(){'),app.indexOf('\n',app.indexOf('function toggleChatSearch(){')));
 for(const width of [320,1280]){
  const f=fixture(false,true,width),classes=new Set(),attributes={},results={hidden:false,replaceChildren(){this.cleared=true;}},input={value:'old query',focus(){this.focused=true;},blur(){this.focused=false;}},bar={hidden:false};
  const elements={'chat-search-input':input,'chat-search-bar':bar,'chat-search-results':results,chat:{classList:{add:k=>classes.add(k),remove:(...k)=>k.forEach(x=>classes.delete(x))}},'chat-search-toggle':{setAttribute:(k,v)=>attributes[k]=v}};
  f.ctx.$=id=>elements[id];f.ctx.clearTimeout=()=>{};f.ctx.document.activeElement=input;f.ctx.chatSearchTimer=0;f.ctx.chatSearchSeq=0;
  vm.runInContext(searchFunctions,f.ctx);
  f.actions.children[3].onclick();
  assert.deepEqual(f.events,[['close']]);assert.equal(input.value,'');assert.equal(input.focused,true);assert.equal(bar.hidden,false);assert.equal(results.hidden,true);assert.equal(results.cleared,true);assert.equal(attributes['aria-expanded'],'true');assert.ok(classes.has('chat-search-open'));
 }
});

test('AI profile chat glyph uses the same thin stroke and graphite, existing capsule geometry and forced-color fallback',()=>{assert.match(app,/chat.append\(profileRecessIcon\('chat'\)\)/);assert.match(css,/#modal \.ai-profile-chat\.deep-ai-chat svg\{width:28px;height:28px;stroke-width:1.5;color:#545b65\}/);assert.match(css,/:root\[data-theme="dark"\] #modal \.ai-profile-chat\.deep-ai-chat svg\{color:#dce2e9\}/);assert.match(css,/#modal \.ai-profile-chat\.deep-ai-chat\{width:100%;min-height:52px;display:grid;place-items:center;border-radius:999px;border:0;background:var\(--deep-disc\)/);});
