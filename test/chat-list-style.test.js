import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const block=css.slice(css.indexOf('/* Both home lists: inset grouped lists'),css.indexOf('/* Contact directory'));
test('both home lists use one visually contiguous rounded group without exterior outline',()=>{
 assert.match(block,/#sidebar #contacts>\.contact\{[^}]*margin:0;[^}]*border-radius:0;[^}]*background:var\(--panel\)/);
 assert.match(block,/background:var\(--panel\);border:0/);
 assert.doesNotMatch(block,/border-(?:inline|top|bottom):1px solid/);
 assert.match(block,/\.contact:first-child\{[^}]*border-top-left-radius:20px;[^}]*border-top-right-radius:20px/);
 assert.match(block,/\.contact:last-child\{[^}]*border-bottom-left-radius:20px;[^}]*border-bottom-right-radius:20px/);
 assert.match(block,/\.contact\+\.contact::before\{[^}]*height:1px;inset-inline:0;[^}]*background:var\(--line\);pointer-events:none/);
 assert.match(block,/\.contact.selected\{background:var\(--selected\)/);
 assert.match(block,/\.contact-main:focus-visible\{outline:2px solid var\(--link\)/);
 assert.ok(block.split('\n').filter(l=>l.trim().startsWith('#sidebar')).every(l=>l.includes('#sidebar #contacts')));
});
test('chat avatars enlarge to 50px including fixed flex-basis; narrow phones retain 48px and long names can wrap',()=>{
 assert.match(block,/--chat-list-avatar:50px/);assert.match(block,/@media\(max-width:350px\)\{\s*#sidebar #contacts\{--chat-list-avatar:48px/);
 assert.match(block,/\.contact-main>\.avatar\{width:var\(--chat-list-avatar\);height:var\(--chat-list-avatar\);flex:0 0 var\(--chat-list-avatar\)/);
 assert.match(block,/\.desc strong\{[^}]*-webkit-line-clamp:2;white-space:normal;overflow-wrap:anywhere/);
 assert.match(block,/\.desc small\{white-space:normal;overflow-wrap:anywhere/);
 const rows=app.slice(app.indexOf('function renderContacts()'),app.indexOf('function select(',app.indexOf('function renderContacts()')));
 assert.match(rows,/if\(isChats&&c.unread\)/);assert.match(rows,/b.onclick=\(\)=>isChats\?select\(c,true\):showContactProfile\(c\)/);
});

test("contact directory has slightly smaller avatars and rows",()=>{assert.match(css,/#sidebar\.contacts-section #contacts\{--chat-list-avatar:42px/);assert.match(css,/#sidebar\.contacts-section #contacts>\.contact>\.contact-main\{min-height:60px/);});
