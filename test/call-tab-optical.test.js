import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const button=id=>html.match(new RegExp('<button id="'+id+'"[^>]*>[\\s\\S]*?</button>'))?.[0]||'';
const pathD=s=>s.match(/<path[^>]* d="([^"]+)"/)?.[1];
test('Calls tab centers actual phone ink, same contour and shared filled phone across header and nav',()=>{
 const tab=button('nav-calls'),audio=button('chat-call-audio'),video=button('chat-call-video');
 assert.match(tab,/<svg width="23" height="23" viewBox="0 0 24 24"/);
 assert.match(tab,/stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/);
 const t=tab.match(/<path transform="translate\(([-.0-9]+) ([-.0-9]+)\)"/);
 assert.ok(t);const [dx,dy]=t.slice(1).map(Number);
 // Inkscape alpha-weighted raster measurement of the unchanged 24x24 path
 // at 480x480: centroid (11.8228,13.1309), stroke extent 2.0..22.95/2.05..22.9.
 assert.ok(Math.abs(11.8228+dx-12)<0.1);assert.ok(Math.abs(13.1309+dy-12)<0.1);
 assert.ok(2+dx>0&&22.95+dx<24&&2.05+dy>0&&22.9+dy<24);
 assert.equal(pathD(tab),pathD(audio));assert.match(audio,/<svg width="19" height="19" viewBox="0 0 24 24"/);assert.match(audio,/transform="translate\(0.2 -1.1\)"/);assert.match(audio,/fill="currentColor" stroke-width="1.35"/);assert.doesNotMatch(video,/transform=/);
 for(const id of ['nav-contacts','nav-chats']){const b=button(id);assert.match(b,/<svg width="23" height="23" viewBox="0 0 24 24"/);assert.doesNotMatch(b,/transform=/);}
 assert.match(css,/\.bottom-nav\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}/);
 assert.match(css,/\.bottom-nav-button svg\{width:23px;height:23px\}/);
});
