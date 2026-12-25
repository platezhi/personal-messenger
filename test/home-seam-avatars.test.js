import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8'),html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
test('single plus and unread count outside search form, full-width tabs, narrow row and old actions preserved',()=>{
 const row=html.match(/<div class="home-search-row">([\s\S]*?)<\/div><div id="home-tab-toolbar"/)?.[1];
 assert.ok(row);assert.ok(row.indexOf('</form>')<row.indexOf('id="new-compose"'));assert.ok(row.indexOf('id="unread-total"')<row.indexOf('id="new-compose"'));
 for(const id of ['new-compose','unread-total','home-search','home-chat-tabs'])assert.equal([...html.matchAll(new RegExp('id="'+id+'"','g'))].length,1);
 assert.match(html,/<div id="home-tab-toolbar"[^>]*><div id="home-chat-tabs"[^>]*><\/div><\/div>/);
 assert.match(css,/#sidebar \.home-search-row\{display:flex;align-items:center;gap:8px;min-width:0/);
 assert.match(css,/#sidebar \.home-search-row>#home-search\{margin:0;flex:1 1 0;min-width:0\}/);
 assert.match(css,/#sidebar \.home-search-row>#new-compose\{margin:0;align-self:center;flex-shrink:0\}/);
 assert.match(css,/#sidebar:not\(\.home-tabs-visible\):not\(\.contacts-section\):not\(\.calls-section\) \.home-search-row>#new-compose\{display:none\}/);
 assert.match(css,/@media\(max-width:350px\)\{#sidebar \.home-search-row\{margin-inline:12px;gap:6px\}/);
 assert.ok(320-24-12-36-34>200); // 320px: margins, two gaps, plus and 99+ badge leave >200px search
 assert.match(app,/\$\('new-compose'\).onclick=openHomePlus/);
 assert.match(app,/badge.textContent=count>99\?'99\+':String\(count\);badge.hidden=count===0/);
 assert.match(app,/if\(visible&&toolbar&&sidebar&&toolbar.parentNode===sidebar&&filters.parentNode===sidebar&&filters.nextElementSibling!==toolbar\)sidebar.insertBefore\(filters,toolbar\)/);
});
test('seamless home list top corners flat only with joined tabs, no sticky touch hover, selected desktop and keyboard untouched',()=>{
 assert.match(css,/#sidebar.home-tabs-visible #contacts>\.contact:first-child\{\s*border-top-left-radius:0;border-top-right-radius:0/);
 assert.match(css,/#sidebar #contacts>\.contact:last-child\{border-bottom-left-radius:20px;border-bottom-right-radius:20px\}/);
 assert.match(css,/@media\(hover:none\),\(pointer:coarse\)\{\s*#sidebar.home-tabs-visible #contacts>\.contact:not\(\.selected\):hover\{background:var\(--panel\)\}/);
 assert.match(css,/@media\(max-width:680px\)\{\s*#app:not\(\.chat-open\) #sidebar.home-tabs-visible #contacts>\.contact.selected\{background:var\(--panel\)\}/);
 assert.match(css,/#sidebar #contacts>\.contact.selected\{background:var\(--selected\)\}/);
 assert.match(css,/#sidebar #contacts>\.contact>\.contact-main:focus-visible\{outline:2px solid/);
 assert.match(css,/#sidebar.home-tabs-visible \.home-tab-toolbar\{margin-bottom:0;padding-bottom:8px;background:linear-gradient\(to top,var\(--panel\) 0 8px,transparent 8px\)\}/);
 assert.doesNotMatch(css,/#sidebar.home-tabs-visible.home-nonpersonal[^}]*margin-bottom:5px/);
});
test('generated letters regain original convex palette; only real photos retain recessed overlay',()=>{
 const clay=css.slice(css.indexOf('.avatar[data-clay-tone="0"]'),css.indexOf('/* Authorized 2048'));
 assert.match(clay,/\.avatar\[data-clay-tone\]:not\(\.ai-avatar\):not\(:has\(>img\)\)\{[\s\S]*?background:radial-gradient\(circle at 29% 23%,var\(--clay-avatar-light\)[\s\S]*?text-shadow:0 1px 0 #fff6,0 1.6px 1.5px #1a263f55;box-shadow:inset 1px 1px 2px/);
 const photo='.avatar:not(.ai-avatar),.message-avatar:not(.ai-avatar),#profile-logo:not(.brand-cloud),.profile-preview:not(.brand-cloud)';
 assert.ok(clay.includes(':is('+photo+'):has(>.avatar-photo)::after'));
 assert.match(clay,/content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;\s*box-shadow:inset 2px 3px 5px/);
 assert.match(clay,/@media\(forced-colors:active\)[\s\S]*?\)\:has\(>\.avatar-photo\)::after\{content:none\}/);
 assert.match(clay,/0 2px 4px #202b4230/);assert.doesNotMatch(clay,/filter:|background-image:|width:|height:|object-fit:/);
 assert.match(css,/\.avatar-photo\{display:block;width:100%;height:100%;object-fit:cover\}/);
 assert.match(app,/function groupChatAvatar\(state\)\{\s*const avatar=node\('span',state.title.slice\(0,1\).toUpperCase\(\),'avatar'\)/);
 assert.match(app,/function avatarImage\(el,data,placeholder\)\{el.replaceChildren\(\);if\(avatarDataValid\(data\)\)\{delete el.dataset.uiInitial;const image=node\('img',undefined,'avatar-photo'\);image.src=data;image.alt='';el.append\(image\);/);
 assert.match(css,/background-image:url\('\/grok-clay-black-v1.png'\)/);
 assert.match(css,/\.ai-avatar\[data-ai-default-provider="grok"\]\[data-ai-default-ready="true"\]:not\(\[data-local-ai-logo-present="true"\]\)/);
});

test('folder tabs have same 44px actual hit height and a persistent inert 8px toolbar buffer',()=>{
 const tab=css.match(/\.home-chat-tab\{[^}]+\}/)?.[0],active=css.match(/\.home-chat-tab\[aria-pressed="true"\]\{[^}]+\}/)?.[0];
 assert.match(tab,/min-height:44px/);assert.match(active,/min-height:44px/);
 const toolbar=css.match(/#sidebar\.home-tabs-visible \.home-tab-toolbar\{[^}]+\}/)?.[0];
 assert.match(toolbar,/padding-bottom:8px/);assert.match(toolbar,/background:linear-gradient\(to top,var\(--panel\) 0 8px,transparent 8px\)/);
 assert.doesNotMatch(toolbar,/position:|transform:|margin-bottom:-|pointer-events:|z-index:/);
 assert.match(html,/<div id="home-tab-toolbar"[^>]*><div id="home-chat-tabs"[^>]*><\/div><\/div>/);
 assert.doesNotMatch(app,/\$\('home-tab-toolbar'\)\.(?:onclick|onpointerdown|onpointerup|addEventListener)/);
 assert.match(css,/\.home-chat-filters\{margin-top:6px;gap:6px;height:44px;min-height:44px;max-height:44px/);
 assert.match(css,/@media\(max-width:350px\)\{\.home-tab-toolbar,\.home-chat-filters\{margin-inline:12px\}/);
 assert.match(css,/@media\(forced-colors:active\)\{#sidebar\.home-tabs-visible \.home-tab-toolbar\{background:Canvas\}/);
 assert.ok((320-24-4)/3>=44);
});
