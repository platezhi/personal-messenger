import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const button=id=>html.match(new RegExp('<button id="'+id+'"[^>]*>[\\s\\S]*?</button>'))?.[0]||'';
const pathD=s=>s.match(/<path[^>]* d="([^"]+)"/)?.[1];
test('Calls tab centers actual phone ink, same contour and shared outline phone across header and nav',()=>{
 const tab=button('nav-calls'),audio=button('chat-call-audio'),video=button('chat-call-video');
 assert.match(tab,/<svg width="23" height="23" viewBox="0 0 24 24"/);
 assert.match(tab,/stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/);
 const t=tab.match(/<path transform="translate\(([-.0-9]+) ([-.0-9]+)\)"/);
 assert.ok(t);const [dx,dy]=t.slice(1).map(Number);
 // Inkscape alpha-weighted raster measurement of the unchanged 24x24 path
 // at 480x480: centroid (11.7978,13.1059), stroke extent 2.05..22.85/2.1..22.8.
 assert.ok(Math.abs(11.7978+dx-12)<0.1);assert.ok(Math.abs(13.1059+dy-12)<0.1);
 assert.ok(2.05+dx>0&&22.85+dx<24&&2.1+dy>0&&22.8+dy<24);
 assert.equal(pathD(tab),pathD(audio));assert.match(tab,/fill="none" stroke-width="1.5"/);assert.match(audio,/<svg width="19" height="19" viewBox="0 0 24 24"/);assert.match(audio,/transform="translate\(0.2 -1.1\)"/);assert.match(audio,/fill="none" stroke-width="1.5"/);assert.doesNotMatch(video,/transform=/);
 for(const id of ['nav-contacts','nav-chats']){const b=button(id);assert.match(b,/<svg width="23" height="23" viewBox="0 0 24 24"/);assert.doesNotMatch(b,/transform=/);}
 assert.match(css,/\.bottom-nav\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}/);
 assert.match(css,/\.bottom-nav-button svg\{width:23px;height:23px\}/);
});

test('call camera and telephone use equal contour stroke with the same inherited ink, material and accessible actions',()=>{
 const audio=button('chat-call-audio'),video=button('chat-call-video');
 assert.match(audio,/<path fill="none" stroke-width="1.5"/);
 assert.match(video,/<rect [^>]+stroke-width="1.5"\/><path [^>]+stroke-width="1.5"\/>/);
 for(const b of [audio,video]){assert.match(b,/stroke="currentColor"/);assert.match(b,/<svg width="19" height="19"/);assert.match(b,/aria-label="[^"]+"/);}
 assert.match(css,/\.chat-call-actions\{border:0;padding:0;gap:0;background:var\(--deep-disc\);color:var\(--deep-ink\)/);
 assert.match(css,/\.chat-call-actions button\{height:44px;width:44px;min-height:44px;min-width:44px;background:transparent;border:0;color:inherit\}/);
 assert.match(css,/\.chat-call-actions svg\{width:22px;height:22px\}/);
 assert.match(css,/#nav-calls svg path\{fill:none;stroke-width:1.5\}/); // exact same normalized thin contour
 assert.match(css,/#chat \.chat-call-actions[^}]+color:#545b65/);
 assert.match(css,/:root\[data-theme="dark"\] #chat \.chat-call-actions[^}]+color:#dce2e9/);
});
