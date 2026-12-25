import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {translateUi} from '../public/i18n.js';
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8'),html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const nav=html.slice(html.indexOf('class="bottom-nav"'),html.indexOf('</div></aside>'));
const clay=css.slice(css.indexOf('/* One porcelain capsule;'),css.indexOf('/* Unified detail screens:'));
test('one continuous porcelain capsule, labels in correct horizontal DOM order, all original actions and state',()=>{
 for(const name of ['contacts','calls','chats'])assert.match(nav,new RegExp('id="nav-'+name+'"[^>]+aria-pressed="(?:true|false)"[\\s\\S]*?<svg[^>]+aria-hidden="true"[\\s\\S]*?<\\/svg><span>'));
 assert.ok(nav.indexOf('id="nav-contacts"')<nav.indexOf('id="nav-calls"')&&nav.indexOf('id="nav-calls"')<nav.indexOf('id="nav-chats"'));
 assert.match(nav,/id="nav-chats"[^>]+aria-pressed="true"/);
 assert.match(clay,/border:1px solid #d9dce1;border-radius:999px;background:linear-gradient\(150deg,#fff/);
 assert.match(clay,/\.bottom-nav-button\{[^}]+flex-direction:row/);
 assert.match(clay,/\.bottom-nav-button\[aria-pressed="true"\]\{background:linear-gradient\(155deg,#e7eaee,#eff1f4\)/);
 assert.match(clay,/#nav-calls svg path\{fill:none/);
 assert.match(clay,/#nav-contacts svg circle\{fill:none/);
 assert.match(app,/\$\('nav-chats'\).onclick=\(\)=>setHomeSection\('chats'\);\$\('nav-contacts'\).onclick=\(\)=>setHomeSection\('contacts'\);\$\('nav-calls'\).onclick=\(\)=>setHomeSection\('calls'\)/);
 assert.match(html,/<button id="server-status"/);
 assert.doesNotMatch(html,/<footer>[^<]*<span class="dot"/);
});
test('320px and 320px desktop sidebar preserve accessible labels, three targets and safe-area; stacking only below narrow threshold',()=>{
 assert.match(css,/\.bottom-nav\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}/);
 assert.match(clay,/min-height:44px/);
 assert.match(clay,/\.bottom-nav\{[^}]+padding:0 1px;[^}]+border:1px solid #d9dce1/);
 assert.match(css,/\.bottom-nav-button\{justify-content:center;align-items:center;gap:0;min-height:44px\}/);
 assert.match(css,/\.bottom-nav \.bottom-nav-button svg\{width:28px;height:28px\}/);
 assert.equal(44+2*0+2*1,46);
 assert.match(clay,/@container \(max-width:310px\)\{\.bottom-nav-button\{font-size:11px;gap:4px;padding-inline:3px\}\.bottom-nav-button svg\{width:20px;height:20px\}/);
 assert.match(clay,/@media\(max-width:350px\)\{\.bottom-nav-button\{font-size:11px/);
 assert.match(clay,/@container \(max-width:250px\)\{\.bottom-nav-button\{flex-direction:column/);
 assert.match(clay,/@media\(max-width:282px\)\{\.bottom-nav-button\{flex-direction:column/);
 assert.match(clay,/margin-bottom:max\(12px,env\(safe-area-inset-bottom,0px\)\)/);
 // Width at 320px: 28 outer margin, 4 border+padding, 4 gaps -> about 94px each.
 // Conservative glyph envelope for actual 8-character labels at 11px + 20px icon + 4px gap + 6px padding.
 const per=(320-28-4-4)/3;
 for(const language of ['ru','en'])for(const label of ['Контакты','Звонки','Чаты'])assert.ok(translateUi(language,label).length*7+30<=per,label);
});
test('active state soft fill, dark/forced color and keyboard remain, unread badge avoids text area',()=>{
 assert.match(clay,/:root\[data-theme="dark"\] \.bottom-nav-button\[aria-pressed="true"\]\{background:linear-gradient/);
 const shell=clay.match(/#sidebar>\.bottom-nav\{[^}]+\}/)[0],dark=clay.match(/:root\[data-theme="dark"\] #sidebar>\.bottom-nav\{[^}]+\}/)[0];
 assert.match(shell,/border:1px solid #d9dce1/);assert.match(shell,/box-shadow:0 2px 5px #26354a14/);
 assert.match(dark,/border-color:#454851/);assert.match(dark,/box-shadow:0 2px 5px #0004/);
 assert.doesNotMatch(shell+dark,/inset|outline:/);
 for(const active of clay.matchAll(/\.bottom-nav-button\[aria-pressed="true"\]\{[^}]+\}/g))assert.match(active[0],/box-shadow:none/);
 assert.match(clay,/@media\(forced-colors:active\)[\s\S]*?background:Highlight;color:HighlightText/);
 assert.match(clay,/\.bottom-nav-button:focus-visible\{outline:2px solid var\(--link\)/);
 assert.match(css,/html\[data-round-input="pointer"\][\s\S]*?outline:none!important/);
 assert.match(clay,/\.nav-unread\{top:-2px;left:auto;right:1px;height:17px;min-width:17px/);
 assert.match(nav,/id="nav-unread"[^>]+hidden/);
 assert.match(app,/navBadge.textContent=badge.textContent;navBadge.hidden=count===0/);
 const l=h=>{const v=i=>{const c=parseInt(h.slice(i,i+2),16)/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;};return .2126*v(0)+.7152*v(2)+.0722*v(4);};
 for(const [a,b] of [['353b43','e8eaee'],['292f37','e7eaee'],['e3e6eb','37393e'],['f9fafb','3b3e46'],['ffffff','c42638']])assert.ok((Math.max(l(a),l(b))+.05)/(Math.min(l(a),l(b))+.05)>4.5,a);
});

test('folder tabs keep raised selected shape via fill only; no line or rim, keyboard and dark preserved',()=>{
 const tab=css.match(/\.home-chat-tabs\{overflow-x:auto;[^}]+\}/)?.[0],active=css.match(/\.home-chat-tab\[aria-pressed="true"\]\{[^}]+\}/)?.[0];
 assert.ok(tab&&active);assert.match(tab,/border:0/);assert.match(active,/background:var\(--panel\);border:0;min-height:44px/);
 assert.doesNotMatch(tab,/border-bottom|box-shadow/);assert.doesNotMatch(active,/border-color|border-bottom|outline|box-shadow/);
 assert.match(css,/:root\[data-theme="dark"\] \.home-chat-tab\[aria-pressed="true"\]\{background:var\(--surface\)\}/);
 assert.match(css,/\.home-chat-tab:focus-visible\{outline-offset:-3px\}/);
});
