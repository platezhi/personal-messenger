import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const src=app.slice(app.indexOf('function settingsIcon('),app.indexOf('function settingsGroup('));
const mk=(tag,text,cl)=>({tag,text,cl,attrs:{},dataset:{},children:[],append(...x){this.children.push(...x);},setAttribute(k,v){this.attrs[k]=v;}});
const find=(x,p)=>p(x)?x:x.children.map(y=>find(y,p)).find(Boolean);
function fixture(){const ctx=vm.createContext({document:{createElementNS:(_,tag)=>mk(tag)},node:mk,btn:(text,fn,cl)=>Object.assign(mk('button',text,cl),{onclick:fn})});vm.runInContext(src+'\nglobalThis.molded=settingsMoldedIcon;globalThis.row=settingsRow;',ctx);return ctx;}
test('actual standalone install tray/arrow and storage device are molded SVG with local convex masks, distinct IDs',()=>{
 const f=fixture(),install=f.molded('install'),storage=f.molded('storage'),another=f.molded('install');
 assert.equal(f.molded('bell'),null);assert.equal(f.molded('profile'),null);
 const ids=new Set();
 for(const svg of [install,storage,another]){
  assert.equal(svg.attrs.width,'30');assert.equal(svg.attrs.height,'30');assert.equal(svg.attrs['aria-hidden'],'true');
  const filter=find(svg,x=>x.tag==='filter'),gradient=find(svg,x=>x.tag==='radialGradient'),body=find(svg,x=>x.tag==='g');
  assert.equal(body.attrs.filter,'url(#'+filter.attrs.id+')');ids.add(filter.attrs.id);ids.add(gradient.attrs.id);
  const composites=filter.children.filter(x=>x.tag==='feComposite');
  assert.ok(composites.some(x=>x.attrs.in==='SourceAlpha'&&x.attrs.in2==='lightBlur'&&x.attrs.operator==='out'));
  assert.ok(composites.some(x=>x.attrs.in==='SourceAlpha'&&x.attrs.in2==='darkBlur'&&x.attrs.operator==='out'));
  const merge=find(filter,x=>x.tag==='feMerge');assert.equal(merge.children.map(x=>x.attrs.in).join(','),'outerShade,SourceGraphic,lightEdge,darkEdge');
 }
 assert.equal(ids.size,6);
 const tray=find(install,x=>x.tag==='g').children;assert.equal(tray.length,2);assert.ok(tray.every(x=>x.tag==='path'&&x.attrs.fill==='none'));assert.match(tray[0].attrs.d,/^M5.5 15.5V24/);assert.match(tray[1].attrs.d,/M16 20V5.5/);
 const drive=find(storage,x=>x.tag==='g').children;assert.equal(drive[0].tag,'rect');assert.equal(drive[0].attrs.rx,'6');assert.equal(drive.filter(x=>x.tag==='circle').length,2);
});
test('only the two settings rows receive molded art; ordinary outline and original action untouched',()=>{
 const f=fixture(),events=[];
 for(const [icon,color,label] of [['install','orange','На главный экран'],['storage','sky','Память и очистка'],['bell','coral','Уведомления']]){
  const row=f.row(label,icon,color,()=>events.push(label)),tile=row.children[0];
  assert.equal(tile.dataset.settingsClayKind,icon);assert.equal(row.children[1].text,label);assert.equal(tile.children[0].tag,'svg');
  if(icon==='bell'){assert.equal(tile.children.length,1);assert.equal(tile.dataset.settingsMolded,undefined);}
  else{assert.equal(tile.dataset.settingsMolded,'true');assert.equal(tile.children.length,2);assert.equal(tile.children[1].attrs.class,'settings-molded-icon');}
  row.onclick();
 }
 assert.deepEqual(events,['На главный экран','Память и очистка','Уведомления']);
 assert.match(app,/settingsRow\(uiText\('На главный экран'\),'install','orange',\(\)=>modal/);
 assert.match(app,/settingsRow\(uiText\('Память и очистка'\),'storage','sky',showStorageSettings\)/);
});
test('transparent 30px slot, native same-settings forced colors fallback, no flat orange or blue tile',()=>{
 assert.match(css,/\.settings-icon\{display:grid;place-items:center;flex:0 0 30px;width:30px;height:30px/);
 assert.match(css,/#modal\.settings-clay-surface \.settings-icon\[data-settings-molded="true"\]\{background:transparent;border:0;border-radius:0;box-shadow:none\}/);
 assert.match(css,/\[data-settings-molded="true"\]>svg:not\(\.settings-molded-icon\)\{display:none\}/);
 assert.match(css,/\[data-settings-molded="true"\]>\.settings-molded-icon\{display:block;width:30px;height:30px;overflow:visible\}/);
 assert.match(css,/@media\(forced-colors:active\)\{[\s\S]*?\[data-settings-molded="true"\]>svg:not\(\.settings-molded-icon\)\{display:block\}[\s\S]*?\[data-settings-molded="true"\]>\.settings-molded-icon\{display:none\}/);
 assert.doesNotMatch(css,/data-settings-clay-kind="(?:install|storage)"\]\{background:radial-gradient/);
 assert.match(css,/settings-clay-sprite-v1\.png/);
});

test('Add and invite rows use true contact sculpture, green link and star, while profile cloud remains distinct and language is molded',()=>{
 const f=fixture(),ev=[];
 for(const [icon,color,kind,label] of [['link','green','link-green','Пригласить'],['profile','sky','contact','Добавить контакт'],['ai','purple','ai','Добавить ИИ'],['profile','coral','profile','Мой профиль'],['language','blue','language','Язык'],['link','gray','link-gray','Отозван']]){
  const row=f.row(label,icon,color,()=>ev.push(label)),tile=row.children[0];assert.equal(tile.dataset.settingsClayKind,kind);assert.equal(!!tile.dataset.settingsMolded,['contact','language'].includes(kind));row.onclick();
 }
 assert.equal(ev.length,6);assert.ok(find(f.molded('contact'),x=>x.tag==='circle'));assert.ok(find(f.molded('language'),x=>x.tag==='ellipse'));
 assert.match(app,/settingsRow\(uiText\('Пригласить'\),'link','green'/);assert.match(app,/settingsRow\(uiText\('Добавить контакт'\),'profile','sky'/);assert.match(app,/settingsRow\(uiText\('Добавить ИИ'\),'ai','purple'/);
 assert.match(css,/settings-clay-kind="link-gray"\]\{filter:grayscale\(1\);opacity:\.8\}/);
});
