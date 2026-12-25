import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const capsule=css.slice(css.indexOf('/* One porcelain capsule;'),css.indexOf('/* Unified detail screens:'));
test('three real bottom-nav SVGs have distinct local inner-shade filters confined to SourceAlpha',()=>{
 for(const name of ['contacts','calls','chats']){
  const svg=html.match(new RegExp('<button id="nav-'+name+'"[^>]*><svg[^>]*>([\\s\\S]*?)<\\/svg>'))?.[1];
  assert.ok(svg,name);const id='nav-engraved-'+name;
  assert.equal([...html.matchAll(new RegExp('id="'+id+'"','g'))].length,1);
  assert.match(svg,new RegExp('<filter id="'+id+'" x="0" y="0" width="24" height="24" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse"'));
  assert.match(svg,/<feOffset in="SourceAlpha" dx="0.75" dy="0.9" result="shadeOffset"\/>/);
  assert.match(svg,/<feComposite in="SourceAlpha" in2="shadeBlur" operator="out" result="shadeMask"\/>/);
  assert.match(svg,/<feComposite in="shadeColor" in2="shadeMask" operator="in" result="innerShade"\/>/);
  assert.match(svg,/<feOffset in="SourceAlpha" dx="-0.55" dy="-0.65" result="lightOffset"\/>/);
  assert.match(svg,/<feComposite in="SourceAlpha" in2="lightBlur" operator="out" result="lightMask"\/>/);
  assert.match(svg,/<feComposite in="lightColor" in2="lightMask" operator="in" result="innerLight"\/>/);
  assert.match(svg,/<feMerge><feMergeNode in="SourceGraphic"\/><feMergeNode in="innerShade"\/><feMergeNode in="innerLight"\/><\/feMerge>/);
  assert.match(svg,new RegExp('<g filter="url\\(#'+id+'\\)">'));assert.doesNotMatch(svg,/https?:|<feDropShadow|<image|<use/);
 }
 assert.equal([...html.matchAll(/id="nav-engraved-/g)].length,3);
});
test('glyph graphite contrast, no outer shadow, dark/high-contrast native shape fallback and geometry unaffected',()=>{
 assert.match(capsule,/\.bottom-nav-button svg\{width:23px;height:23px\}/);
 assert.match(capsule,/\.bottom-nav-button svg\{stroke-width:2.4;color:#545b65\}/);
 assert.match(capsule,/#nav-contacts svg circle\{fill:currentColor\}/);
 assert.match(capsule,/#nav-calls svg path\{fill:currentColor;stroke-width:1.35\}/);
 assert.doesNotMatch(capsule,/drop-shadow\(/);
 assert.match(capsule,/:root\[data-theme="dark"\] \.bottom-nav-button svg\{color:#dce2e9\}/);
 assert.match(capsule,/@media\(forced-colors:active\)[\s\S]*?\.bottom-nav-button svg>g\[filter\]\{filter:none\}/);
 assert.match(capsule,/\.bottom-nav-button:focus-visible\{outline:2px solid var\(--link\)/);
 assert.match(capsule,/\.nav-unread\{top:-2px;left:auto;right:1px/);
 // Base contrast at the darkest porcelain / brightest dark gradients.
 const lum=h=>{const f=i=>{const v=parseInt(h.slice(i,i+2),16)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;};return .2126*f(0)+.7152*f(2)+.0722*f(4);};
 for(const [a,b] of [['545b65','e8eaee'],['dce2e9','37393e']])assert.ok((Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05)>4.5);
});

test('no slit between folder and list; filters move above personal tabs with real DOM and receiver still under tabs',()=>{
 assert.match(css,/#sidebar.home-tabs-visible \.home-tab-toolbar\{margin-bottom:0\}/);
 assert.match(css,/#sidebar.home-tabs-visible.home-nonpersonal:has\(>#home-chat-filters:not\(\[hidden\]\)\) \.home-tab-toolbar\{margin-bottom:5px\}/);
 assert.match(css,/#sidebar.home-tabs-visible:not\(\.home-nonpersonal\) \.home-chat-tab\[aria-pressed="true"\][\s\S]*?background:var\(--panel\)/);
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 assert.match(app,/if\(visible&&aiDialogFilter==='personal'\)\{\s*if\(filters.nextElementSibling!==toolbar\)sidebar.insertBefore\(filters,toolbar\)/);
 assert.match(app,/else if\(toolbar.nextElementSibling!==filters\)sidebar.insertBefore\(filters,toolbar.nextElementSibling\)/);
});
