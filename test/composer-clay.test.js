import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8'),app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const style=css.slice(css.indexOf('/* Composer only:'),css.indexOf('/* End flat composer. */'));
test('flat composer uses native actions across chats, groups and AI, without new geometry',()=>{
 assert.match(style,/#composer:not\(\.recording\)>:is\(#attach-media,#record-mode,#voice-record\),\s*#composer:not\(\.recording\)>\.send,/);
 assert.match(style,/#modal \.ai-chat-compose>:is\(\.ai-chat-plus,\.ai-chat-attach,\.ai-chat-send\)/);
 assert.match(style,/#modal \.group-chat-compose>\.group-chat-send/);
 assert.match(style,/--compose-tool-bg:#eef0f2;--compose-tool-ink:#545b65;--compose-send-bg:#17181a;--compose-send-ink:#fff/);
 assert.match(style,/color:var\(--compose-tool-ink\);background:var\(--compose-tool-bg\);border-color:transparent;box-shadow:none;text-shadow:none;border-radius:50%/);
 assert.match(style,/color:var\(--compose-send-ink\);background:var\(--compose-send-bg\)/);
 assert.match(style,/svg\{stroke-width:2;filter:none;opacity:1\}/);
 assert.match(style,/svg>g\[filter\]\{filter:none\}/);
 assert.doesNotMatch(style.replace(/svg\{display:block;flex:none;width:20px;height:20px\}/,""),/#new-compose|background-image|radial-gradient|inset|drop-shadow|(?:^|[;{]\s*)(?:min-)?(?:width|height):|padding:|margin:|transform:/);
 assert.match(css,/#composer \.media-tool,#composer \.send,#composer.recording #voice-record\{flex:0 0 42px;width:42px;height:42px/);
 assert.match(css,/\.ai-chat-compose \.ai-chat-icon,\.ai-chat-compose \.ai-chat-send\{width:42px;height:42px/);
 assert.match(css,/#modal \.group-chat-send\{flex:0 0 42px;width:42px;height:42px/);
 assert.match(css,/#composer.recording #message,#composer.recording #attach-media,#composer.recording #voice-record,#composer.recording #record-mode,#composer.recording \.send\{display:none\}/);
});
test('native disabled and visual blank state distinct, recording and send guards untouched',()=>{
 assert.match(style,/\.group-chat-send:disabled\{\s*color:var\(--compose-disabled-ink\);background:var\(--compose-disabled-bg\);opacity:1;box-shadow:none/);
 assert.match(style,/#composer:not\(\.recording\):has\(>#message:placeholder-shown\)>\.send/);
 assert.match(style,/\.group-chat-compose:has\(>\.group-chat-field:placeholder-shown\)>\.group-chat-send/);
 assert.match(app,/send.disabled=!usable\|\|loading\|\|attachmentLoading\|\|!!attachmentIssue\|\|!field.value.trim\(\)/);
 assert.match(app,/if\(!text\|\|busy\|\|!c\|\|inlineRecord\|\|recordUpload\?\.contact===c\)return/);
 assert.match(app,/if\(!text.trim\(\)\|\|sendChecking\|\|!groupsMvpCurrent\(epoch,screen\)\|\|!groupsMvpOpen\(\)\)return/);
 assert.match(app,/form.querySelector\('\.send'\).disabled=true/);
});
test('flat neutral controls contrast in both themes; dark and high contrast fallback and aria remain',()=>{
 const contrast=(a,b)=>{const l=h=>{const v=i=>{const c=parseInt(h.slice(i,i+2),16)/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;};return .2126*v(0)+.7152*v(2)+.0722*v(4);};return (Math.max(l(a),l(b))+.05)/(Math.min(l(a),l(b))+.05);};
 for(const [fg,bg] of [['545b65','eef0f2'],['ffffff','17181a'],['5c636b','e1e4e8'],['dce2e9','34363a'],['1a1b1d','f1f2f4'],['b8bec7','3e4147']])assert.ok(contrast(fg,bg)>4.5);
 assert.match(style,/:root\[data-theme="dark"\]\{--compose-tool-bg:#34363a/);
 assert.match(style,/@media\(forced-colors:active\)[\s\S]*?color:ButtonText;background:ButtonFace/);
 assert.match(css,/html\[data-round-input="pointer"\][\s\S]*?outline:none!important/);
 assert.match(css,/button:focus-visible,input:focus-visible,/);
 assert.match(html,/id="attach-media"[^>]*aria-label=/);assert.match(html,/class="send" aria-label=/);
 assert.match(app,/plus.setAttribute\('aria-label',uiText\('Выбрать файл для анализа'\)\)/);assert.doesNotMatch(app,/attach.setAttribute\('aria-label',uiText\('Выбрать файл для анализа'\)\)/);
 assert.match(app,/send.setAttribute\('aria-label',uiText\('Отправить'\)\)/);
});

test('direct active send palette cannot be overridden by the neutral tool :is() ID specificity; overlength group is neutral',()=>{
 const neutral=style.slice(style.indexOf('#composer:not(.recording)>:is('),style.indexOf('color:var(--compose-tool-ink);background:var(--compose-tool-bg)'));
 assert.match(neutral,/#composer:not\(\.recording\)>:is\(#attach-media,#record-mode,#voice-record\),\s*#composer:not\(\.recording\)>\.send,/);
 assert.doesNotMatch(neutral,/:is\([^)]*\.send[^)]*\)/);
 const active=style.slice(style.indexOf('color:var(--compose-tool-ink);background:var(--compose-tool-bg)'),style.indexOf('color:var(--compose-send-ink);background:var(--compose-send-bg)'));
 assert.match(active,/#composer:not\(\.recording\)>\.send,/);
 assert.match(style,/#composer:not\(\.recording\)>\.send:disabled,#composer.recording #record-send:disabled,[^}]+\{color:var\(--compose-tool-ink\);background:var\(--compose-tool-bg\)/);
 assert.match(css,/\.group-chat-send\[aria-disabled="true"\]\{color:var\(--compose-tool-ink\);background:var\(--compose-tool-bg\);opacity:1\}/);
});
