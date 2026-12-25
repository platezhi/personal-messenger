import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const capsule=css.slice(css.indexOf('/* One porcelain capsule;'),css.indexOf('/* Unified detail screens:'));
test('three real bottom-nav SVGs have distinct local inner-shade filters confined to SourceAlpha',()=>{
 for(const name of ['contacts','calls','chats']){
  const svg=html.match(new RegExp('<button id="nav-'+name+'"[^>]*><svg[^>]*>([\\s\\S]*?)<\\/svg>'))?.[1];
  assert.ok(svg,name);assert.match(html.match(new RegExp('<button id="nav-'+name+'"[^>]*><svg[^>]+>'))?.[0]||'',/stroke-width="1.5"/);const id='nav-engraved-'+name;
  assert.equal([...html.matchAll(new RegExp('id="'+id+'"','g'))].length,1);
  assert.match(svg,new RegExp('<filter id="'+id+'" x="0" y="0" width="24" height="24" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse"'));
  assert.match(svg,/<feOffset in="SourceAlpha" dx="0.5" dy="0.6" result="shadeOffset"\/>/);
  assert.match(svg,/<feGaussianBlur in="shadeOffset" stdDeviation="0.4"/);
  assert.match(svg,/<feFlood flood-color="#15191f" flood-opacity="0.76"/);
  assert.match(svg,/<feComposite in="SourceAlpha" in2="shadeBlur" operator="out" result="shadeMask"\/>/);
  assert.match(svg,/<feComposite in="shadeColor" in2="shadeMask" operator="in" result="innerShade"\/>/);
  assert.match(svg,/<feOffset in="SourceAlpha" dx="-0.35" dy="-0.45" result="lightOffset"\/>/);
  assert.match(svg,/<feComposite in="SourceAlpha" in2="lightBlur" operator="out" result="lightMask"\/>/);
  assert.match(svg,/<feComposite in="lightColor" in2="lightMask" operator="in" result="innerLight"\/>/);
  assert.match(svg,/<feMerge><feMergeNode in="SourceGraphic"\/><feMergeNode in="innerShade"\/><feMergeNode in="innerLight"\/><\/feMerge>/);
  assert.match(svg,new RegExp('<g filter="url\\(#'+id+'\\)">'));assert.doesNotMatch(svg,/https?:|<feDropShadow|<image|<use/);
 }
 assert.equal([...html.matchAll(/id="nav-engraved-/g)].length,3);
});
test('glyph graphite contrast, no outer shadow, dark/high-contrast native shape fallback and geometry unaffected',()=>{
 assert.match(capsule,/\.bottom-nav-button svg\{width:23px;height:23px\}/);
 assert.match(capsule,/\.bottom-nav-button svg\{stroke-width:1.5;color:#545b65\}/);
 assert.match(capsule,/#nav-contacts svg circle\{fill:none\}/);
 assert.match(capsule,/#nav-calls svg path\{fill:none;stroke-width:1.5\}/);
 assert.doesNotMatch(capsule,/drop-shadow\(/);
 assert.match(capsule,/:root\[data-theme="dark"\] \.bottom-nav-button svg\{color:#dce2e9\}/);
 assert.match(capsule,/@media\(forced-colors:active\)[\s\S]*?\.bottom-nav-button svg>g\[filter\]\{filter:none\}/);
 assert.match(capsule,/\.bottom-nav-button:focus-visible\{outline:2px solid var\(--link\)/);
 assert.match(capsule,/\.nav-unread\{top:-2px;left:auto;right:1px/);
 // Base contrast at the darkest porcelain / brightest dark gradients.
 const lum=h=>{const f=i=>{const v=parseInt(h.slice(i,i+2),16)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;};return .2126*f(0)+.7152*f(2)+.0722*f(4);};
 for(const [a,b] of [['545b65','e8eaee'],['dce2e9','37393e']])assert.ok((Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05)>4.5);
});

test('no slit between folder and list; stable filter strip above every folder, with real DOM order',()=>{
 assert.match(css,/#sidebar.home-tabs-visible \.home-tab-toolbar\{margin-bottom:0;padding-bottom:8px;background:linear-gradient\(to top,var\(--panel\) 0 8px,transparent 8px\)\}/);
 assert.doesNotMatch(css,/#sidebar.home-tabs-visible.home-nonpersonal[^}]*margin-bottom:5px/);
 assert.match(css,/#sidebar.home-tabs-visible \.home-chat-tab\[aria-pressed="true"\][\s\S]*?background:var\(--panel\)/);
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 assert.match(app,/if\(visible&&toolbar&&sidebar&&toolbar.parentNode===sidebar&&filters.parentNode===sidebar&&filters.nextElementSibling!==toolbar\)sidebar.insertBefore\(filters,toolbar\)/);
 assert.doesNotMatch(app,/sidebar.insertBefore\(filters,toolbar.nextElementSibling\)/);
});
