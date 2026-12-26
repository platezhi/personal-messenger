import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const code=app.slice(app.indexOf('function profileFields('),app.indexOf('function showLanguageSettings('))+'\n'+app.slice(app.indexOf('function showProfile(){'),app.indexOf('\n',app.indexOf('function showProfile(){')));
function node(tag,text='',className=''){return {tag,textContent:text,className,children:[],value:'',attrs:{},hidden:false,classList:{add(x){this.owner.className+=' '+x;},owner:null},append(...xs){for(const x of xs){x.parent=this;if(x.classList)x.classList.owner=x;}this.children.push(...xs);},setAttribute(k,v){this.attrs[k]=v;},querySelectorAll(sel){return this.children.flatMap(x=>[...(x.tag===sel?[x]:[]),...x.querySelectorAll(sel)]);},checkValidity(){return true;}};}
function el(...args){const n=node(...args);n.classList.owner=n;return n;}
const find=(root,match)=>match(root)?root:root.children.map(x=>find(x,match)).find(Boolean);
test('actual own profile contains all fields, links, save and settings in one body, even with five existing links',()=>{
 const rows=[],links=Array.from({length:5},(_,i)=>'https://example.com/'+i);
 const ctx=vm.createContext({URL,JSON,me:'Fixture',syncSession:1,ownDetails:{phone:'+70000000000',email:'fixture@example.com',links},ownAvatarPresent:false,uiLanguage:'ru',uiText:x=>x,node:el,deepActionGlyph(){},btn:(title,fn,cl)=>Object.assign(el('button',title,cl),{onclick:fn}),sheetCard:(...children)=>{const n=el('div',undefined,'sheet-card');n.append(...children);return n;},settingsGroup:(...children)=>{const n=el('div',undefined,'settings-group');n.append(...children);return n;},settingsRow:(name)=>el('button',name),showAgentList(){},modal:(title,...children)=>rows.push(...children)});
 vm.runInContext(code+'\nshowProfile();',ctx);
 const card=rows.find(x=>x.className.includes('profile-edit-card'));assert.ok(card);
 const all=card.querySelectorAll('input');assert.equal(all.length,8);assert.deepEqual(all.map(x=>x.type||'text'),['text','tel','email','url','url','url','url','url']);
 assert.ok(find(card,x=>x.textContent==='Телефон'));assert.ok(find(card,x=>x.textContent==='Электронная почта'));assert.ok(find(card,x=>x.textContent==='Ссылки'));assert.ok(find(card,x=>x.textContent==='+ Добавить ссылку').disabled);
 assert.ok(rows.some(x=>x.textContent==='Сохранить профиль'));assert.ok(rows.some(x=>x.className==='settings-group'));
});
test('own profile has one scroll container, unshrinkable children and intrinsic visible field rows; other dialog layouts untouched',()=>{
 assert.match(css,/#modal\.detail-sheet #modal-body:has\(>\.profile-edit-card\)\{display:flex;flex-direction:column;align-items:stretch;min-height:0;overflow-y:auto\}/);
 assert.match(css,/#modal\.detail-sheet #modal-body:has\(>\.profile-edit-card\)>:not\(\[hidden\]\)\{flex:0 0 auto;min-width:0\}/);
 assert.match(css,/#modal\.detail-sheet #modal-body>\.profile-edit-card\{height:auto;min-height:max-content;grid-auto-rows:max-content;align-content:start;overflow:visible\}/);
 assert.match(css,/#modal\.detail-sheet #modal-body>\.profile-edit-card :is\(\.profile-fields,\.profile-field,\.profile-links\)\{grid-auto-rows:max-content;align-content:start\}/);
 assert.match(css,/#modal\.detail-sheet:has\(\.ai-chat-screen\) #modal-body\{display:flex;flex:1;min-height:0;overflow:hidden/);
 assert.match(css,/#modal\.detail-sheet\.group-chat-modal #modal-body\{display:flex;flex:1;min-height:0;overflow:hidden/);
});
