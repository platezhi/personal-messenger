import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const png=readFileSync(new URL('../public/composer-clay-defined-v2.png',import.meta.url));
const preload=app.slice(app.indexOf('/* composer-clay-preload */'),app.indexOf('/* end composer-clay-preload */'));
const exact=css.slice(css.indexOf('/* Original supplied composer discs'),css.indexOf('/* Minimal, coherent action language'));
function fixture(w,h,decode){
 const root={dataset:{}};let instance;
 class FakeImage{constructor(){instance=this;this.naturalWidth=w;this.naturalHeight=h;if(decode)this.decode=decode;}}
 vm.runInNewContext(preload,{document:{documentElement:root},Image:FakeImage,Promise});return {root,instance};
}
test('user supplied sprite is real 432x144 RGBA PNG; preload validates dimensions and decode',async()=>{
 assert.equal(png.subarray(1,4).toString(),'PNG');assert.equal(png.readUInt32BE(16),432);assert.equal(png.readUInt32BE(20),144);assert.equal(png[25],6);
 let f=fixture(432,144,()=>Promise.resolve());assert.equal(f.instance.src,'/composer-clay-defined-v2.png');assert.equal(f.root.dataset.composerClayReady,undefined);f.instance.onload();await new Promise(r=>setImmediate(r));assert.equal(f.root.dataset.composerClayReady,'true');
 f=fixture(1,1);f.instance.onload();assert.equal(f.root.dataset.composerClayReady,undefined);
 f=fixture(432,144,()=>Promise.reject(Error('decode failed')));f.instance.onload();await new Promise(r=>setImmediate(r));assert.equal(f.root.dataset.composerClayReady,undefined);
 f=fixture(432,144);f.instance.onerror();assert.equal(f.root.dataset.composerClayReady,undefined);
});
test('same exact reference buttons in all three composers, no recording selector, forced colors fallback',()=>{
 assert.match(exact,/@media\(forced-colors:none\)/);assert.match(exact,/#composer:not\(\.recording\)>:is\(#attach-media,\.send\)/);assert.match(exact,/\.ai-chat-compose>:is\(\.ai-chat-plus,\.ai-chat-attach,\.ai-chat-send\)/);assert.match(exact,/\.group-chat-compose>\.group-chat-send/);assert.match(exact,/background-size:300% 100%!important/);assert.match(exact,/background-position:0% 50%!important/);assert.match(exact,/background-position:50% 50%!important/);assert.match(exact,/background-position:100% 50%!important/);assert.match(exact,/:disabled\{opacity:\.88;box-shadow:none!important\}/);assert.doesNotMatch(exact,/#record-send|#voice-record|display:none/);
});

test('record and attachment send reuse only decoded sprite with native fallback',()=>{const deep=css.slice(css.indexOf('/* SourceAlpha interior filter'));assert.match(deep,/@media\(forced-colors:none\)/);assert.match(deep,/data-composer-clay-ready=\"true\".*#record-send/);assert.match(deep,/background-position:100% 50%!important/);assert.doesNotMatch(deep,/display:none/);});
