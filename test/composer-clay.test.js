import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8'),app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const style=css.slice(css.indexOf('/* Composer only:'),css.indexOf('/* End clay composer. */'));
test('clay composer button appearance is scoped to existing plus/attach/send; no hit-area or recording changes',()=>{
 assert.match(style,/#composer:not\(\.recording\)>:is\(#attach-media,\.send\)/);
 assert.match(style,/#modal \.ai-chat-compose>:is\(\.ai-chat-plus,\.ai-chat-attach,\.ai-chat-send\)/);
 assert.match(style,/#modal \.group-chat-compose>\.group-chat-send/);
 assert.match(style,/background:radial-gradient\(circle at 29% 23%,#fbfdff/);
 assert.match(style,/background:radial-gradient\(circle at 29% 23%,#fdfdfd/);
 assert.match(style,/border-color:transparent;box-shadow:0 2px 4px/);
 assert.doesNotMatch(style,/#record-send|#record-mode|#voice-record|#new-compose|background-image|(?:^|[;{]\s*)(?:min-)?(?:width|height):|border-radius:|padding:|margin:|transform:/);
 assert.match(css,/#composer \.media-tool,#composer \.send,#composer.recording #voice-record\{flex:0 0 42px;width:42px;height:42px/);
 assert.match(css,/\.ai-chat-compose \.ai-chat-icon,\.ai-chat-compose \.ai-chat-send\{width:42px;height:42px/);
 assert.match(css,/#modal \.group-chat-send\{flex:0 0 42px;width:42px;height:42px/);
 assert.match(css,/#composer.recording #message,#composer.recording #attach-media,#composer.recording #voice-record,#composer.recording #record-mode,#composer.recording \.send\{display:none\}/);
});
test('native disabled and visual blank state distinct, recording and send guards untouched',()=>{
 assert.match(style,/\.group-chat-send:disabled\{\s*color:#5c636d;background:#e1e5eb;opacity:1;box-shadow:none/);
 assert.match(style,/#composer:not\(\.recording\):has\(>#message:placeholder-shown\)>\.send/);
 assert.match(style,/\.group-chat-compose:has\(>\.group-chat-field:placeholder-shown\)>\.group-chat-send/);
 assert.match(app,/send.disabled=!usable\|\|loading\|\|attachmentLoading\|\|!!attachmentIssue\|\|!field.value.trim\(\)/);
 assert.match(app,/if\(!text\|\|busy\|\|!c\|\|inlineRecord\|\|recordUpload\?\.contact===c\)return/);
 assert.match(app,/if\(!text.trim\(\)\|\|sendChecking\|\|!groupsMvpCurrent\(epoch,screen\)\|\|!groupsMvpOpen\(\)\)return/);
 assert.match(app,/form.querySelector\('\.send'\).disabled=true/);
});
test('enabled graphite glyphs contrast on shaded light discs; dark and high contrast fallback and aria remain',()=>{
 const contrast=(a,b)=>{const l=h=>{const v=i=>{const c=parseInt(h.slice(i,i+2),16)/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;};return .2126*v(0)+.7152*v(2)+.0722*v(4);};return (l(b)+.05)/(l(a)+.05);};
 for(const [fg,bg] of [['46515f','c6d1df'],['41464e','c5cad1'],['5c636d','e1e5eb'],['303740','a1a8b2']])assert.ok(contrast(fg,bg)>4.5);
 assert.match(style,/:root\[data-theme="dark"\] #composer:not\(\.recording\)/);
 assert.match(style,/@media\(forced-colors:active\)[\s\S]*?color:ButtonText;background:ButtonFace/);
 assert.match(css,/html\[data-round-input="pointer"\][\s\S]*?outline:none!important/);
 assert.match(css,/button:focus-visible,input:focus-visible,/);
 assert.match(html,/id="attach-media"[^>]*aria-label=/);assert.match(html,/class="send" aria-label=/);
 assert.match(app,/plus.setAttribute\('aria-label',uiText\('Создать файл'\)\)/);assert.match(app,/attach.setAttribute\('aria-label',uiText\('Выбрать файл для анализа'\)\)/);
 assert.match(app,/send.setAttribute\('aria-label',uiText\('Отправить'\)\)/);
});
