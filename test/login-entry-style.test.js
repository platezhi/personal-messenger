import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const entry=css.slice(css.indexOf('/* Entry pages use the same local mascot'));
test('login/setup reuse the exact existing molded mascot and keep native fallback',()=>{
 const mascot=css.match(/--mascot-3d:url\(data:image\/webp;base64,([^)]+)\)/);
 assert.ok(mascot);assert.equal(Buffer.from(mascot[1],'base64').subarray(8,12).toString(),'WEBP');
 assert.match(entry,/\.login-card>\.logo\.brand-cloud\{[\s\S]*?background-image:var\(--mascot-3d\)/);
 assert.match(entry,/\.login-card>\.logo\.brand-cloud \.brand-cloud-svg\{visibility:hidden\}/);
 assert.match(entry,/@media\(forced-colors:active\)[\s\S]*\.brand-cloud-svg\{visibility:visible\}/);
 assert.equal((html.match(/<section id="(?:login|setup)" class="login"/g)||[]).length,2);
 assert.match(css,/\.logo\.invite-cloud,\.empty \.logo\.big\.brand-cloud\{background-image:var\(--mascot-3d\)/);
});
test('entry primary, invitation/help, onboarding preserve text/handlers and 44px native touch targets',()=>{
 assert.match(entry,/\.login-card form>button\.primary,\.invite-onboarding \.onboard-primary\{[\s\S]*min-height:48px/);
 assert.match(entry,/background:var\(--entry-primary-surface\);color:#fff;box-shadow:var\(--entry-primary-shadow\)/);
 assert.match(entry,/\.login-card>button:is\(\.secondary,\.older\),\.invite-onboarding \.onboard-text-action\{[\s\S]*min-height:44px/);
 assert.match(entry,/background:var\(--deep-disc\);color:var\(--deep-ink\);box-shadow:var\(--deep-shadow\)/);
 assert.match(entry,/\.invite-onboarding \.onboard-choice\{[\s\S]*min-height:86px/);
 assert.match(entry,/:disabled\{opacity:\.55;box-shadow:none;cursor:default\}/);
 assert.match(entry,/:focus-visible\{\s*outline:2px solid var\(--link\)/);
 assert.match(html,/<form id="login-form"><label for="key">Личный ключ<\/label><input id="key" type="password" autocomplete="current-password" required/);
 assert.match(html,/<button class="primary">Войти<\/button><\/form>/);
 assert.match(html,/<button class="primary">Продолжить<\/button><\/form>/);
 assert.match(app,/const loginAboutButton=btn\(uiText\('Как это работает'\),showAbout,'older'\)/);
 assert.match(app,/const loginInviteButton=btn\(uiText\('У меня есть приглашение'\),\(\)=>invitationEntry\(true\),'secondary'\)/);
 assert.match(app,/\$\('login-form'\)\.onsubmit=e=>\{e.preventDefault\(\);\$\('login-error'\)\.textContent='';login\(\$\('key'\)\.value.trim\(\)\);\}/);
});
test('entry layout stays scrollable for mobile landscape/keyboard without fixed clipping or new viewport logic',()=>{
 assert.match(entry,/\.login\{\s*min-height:100dvh;min-height:var\(--app-vh,100dvh\);height:auto/);
 assert.match(entry,/env\(safe-area-inset-top,0px\)/);assert.match(entry,/env\(safe-area-inset-bottom,0px\)/);
 assert.match(entry,/\.login-card form>input\{[^}]*min-height:48px;font-size:16px/);
 assert.match(entry,/@media\(max-height:540px\)\{[\s\S]*\.login\{align-items:start/);
 // Only the 1px accessible label is clipped; the surrounding layout must not be.
 assert.doesNotMatch(entry.replace(/#login-form>label\[for="key"\]\{[^}]+\}/,''),/overflow:hidden|position:fixed|height:100vh/);
 assert.match(app,/window.addEventListener\('orientationchange',settleViewport/);
 assert.match(entry,/@media\(hover:hover\) and \(pointer:fine\)/);
});

test('login-only duplicate copy is removed from layout while its key label stays accessible',()=>{
 const login=html.match(/<section id="login" class="login">[\s\S]*?<\/section>/)[0];
 assert.match(login,/<h1>Связь<\/h1><p>Твой личный сервер сообщений\.<\/p>/);
 assert.match(login,/<label for="key">Личный ключ<\/label><input id="key" type="password" autocomplete="current-password" required placeholder="Ключ OWNER_KEY"/);
 assert.match(entry,/#login \.login-card>h1\+p:not\(\.error\)\{display:none\}/);
 const label=entry.match(/#login-form>label\[for="key"\]\{([^}]+)\}/)[1];
 assert.match(label,/position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden/);
 assert.match(label,/clip:rect\(0,0,0,0\);clip-path:inset\(50%\);white-space:nowrap;border:0/);
 assert.doesNotMatch(label,/display:none|visibility:hidden/);
 assert.match(login,/<p id="login-error" class="error" role="alert">/);
});
