import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),css=fs.readFileSync(new URL('../public/style.css',import.meta.url),'utf8'),html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const helpers=app.split('\n').find(s=>s.startsWith('function uiIcon('))+'\n'+app.slice(app.indexOf('let profileRecessSerial=0;'),app.indexOf('function showContactProfile('));
const take=(from,to)=>app.slice(app.indexOf(from),app.indexOf(to,app.indexOf(from)));
const make=(tag,text='',cl='')=>({tag,textContent:text,cl,attrs:{},children:[],classList:{add(){}},value:'',setAttribute(k,v){this.attrs[k]=String(v);},append(...nodes){for(const x of nodes){if(x.parentNode)x.parentNode.children=x.parentNode.children.filter(y=>y!==x);x.parentNode=this;this.children.push(x);}},replaceChildren(...nodes){this.children=[];this.textContent='';this.append(...nodes);},remove(){this.parentNode.children=this.parentNode.children.filter(x=>x!==this);},checkValidity(){return true;}});
const find=(x,p)=>p(x)?x:x.children.map(c=>find(c,p)).find(Boolean);
function fixture(){
 const panel=make('div'),section=make('section'),events=[];
 const ctx=vm.createContext({document:{createElementNS:(_,tag)=>make(tag)},node:make,btn:(text,fn,cl)=>Object.assign(make('button',text,cl),{onclick:fn}),uiText:x=>x,URL,window:{scrollTo(){}},panel,section,brandCloudElement:()=>make('span'),settingsIcon:()=>make('svg'),aiDialogEntry:true,agentInfo:{gpt:{name:'GPT'}},aiAvatar:()=>make('span'),showAgentList:()=>events.push('add ai'),openAiContactProfile:p=>events.push(p)});
 vm.runInContext(helpers+'\n'+take('function profileFields(','function showLanguageSettings(')+'\n'+take('function appendAiContactSection(','async function openAiContactProfile(')+'\n'+take('function stage(title,subtitle,children,back=null)','function landing('),ctx);
 return {ctx,panel,events};
}
function hasGlyph(button){assert.equal(button.textContent,'');const svg=button.children[0];assert.equal(svg.tag,'svg');assert.equal(svg.attrs['aria-hidden'],'true');const filter=find(svg,e=>e.tag==='filter');assert.ok(filter);assert.ok(find(svg,e=>e.tag==='feComposite'&&e.attrs.operator==='out'));return filter.attrs.id;}
test('actual profile link remove, AI add and onboarding Back keep callbacks, labels and new recessed SVG',()=>{
 const f=fixture(),profile=f.ctx.profileFields({links:['https://one.invalid','https://two.invalid']}),remove=find(profile.element,e=>e.cl==='profile-link-remove');
 assert.equal(remove.attrs['aria-label'],'Удалить ссылку');assert.equal(remove.title,'Удалить ссылку');const a=hasGlyph(remove);remove.onclick();assert.deepEqual(Array.from(profile.value().links),['https://two.invalid/']);
 const list=make('div');assert.equal(f.ctx.appendAiContactSection(list,[{provider:'gpt'}],''),true);const add=find(list,e=>e.cl==='ai-contact-add');assert.equal(add.attrs['aria-label'],'Добавить ИИ');const b=hasGlyph(add);add.onclick();assert.deepEqual(f.events,['add ai']);
 f.ctx.stage('Test','Test',[],()=>f.events.push('back'));const back=find(f.panel,e=>e.cl==='onboard-back');assert.equal(back.attrs['aria-label'],'Назад');const c=hasGlyph(back);back.onclick();assert.deepEqual(f.events,['add ai','back']);assert.equal(new Set([a,b,c]).size,3);
});
test('actual glyph helper supports privacy/remove with unique masks; production paths preserve explicit handlers and labels',()=>{
 const f=fixture(),info=make('button','ⓘ'),close=make('button','×');info.setAttribute('aria-label','Info');close.setAttribute('aria-label','Remove photo');
 let clicked=0;info.onclick=close.onclick=()=>clicked++;f.ctx.deepActionGlyph(info,'info');f.ctx.deepActionGlyph(close,'close');assert.notEqual(hasGlyph(info),hasGlyph(close));info.onclick();close.onclick();assert.equal(clicked,2);assert.equal(info.attrs['aria-label'],'Info');assert.equal(close.attrs['aria-label'],'Remove photo');
 assert.match(app,/privacy=btn\('ⓘ',\(\)=>\{detail.hidden=!detail.hidden;refreshButton.hidden=detail.hidden/);assert.match(app,/deepActionGlyph\(privacy,'info'\)/);
 assert.match(app,/remove=btn\('×',\(\)=>\{if\(!inlineDraftCurrent\(d\)\)return;d.manual=true;URL.revokeObjectURL\(item.url\)/);assert.match(app,/deepActionGlyph\(remove,'close'\)/);
});
test('second-pass controls preserve sizes, colors, meaningful media text and actual clickable status target',()=>{
 const tail=css.slice(css.indexOf('/* Second pass:'));
 assert.match(tail,/\.onboard-back\{width:44px;height:44px;min-width:44px;min-height:44px/);assert.match(tail,/\.profile-link-remove\{width:44px;height:44px;min-width:44px;min-height:44px/);
 assert.match(tail,/#sidebar #server-status\{width:44px;height:44px;min-width:44px;min-height:44px;flex:0 0 44px/);assert.match(css,/#server-status #dot\{[^}]*width:12px;height:12px/);
 assert.match(tail,/@media\(forced-colors:active\)[\s\S]*svg>g\[filter\]\{filter:none\}/);assert.match(tail,/#composer .record-delete\{background:radial-gradient/);
 assert.match(app,/play.append\(recordIcon\('play'\),node\('span',kind==='circle'\?uiText\('Кружок'\):uiText\('Голосовое'\)\)\)/);
 assert.match(html,/id="server-status" type="button"/);assert.match(app,/button.onclick=\(\)=>toast\(\$\('status'\)\.textContent\)/);
 assert.ok(320-28-8-(44*4+4*3)>=96);
});
