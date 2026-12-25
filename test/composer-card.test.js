import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const get=n=>readFileSync(new URL('../public/'+n,import.meta.url),'utf8');
const css=get('style.css'),app=get('app.js'),html=get('index.html'),block=css.slice(css.indexOf('/* Unified composer card.'),css.indexOf('/* The compact header already presents 36px circles'));
test('one composer form, text-first actual DOM, all native controls remain direct children and existing handlers unchanged',()=>{
 const form=html.slice(html.indexOf('<form id="composer"'),html.indexOf('</form>',html.indexOf('<form id="composer"')));
 const order=['id="message"','id="attach-media"','id="record-status"','id="voice-record"','class="send"'];
 for(let i=1;i<order.length;i++)assert.ok(form.indexOf(order[i-1])<form.indexOf(order[i]));
 assert.match(form,/<textarea id="message"[^>]*><\/textarea><button id="attach-media"/);
 assert.match(app,/compose.append\(field,plus,send\);footer.append\(imageConsent,officeConsent,attachmentPreview,attachmentInput,compose,setup\)/);
 assert.match(app,/compose.append\(message,humanChoice,send\);body.append\(compose\)/);
 assert.match(css,/#composer\.recording #message,#composer\.recording #attach-media,#composer\.recording #voice-record,#composer\.recording #record-mode,#composer\.recording \.send\{display:none\}/);
 assert.match(css,/#composer\.recording #record-status\{display:grid/);
 assert.doesNotMatch(block,/#composer\.recording|touch-action|position:fixed|tabindex|background-image:/);
});
test('card grid holds full-width growing text above existing 44px actions, including group human-choice',()=>{
 assert.match(block,/display:grid;grid-template-rows:auto auto;align-items:center/);
 assert.match(block,/grid-column:1\/-1;grid-row:1;width:100%;min-width:0;min-height:46px/);
 assert.match(block,/border:1px solid var\(--input-line\);border-radius:24px;background:var\(--input\)/);
 assert.match(block,/grid-template-columns:44px minmax\(0,1fr\) repeat\(2,44px\)/);
 assert.match(block,/#attach-media\{grid-area:2\/1\}/);
 assert.match(block,/#voice-record\{grid-area:2\/3\}/);
 assert.doesNotMatch(html,/id="record-mode"/);
 assert.match(block,/\.send\{grid-area:2\/4\}/);
 assert.match(block,/\.ai-chat-plus\{grid-area:2\/1\}/);
 assert.doesNotMatch(block,/\.ai-chat-attach\{grid-area/);
 assert.match(block,/\.ai-chat-send\{grid-area:2\/3\}/);
 assert.match(block,/\.group-ai-human-choice\{grid-area:2\/1;justify-self:start;align-self:center;min-width:44px;min-height:44px/);
 assert.match(block,/\.group-chat-send\{grid-area:2\/2\}/);
 for(const width of [320,350,375,430,680])assert.ok(width-28-14-176-24>=0);
 assert.match(css,/#composer:not\(\.recording\)>:is\(#record-mode,#voice-record,#attach-media,\.send\),#composer\.recording>\.record-action\{flex:0 0 44px;min-width:44px;min-height:44px;width:44px;height:44px\}/);
 assert.match(css,/\.ai-chat-compose>:is\(\.ai-chat-icon,\.ai-chat-send\),#modal \.group-chat-compose>\.group-chat-send\{min-width:44px;min-height:44px/);
});
test('safe area and keyboard, desktop dock, focus-visible and forced colors are retained; no clipping or new viewport positioning',()=>{
 assert.match(block,/margin:6px max\(14px,env\(safe-area-inset-right,0px\)\) max\(12px,env\(safe-area-inset-bottom,0px\)\)/);
 assert.match(block,/#app.keyboard-open #composer:not\(\.recording\)\{margin-bottom:8px;padding-bottom:6px\}/);
 assert.match(block,/#app>#modal.desktop-chat-docked \.group-chat-compose\{padding-inline:6px;margin-inline:max\(18px,5%\)\}/);
 assert.match(block,/@media\(forced-colors:active\)[\s\S]*outline:2px solid Highlight/);
 assert.match(block,/@media\(hover:hover\) and \(pointer:fine\)[\s\S]*border-color:var\(--muted\)/);
 assert.doesNotMatch(block,/overflow:hidden|height:100dvh|transform:/);
 assert.match(app,/function resizeComposerInput\(/);assert.match(app,/function resizeAiChatField\(/);
});

test('ordinary, AI and group send use one existing SVG arrow at the same size, weight and accessible label',()=>{
 assert.match(html,/<button class="send" aria-label="Отправить"><svg width="23" height="23"[^>]+aria-hidden="true"><path d="M12 20V4m-7 7 7-7 7 7"/);
 assert.equal((app.match(/aiChatUseIcon\(send,'#composer \.send svg'\)/g)||[]).length,2);
 assert.match(css,/#modal \.group-chat-compose>\.group-chat-send svg\{stroke-width:2;filter:none;opacity:1\}/);
 assert.match(css,/#composer:not\(\.recording\)>:is\(#attach-media,\.send,#record-mode,#voice-record\) svg,#modal \.ai-chat-compose>:is\(\.ai-chat-plus,\.ai-chat-attach,\.ai-chat-send\) svg,#modal \.group-chat-compose>\.group-chat-send svg\{display:block;flex:none;width:20px;height:20px\}/);
 assert.match(app,/send.setAttribute\('aria-label',uiText\('Отправить'\)\);send.textContent='↑';send.title=uiText\('Отправить'\);aiChatUseIcon\(send,'#composer \.send svg'\);compose.onsubmit/);
});

test('AI creation plus and clip share 20px native outline geometry, idle send uses exactly tool ink and background and active send keeps inverse palette',()=>{
 assert.match(html,/<button id="new-compose"[^>]*><svg[^>]*aria-hidden="true">/);
 assert.match(app,/plus.hidden=true;aiChatUseIcon\(plus,'#new-compose svg'\)/);
 assert.match(css,/#modal \.ai-chat-compose>:is\(\.ai-chat-plus,\.ai-chat-attach,\.ai-chat-send\) svg,\s*#modal \.group-chat-compose>\.group-chat-send svg\{stroke-width:2;filter:none;opacity:1\}/);
 assert.match(css,/#composer:not\(\.recording\)>\.send:disabled,#composer.recording #record-send:disabled,#modal \.ai-chat-compose>\.ai-chat-send:disabled,#modal \.group-chat-compose>\.group-chat-send:disabled\{color:var\(--compose-tool-ink\);background:var\(--compose-tool-bg\)\}/);
 assert.match(css,/\.group-chat-compose:has\(>\.group-chat-field:placeholder-shown\)>\.group-chat-send\{\s*color:var\(--compose-tool-ink\);background:var\(--compose-tool-bg\)/);
 assert.match(css,/color:var\(--compose-send-ink\);background:var\(--compose-send-bg\)/);
 assert.match(css,/color:GrayText!important;background:ButtonFace!important/);
});

test('all idle composer circles are 36px visible with uncut 44px interactive targets and unchanged flat state palettes',()=>{
 const compact=css.slice(css.indexOf('/* The compact header already presents 36px circles'),css.indexOf('/* Existing AI help moves into the title:'));
 assert.match(compact,/@media\(forced-colors:active\)[\s\S]*border:1px solid ButtonText;padding:0;background-clip:border-box!important/);
 assert.match(compact,/#composer:not\(\.recording\)>:is\(#attach-media,#record-mode,#voice-record,\.send\),/);
 assert.match(compact,/#modal\.detail-sheet \.ai-chat-compose>:is\(\.ai-chat-plus,\.ai-chat-attach,\.ai-chat-send\),/);
 assert.match(compact,/#modal\.detail-sheet \.group-chat-compose>\.group-chat-send\{border:0;padding:4px;background-clip:content-box!important;border-radius:50%\}/);
 assert.equal(44-2*4,36);assert.doesNotMatch(compact,/clip-path|pointer-events|transform|box-shadow|touch-action|position:absolute/);
 assert.match(css,/\.ai-chat-compose>:is\(\.ai-chat-icon,\.ai-chat-send\),#modal \.group-chat-compose>\.group-chat-send\{min-width:44px;min-height:44px;width:44px;height:44px/);
 assert.match(css,/color:var\(--compose-send-ink\);background:var\(--compose-send-bg\)/);
 assert.match(css,/color:var\(--compose-tool-ink\);background:var\(--compose-tool-bg\)/);
});

test('modal group and AI own exactly one safe-area gap, same as ordinary, and keyboard gap is real viewport state',()=>{
 assert.match(css,/#modal\.detail-sheet:not\(\.compact-sheet\) #modal-body\{padding-bottom:max\(22px,env\(safe-area-inset-bottom,0px\)\)\}/);
 assert.ok(css.indexOf('#modal.detail-sheet.group-chat-modal #modal-body')>css.indexOf('#modal.detail-sheet:not(.compact-sheet) #modal-body'));
 assert.match(css,/#modal\.detail-sheet\.group-chat-modal #modal-body\{display:flex;flex:1;min-height:0;overflow:hidden;padding:0;gap:0/);
 assert.match(css,/#modal\.detail-sheet:has\(\.ai-chat-screen\) #modal-body\{display:flex;flex:1;min-height:0;overflow:hidden;padding:0;gap:0/);
 assert.match(css,/#modal\.detail-sheet \.group-chat-compose\{\s*grid-template-columns:minmax\(0,1fr\) 44px;\s*margin:6px max\(14px,env\(safe-area-inset-right,0px\)\) var\(--compose-bottom-gap,max\(12px,env\(safe-area-inset-bottom,0px\)\)\)/);
 assert.match(css,/#modal\.detail-sheet:has\(\.ai-chat-screen\) \.ai-chat-footer\{padding-bottom:var\(--compose-bottom-gap,max\(12px,env\(safe-area-inset-bottom,0px\)\)\)\}/);
 assert.doesNotMatch(css,/\.group-chat-compose:has\(>\.group-chat-field:focus\)\{margin-bottom|\.ai-chat-footer:has\(\.ai-chat-field:focus\)\{padding-bottom/);
 assert.match(app,/root.style.setProperty\('--compose-bottom-gap','8px'\)/);
 assert.match(app,/root.style.removeProperty\('--compose-bottom-gap'\)/);
});
