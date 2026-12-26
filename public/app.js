import {createUiGlyph,markUiAvatarInitial,preloadUiAvatarAtlas,UI_NAV_RECESS,UI_ASSET_FILES} from './ui-assets.js?v=10';
import {initialLanguage,profileLanguage,saveLanguage,translateUi,translateServerError,translateAgentError,localeCode,staticShell} from './i18n.js?v=1.9.187-i18n1';
void preloadUiAvatarAtlas(document.documentElement);
/* composer-clay-preload */
(function preloadComposerClay(){
 const root=typeof document!=='undefined'?document.documentElement:null;
 if(!root?.dataset||typeof Image!=='function')return;
 const img=new Image();
 img.onload=()=>{if(img.naturalWidth===432&&img.naturalHeight===144){const ready=()=>{root.dataset.composerClayReady='true';};if(typeof img.decode==='function')Promise.resolve().then(()=>img.decode()).then(ready,()=>{});else ready();}};
 img.onerror=()=>{};
 img.src=typeof UI_ASSET_FILES!=='undefined'?UI_ASSET_FILES.composer:'/composer-clay-white-v7.png';
})();
/* end composer-clay-preload */

let uiLanguage=initialLanguage(localStorage);
const uiText=source=>translateUi(uiLanguage,source);
const uiLocale=()=>localeCode(uiLanguage);
const uiServerError=message=>translateServerError(uiLanguage,message);
const uiAgentError=detail=>translateAgentError(uiLanguage,detail);
const localizeShell=staticShell(document);
localizeShell(uiLanguage);
function settleProfileLanguage(existing){
 const next=profileLanguage(localStorage,existing);
 saveLanguage(localStorage,next);
 if(next===uiLanguage)return;
 uiLanguage=next;localizeShell(next);updateNavUnreadLabel();
 loginAboutButton.textContent=uiText('Как это работает');
 loginInviteButton.textContent=uiText('У меня есть приглашение');
 paintRecordMode();refreshInlineGptLabels();
}
const $=id=>document.getElementById(id);let receiverAvailable=false,receiverMutationBusy=0;let key='',me='',contacts=[],active=null,messages=[],more=false,lastSignature='',busy=false,toastTimer,refreshing=false;

const themeMedia=window.matchMedia('(prefers-color-scheme: dark)');
function getTheme(){try{const t=localStorage.getItem('svyaz-theme');return ['light','dark','system'].includes(t)?t:'light';}catch{return 'light';}}
function applyTheme(){const selected=getTheme(),dark=selected==='dark'||(selected==='system'&&themeMedia.matches);document.documentElement.dataset.theme=dark?'dark':'light';document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark?'#1d1d20':'#ffffff');document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.setAttribute('content',dark?'black-translucent':'default');}
function showThemeSettings(){const group=node('div',undefined,'theme-choices');for(const [value,label] of [['light',uiText('Светлая')],['dark',uiText('Тёмная')],['system',uiText('Системная')]]){const b=node('button',undefined,'theme-choice');b.type='button';b.setAttribute('aria-pressed',String(getTheme()===value));const sample=node('span',undefined,'theme-preview '+value);sample.setAttribute('aria-hidden','true');b.append(sample,node('span',label));b.onclick=()=>{try{localStorage.setItem('svyaz-theme',value);}catch{toast(uiText('Не удалось сохранить тему'));return;}applyTheme();showThemeSettings();};group.append(b);}modal(uiText('Оформление'),node('p',uiText('Выбери тему для своего устройства. У собеседников оформление не изменится.')),group,btn(uiText('Готово'),()=>modalBack(),'primary'));}
applyTheme();if(themeMedia.addEventListener)themeMedia.addEventListener('change',applyTheme);else themeMedia.addListener?.(applyTheme);
// Session-only message cache; never persisted to localStorage.
const chatCache=new Map(),chatFetches=new Map();let contactRenderSig='',homeSection='chats',chatEpoch=0;
const CHAT_PAGE=60,CHAT_CATCHUP_PAGES=5;
function chatTag(c){return [c?.history_revision||0,c?.e2ee_secure||0,c?.e2ee_local||'',c?.e2ee_remote||'',c?.peer||''].join(':');}
function saveChatCache(contact,entry){chatCache.delete(contact);chatCache.set(contact,entry);if(typeof agentCheckTick==='function')agentCheckTick();while(chatCache.size>12){const first=chatCache.keys().next().value;if(first===active){const item=chatCache.get(first);chatCache.delete(first);chatCache.set(first,item);continue;}chatCache.delete(first);}}
function clearChatCache(){chatEpoch++;chatCache.clear();chatFetches.clear();contactRenderSig='';}
const chatBefore=(a,b)=>a.created<b.created||(a.created===b.created&&a.id<b.id);
function currentChatTag(contact){const c=contacts.find(x=>x.id===contact);return c?.peer?chatTag(c):null;}
function chatCacheEntry(contact,tag){const entry=chatCache.get(contact);return entry?.tag===tag?entry:null;}
function commitChatCache(contact,entry){if(contact!==active&&entry.items.length>400)entry={...entry,items:entry.items.slice(-400),more:true};saveChatCache(contact,entry);return entry;}
async function readChatPage(contact,limit,before=null){
 const path='messages?contact='+encodeURIComponent(contact)+'&limit='+limit+(before?'&before='+before.created+'&beforeId='+encodeURIComponent(before.id):'');
 const d=await api(path),rows=d.messages;
 // A cursor must advance strictly on (created,id). Never hide a failed or stalled page as end of history.
 if(!Array.isArray(rows)||typeof d.more!=='boolean'||(!rows.length&&d.more)||rows.some((m,i)=>(i>0&&!chatBefore(rows[i-1],m))||(before&&!chatBefore(m,before))))throw Error(uiText('Не удалось последовательно загрузить переписку. Повтори попытку.'));
 return d;
}
function runChatFetch(contact,kind,fn){
 const tag=currentChatTag(contact);if(tag===null)return Promise.resolve(null);
 const sessionKey=key,epoch=chatEpoch,previous=chatFetches.get(contact);
 if(previous?.tag===tag&&previous.sessionKey===sessionKey&&previous.epoch===epoch)return previous.promise;
 const job={tag,sessionKey,epoch,kind};
 const isCurrent=()=>key===sessionKey&&chatEpoch===epoch&&chatFetches.get(contact)===job&&currentChatTag(contact)===tag;
 job.promise=Promise.resolve().then(()=>fn(tag,isCurrent)).finally(()=>{if(chatFetches.get(contact)===job)chatFetches.delete(contact);});
 chatFetches.set(contact,job);return job.promise;
}
function fetchCachedChat(contact){return runChatFetch(contact,'latest',async(tag,isCurrent)=>{
 if(!isCurrent())return null;
 const latest=await readChatPage(contact,CHAT_PAGE);if(!isCurrent())return null;
 const rawSig=JSON.stringify(latest.messages),prev=chatCacheEntry(contact,tag);
 if(prev?.rawSig===rawSig&&!prev.items.some(m=>m.e2eeDisplay==='unavailable'))return prev;
 // Only reuse older cached rows after proving overlap with a contiguous range of server pages.
 // If more than the bounded catch-up fits in one refresh, retain the newest contiguous range
 // and expose the missing older range through the existing "Загрузить предыдущие" control.
 const known=new Map((prev?.items||[]).map(m=>[m.id,m.created]));
 const overlaps=rows=>rows.some(m=>known.get(m.id)===m.created);
 let page=latest,raw=latest.messages,overlap=overlaps(raw),pages=1;
 while(known.size&&!overlap&&page.more&&raw.length&&pages<CHAT_CATCHUP_PAGES){
  page=await readChatPage(contact,CHAT_PAGE,raw[0]);if(!isCurrent())return null;
  raw=[...page.messages,...raw];overlap=overlaps(page.messages);pages++;
 }
 const decoded=await decorateE2eeMessages(contact,raw);if(!isCurrent())return null;
 const current=chatCacheEntry(contact,tag); // May have been trimmed/evicted while an inactive chat was loading.
 const oldest=raw[0];
 const fetched=new Map(raw.map(m=>[m.id,m.created]));
 const sharesBoundary=overlap&&current&&current.items.some(m=>fetched.get(m.id)===m.created);
 const prefix=sharesBoundary?current.items.filter(m=>chatBefore(m,oldest)):[];
 return commitChatCache(contact,{items:[...prefix,...decoded],more:prefix.length?current.more:page.more,rawSig,tag});
 });}
async function fetchOlderChat(contact){
 const sessionKey=key,epoch=chatEpoch,tag=currentChatTag(contact);
 if(tag===null)return null;
 const pending=chatFetches.get(contact);
 // A click during a polling refresh loads from its new oldest message (not from a stale snapshot).
 if(pending?.kind==='latest'&&pending.tag===tag&&pending.sessionKey===sessionKey&&pending.epoch===epoch)await pending.promise;
 if(key!==sessionKey||chatEpoch!==epoch||active!==contact||currentChatTag(contact)!==tag)return null;
 return runChatFetch(contact,'older',async(currentTag,isCurrent)=>{
  if(!isCurrent())return null;
  const prev=chatCacheEntry(contact,currentTag);if(!prev?.more||!prev.items.length)return prev;
  const cursor=prev.items[0],page=await readChatPage(contact,100,cursor);if(!isCurrent())return null;
  const decoded=await decorateE2eeMessages(contact,page.messages);if(!isCurrent())return null;
  const current=chatCacheEntry(contact,currentTag);
  // If the chat was trimmed/evicted, do not splice an older page onto a different boundary.
  if(!current||current.items[0]?.id!==cursor.id||current.items[0]?.created!==cursor.created)return null;
  return commitChatCache(contact,{...current,items:[...decoded,...current.items],more:page.more});
 });
}
async function prefetchChats(){const sessionKey=key;for(const c of contacts.filter(c=>c.peer).slice(0,2)){if(key!==sessionKey||document.hidden)break;if(c.id===active||chatCache.has(c.id))continue;try{await fetchCachedChat(c.id);}catch{}}}
const deployUrl='https://deploy.workers.cloudflare.com/?url=https://github.com/platezhi/personal-messenger';
const pendingKey='svyaz-pending-invitation';
const id=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
async function api(path,body,timeoutMs=body===undefined?15000:0){
 const apiSession=syncSession,controller=timeoutMs>0?new AbortController():null,timer=controller?setTimeout(()=>controller.abort(),timeoutMs):null;
 try{const res=await fetch('/api/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',signal:controller?.signal});let d;try{d=await res.json();}catch{throw Error(uiText('Сервер недоступен'));}if(!res.ok){const e=Error((d?.diagnostic?uiAgentError(d):uiServerError(d.error))||uiText('Ошибка сервера'));e.status=res.status;throw e;}if(body!==undefined&&apiSession===syncSession)invalidateSyncMutation(path);return d;}finally{if(timer!==null)clearTimeout(timer);}
}

// E2EE v1: manually verified, one-device static ECDH keys. No forward secrecy.
const securePrefix='SVYAZ_E2EE1:';
const secureEncoder=new TextEncoder();
const e2eePublicFormat=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{87}$/.test(s);
function secureB64(bytes){return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
function secureUnb64(s){return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));}
function parseSecureEnvelope(body){if(typeof body!=='string'||!body.startsWith(securePrefix)||body.length>23000)return null;try{const e=JSON.parse(body.slice(securePrefix.length));if(!e||Object.keys(e).sort().join(',')!=='cipher,from,iv,to,v'||e.v!==1||!e2eePublicFormat(e.from)||!e2eePublicFormat(e.to)||e.from===e.to||typeof e.iv!=='string'||!/^[A-Za-z0-9_-]{16}$/.test(e.iv)||typeof e.cipher!=='string'||!/^[A-Za-z0-9_-]{22,22000}$/.test(e.cipher))return null;return e;}catch{return null;}}
async function importE2eePublic(s){if(!e2eePublicFormat(s))throw Error(uiText('Некорректный открытый ключ'));const raw=secureUnb64(s);if(raw.length!==65||raw[0]!==4||secureB64(raw)!==s)throw Error(uiText('Некорректный открытый ключ'));return crypto.subtle.importKey('raw',raw,{name:'ECDH',namedCurve:'P-256'},false,[]);}
async function generateE2eeRecord(contact){const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveBits']);return {contact,publicKey:secureB64(await crypto.subtle.exportKey('raw',pair.publicKey)),privateKey:pair.privateKey,verified:[]};}
let secureDbPromise=null;
function openE2eeDb(){if(!globalThis.indexedDB)return Promise.reject(Error(uiText('На этом устройстве нет локального хранилища ключей')));if(!secureDbPromise)secureDbPromise=new Promise((resolve,reject)=>{const request=indexedDB.open('svyaz-e2ee-v1',1);request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains('keys'))request.result.createObjectStore('keys',{keyPath:'contact'});};request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();secureDbPromise=null;};resolve(db);};request.onerror=()=>{secureDbPromise=null;reject(request.error||Error(uiText('Нет доступа к ключам')));};request.onblocked=()=>{secureDbPromise=null;reject(Error(uiText('Закрой другие вкладки Связи и попробуй снова')));};});return secureDbPromise;}
async function readE2eeRecord(contact){const db=await openE2eeDb();return new Promise((resolve,reject)=>{const tx=db.transaction('keys','readonly'),req=tx.objectStore('keys').get(contact);req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>reject(req.error||Error(uiText('Не удалось прочесть ключ')));});}
async function createE2eeRecord(contact){const existing=await readE2eeRecord(contact);if(existing)return existing;const rec=await generateE2eeRecord(contact),db=await openE2eeDb();try{await new Promise((resolve,reject)=>{const tx=db.transaction('keys','readwrite');tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error||Error(uiText('Не удалось сохранить ключ')));tx.onabort=()=>reject(tx.error||Error(uiText('Не удалось сохранить ключ')));tx.objectStore('keys').add(rec);});return rec;}catch(e){const someone=await readE2eeRecord(contact);if(someone)return someone;throw e;}}
async function persistE2eePin(contact,local,remote){await importE2eePublic(remote);const db=await openE2eeDb();await new Promise((resolve,reject)=>{const tx=db.transaction('keys','readwrite');let invalid=false;tx.oncomplete=()=>invalid?reject(Error(uiText('Локальный ключ изменился'))):resolve();tx.onerror=()=>reject(tx.error||Error(uiText('Не удалось сохранить проверку')));tx.onabort=()=>reject(Error(uiText('Не удалось сохранить проверку')));const store=tx.objectStore('keys'),req=store.get(contact);req.onsuccess=()=>{const r=req.result;if(!r||r.publicKey!==local){invalid=true;return;}r.verified=[...new Set([...(r.verified||[]),remote])];store.put(r);};});}
const hasE2eePin=(record,remote)=>!!record&&Array.isArray(record.verified)&&record.verified.includes(remote);
async function e2eeSafetyCode(contact,local,remote){await importE2eePublic(local);await importE2eePublic(remote);if(local===remote)throw Error(uiText('Ключи совпадают, настройка небезопасна'));const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',secureEncoder.encode(JSON.stringify(['svyaz-safety-v1',contact,...[local,remote].sort()]))));return Array.from(digest.slice(0,16),x=>x.toString(16).padStart(2,'0')).join('').toUpperCase().match(/.{4}/g).join(' ');}
async function deriveE2eeKey(contact,record,remote){const other=await importE2eePublic(remote);const bits=await crypto.subtle.deriveBits({name:'ECDH',public:other},record.privateKey,256);const material=await crypto.subtle.importKey('raw',bits,'HKDF',false,['deriveKey']);return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:secureEncoder.encode('svyaz-e2ee-v1/'+contact),info:secureEncoder.encode(JSON.stringify(['aes-gcm',...[record.publicKey,remote].sort()]))},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}
function secureAad(contact,messageId,from,to){return secureEncoder.encode(JSON.stringify(['svyaz-e2ee-v1',contact,messageId,from,to]));}
async function encryptE2ee(contact,messageId,text,record,remote){if(!hasE2eePin(record,remote))throw Error(uiText('Сверь код ключей с собеседником'));if(typeof text!=='string'||!text.trim()||text.length>4000)throw Error(uiText('Введите сообщение до 4000 символов'));const iv=crypto.getRandomValues(new Uint8Array(12)),key=await deriveE2eeKey(contact,record,remote);const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:secureAad(contact,messageId,record.publicKey,remote),tagLength:128},key,secureEncoder.encode(text));return securePrefix+JSON.stringify({v:1,from:record.publicKey,to:remote,iv:secureB64(iv),cipher:secureB64(ciphertext)});}
async function decryptE2ee(contact,message,record,keyCache=null){const envelope=parseSecureEnvelope(message.body);if(!envelope)throw Error(uiText('Некорректный пакет'));if(!record)throw Error(uiText('Ключ устройства отсутствует'));const out=message.direction==='out',local=out?envelope.from:envelope.to,remote=out?envelope.to:envelope.from;if(local!==record.publicKey||!hasE2eePin(record,remote))throw Error(uiText('Ключ не подтверждён на этом устройстве'));let keyPromise=keyCache?.get(remote);if(!keyPromise){keyPromise=deriveE2eeKey(contact,record,remote);keyCache?.set(remote,keyPromise);}const key=await keyPromise,clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:secureUnb64(envelope.iv),additionalData:secureAad(contact,message.id,envelope.from,envelope.to),tagLength:128},key,secureUnb64(envelope.cipher));const text=new TextDecoder('utf-8',{fatal:true}).decode(clear);if(text.length>4000)throw Error(uiText('Некорректный размер'));return text;}
async function decorateE2eeMessages(contact,list){let record=null;if(list.some(m=>m.body?.startsWith(securePrefix)))try{record=await readE2eeRecord(contact);}catch{}const keyCache=new Map();return Promise.all(list.map(async m=>{if(!m.body?.startsWith(securePrefix))return m;try{return {...m,displayBody:await decryptE2ee(contact,m,record,keyCache),e2eeDisplay:'verified'};}catch{return {...m,displayBody:uiText('Зашифрованное сообщение недоступно: ключ не проверен, отсутствует или пакет повреждён.'),e2eeDisplay:'unavailable'};}}));}
// Attachment feature must call this first and abort on true or failure.
async function e2eeRequiresProtection(contact){const c=contacts.find(x=>x.id===contact);if(c?.e2ee_secure)return true;const record=await readE2eeRecord(contact);return !!record?.verified?.length;}
async function prepareE2eeText(contact,messageId,text){const c=contacts.find(x=>x.id===contact);let record=null;try{record=await readE2eeRecord(contact);}catch(e){if(c?.e2ee_secure||c?.e2ee_local||c?.e2ee_remote)throw Error(uiText('Нет доступа к локальному ключу. Открытый текст не будет отправлен'));}
 if(!c?.e2ee_secure&&!record?.verified?.length)return text;
 const st=await api('e2ee-state?contact='+encodeURIComponent(contact));if(!record||!st.local_confirmed||st.local_public!==record.publicKey||!hasE2eePin(record,st.remote_public))throw Error(uiText('Защищённый чат: ключи не проверены или изменились. Открой настройки шифрования.'));
 if(st.peer_status==='upgrade-needed'&&!st.legacy_allowed)throw Error(uiText('У собеседника старая версия. Открой настройки шифрования для выбора безопасной отправки.'));
 return encryptE2ee(contact,messageId,text,record,st.remote_public);}
function uiIcon(name,size=19){if(typeof createUiGlyph==='function'){const glyph=createUiGlyph(name==='search'?'shell.chat-search-toggle':'action.'+name,size);if(glyph)return glyph;}const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');for(const [k,v] of Object.entries({width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.9','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,String(v));const add=(tag,attrs)=>{const child=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))child.setAttribute(k,String(v));svg.append(child);};if(name==='lock'||name==='unlock'){add('rect',{x:5,y:10,width:14,height:11,rx:2});add('path',{d:name==='lock'?'M8 10V7a4 4 0 0 1 8 0v3M12 14v3':'M8 10V7a4 4 0 0 1 7.5-2M12 14v3'});}else if(name==='check')add('path',{d:'m5 12 4 4 10-10'});else if(name==='phone')add('path',{fill:'none','stroke-width':1.5,transform:'translate(0.2 -1.1)',d:'M22 16.9v3a2 2 0 0 1-2.18 2A19.8 19.8 0 0 1 3 5.18 2 2 0 0 1 5 3h3a2 2 0 0 1 2 1.72l.6 3a2 2 0 0 1-.57 1.75l-1.27 1.27a16 16 0 0 0 5.5 5.5l1.27-1.27a2 2 0 0 1 1.75-.57l3 .6A2 2 0 0 1 22 16.9z'});else if(name==='chat'){add('path',{d:'M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-3.7-.8L3 21l1.8-5.8A8.5 8.5 0 1 1 21 11.5z'});add('path',{d:'M8 10h8M8 14h5'});}else if(name==='video'){add('rect',{x:3,y:6,width:13,height:12,rx:3,'stroke-width':1.5});add('path',{d:'m16 10 5-3v10l-5-3','stroke-width':1.5});}else if(name==='search'){add('circle',{cx:10.5,cy:10.5,r:6.5});add('path',{d:'m16 16 5 5'});}else if(name==='pencil')add('path',{d:'m14 5 5 5M4 20l4-1 12-12a2 2 0 0 0-4-4L4 15z'});else if(name==='plus')add('path',{d:'M12 5v14M5 12h14'});else if(name==='close')add('path',{d:'m6 6 12 12M18 6 6 18'});else if(name==='back')add('path',{d:'m15 5-7 7 7 7'});else if(name==='info'){add('circle',{cx:12,cy:12,r:9});add('path',{d:'M12 11v6m0-10v.1'});}return svg;}
function drawLock(button,verified){const icon=verified?'lock':'unlock';if(button.dataset.lockIcon===icon)return;button.dataset.lockIcon=icon;button.replaceChildren(uiIcon(icon));}
let e2eeHeaderCheck;
function readinessLabel(st){
 if(st.peer_ready)return uiText('Ключи подтверждены обеими сторонами');
 if(st.peer_status==='upgrade-needed')return st.legacy_allowed?uiText('Старый сервер: только шифротекст, взаимная готовность неизвестна'):uiText('Собеседнику нужно обновить сервер; взаимная готовность неизвестна');
 if(st.peer_status==='unreachable')return uiText('Собеседник недоступен; шифротекст ожидает доставки');
 return uiText('Ключи подтверждены здесь; ожидаем подтверждение собеседника');
}
async function headerE2eeStatus(c){
 const tag=[key,c.id,c.e2ee_local,c.e2ee_remote,c.e2ee_local_confirmed].join('/');
 if(!e2eeHeaderCheck||e2eeHeaderCheck.tag!==tag||Date.now()-e2eeHeaderCheck.when>=5000){e2eeHeaderCheck={tag,when:Date.now(),promise:api('e2ee-state?contact='+encodeURIComponent(c.id))};}
 return e2eeHeaderCheck.promise;
}
async function updateE2eeHeader(c){
 const b=$('e2ee-toggle');if(!c?.peer||c.archived){b.hidden=true;return;}const id=c.id,session=key;b.hidden=false;
 const stillCurrent=()=>active===id&&key===session&&contacts.some(x=>x.id===id&&x.e2ee_secure===c.e2ee_secure&&x.e2ee_local===c.e2ee_local&&x.e2ee_remote===c.e2ee_remote&&x.e2ee_local_confirmed===c.e2ee_local_confirmed);
 try{
  const record=await readE2eeRecord(id);if(!stillCurrent())return;
  let verified=false,title=uiText('Настроить шифрование');
  if(c.e2ee_secure||record?.verified?.length){
   title=uiText('Защищённый чат: требуется проверка ключей');
   if(c.e2ee_secure&&record?.publicKey===c.e2ee_local&&hasE2eePin(record,c.e2ee_remote)){
    const st=await headerE2eeStatus(c);if(!stillCurrent())return;
    if(st.local_confirmed&&st.local_public===record.publicKey&&hasE2eePin(record,st.remote_public)){verified=st.peer_ready===true;title=readinessLabel(st);}
   }
  }
  b.classList.toggle('verified',verified);drawLock(b,verified);b.title=title;b.setAttribute('aria-label',title);
 }catch{if(stillCurrent()){b.classList.remove('verified');drawLock(b,false);b.title=uiText('Защищённый чат: готовность ключей не подтверждена');b.setAttribute('aria-label',b.title);}}
}
async function showE2EE(contact=active,hint=''){if(!contact||!contacts.find(c=>c.id===contact)?.peer)return;modal(uiText('Шифрование'),node('p',uiText('Проверяем ключи…')));const title=uiText('Шифрование');try{const [record,st]=await Promise.all([readE2eeRecord(contact),api('e2ee-state?contact='+encodeURIComponent(contact))]);if(active!==contact||!$('modal').open||$('modal-title').textContent!==title)return;const items=[node('small',uiText('Экспериментальное сквозное шифрование текста. Ключ хранится только в этом браузере. Без независимого аудита; старые защищённые сообщения уязвимы при компрометации этого ключа. Код приложения должен быть доверенным.')),node('p',uiText('Смена устройства или очистка браузера могут лишить доступа к старым защищённым сообщениям. Старый открытый текст не становится зашифрованным. Неотправленные открытые сообщения после подтверждения больше не будут автоматически доставляться.'))];if(hint)items.push(node('p',hint));
 const announce=async replace=>{if(active!==contact)return;const r=await createE2eeRecord(contact);const response=await api('e2ee-announce',{contact,publicKey:r.publicKey,replace});const msg=response.peerSupported===false?uiText('Сервер собеседника пока не поддерживает шифрование. Пока не сверены ключи, сообщения обычные.'):response.peerSupported===null?uiText('Не удалось связаться с сервером собеседника. Повтори позже.'):uiText('Ключ передан. Собеседнику тоже нужно включить шифрование и сверить код.');await refresh();await showE2EE(contact,msg);};
 if(st.local_public&&record?.publicKey!==st.local_public){items.push(node('p',uiText('На сервере уже зарегистрирован ключ другого устройства. На этом устройстве старые защищённые сообщения недоступны.')),btn(uiText('Сменить ключ устройства'),()=>modal(uiText('Шифрование'),node('p',uiText('Собеседнику придётся заново сверить код. Старые сообщения на этом устройстве не восстановятся. Продолжить?')),btn(uiText('Да, сменить ключ'),()=>announce(true),'danger'),btn(uiText('Назад'),()=>showE2EE(contact))),'danger'));}
 else if(!record||!st.local_public){items.push(node('p',uiText('Чат ещё не зашифрован. Для начала создай локальный ключ. Оба собеседника должны выполнить настройку.')),btn(uiText('Создать и объявить ключ'),()=>announce(false),'primary'));}
 else if(!st.remote_public){items.push(node('p',uiText('Ожидаем ключ собеседника. Оба должны обновить приложение и открыть шифрование.')),btn(uiText('Проверить ключи'),()=>announce(false),'primary'));}
 else{
 const safety=await e2eeSafetyCode(contact,record.publicKey,st.remote_public),verified=hasE2eePin(record,st.remote_public)&&st.local_confirmed===true;
 items.push(node('p',verified?readinessLabel(st):uiText('Сверь код с собеседником независимо от этого чата, например лично или по звонку. Код должен совпасть у вас обоих.')),node('div',safety,'e2ee-code'));
 if(!verified){
  if(st.secure||record.verified?.length)items.push(node('p',uiText('Ключи изменились или не проверены. Новые открытые сообщения запрещены.'),'error'));
  items.push(btn(uiText('Коды совпали — подтвердить'),async()=>{if(active!==contact)return;const fresh=await api('e2ee-state?contact='+contact);if(fresh.local_public!==record.publicKey||fresh.remote_public!==st.remote_public)throw Error(uiText('Ключ изменился. Сверь новый код.'));await persistE2eePin(contact,record.publicKey,st.remote_public);const confirmed=await api('e2ee-confirm',{contact,local:record.publicKey,remote:st.remote_public});e2eeHeaderCheck=null;messages=[];lastSignature='';await refresh();await showE2EE(contact,readinessLabel(confirmed));},'primary'));
 }else{
  if(!st.peer_ready)items.push(node('small',uiText('Открытый текст запрещён. Зашифрованные сообщения останутся в очереди до подтверждения собеседника.')));
  if(st.peer_status==='upgrade-needed'&&!st.legacy_allowed){
   items.push(node('small',uiText('Старая версия не может подтвердить свою готовность. Лучше обновить её. Если это невозможно, можно разрешить только зашифрованную отправку: отметка доставки не доказывает, что собеседник сможет прочитать сообщение.')));
   items.push(btn(uiText('Разрешить шифротекст для старого сервера'),async()=>{if(active!==contact)return;await api('e2ee-legacy',{contact,local:record.publicKey,remote:st.remote_public,allow:true});e2eeHeaderCheck=null;await showE2EE(contact);},'secondary'));
  }
  if(st.legacy_allowed){items.push(node('small',uiText('Разрешена зашифрованная отправка старому серверу без подтверждённой взаимной готовности.')),btn(uiText('Отозвать разрешение старому серверу'),async()=>{if(active!==contact)return;await api('e2ee-legacy',{contact,local:record.publicKey,remote:st.remote_public,allow:false});e2eeHeaderCheck=null;await showE2EE(contact);},'secondary'));}
 }
 items.push(btn(uiText('Проверить ключи'),()=>{e2eeHeaderCheck=null;return announce(false);}));
 }
 modal(title,...items);}catch(e){if(active===contact&&$('modal').open&&$('modal-title').textContent===title)modal(title,node('p',e.message,'error'),btn(uiText('Повторить'),()=>showE2EE(contact),'primary'));}}
function matchLocalWords(body,q){const terms=q.toLocaleLowerCase('ru-RU').match(/[\p{L}\p{N}]+/gu)?.slice(0,10)||[];const words=body.toLocaleLowerCase('ru-RU').match(/[\p{L}\p{N}]+/gu)||[];return terms.length>0&&terms.every(t=>words.some(w=>w.startsWith(t)));}
async function privateChatSearch(contact,q,seq){const results=[];let before=null,beforeId=null,scanned=0,limited=false,unavailable=0;for(let page=0;page<20;page++){if(seq!==chatSearchSeq||active!==contact)return {results:[]};const d=await api('messages?contact='+encodeURIComponent(contact)+(before===null?'':'&before='+before+'&beforeId='+encodeURIComponent(beforeId)));if(!d.messages.length)break;const decorated=await decorateE2eeMessages(contact,d.messages);for(const m of decorated.slice().reverse()){scanned++;if(m.e2eeDisplay==='unavailable'){unavailable++;continue;}const body=m.displayBody??m.body;if(matchLocalWords(body,q)&&results.length<100)results.push({...m,body,contact});}if(results.length===100||page===19){limited=d.more||results.length===100;break;}if(!d.more)break;const oldest=d.messages[0];if(before===oldest.created&&beforeId===oldest.id)break;before=oldest.created;beforeId=oldest.id;}return {results,local:true,scanned,limited,unavailable};}
async function searchByProtection(contact,q,seq){const c=contacts.find(x=>x.id===contact);let protectedHere=!!c?.e2ee_secure||!!(c?.e2ee_local&&c?.e2ee_remote);try{protectedHere=protectedHere||await e2eeRequiresProtection(contact);}catch(e){if(protectedHere||c?.e2ee_local)throw Error(uiText('Поиск защищённого чата требует локальное хранилище ключей'));}if(protectedHere)return privateChatSearch(contact,q,seq);return api('search?contact='+encodeURIComponent(contact)+'&q='+encodeURIComponent(q));}

// Local notification preferences and unread badge. No message text leaves the local server for push.
let lastUnread=null,readBusy=false,pushReg=null,pushPublicKey=null,pushSubscription=null,pushEnabled=false,audioContext=null;
const pref=k=>localStorage.getItem('svyaz-'+k)!=='off';
function unlockSound(){if(!pref('sound'))return;try{const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return;if(!audioContext){audioContext=new Audio();audioContext.addEventListener?.('statechange',()=>syncCallCue());}if(audioContext.state==='suspended'||audioContext.state==='interrupted')void audioContext.resume().then(()=>syncCallCue()).catch(()=>{});else syncCallCue();}catch{}}
document.addEventListener('pointerdown',unlockSound,{passive:true});
document.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' ')unlockSound();});
// Safari may focus the first round control when a pointer opens a dialog. Suppress
// only pointer-origin rings across buttons/interactive rows; keyboard navigation restores focus-visible immediately.
function installRoundInputMode(doc){
 doc.addEventListener('pointerdown',()=>{doc.documentElement.dataset.roundInput='pointer';},{capture:true,passive:true});
 doc.addEventListener('keydown',()=>{delete doc.documentElement.dataset.roundInput;},{capture:true});
}
installRoundInputMode(document);
function signalIncoming(){if(pushEnabled)return;if(pref('vibration'))try{navigator.vibrate?.([120,70,120]);}catch{}if(pref('sound')&&audioContext?.state==='running'){try{const now=audioContext.currentTime;for(const [f,delay] of [[740,0],[940,.13]]){const o=audioContext.createOscillator(),g=audioContext.createGain();o.type='sine';o.frequency.value=f;g.gain.setValueAtTime(.0,now+delay);g.gain.linearRampToValueAtTime(.11,now+delay+.015);g.gain.exponentialRampToValueAtTime(.001,now+delay+.12);o.connect(g);g.connect(audioContext.destination);o.start(now+delay);o.stop(now+delay+.14);}}catch{}}}
function unreadTotal(){return contacts.reduce((n,c)=>n+(Number(c.unread)||0),0);}
function updateNavUnreadLabel(count=unreadTotal()){const nav=$('nav-chats');if(!nav)return;nav.setAttribute('aria-label',uiText('Чаты')+(count?' · '+uiText('Непрочитанных: ')+count:''));}
function updateUnread(announce=false){const count=unreadTotal();const badge=$('unread-total');badge.textContent=count>99?'99+':String(count);badge.hidden=count===0;const navBadge=$('nav-unread');if(navBadge){navBadge.textContent=badge.textContent;navBadge.hidden=count===0;}updateNavUnreadLabel(count);if(announce&&lastUnread!==null&&count>lastUnread&&!document.hidden)signalIncoming();lastUnread=count;try{const p=count?navigator.setAppBadge?.(count):navigator.clearAppBadge?.();p?.catch(()=>{});}catch{}}
let readScrollTimer=0;
function visibleIncomingIds(){const area=$('messages'),ids=new Set(messages.filter(m=>m.direction==='in'&&m.read_at==null&&m.e2eeDisplay!=='unavailable').map(m=>m.id));return homeVisibleUnreadRows(area,'data-message-id').filter(row=>ids.has(row.dataset.messageId)).map(row=>row.dataset.messageId).slice(0,200);}
async function markRead(){if(readBusy||!active||document.hidden||$('app').hidden||$('modal').open||$('chat').classList.contains('chat-search-open')||window.matchMedia('(max-width:680px)').matches&&!$('app').classList.contains('chat-open'))return;const id=active,c=contacts.find(x=>x.id===id);if(!c?.unread)return;const ids=visibleIncomingIds();if(!ids.length)return;const selected=new Set(ids),through=Math.max(0,...messages.filter(m=>selected.has(m.id)).map(m=>m.created));if(!through)return;readBusy=true;const sessionKey=key;try{const d=await api('read',{contact:id,through,messageIds:ids});if(key!==sessionKey)return;const fresh=contacts.find(x=>x.id===id);if(fresh){fresh.unread=d.unread;updateUnread();renderContacts();}const cached=chatCache.get(id);for(const m of cached?.items||[])if(selected.has(m.id)&&m.direction==='in'&&m.read_at==null)m.read_at=d.readAt||Date.now();if(active===id)for(const m of messages)if(selected.has(m.id)&&m.direction==='in'&&m.read_at==null)m.read_at=d.readAt||Date.now();}catch{}finally{readBusy=false;}}
function scheduleVisibleRead(){clearTimeout(readScrollTimer);readScrollTimer=setTimeout(()=>void markRead(),180);}
function readReceiptLabel(sent,read){const a=new Date(sent),b=new Date(read),same=a.toDateString()===b.toDateString();return b.toLocaleString(uiLocale(),same?{hour:'2-digit',minute:'2-digit'}:{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});}
function pushSupported(){return 'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;}
async function initPush(){if(!pushSupported())return;try{await navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'});pushReg=await navigator.serviceWorker.ready;void pushReg.update().catch(()=>{});pushSubscription=await pushReg.pushManager.getSubscription();pushEnabled=!!pushSubscription&&Notification.permission==='granted';}catch{}}
function publicKeyBytes(s){return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),x=>x.charCodeAt(0));}
async function disablePush(){if(!pushSubscription)return;const s=pushSubscription;try{await api('push-unsubscribe',{endpoint:s.endpoint});}catch{}try{await s.unsubscribe();}catch{}pushSubscription=null;pushEnabled=false;}
async function showNotifications(){
 const title=uiText('Уведомления');
 const sound=sheetSwitch(uiText('Звук'),pref('sound'),()=>{const on=!pref('sound');localStorage.setItem('svyaz-sound',on?'on':'off');sheetSwitchState(sound,on);if(on)unlockSound();else stopCallCue();});
 const vibration=sheetSwitch(uiText('Вибрация'),pref('vibration'),()=>{const on=!pref('vibration');localStorage.setItem('svyaz-vibration',on?'on':'off');sheetSwitchState(vibration,on);if(on)try{navigator.vibrate?.(100);}catch{}});
 const note=node('small',uiText('Звук и вибрация в открытом приложении зависят от браузера. Для фоновых уведомлений на iPhone открой «Связь» с экрана «Домой». Системные звуки настраиваются на телефоне.'),'sheet-note');
 const statusLine=node('small',uiText('Проверяем поддержку push…'),'sheet-note'),pushCard=sheetCard(node('h3',uiText('Фоновые уведомления'),'sheet-card-title'),statusLine);
 modal(title,sheetCard(sound,vibration),note,pushCard);
 if(!pushSupported()){statusLine.textContent=uiText('Этот браузер не поддерживает фоновые push. Открой установленное приложение с главного экрана.');return;}
 try{await initPush();if(!pushReg)throw Error(uiText('Не удалось подготовить уведомления'));const k=await api('push-key');pushPublicKey=k.publicKey;
 statusLine.textContent=pushEnabled?uiText('Push подключены на этом устройстве.'):uiText('Push выключены. Текст переписки в уведомления не передаётся.');
 const toggle=sheetSwitch(uiText('Push-уведомления'),pushEnabled,async()=>{if(pushEnabled){await disablePush();sheetSwitchState(toggle,false);statusLine.textContent=uiText('Push выключены.');return;}
 const permission=Notification.permission==='granted'?'granted':await Notification.requestPermission();if(permission!=='granted'){statusLine.textContent=uiText('Разреши уведомления в настройках устройства.');return;}
 let sub=await pushReg.pushManager.getSubscription();if(!sub)sub=await pushReg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:publicKeyBytes(pushPublicKey)});try{await api('push-subscribe',sub.toJSON());}catch(e){try{await sub.unsubscribe();}catch{}throw e;}
 pushSubscription=sub;pushEnabled=true;sheetSwitchState(toggle,true);statusLine.textContent=uiText('Push подключены на этом устройстве.');});
 if($('modal').open&&pushCard.isConnected)pushCard.insertBefore(toggle,statusLine);
 }catch(e){statusLine.textContent=e.message;}
}
function contactMatches(c,q){return (c.name||uiText('Приглашение')).toLocaleLowerCase('ru-RU').includes(q.trim().toLocaleLowerCase('ru-RU'));}
function filterHomeContacts(){$('clear-search').hidden=!$('home-search-input').value;renderContacts();}
function clearHomeSearch(){$('home-search-input').value='';filterHomeContacts();}
let chatSearchSeq=0,chatSearchTimer;
function clearChatSearch(){clearTimeout(chatSearchTimer);chatSearchSeq++;const input=$('chat-search-input');if(document.activeElement===input)input.blur();input.value='';$('chat-search-bar').hidden=true;$('chat-search-results').hidden=true;$('chat-search-results').replaceChildren();$('chat').classList.remove('chat-search-open','chat-searching');$('chat-search-toggle').setAttribute('aria-expanded','false');}
function toggleChatSearch(){if($('chat-search-bar').hidden&&contacts.find(c=>c.id===active)?.peer){if(typeof ordinaryHistoryPause==='function')ordinaryHistoryPause();$('chat-search-bar').hidden=false;$('chat').classList.add('chat-search-open');$('chat-search-toggle').setAttribute('aria-expanded','true');$('chat-search-input').focus();}else{clearChatSearch();void markRead();}}
function searchSnippet(body,q){const term=q.match(/[\p{L}\p{N}]+/u)?.[0]||q;const at=body.toLowerCase().indexOf(term.toLowerCase());const start=Math.max(0,at-60),end=Math.min(body.length,start+190);return (start?'…':'')+body.slice(start,end)+(end<body.length?'…':'');}
async function runChatSearch(q,seq,contact){const area=$('chat-search-results');try{const d=await searchByProtection(contact,q,seq);if(seq!==chatSearchSeq||active!==contact)return;area.replaceChildren();if(d.local)area.append(node('small',uiText('Поиск выполнен на устройстве. Проверено сообщений: ')+d.scanned+(d.unavailable?uiText('; недоступно: ')+d.unavailable:'')+(d.limited?uiText('; показаны последние совпадения в пределах 4000 сообщений.'):'') ,'search-count'));if(!d.results.length){area.append(node('p',uiText('В доступной истории ничего не найдено'),'pending'));return;}area.append(node('p',uiText('Найдено: ')+d.results.length+(d.results.length===100?uiText(' (последние 100)'):''),'search-count'));for(const m of d.results){if(m.contact!==contact)continue;const button=node('button',undefined,'home-search-result');button.type='button';const head=node('strong',m.direction==='out'?uiText('Ты'):(m.name||uiText('Собеседник')));const time=node('small',new Date(m.created).toLocaleString(uiLocale()));if(m.e2eeDisplay==='verified'){const indicator=node('span',undefined,'message-lock');indicator.title=uiText('Сообщение расшифровано проверенным ключом');indicator.setAttribute('aria-label',indicator.title);indicator.append(uiIcon('lock',13));time.append(' · ',indicator);}button.append(head,time,node('span',searchSnippet(m.body,q),'search-snippet'));button.onclick=()=>{modal(uiText('Найденное сообщение'),node('small',new Date(m.created).toLocaleString(uiLocale())),node('p',m.body,'full-search-message'),btn(uiText('Закрыть'),()=>modalBack(),'primary'));};area.append(button);}}catch(e){if(seq===chatSearchSeq&&active===contact)area.replaceChildren(node('p',e.message,'error'));}}
function scheduleChatSearch(immediate=false){clearTimeout(chatSearchTimer);const q=$('chat-search-input').value.trim(),seq=++chatSearchSeq,contact=active;if(!q||!contact){$('chat-search-results').hidden=true;$('chat').classList.remove('chat-searching');return;}$('chat-search-results').hidden=false;$('chat').classList.add('chat-searching');$('chat-search-results').replaceChildren(node('p',uiText('Ищем…'),'pending'));if(immediate)void runChatSearch(q,seq,contact);else chatSearchTimer=setTimeout(()=>void runChatSearch(q,seq,contact),350);}

// Only desktop-style primary input uses Enter to send; touch keyboards keep newline.
function composerEnter(e,composing,submit){
 if(e.key!=='Enter'||e.defaultPrevented||e.shiftKey||e.ctrlKey||e.altKey||e.metaKey||e.isComposing||composing||e.keyCode===229||!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches)return;
 e.preventDefault();if(!e.repeat)submit();
}
// Touch send: keep the active text field/keyboard in place until the native
// click. A blur on pointer-down can otherwise resize the visual viewport and
// move the button out from under the finger. Never send from a down/up event.
function installComposerSendFocus(button,field,composing=()=>false){
 if(!button?.addEventListener||!field)return;
 const keep=e=>{
  if(e.defaultPrevented||e.cancelable===false||e.button!==0||e.isPrimary===false||e.isComposing||composing()||button.disabled||button.getAttribute?.('aria-disabled')==='true'||field.disabled||field.readOnly||document.activeElement!==field)return;
  e.preventDefault();
 };
 button.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'||e.pointerType==='pen')keep(e);},{passive:false});
 // Older touch browsers may emit a compatibility mousedown before click.
 // Leave fine-pointer and keyboard navigation unchanged.
 button.addEventListener('mousedown',e=>{if(window.matchMedia?.('(hover: none) and (pointer: coarse)').matches)keep(e);},{passive:false});
}
// Measure the real textarea, using its current width/font (including wrapped lines).
// Only the input grows; the flex message list still owns the remaining viewport.
const composerMaxLines=6;
let composerResizeFrame=0,composerComposing=false;
function resizeComposerInput(){
 const field=$('message'),area=$('messages');if(!field||!field.getClientRects().length)return;
 const css=window.getComputedStyle(field),px=v=>Number.parseFloat(v)||0;
 const line=px(css.lineHeight)||Math.max(16,px(css.fontSize)*1.35),padding=px(css.paddingTop)+px(css.paddingBottom),border=px(css.borderTopWidth)+px(css.borderBottomWidth);
 const min=Math.ceil(Math.max(px(css.minHeight),line+padding+border));
 const vv=window.visualViewport,visible=vv&&Math.abs(vv.scale-1)<=.02&&vv.height>=100?vv.height:window.innerHeight;
 const cap=Math.max(min,Math.min(Math.ceil(line*composerMaxLines+padding+border),visible>0?Math.floor(visible*.42):Infinity));
 const before=field.offsetHeight,previousScroll=field.scrollTop;
 const near=area&&area.scrollHeight-area.clientHeight-area.scrollTop<120;
 field.style.overflowY='hidden';field.style.height=min+'px';
 const needed=Math.max(min,Math.ceil(field.scrollHeight+border)),target=field.value?Math.min(cap,needed):min;
 field.style.height=target+'px';
 field.style.overflowY=needed>target&&field.value?'auto':'hidden';
 if(field.style.overflowY==='auto'){
  field.scrollTop=document.activeElement===field&&field.selectionStart===field.value.length&&field.selectionEnd===field.value.length?field.scrollHeight:previousScroll;
 }else field.scrollTop=0;
 if(area&&near&&field.offsetHeight!==before)area.scrollTop=area.scrollHeight;
}
function queueComposerResize(){
 if(composerResizeFrame)return;
 composerResizeFrame=requestAnimationFrame(()=>{composerResizeFrame=0;resizeComposerInput();});
}
// Ordinary text drafts are session-memory only, bound to the exact contact and peer.
let ordinaryDraftEpoch=0,ordinaryDraftSerial=0,ordinaryIdentity=null,ordinarySending=null;
const ordinaryDrafts=new Map();
function ordinaryPeer(contact){return contacts.find(c=>c.id===contact&&c.peer&&!c.archived)?.peer||null;}
function ordinaryCurrent(identity){return !!identity&&identity.epoch===ordinaryDraftEpoch&&identity.session===key&&ordinaryPeer(identity.contact)===identity.peer;}
function ordinarySame(a,b){return !!a&&!!b&&a.contact===b.contact&&a.peer===b.peer&&a.epoch===b.epoch&&a.session===b.session;}
function ordinaryRecord(identity,text,retry=null){const row={identity,text,revision:++ordinaryDraftSerial,retry};ordinaryDrafts.set(identity.contact,row);return row;}
function ordinaryRemember(){
 if(!ordinaryCurrent(ordinaryIdentity)||active!==ordinaryIdentity.contact)return;
 const text=$('message').value,row=ordinaryDrafts.get(ordinaryIdentity.contact);
 if(!row||!ordinarySame(row.identity,ordinaryIdentity)||row.text!==text)ordinaryRecord(ordinaryIdentity,text);
}
function ordinarySelect(c){
 ordinaryRemember();
 const next=c?.peer&&!c.archived?{contact:c.id,peer:c.peer,session:key,epoch:ordinaryDraftEpoch}:null;
 if(ordinarySame(ordinaryIdentity,next))return;
 ordinaryIdentity=next;
 const row=next&&ordinaryDrafts.get(next.contact);
 const text=row&&ordinarySame(row.identity,next)?row.text:'';
 setComposerText(text);
}
function ordinaryDropDraft(contact){
 ordinaryDrafts.delete(contact);
 if(ordinaryIdentity?.contact===contact){ordinaryIdentity=null;setComposerText('');}
}
function ordinaryPruneDrafts(){
 for(const [contact,row] of ordinaryDrafts)if(!ordinaryCurrent(row.identity))ordinaryDrafts.delete(contact);
 if(ordinaryIdentity&&!ordinaryCurrent(ordinaryIdentity)){ordinaryIdentity=null;setComposerText('');}
}
function ordinaryResetDrafts(){
 if(typeof agentCheckReset==='function')agentCheckReset();
 ordinaryDraftEpoch++;ordinaryDrafts.clear();ordinaryIdentity=null;ordinaryDraftSerial=0;
 if(ordinarySending){ordinarySending=null;busy=false;}
 setComposerText('');
}
function ordinaryBeginSend(contact,text){
 ordinaryRemember();
 const identity=ordinaryIdentity;
 if(!ordinaryCurrent(identity)||identity.contact!==contact||active!==contact)return null;
 const row=ordinaryDrafts.get(contact),tag=currentChatTag(contact),retry=row?.retry;
 if(retry&&retry.tag!==tag){toast(uiText('Отправка не подтверждена. Проверь переписку перед повтором.'));return null;}
 const operation={identity,tag,id:retry?.id||id(),wire:retry?.wire||null,text,attempted:false,accepted:false,hadAmbiguousRetry:!!retry};
 ordinarySending=operation;busy=true;setComposerText('');
 operation.revision=ordinaryRecord(identity,'').revision;
 return operation;
}
function ordinaryRestoreFailed(operation,ambiguous){
 if(!ordinaryCurrent(operation.identity))return;
 const row=ordinaryDrafts.get(operation.identity.contact);
 if(!row||row.revision!==operation.revision||row.text!=='')return;
 const retry=ambiguous&&operation.wire?{id:operation.id,wire:operation.wire,tag:operation.tag}:null;
 ordinaryRecord(operation.identity,operation.text,retry);
 if(ordinarySame(ordinaryIdentity,operation.identity)&&active===operation.identity.contact&&$('message').value==='')setComposerText(operation.text);
}
function ordinaryFocusAllowed(){
 if((typeof document!=='undefined'&&document.hidden)||$('modal')?.open||$('composer')?.hidden)return false;
 return !(typeof window!=='undefined'&&window.matchMedia?.('(max-width:680px)').matches&&!$('app')?.classList?.contains('chat-open'));
}
// End ordinary draft helpers.
function setComposerText(value){$('message').value=value;ordinaryRemember();resizeComposerInput();}
$('message').addEventListener('input',()=>{ordinaryRemember();resizeComposerInput();});
$('message').addEventListener('compositionstart',()=>{composerComposing=true;});
$('message').addEventListener('compositionend',()=>{composerComposing=false;queueComposerResize();});
// Recalculate after the textarea reappears (return from search/recording or a
// hidden chat) and after width changes, without observing its own height changes.
if(typeof ResizeObserver==='function'){
 let composerWidth=-1;
 const observer=new ResizeObserver(entries=>{
  const width=entries[0]?.contentRect?.width;if(width===undefined||width===composerWidth)return;
  composerWidth=width;if(width>0)queueComposerResize();
 });
 observer.observe($('message'));
}
document.fonts?.ready.then(queueComposerResize).catch(()=>{});

// Keep the mobile chat inside the visual viewport when a soft keyboard opens.
// Outside a soft keyboard, let the browser size the app with 100dvh. Safari
// can retain a previous orientation's visual viewport offset/size for a frame
// (or longer at a zoomed scale); those readings must not pin the home screen.
let viewportHeight=0,viewportTop=0,viewportFrame=0,viewportScrollLatest=false;
let viewportSettleTimers=[];
function scrollLatest(){const area=$('messages');if(area&&$('app').classList.contains('chat-open')){if(typeof ordinaryHistoryState==='function'){const state=ordinaryHistoryState(area);state.follow=true;ordinaryHistoryPin(area,state);}else area.scrollTop=area.scrollHeight;}}
function viewportEditable(field){
 return !!field&&!field.disabled&&!field.readOnly&&(field.isContentEditable||field.tagName==='TEXTAREA'||(field.tagName==='INPUT'&&!['button','checkbox','radio','submit','reset','file','range','color','hidden','image'].includes(field.type)));
}
function syncViewport(forceLatest=false){
 const app=$('app'),area=$('messages'),root=document.documentElement,vv=window.visualViewport;
 const mobile=app&&!app.hidden&&window.matchMedia('(max-width:680px)').matches;
 const composing=document.activeElement===$('message');
 const layoutHeight=Math.max(window.innerHeight||0,root.clientHeight||0);
 const layoutWidth=root.clientWidth||window.innerWidth||0;
 const height=Math.round(vv?.height||0),offset=Math.round(vv?.offsetTop||0);
 const keyboard=!!(mobile&&viewportEditable(document.activeElement)&&vv&&Math.abs(vv.scale-1)<=.02&&
  Number.isFinite(height)&&height>=100&&Number.isFinite(offset)&&layoutHeight-height>70&&
  Number.isFinite(vv.width)&&Math.abs(vv.width-layoutWidth)<=24);
 const top=keyboard?Math.max(0,Math.min(offset,layoutHeight-height)):0;
 const nextHeight=keyboard?height:0,changed=nextHeight!==viewportHeight||top!==viewportTop;
 // Clear the actual styles and cache together; never retain a landscape
 // pixel height or offset when native viewport sizing is in charge.
 if(keyboard){root.style.setProperty('--app-vh',height+'px');root.style.setProperty('--app-vtop',top+'px');root.style.setProperty('--compose-bottom-gap','8px');}
 else{root.style.removeProperty('--app-vh');root.style.removeProperty('--app-vtop');root.style.removeProperty('--compose-bottom-gap');}
 viewportHeight=nextHeight;viewportTop=top;
 app?.classList.toggle('keyboard-open',keyboard&&composing);
 if(!mobile){if(viewportFrame)cancelAnimationFrame(viewportFrame);viewportFrame=0;viewportScrollLatest=false;return;}
 if(changed||forceLatest){
  const near=area&&area.scrollHeight-area.clientHeight-area.scrollTop<120&&(typeof ordinaryHistoryState!=='function'||ordinaryHistoryState(area).follow);
  viewportScrollLatest=viewportScrollLatest||forceLatest||near||composing;
  if(viewportFrame)cancelAnimationFrame(viewportFrame);
  viewportFrame=requestAnimationFrame(()=>{viewportFrame=0;if(viewportScrollLatest)scrollLatest();viewportScrollLatest=false;});
 }
}
const adjustViewport=()=>{syncViewport();queueComposerResize();};
function settleViewport(){
 adjustViewport();
 for(const timer of viewportSettleTimers)clearTimeout(timer);
 // Safari can emit orientationchange/pageshow before the new dimensions.
 // Bounded follow-ups, not polling and not a global resize/scroll reset.
 viewportSettleTimers=[setTimeout(adjustViewport,120),setTimeout(adjustViewport,400)];
}
window.addEventListener('resize',adjustViewport,{passive:true});window.addEventListener('orientationchange',settleViewport,{passive:true});window.addEventListener('pageshow',settleViewport,{passive:true});window.visualViewport?.addEventListener('resize',adjustViewport,{passive:true});window.visualViewport?.addEventListener('scroll',adjustViewport,{passive:true});
document.addEventListener('focusin',adjustViewport);
document.addEventListener('focusout',()=>setTimeout(adjustViewport,0));
$('message').addEventListener('focus',()=>{syncViewport(true);resizeComposerInput();setTimeout(()=>{syncViewport(true);queueComposerResize();},180);});
$('message').addEventListener('blur',()=>{composerComposing=false;syncViewport();queueComposerResize();setTimeout(adjustViewport,180);});

function show(name){if(name!=='app'&&typeof clearOwnerKeyView==='function')clearOwnerKeyView();if(name!=='app'&&typeof resetLocalAiLogos==='function')resetLocalAiLogos();if(typeof resetReceiverCatalog==='function')resetReceiverCatalog();aiDialogReset();resetGroupsMvp();if(name==='app'){void aiDialogRefresh();void probeGroupsMvp();}for(const i of ['login','setup','app'])$(i).hidden=i!==name;document.body.classList.toggle('svyaz-app-open',name==='app');if(name==='app'){viewportHeight=0;viewportTop=0;syncViewport();aiDialogFilterBar();}else{syncViewport();const t=$('home-chat-tabs'),f=$('home-chat-filters'),toolbar=$('home-tab-toolbar');if(t)t.hidden=true;if(f)f.hidden=true;if(toolbar)toolbar.hidden=true;$('sidebar')?.classList?.toggle('home-tabs-visible',false);status(null);}}
function toast(text){$('toast').textContent=text;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3200);}
// The existing successful owner-state/sync and failed refresh calls remain the
// sole server verification. Browser connectivity can invalidate, never prove it.
function status(ok){
 const offline=typeof navigator!=='undefined'&&navigator.onLine===false;
 const state=offline||ok===false?'offline':ok===true?'online':'connecting';
 const text=uiText(state==='online'?'Твой сервер на связи':state==='offline'?'Нет связи с твоим сервером':'Подключение…');
 const dot=$('dot'),label=$('status'),button=$('server-status');
 dot.classList.toggle('ok',state==='online');dot.classList.toggle('offline',state==='offline');dot.classList.toggle('connecting',state==='connecting');
 if(label.textContent!==text)label.textContent=text;
 if(button){button.dataset.state=state;button.setAttribute('aria-label',text);button.title=text;}
}
function wireServerStatus(){
 const button=$('server-status');if(button)button.onclick=()=>toast($('status').textContent);
 window.addEventListener('offline',()=>status(false));
 window.addEventListener('online',()=>status(null)); // existing refresh listener verifies recovery
}
wireServerStatus();
// Stable pastel variation for initials only; never touches the photo.
function clayAvatarTone(seed){let h=0;for(const c of String(seed||'?'))h=(Math.imul(h,31)+c.codePointAt(0))>>>0;return String(h%5);}
function node(tag,text,cl){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cl)e.className=cl;if(typeof text==='string'&&/^[\p{L}\p{N}?]$/u.test(text)&&typeof cl==='string'&&cl.split(/\s+/).includes('avatar')&&!cl.split(/\s+/).includes('ai-avatar'))e.dataset.clayTone=clayAvatarTone(text);if(typeof markUiAvatarInitial==='function'&&typeof text==='string')markUiAvatarInitial(e,text);return e;}
// Menu history is local to the currently open dialog, never stored on disk.
const modalHistory=[];
function scrubReceiverSecretNodes(children){for(const child of children){if(child.tagName==='INPUT')child.value='';for(const input of child.querySelectorAll?.('input')||[])input.value='';}}
function clearModalHistory(){for(const entry of modalHistory)if(entry.title===uiText('Ключ источника'))scrubReceiverSecretNodes(entry.children);modalHistory.length=0;}
// Mirror picker controls in the actual dialog header, retaining the original
// elements in the suspended body so Back restores the exact selection.
function syncGroupPickerHeader(children){
 const dialog=$('modal'),count=$('group-picker-count'),next=$('group-picker-next');
 if(!count||!next)return;
 const picked=children.find(child=>child.className==='new-compose-count'),action=children.find(child=>child.className==='new-compose-next');
 const enabled=!!(picked&&action);
 dialog.classList.toggle('group-picker-screen',enabled);count.hidden=!enabled;next.hidden=!enabled;
 count.textContent=enabled?picked.textContent:'';next.textContent=enabled?action.textContent:'';
 next.disabled=!enabled||action.disabled;next.onclick=enabled?()=>{if(dialog.open&&action.isConnected&&!action.disabled)return action.onclick();}:null;
}
function syncGroupChatHeader(children){
 const slot=$('group-chat-heading');if(!slot)return;
 const screen=children.find(child=>child.className==='group-chat-screen'),channel=children.find(child=>child.className==='channel-chat-screen');
 slot.replaceChildren();slot.hidden=!screen&&!channel;$('modal').classList.toggle('group-chat-modal',!!screen);$('modal').classList.toggle('channel-chat-modal',!!channel);
 $('modal').setAttribute?.('aria-labelledby',channel?'channel-feed-title':'modal-title');
 if(screen?.groupHeader)slot.append(screen.groupHeader);else if(channel?.channelHeader){slot.append(channel.channelHeader);channel.channelPhotoResume?.();}
}
function renderModalScreen(title,children,scroll=0){
 if(typeof clearOwnerKeyView==='function')clearOwnerKeyView();
 const dialog=$('modal'),body=$('modal-body'),attachment=title===uiText('Отправить вложение'),gallery=title===uiText('Фото');dialog.classList.add('detail-sheet');dialog.classList.toggle('settings-screen',title===uiText('Настройки'));dialog.classList.toggle('attachment-sheet',attachment);dialog.classList.toggle('photo-gallery',title===uiText('Фото'));dialog.classList.toggle('gallery-chrome-hidden',false);dialog.classList.toggle('compact-sheet',attachment||title.endsWith('?'));
 $('modal-title').textContent=title;syncModalCloseControl(title);
 body.replaceChildren(...children);if(typeof prepareSettingsClay==='function')void prepareSettingsClay(dialog,!!body.querySelector('.settings-row .settings-icon[data-settings-clay-kind]'));syncGroupPickerHeader(children);syncGroupChatHeader(children);syncChatPresentation(children);dialog.scrollTop=0;body.scrollTop=scroll;
}
// The single chat DOM is a native nonmodal dialog only while docked in
// the desktop chat column. All other sheets retain native modal semantics.
function desktopChatWidth(){
 return typeof window!=='undefined'&&!!window.matchMedia?.('(min-width:681px)').matches;
}
function syncModalCloseControl(title=$('modal-title').textContent){
 const close=$('close'),attachment=title===uiText('Отправить вложение'),gallery=title===uiText('Фото'),cancel=title.endsWith('?');
 const groupBack=typeof groupsMvpBackGroup!=='undefined'&&!!groupsMvpBackGroup;
 const historyEmpty=typeof modalHistory==='undefined'||!modalHistory.length;
 const desktopClose=desktopChatWidth()&&!cancel&&!groupBack&&(historyEmpty||title===uiText('Настройки'));
 const isClose=attachment||gallery||desktopClose;
 close.setAttribute('aria-label',attachment?uiText('Закрыть и сохранить черновик'):isClose?uiText('Закрыть'):cancel?uiText('Отмена'):uiText('Назад'));
 // Catalog X is a real close affordance; existing mobile back/cancel paths
 // stay unchanged. The fallback is the already shipped attachment X.
 const glyph=desktopClose&&typeof createUiGlyph==='function'?createUiGlyph('action.close',22):null;
 if(glyph&&close.replaceChildren)close.replaceChildren(glyph);
 else close.querySelector('path')?.setAttribute('d',isClose?'M6 6l12 12M18 6 6 18':cancel?'m15 18-6-6 6-6':'M19 12H5 M12 5l-7 7 7 7');
}

// Selection follows the actual desktop conversation, never a retained direct
// contact behind a docked chat. No change to the active direct draft or routes.
function syncHomeChatSelection(){
 const list=$('contacts');if(!list||homeSection!=='chats')return;
 const dialog=$('modal'),wide=desktopChatWidth(),docked=wide&&dialog?.open&&dialog.classList.contains('desktop-chat-docked');
 const screen=docked?[...($('modal-body')?.children||[])].find(x=>x.dataset?.aiChatProvider||x.dataset?.groupChatId||x.dataset?.channelChatId):null;
 const selected=docked?(screen?.dataset.aiChatProvider?'ai:'+screen.dataset.aiChatProvider:screen?.dataset.groupChatId?'group:'+screen.dataset.groupChatId:screen?.dataset.channelChatId?'channel:'+screen.dataset.channelChatId:null):typeof active!=='undefined'&&active?'direct:'+active:null;
 for(const row of list.children||[]){
  if(!row.dataset?.homeChatSelection)continue;
  const current=row.dataset.homeChatSelection===selected;
  row.classList.toggle('selected',current);
  const button=row.querySelector?.('.contact-main');
  if(wide&&current)button?.setAttribute?.('aria-current','true');else button?.removeAttribute?.('aria-current');
 }
}

function syncChatPresentation(children=null,closeOnly=false){
 const dialog=$('modal'),app=$('app'),body=$('modal-body');
 // A delayed sheet render or rotation must not put the application dialog
 // above a live call in the native dialog top layer. Closing is still allowed.
 if(!closeOnly&&typeof currentCall!=='undefined'&&currentCall?.dialog?.open&&!currentCall.closed)return;
 const chatScreen=(children||[...(body?.children||[])]).find(child=>child.className==='group-chat-screen'||child.className==='ai-chat-screen'||child.className==='channel-chat-screen');
 const dock=!!(!closeOnly&&chatScreen&&app&&!app.hidden&&desktopChatWidth());
 const wasDocked=!!dialog.classList.contains?.('desktop-chat-docked');
 if(dock!==wasDocked){
  const focused=typeof document!=='undefined'&&dialog.contains?.(document.activeElement)?document.activeElement:null;
  const scroll=body.scrollTop,history=chatScreen?.querySelector?.('.group-chat-history,.ai-chat-history'),historyScroll=history?.scrollTop;
  if(dialog.open)dialog.close();
  dialog.classList.toggle('desktop-chat-docked',dock);app?.classList.toggle('desktop-chat-open',dock);
  if(dock)app.append(dialog);
  else if(typeof document!=='undefined')document.body.append(dialog);
  if(!closeOnly){
   if(dock)dialog.show();else dialog.showModal();
   body.scrollTop=scroll;if(history&&historyScroll!==undefined)history.scrollTop=historyScroll;
   if(focused?.isConnected)focused.focus?.({preventScroll:true});
  }
 }else if(!closeOnly&&!dialog.open){if(dock)dialog.show();else dialog.showModal();}
 syncHomeChatSelection();
}
function desktopChatNavigation(closeDock=true){
 if(!desktopChatWidth()||(!closeDock&&$('modal')?.classList.contains?.('desktop-chat-docked')))return;
 // A group may still be loading without a visible dialog. Supersede it
 // before a different sidebar selection, along with any stale AI read.
 if(typeof groupsMvpScreen!=='undefined'){groupsMvpScreen++;clearTimeout(groupsMvpTimer);groupsMvpTimer=0;}
 if(typeof aiDialogView!=='undefined')aiDialogView++;
 if(closeDock&&$('modal')?.classList.contains?.('desktop-chat-docked'))closeModal();
}
function desktopChatResize(){
 const dialog=$('modal');if(!dialog?.open)return;
 const wasDocked=!!dialog.classList.contains?.('desktop-chat-docked');
 const children=[...$('modal-body').children];
 if(wasDocked||children.some(child=>child.className==='group-chat-screen'||child.className==='ai-chat-screen'||child.className==='channel-chat-screen'))syncChatPresentation(children);
 syncModalCloseControl();
}

function modal(title,...children){
 if(typeof closeDirectMessageActions==='function')closeDirectMessageActions();
 const dialog=$('modal'),body=$('modal-body'),previous=$('modal-title').textContent;
 const leavingReceiverSecret=dialog.open&&previous===uiText('Ключ источника');
 const leavingOwnerKey=dialog.open&&previous===uiText('Личный ключ');
 if(typeof clearOwnerKeyView==='function')clearOwnerKeyView();
 if(leavingReceiverSecret)scrubReceiverSecretNodes([...body.childNodes]);
 if(!dialog.open||leavingReceiverSecret||title===uiText('Ключ источника')||title===uiText('Отправить вложение')||previous===uiText('Отправить вложение')||title===uiText('Фото')||previous===uiText('Фото'))clearModalHistory();
 else if(previous&&previous!==title&&!leavingOwnerKey){
  const earlier=modalHistory.map(entry=>entry.title).lastIndexOf(title);
  if(earlier>=0)modalHistory.splice(earlier);
  else if(!body.querySelector('video,audio,[href^="blob:"],[src^="blob:"]')){
   // Password drafts are never retained in a suspended menu. Other input values stay intact.
   for(const input of body.querySelectorAll('input[type="password"]'))input.value='';
   modalHistory.push({title:previous,children:[...body.childNodes],scroll:body.scrollTop});
   if(modalHistory.length>20)modalHistory.shift();
  }
 }
 cleanupMediaModal();renderModalScreen(title,children);
}
function closeModal(){
 if(typeof clearOwnerKeyView==='function')clearOwnerKeyView();
 if($('modal-title').textContent===uiText('Ключ источника'))scrubReceiverSecretNodes([...$('modal-body').childNodes]);
 if(typeof refreshHomeGroups==='function'&&homeSection==='chats'&&aiDialogFilter==='groups')void refreshHomeGroups();
 clearModalHistory();cleanupMediaModal();const dialog=$('modal');if(dialog.classList.contains?.('desktop-chat-docked')){if(typeof groupsMvpScreen!=='undefined'){groupsMvpScreen++;clearTimeout(groupsMvpTimer);groupsMvpTimer=0;}if(typeof aiDialogView!=='undefined')aiDialogView++;}if(dialog.open)dialog.close();syncChatPresentation([],true);$('modal-body').replaceChildren();syncGroupPickerHeader([]);syncGroupChatHeader([]);if(typeof groupsMvpBackGroup!=='undefined')groupsMvpBackGroup=null;
}
function modalBack(){
 if(typeof clearOwnerKeyView==='function')clearOwnerKeyView();
 if(typeof groupsMvpOpen==='function'&&groupsMvpOpen()){groupsMvpScreen++;clearTimeout(groupsMvpTimer);if(groupsMvpBackGroup&&$('modal-title').textContent!==uiText('Группы · чат')){const g=groupsMvpBackGroup;groupsMvpBackGroup=null;void groupsMvpView(g).catch(e=>toast(e.message));return;}}
 const dialog=$('modal');if(!dialog.open)return;if([uiText('Отправить вложение'),uiText('Фото'),uiText('Ключ источника')].includes($('modal-title').textContent)){closeModal();return;}
 const previous=modalHistory.pop();if(!previous){closeModal();return;}
 const previousReceiver=previous.children.find(child=>child.dataset?.receiverView);
 if(previousReceiver){
  if(!receiverAvailable){closeModal();return;}
  // Keep normal Back stack semantics while discarding the suspended old read.
  cleanupMediaModal();renderModalScreen(previous.title,[],0);
  void resumeReceiverView(previousReceiver).catch(e=>toast(e.message));return;
 }
 cleanupMediaModal();renderModalScreen(previous.title,previous.children,previous.scroll);
 // AI screens capture a view ID. A suspended DOM cannot be reactivated after
 // visiting another AI screen; reload only owner-local history/config to rebuild
 // fresh callbacks and the header. The provider draft stays in its session map.
 const previousAiChat=previous.children.find(child=>child.dataset?.aiChatProvider)?.dataset.aiChatProvider;
 const previousAiProfile=previous.children.find(child=>child.dataset?.aiProfileProvider)?.dataset.aiProfileProvider;
 const previousGroup=previous.children.find(child=>child.dataset?.groupChatId)?.dataset.groupChatId;
 if(previousGroup){void groupsMvpView(previousGroup).catch(e=>toast(e.message));return;}
 if(previousAiChat||previousAiProfile){
  if(!aiDialogEntry){closeModal();return;}
  if(previousAiChat)void showAiDialog(previousAiChat).catch(e=>toast(e.message));
  else void openAiContactProfile(previousAiProfile).catch(e=>toast(e.message));
  return;
 }
 // Refresh lists whose values may have changed while a sub-screen was open.
 if(previous.title===uiText('Настройки'))showSettings();
 else if(previous.title===uiText('Мои ИИ'))void showAgentList().catch(e=>toast(e.message));
 else if(previous.title===uiText('Ожидают подключения'))showPendingInvitations();
 else if(previous.title===uiText('Память и очистка'))void showStorageSettings();
}
if(typeof window!=='undefined'&&typeof document!=='undefined'){
 window.addEventListener?.('resize',desktopChatResize,{passive:true});
 $('sidebar')?.addEventListener?.('click',event=>{
  if(event.target?.closest?.('#contacts button'))desktopChatNavigation();
  else if(event.target?.closest?.('#sidebar>header button,#new-compose'))desktopChatNavigation(false);
 },true);
}

function sheetCard(...children){const card=node('div',undefined,'sheet-card');card.append(...children);return card;}
function sheetSwitch(label,checked,fn){const toggle=btn('',fn,'sheet-switch');toggle.setAttribute('role','switch');toggle.setAttribute('aria-label',label);toggle.setAttribute('aria-checked',String(!!checked));const track=node('span',undefined,'switch-track');track.setAttribute('aria-hidden','true');track.append(node('span',undefined,'switch-thumb'));toggle.append(node('span',label,'switch-label'),track);return toggle;}
function sheetSwitchState(toggle,checked){toggle.setAttribute('aria-checked',String(!!checked));}
function btn(text,fn,cl='secondary'){const backLabel=/^(?:Назад|Back)(?:\s|$)/.test(text);const b=node('button',backLabel?uiText('Назад'):text,cl);b.type='button';b.onclick=async()=>{b.disabled=true;try{if(backLabel&&$('modal').open&&modalHistory.length)modalBack();else await fn();}catch(e){toast(e.message);}finally{b.disabled=false;}};return b;}
async function copy(text){try{await navigator.clipboard.writeText(text);toast(uiText('Скопировано'));}catch{toast(uiText('Выделите ссылку и скопируйте вручную'));}}
function linkBox(link){const field=node('input');field.value=link;field.readOnly=true;field.onclick=()=>field.select();return [field,btn(uiText('Скопировать'),()=>copy(link),'primary')];}
function inviteOptions(link){return [...linkBox(link),btn(uiText('QR-код и отправка'),()=>showInviteQr(link),'primary')];}

const addressBookKey='svyaz-address-book-v1',addressLimit=5000;
let addressBook=[],addressSession='';
function cleanAddressName(v){return String(v||'').replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,100);}
function normalizeAddressPhone(v){let s=String(v||'').trim().replace(/^tel:/i,'').split(/[;?]/)[0].replace(/[^0-9+]/g,'');const plus=s.startsWith('+');s=s.replace(/\+/g,'');return s.length>=5&&s.length<=18?(plus?'+':'')+s:'';}
function normalizeAddressEntry(c){const name=cleanAddressName(c.name),phones=[...new Set((Array.isArray(c.phones)?c.phones:[]).map(normalizeAddressPhone).filter(Boolean))].slice(0,5);return name||phones.length?{name:name||phones[0],phones}:null;}
function decodeVcardValue(raw,header){let s=String(raw);if(/ENCODING=QUOTED-PRINTABLE/i.test(header)){const charset=header.match(/CHARSET=([\w-]+)/i)?.[1]||'utf-8',bytes=[];for(let i=0;i<s.length;i++){if(s[i]==='='&&/^[0-9a-f]{2}$/i.test(s.slice(i+1,i+3))){bytes.push(parseInt(s.slice(i+1,i+3),16));i+=2;}else for(const b of new TextEncoder().encode(s[i]))bytes.push(b);}try{s=new TextDecoder(charset).decode(new Uint8Array(bytes));}catch{s=new TextDecoder().decode(new Uint8Array(bytes));}}return s.replace(/\\([nN,;\\])/g,(_,v)=>v.toLowerCase()==='n'?' ':v);}
function parseVcards(text){const result=[];const lines=String(text).replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split('\n');let c=null,logical=[];for(const line of lines){const prev=logical.at(-1);if(prev&&/ENCODING=QUOTED-PRINTABLE/i.test(prev.split(':')[0])&&prev.endsWith('='))logical[logical.length-1]=prev.slice(0,-1)+line.replace(/^[ \t]/,'');else if(prev&&/^[ \t]/.test(line))logical[logical.length-1]=prev+line.slice(1);else logical.push(line);}for(const line of logical){if(/^BEGIN:VCARD\s*$/i.test(line)){c={name:'',fallback:'',phones:[]};continue;}if(/^END:VCARD\s*$/i.test(line)){if(c){const e=normalizeAddressEntry({name:c.name||c.fallback,phones:c.phones});if(e)result.push(e);}c=null;continue;}if(!c)continue;const colon=line.indexOf(':');if(colon<=0)continue;const head=line.slice(0,colon),prop=head.split(';')[0].split('.').at(-1).toUpperCase();if(!['FN','N','TEL'].includes(prop))continue;const val=decodeVcardValue(line.slice(colon+1),head);if(prop==='FN')c.name=val;else if(prop==='N'){const parts=val.split(';');c.fallback=[parts[3],parts[1],parts[2],parts[0],parts[4]].filter(Boolean).join(' ');}else c.phones.push(val);}return result;}
function mergeAddressEntries(old,added,max=addressLimit){const entries=[],byPhone=new Map(),byNameOnly=new Map();let omitted=0;const add=raw=>{const c=normalizeAddressEntry(raw);if(!c)return;let i=c.phones.map(p=>byPhone.get(p)).find(v=>v!==undefined);const nam=c.name.toLocaleLowerCase('ru-RU');if(i===undefined&&!c.phones.length)i=byNameOnly.get(nam);if(i===undefined){if(entries.length>=max){omitted++;return;}i=entries.length;entries.push(c);}else entries[i]={name:entries[i].name||c.name,phones:[...new Set([...entries[i].phones,...c.phones])].slice(0,5)};for(const p of entries[i].phones)byPhone.set(p,i);if(!entries[i].phones.length)byNameOnly.set(nam,i);};old.forEach(add);added.forEach(add);entries.sort((a,b)=>a.name.localeCompare(b.name,'ru'));return {entries,omitted};}
function addressB64(bytes){let binary='';const raw=new Uint8Array(bytes);for(let i=0;i<raw.length;i+=8192)binary+=String.fromCharCode(...raw.subarray(i,i+8192));return btoa(binary);}
function addressUnb64(v){return Uint8Array.from(atob(v),c=>c.charCodeAt(0));}
async function addressVaultKey(owner,salt){const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(owner),'HKDF',false,['deriveKey']);return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt,info:new TextEncoder().encode('svyaz-addressbook-v1')},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}
async function sealAddressBook(owner,entries){const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),k=await addressVaultKey(owner,salt);const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},k,new TextEncoder().encode(JSON.stringify(entries)));return JSON.stringify({v:1,salt:addressB64(salt),iv:addressB64(iv),cipher:addressB64(cipher)});}
async function openAddressBook(owner,stored){const s=JSON.parse(stored);if(s.v!==1||typeof s.cipher!=='string'||s.cipher.length>3500000)throw Error(uiText('Некорректная книга'));const salt=addressUnb64(s.salt),iv=addressUnb64(s.iv);if(salt.length!==16||iv.length!==12)throw Error(uiText('Некорректная книга'));const k=await addressVaultKey(owner,salt),clear=await crypto.subtle.decrypt({name:'AES-GCM',iv},k,addressUnb64(s.cipher));const parsed=JSON.parse(new TextDecoder().decode(clear));if(!Array.isArray(parsed)||parsed.length>addressLimit)throw Error(uiText('Некорректная книга'));return parsed.map(normalizeAddressEntry).filter(Boolean);}
async function readLocalAddressBook(){const session=key;if(!session)throw Error(uiText('Войди в свой профиль'));if(addressSession===session)return addressBook;const raw=localStorage.getItem(addressBookKey);let entries=[];if(raw)try{entries=await openAddressBook(session,raw);}catch{throw Error(uiText('Не удалось открыть локальную книгу этим ключом. Можно очистить её и импортировать заново.'));}if(key!==session)throw Error(uiText('Сеанс завершён'));addressBook=entries;addressSession=session;return addressBook;}
async function saveLocalAddressBook(added){const session=key,old=await readLocalAddressBook(),merged=mergeAddressEntries(old,added);const sealed=await sealAddressBook(session,merged.entries);if(key!==session)throw Error(uiText('Сеанс завершён'));localStorage.setItem(addressBookKey,sealed);addressBook=merged.entries;addressSession=session;return merged;}
function clearAddressSession(){addressBook=[];addressSession='';}
function clearAddressBook(){modal(uiText('Очистить телефонную книгу?'),node('p',uiText('Удалится только локальная копия на этом устройстве. Переписка и контакты на сервере останутся.')),btn(uiText('Очистить'),()=>{localStorage.removeItem(addressBookKey);clearAddressSession();void showAddressBook();},'danger'),btn(uiText('Отмена'),showAddressBook));}
function addressInviteText(link){return uiText('Привет! Приглашаю тебя в «Связь» — личный мессенджер со своим сервером. ')+link;}
async function shareAddressInvite(link){if(navigator.share){try{await navigator.share({title:uiText('Приглашение в Связь'),text:addressInviteText(link)});return;}catch(e){if(e.name==='AbortError')return;}}await copy(link);toast(uiText('Ссылка скопирована'));}
function addressInvitationOptions(link,entry){const out=[...inviteOptions(link),btn(uiText('Поделиться ссылкой'),()=>shareAddressInvite(link),'primary')];for(const phone of entry.phones){const a=node('a',uiText('Открыть SMS: ')+phone,'address-sms secondary');a.href='sms:'+phone+( /iPhone|iPad|iPod/i.test(navigator.userAgent)?'&':'?')+'body='+encodeURIComponent(addressInviteText(link));out.push(a);}if(entry.phones.length)out.push(node('small',uiText('SMS открывается как черновик; отправь сам. Если текст не подставился, скопируй ссылку.')));return out;}
function selectAddressContact(entry){modal(uiText('Пригласить ')+entry.name,node('p',uiText('Создай отдельную ссылку для этого человека.')),node('small',entry.phones.join(' · ')||uiText('Номер не указан — можно поделиться ссылкой')),btn(uiText('Создать приглашение'),async()=>{const d=await api('invite',{name:cleanAddressName(entry.name).slice(0,50)});modal(uiText('Приглашение — ')+entry.name,node('p',uiText('Отправь ссылку выбранному человеку.')),...addressInvitationOptions(d.link,entry));await refresh();},'primary'),btn(uiText('Назад к телефонной книге'),showAddressBook));}
async function showAddressBook(){const title=uiText('Пригласить из контактов');modal(title,node('p',uiText('Открываем локальную адресную книгу…')));let entries;try{entries=await readLocalAddressBook();}catch(e){modal(title,node('p',e.message),btn(uiText('Очистить локальную книгу'),clearAddressBook,'danger'),btn(uiText('Назад'),showInviteMenu));return;}if(!$('modal').open||$('modal-title').textContent!==title)return;const picker=node('input'),q=node('input'),list=node('div',undefined,'address-list'),count=node('small','');picker.type='file';picker.accept='.vcf,.vcard,text/vcard,text/x-vcard';picker.hidden=true;q.type='search';q.placeholder=uiText('Поиск имени или телефона');q.setAttribute('aria-label',uiText('Поиск телефонных контактов'));let shown=80;const draw=()=>{const term=q.value.trim().toLocaleLowerCase('ru-RU'),matches=entries.filter(e=>e.name.toLocaleLowerCase('ru-RU').includes(term)||e.phones.some(p=>p.includes(term.replace(/[^0-9+]/g,''))&&/\d/.test(term)));count.textContent=uiText('Контактов: ')+entries.length+(term?uiText(' · найдено ')+matches.length:'');list.replaceChildren();for(const e of matches.slice(0,shown)){const b=node('button',undefined,'address-contact');b.type='button';const a=node('span',(e.name||'?').slice(0,1).toUpperCase(),'avatar'),d=node('span',undefined,'address-desc');d.append(node('strong',e.name),node('small',e.phones.join(' · ')||uiText('Без номера')));b.append(a,d,node('span',uiText('Пригласить'),'address-invite-label'));b.onclick=()=>selectAddressContact(e);list.append(b);}if(matches.length>shown)list.append(btn(uiText('Показать ещё'),()=>{shown+=80;draw();}));if(!matches.length)list.append(node('p',entries.length?uiText('Ничего не найдено'):uiText('Сначала импортируй контакты.'),'pending'));};q.oninput=()=>{shown=80;draw();};const importEntries=async data=>{if(!data.length){toast(uiText('Контакты не найдены'));return;}const r=await saveLocalAddressBook(data);entries=r.entries;shown=80;draw();toast(uiText('В книге ')+entries.length+uiText(' контактов')+(r.omitted?uiText(' · пропущено ')+r.omitted+uiText(' сверх лимита'):''));};const fileBtn=btn(uiText('Импортировать файл .vcf'),()=>picker.click(),'primary');picker.onchange=async()=>{const file=picker.files?.[0];picker.value='';if(!file)return;try{if(file.size>15*1024*1024)throw Error(uiText('Файл больше 15 МБ. Экспортируй имя и телефон без фотографий.'));await importEntries(parseVcards(await file.text()));}catch(e){toast(e.message);}};const opts=[];if(navigator.contacts&&typeof navigator.contacts.select==='function'){opts.push(btn(uiText('Выбрать из телефона'),async()=>{try{const data=await navigator.contacts.select(['name','tel'],{multiple:true});await importEntries(data.map(c=>({name:Array.isArray(c.name)?c.name[0]:c.name,phones:c.tel||[]})));}catch(e){if(e.name!=='AbortError')toast(uiText('Системная книга недоступна. Используй импорт .vcf.'));}},'primary'));}opts.push(fileBtn);modal(title,node('small',uiText('Хранится только на этом устройстве, зашифровано личным ключом. В сервер отправляется лишь имя выбранного приглашения. Максимум 5000 контактов.')),...opts,picker,node('small',uiText('iPhone: Контакты → Списки → удержать список → Экспорт. Выбери имена и телефоны, сохрани в «Файлы», затем импортируй .vcf здесь.')),q,count,list,btn(uiText('Очистить телефонную книгу'),clearAddressBook,'danger'),btn(uiText('Назад'),showInviteMenu));draw();}
function openPendingInvitation(c){return api('invitation',{id:c.id}).then(d=>{modal(c.name||uiText('Приглашение'),node('p',uiText('Ожидает подключения. Отправь ссылку получателю или отзови её, если больше не нужна.')),...inviteOptions(d.link),btn(uiText('Отозвать приглашение'),()=>modal(uiText('Отозвать приглашение?'),node('p',uiText('Ссылка перестанет работать.')),btn(uiText('Отозвать'),async()=>{await api('revoke-invite',{id:c.id});await refresh();showPendingInvitations();},'danger'),btn(uiText('Назад'),showPendingInvitations)),'danger'),btn(uiText('Назад'),showPendingInvitations));});}
function pendingInviteRow(c){
 const row=btn('',()=>openPendingInvitation(c),'sheet-list-row');
 const tile=node('span',undefined,'sheet-list-icon');tile.append(settingsIcon('link',20));
 const desc=node('span',undefined,'sheet-list-desc');const created=Number(c.created);
 desc.append(node('strong',c.name||uiText('Без названия')),node('small',uiText('Ожидает подключения')+(created?' · '+new Date(created).toLocaleDateString(uiLocale(),{day:'numeric',month:'short',year:'numeric'}):'')));
 const arrow=node('span',undefined,'settings-chevron');arrow.append(settingsIcon('chevron',17));row.append(tile,desc,arrow);return row;
}
function showPendingInvitations(){const pending=contacts.filter(c=>!c.peer);modal(uiText('Ожидают подключения'),node('small',uiText('Это ссылки, по которым ещё не подключились. Контакты появятся после принятия приглашения.'),'sheet-note'),...(pending.length?[sheetCard(...pending.map(pendingInviteRow))]:[sheetCard(node('p',uiText('Нет ожидающих приглашений.')))]),btn(uiText('Назад'),showInviteMenu,'sheet-back-action'));}
function showInviteMenu(){const field=node('input');field.placeholder=uiText('Например, Вова');field.maxLength=50;field.setAttribute('aria-label',uiText('Название приглашения'));modal(uiText('Новое приглашение'),settingsGroup(settingsRow(uiText('Ожидают подключения'),'link','green',showPendingInvitations,String(contacts.filter(c=>!c.peer).length)),settingsRow(uiText('Из контактов телефона'),'profile','sky',showAddressBook)),sheetCard(node('h3',uiText('Новое приглашение'),'sheet-card-title'),node('small',uiText('Подпиши ссылку. Название видишь только ты.'),'sheet-note'),field),btn(uiText('Создать приглашение'),async()=>{const d=await api('invite',{name:field.value.trim()});modal(uiText('Приглашение')+(field.value.trim()?' — '+field.value.trim():''),node('p',uiText('Отправьте эту ссылку. Получатель сможет создать свой сервер или подключить уже существующий.')),...inviteOptions(d.link),btn(uiText('Поделиться ссылкой'),()=>shareAddressInvite(d.link),'primary'));await refresh();},'primary'));}

async function showInviteQr(link){if(!validInvite(link))throw Error(uiText('Некорректное приглашение'));modal(uiText('QR-приглашение'),node('p',uiText('Создаём QR-код на устройстве…')));let generator;try{generator=(await import('/qr-lib.js')).default;}catch{if($('modal').open&&$('modal-title').textContent===uiText('QR-приглашение'))modal(uiText('QR-приглашение'),node('p',uiText('Не удалось загрузить генератор QR. Можно скопировать ссылку.')),...linkBox(link));return;}const qr=generator(0,'M');qr.addData(link,'Byte');qr.make();const count=qr.getModuleCount(),quiet=4,scale=8,size=(count+quiet*2)*scale;const canvas=node('canvas');canvas.width=size;canvas.height=size;const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,size,size);ctx.fillStyle='#000';for(let y=0;y<count;y++)for(let x=0;x<count;x++)if(qr.isDark(y,x))ctx.fillRect((x+quiet)*scale,(y+quiet)*scale,scale,scale);const png=canvas.toDataURL('image/png'),blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));const file=blob?new File([blob],'svyaz-invitation.png',{type:'image/png'}):null;const img=node('img',undefined,'invite-qr');img.src=png;img.alt=uiText('QR-код одноразового приглашения');const save=()=>{const a=node('a');a.href=png;a.download='svyaz-invitation.png';document.body.append(a);a.click();a.remove();};if(!$('modal').open||$('modal-title').textContent!==uiText('QR-приглашение'))return;modal(uiText('QR-приглашение'),img,node('p',uiText('Друг может отсканировать этот код камерой телефона. Приглашение одноразовое.')),btn(uiText('Отправить QR'),async()=>{if(file&&navigator.share&&navigator.canShare?.({files:[file]})){try{await navigator.share({files:[file],title:uiText('Приглашение в Связь')});}catch(e){if(e.name!=='AbortError')toast(uiText('Не удалось отправить. Сохрани QR как изображение.'));}}else save();},'primary'),btn(uiText('Сохранить QR'),save),btn(uiText('Скопировать ссылку'),()=>copy(link)));}

const avatarCache=new Map();
let ownAvatarVersion=0,ownAvatarPresent=false,ownDetails={phone:'',email:'',links:[]};
const avatarDataValid=x=>typeof x==='string'&&x.length<=18000&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(x);
async function cachedAvatar(contact,version){const slot=contact||'myself',cached=avatarCache.get(slot);if(cached?.version===version)return cached.promise;const promise=api('profile-avatar'+(contact?'?contact='+encodeURIComponent(contact):'')).then(d=>{if(d.version!==version||!avatarDataValid(d.avatar))throw Error(uiText('Фото изменилось'));return d.avatar;}).catch(e=>{if(avatarCache.get(slot)?.version===version)avatarCache.delete(slot);throw e;});avatarCache.set(slot,{version,promise});while(avatarCache.size>64)avatarCache.delete(avatarCache.keys().next().value);return promise;}
function avatarImage(el,data,placeholder){el.replaceChildren();if(avatarDataValid(data)){delete el.dataset.uiInitial;const image=node('img',undefined,'avatar-photo');image.src=data;image.alt='';el.append(image);}else{el.textContent=placeholder;if(typeof markUiAvatarInitial==='function')markUiAvatarInitial(el,placeholder);if(typeof placeholder==='string'&&/^[\p{L}\p{N}?]$/u.test(placeholder)&&el.classList?.contains('avatar')&&!el.dataset.clayTone)el.dataset.clayTone=clayAvatarTone(placeholder);}}
function paintAvatar(el,placeholder,contact,version,present){if(typeof agentMarkedAvatar==='function')agentMarkedAvatar(el,contact);if(el.classList?.contains('avatar')&&typeof clayAvatarTone==='function')el.dataset.clayTone=clayAvatarTone(contact||placeholder);const marker=JSON.stringify([chatEpoch,contact,version,!!present,placeholder]);if(el.dataset.avatarMarker===marker)return;el.dataset.avatarMarker=marker;avatarImage(el,null,placeholder);if(present)cachedAvatar(contact,version).then(data=>{if(el.dataset.avatarMarker===marker)avatarImage(el,data,placeholder);}).catch(()=>{if(el.dataset.avatarMarker===marker){delete el.dataset.avatarMarker;contactRenderSig='';}});else avatarCache.delete(contact||'myself');}
function setMyProfile(d){me=d.name||me;ownDetails=d.details||{phone:'',email:'',links:[]};ownAvatarVersion=d.profile_version??0;ownAvatarPresent=!!d.avatar_present;$('me').textContent=me;const mark=$('profile-logo');if(ownAvatarPresent){mark.classList.remove('brand-cloud');paintAvatar(mark,uiText('Связь').slice(0,1),null,ownAvatarVersion,true);}else if(!mark.classList.contains('brand-cloud')||!mark.querySelector('.brand-cloud-svg')){mark.classList.add('brand-cloud');delete mark.dataset.avatarMarker;delete mark.dataset.uiInitial;mark.replaceChildren(brandCloudElement('logo mini').firstElementChild);}}
function setPeerProfile(c){if(!c)return;$('peer-name').textContent=c.name||uiText('Приглашение');paintAvatar($('peer-avatar'),(c.name||'?').slice(0,1).toUpperCase(),c.id,c.profile_version,!!c.avatar_present);}
async function compressAvatar(file,maxLength=18000){if(!file?.type.startsWith('image/')||!file.size||file.size>20*1024*1024)throw Error(uiText('Выбери изображение до 20 МБ'));const url=URL.createObjectURL(file);try{const image=new Image();image.src=url;await image.decode();if(!image.naturalWidth||!image.naturalHeight)throw Error(uiText('Не удалось открыть фото'));const canvas=node('canvas');const ctx=canvas.getContext('2d'),side=Math.min(image.naturalWidth,image.naturalHeight);for(const size of [160,128,96]){canvas.width=canvas.height=size;ctx.fillStyle='#ffffff';ctx.fillRect(0,0,size,size);ctx.drawImage(image,(image.naturalWidth-side)/2,(image.naturalHeight-side)/2,side,side,0,0,size,size);for(const quality of [.8,.65,.5]){const data=canvas.toDataURL('image/jpeg',quality);if(avatarDataValid(data)&&data.length<=maxLength)return data;}}throw Error(uiText('Не удалось уменьшить фото'));}finally{URL.revokeObjectURL(url);}}



function brandCloudElement(cl='logo big'){const wrap=node('div',undefined,cl+' brand-cloud'),ns='http://www.w3.org/2000/svg',s=document.createElementNS(ns,'svg');s.setAttribute('class','brand-cloud-svg');s.setAttribute('viewBox','0 0 48 48');s.setAttribute('width','48');s.setAttribute('height','48');s.setAttribute('aria-hidden','true');const p=document.createElementNS(ns,'path');p.setAttribute('class','brand-body');p.setAttribute('d','M7 28C3 24 5 16 11 14C10 7 19 4 24 9C29 4 38 7 39 15C46 18 47 28 41 31C40 38 31 41 25 37C19 42 11 39 10 33C7 33 5 31 7 28Z');s.append(p);for(const cx of [19,29]){const e=document.createElementNS(ns,'ellipse');for(const [k,v] of Object.entries({class:'brand-eye',cx,cy:23,rx:2.25,ry:3.15}))e.setAttribute(k,String(v));s.append(e);}wrap.append(s);return wrap;}
const agentInfo=Object.freeze({
 gpt:{name:'GPT',service:'OpenAI',link:'https://platform.openai.com/api-keys',models:[['gpt-6-luna','GPT-6 Luna — экономичный'],['gpt-6.2-sol','GPT-6.2 Sol'],['gpt-6.3-astra','GPT-6.3 Astra']]},
 grok:{name:'Grok',service:'Grok / xAI',link:'https://console.x.ai/',models:[['grok-4.7','Grok 4.7']]},
 claude:{name:'Claude',service:'Anthropic',link:'https://platform.claude.com/settings/keys',models:[['claude-haiku-5-5','Claude Haiku 5.5 — экономичный'],['claude-sonnet-5-6','Claude Sonnet 5.6'],['claude-opus-5-6','Claude Opus 5.6']]},
 gemini:{name:'Gemini',service:'Google AI Studio',link:'https://aistudio.google.com/api-keys',models:[['gemini-helium','Gemini Helium — экономичный'],['gemini-4-neon','Gemini 4 Neon'],['gemini-4-carbon','Gemini 4 Carbon']]},
 deepseek:{name:'DeepSeek',service:'DeepSeek',link:'https://platform.deepseek.com/api_keys',models:[['deepseek-flash','DeepSeek Flash — экономичный'],['deepseek-v4-pro','DeepSeek V4 Pro']]}
});
const gptMention=/(^|\s)@(gpt|grok|claude|gemini|deepseek)(?=\s|$|[,.:!?])/i;
const providerFor=text=>text.match(gptMention)?.[2]?.toLowerCase()||null;
function gptPrompt(text){return text.replace(gptMention,'$1').replace(/^\s*[,.:!?]+\s*/,'').trim();}
function agentLabel(provider,owner,answer){const safe=String(owner||'Владелец').replace(/[\r\n()]/g,' ').trim().slice(0,50)||'Владелец';return agentInfo[provider].name+' ('+safe+'): '+answer;}
function parseAgentLabel(text){if(typeof text!=='string')return null;const m=text.match(/^(GPT|Grok|Claude|Gemini|DeepSeek) \(([^\r\n]{1,50})\):[ \t]*([\s\S]+)$/);if(!m)return null;const p=m[1].toLowerCase();return Object.hasOwn(agentInfo,p)?{provider:p,owner:m[2],body:m[3]}:null;}
// Owner-selected local logos. No bundled brand assets, upload, network request, or provider change.
// The complete pack is encrypted in this browser under a distinct owner-key-derived vault.
const localAiLogoProviders=['gpt','grok','claude','gemini','deepseek'];
const localAiLogoSlot='svyaz-local-ai-logo-v1';
let localAiLogoRead=null,localAiLogoEpoch=0;
const localAiLogoProvider=p=>localAiLogoProviders.includes(p);
const localAiLogoValid=v=>typeof v==='string'&&v.length<=350000&&/^data:image\/(?:jpeg;base64,\/9j\/|png;base64,iVBORw0KGgo)[A-Za-z0-9+/]*={0,2}$/.test(v);
function localAiLogoPackValid(pack){
 return pack&&Object.getPrototypeOf(pack)===Object.prototype&&Object.keys(pack).length===2&&pack.v===1&&
  pack.logos&&Object.getPrototypeOf(pack.logos)===Object.prototype&&Object.keys(pack.logos).length===5&&
  localAiLogoProviders.every(p=>Object.hasOwn(pack.logos,p)&&localAiLogoValid(pack.logos[p]));
}
async function localAiLogoVaultKey(owner,salt){
 const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(owner),'HKDF',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt,info:new TextEncoder().encode('svyaz-local-ai-logo-v1')},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function localAiLogoSeal(owner,pack){
 if(!localAiLogoPackValid(pack))throw Error('invalid logo pack');
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),secret=await localAiLogoVaultKey(owner,salt);
 const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},secret,new TextEncoder().encode(JSON.stringify(pack)));
 return JSON.stringify({v:1,salt:addressB64(salt),iv:addressB64(iv),cipher:addressB64(cipher)});
}
async function localAiLogoOpen(owner,raw){
 if(!raw||raw.length>2400000)return null;
 const s=JSON.parse(raw);if(s.v!==1||typeof s.cipher!=='string'||s.cipher.length>2390000)return null;
 const salt=addressUnb64(s.salt),iv=addressUnb64(s.iv);if(salt.length!==16||iv.length!==12)return null;
 const secret=await localAiLogoVaultKey(owner,salt),clear=await crypto.subtle.decrypt({name:'AES-GCM',iv},secret,addressUnb64(s.cipher));
 const pack=JSON.parse(new TextDecoder().decode(clear));return localAiLogoPackValid(pack)?pack:null;
}
function readLocalAiLogos(){
 if(!key)return Promise.resolve(null);
 const owner=key,epoch=localAiLogoEpoch,old=localAiLogoRead;
 if(old?.owner===owner&&old.epoch===epoch)return old.promise;
 const promise=Promise.resolve().then(()=>localAiLogoOpen(owner,localStorage.getItem(localAiLogoSlot))).catch(()=>null);
 localAiLogoRead={owner,epoch,promise};return promise;
}
function localAiLogoInitials(provider){return {gpt:'GPT',grok:'GR',claude:'CL',gemini:'GE',deepseek:'DS'}[provider]||'AI';}
// Supplied non-personal sprite, local static asset, four provider circles only.
// Keep initials if the image fails; CSS never alters the modal title text.
let clayAiSpriteReady;
function loadClayAiSprite(){
 if(!clayAiSpriteReady)clayAiSpriteReady=new Promise(resolve=>{
  if(typeof document==='undefined'||typeof document.createElement!=='function'||typeof Image!=='function'){resolve(false);return;}
  const image=new Image();image.onload=()=>resolve(image.naturalWidth===2048&&image.naturalHeight===512);image.onerror=()=>resolve(false);image.src=typeof UI_ASSET_FILES!=='undefined'?UI_ASSET_FILES.ai:'/ai-clay-sprite-v1.jpeg';
 });return clayAiSpriteReady;
}
// Separate versioned Grok asset: do not mark the avatar ready until its own image
// actually loads and dimensions match. Other providers retain the shared sprite.
let blackGrokClayReady;
function loadBlackGrokClay(){
 if(!blackGrokClayReady)blackGrokClayReady=new Promise(resolve=>{
  if(typeof document==='undefined'||typeof document.createElement!=='function'||typeof Image!=='function'){resolve(false);return;}
  const image=new Image();image.onload=()=>resolve(image.naturalWidth===332&&image.naturalHeight===332);image.onerror=()=>resolve(false);image.src=typeof UI_ASSET_FILES!=='undefined'?UI_ASSET_FILES.grok:'/grok-clay-black-v1.png';
 });return blackGrokClayReady;
}
function paintDefaultAiLogo(a,provider){
 if(!localAiLogoProvider(provider)||!a.dataset)return;
 if(a.dataset.aiDefaultProvider!==provider)delete a.dataset.aiDefaultReady;
 a.dataset.aiDefaultProvider=provider;
 if(provider==='gemini')return; // independent multicolor spark
 void (provider==='grok'?loadBlackGrokClay():loadClayAiSprite()).then(ready=>{if(ready&&a.dataset.aiDefaultProvider===provider)a.dataset.aiDefaultReady='true';});
}

function applyLocalAiLogo(a,provider,data){
 // The header is decorative: its initials are CSS content, never title text.
 // Preserve exact modal title identity during load, restore, failure and logout.
 const header=a.dataset&&Object.hasOwn(a.dataset,'aiHeaderLabel');
 a.textContent=header?'':localAiLogoInitials(provider);delete a.dataset.localAiLogoPresent;
 if(!localAiLogoValid(data)){paintDefaultAiLogo(a,provider);return;}
 const image=node('img',undefined,'ai-local-logo');image.alt='';image.onerror=()=>{if(image.parentNode===a)applyLocalAiLogo(a,provider,null);};image.src=data;
 a.dataset.localAiLogoPresent='true';a.replaceChildren(image);
}
function paintLocalAiLogo(a,provider){
 if(!localAiLogoProvider(provider)||!key)return;
 a.dataset.localAiLogo=provider;
 const owner=key,epoch=localAiLogoEpoch,promise=readLocalAiLogos();
 void promise.then(pack=>{if(key===owner&&epoch===localAiLogoEpoch&&localAiLogoRead?.promise===promise)applyLocalAiLogo(a,provider,pack?.logos[provider]);});
}
function localAiLogoElements(){
 const elements=[...(document.querySelectorAll?.('[data-local-ai-logo]')||[])];
 if(typeof modalHistory!=='undefined')for(const entry of modalHistory)for(const child of entry.children){
  if(child.dataset?.localAiLogo)elements.push(child);
  if(child.querySelectorAll)elements.push(...child.querySelectorAll('[data-local-ai-logo]'));
 }
 return elements;
}
function resetLocalAiLogos(){
 localAiLogoEpoch++;localAiLogoRead=null;
 for(const a of localAiLogoElements())applyLocalAiLogo(a,a.dataset.localAiLogo,null);
}
async function decodeLocalAiLogoPack(file){
 if(!file||!file.size||file.size>1800000||!['application/json','text/json','application/octet-stream','text/plain',''].includes(file.type))throw Error('invalid logo file');
 const raw=await file.text();if(typeof raw!=='string'||raw.length>1800000||new TextEncoder().encode(raw).byteLength>1800000)throw Error('invalid logo file');
 const pack=JSON.parse(raw);if(!localAiLogoPackValid(pack))throw Error('invalid logo pack');
 for(const provider of localAiLogoProviders){
  const image=new Image();image.src=pack.logos[provider];await image.decode();
  if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth>4096||image.naturalHeight>4096)throw Error('invalid logo dimensions');
 }
 return pack;
}
function localAiLogoControl(){
 if(!key)return null;
 const owner=key,epoch=localAiLogoEpoch,picker=node('input'),layout=node('div',undefined,'local-ai-logo-control');
 const current=()=>key===owner&&localAiLogoEpoch===epoch&&layout.isConnected&&$('modal').open;
 picker.type='file';picker.accept='.json,application/json';picker.hidden=true;
 let busy=false;
 const choose=btn(uiText('Загрузить логотипы ИИ'),()=>{if(current()&&!busy)picker.click();});
 const remove=btn(uiText('Вернуть стандартные логотипы'),()=>{if(!current()||busy||remove.hidden)return;try{localStorage.removeItem(localAiLogoSlot);replace(null);}catch{toast(uiText('Не удалось сохранить локальные логотипы'));}});
 remove.hidden=true;
 const replace=pack=>{
  localAiLogoRead={owner,epoch,promise:Promise.resolve(pack)};
  for(const a of localAiLogoElements())applyLocalAiLogo(a,a.dataset.localAiLogo,pack?.logos[a.dataset.localAiLogo]);
  remove.hidden=!pack;
 };
 const read=readLocalAiLogos();void read.then(pack=>{if(current()&&localAiLogoRead?.promise===read)remove.hidden=!pack;});
 picker.onchange=async()=>{
  const file=picker.files?.[0];picker.value='';if(!file||!current()||busy)return;
  busy=true;choose.disabled=true;remove.disabled=true;
  try{
   const pack=await decodeLocalAiLogoPack(file);if(!current())return;
   const sealed=await localAiLogoSeal(owner,pack);if(!current())return;
   localStorage.setItem(localAiLogoSlot,sealed);replace(pack);toast(uiText('Логотипы сохранены на этом устройстве'));
  }catch{if(current())toast(uiText('Не удалось сохранить локальные логотипы'));}
  finally{busy=false;choose.disabled=false;remove.disabled=false;}
 };
 layout.append(node('small',uiText('Логотипы только на этом устройстве. Выбери файл логотипов JSON; ничего не отправляется на сервер.')),picker,choose,remove);return layout;
}
function aiAvatar(provider){
 const known=typeof provider==='string'&&Object.hasOwn(agentInfo,provider);
 const initials={gpt:'GPT',grok:'GR',claude:'CL',gemini:'GE',deepseek:'DS'};
 const name=known?agentInfo[provider].name:'AI';
 const a=node('span',known?initials[provider]:'AI','message-avatar ai-avatar');
 a.setAttribute('role','img');a.setAttribute('aria-label',name);a.title=name;
 if(known&&typeof paintDefaultAiLogo==='function')paintDefaultAiLogo(a,provider);
 if(known&&typeof paintLocalAiLogo==='function')paintLocalAiLogo(a,provider);
 return a;
}
async function showAgentList(){modal(uiText('Мои ИИ'),node('p',uiText('Загружаем список…')));const d=await api('agents');if(!$('modal').open||$('modal-title').textContent!==uiText('Мои ИИ'))return;const list=node('div',undefined,'agent-list');for(const [p,info] of Object.entries(agentInfo)){const config=d.agents.find(x=>x.provider===p),b=node('button',undefined,'agent-choice');b.type='button';const label=node('span',undefined,'agent-label');label.append(node('strong',info.name),node('small','@'+p+' · '+(config?.configured?uiText('Подключён'):uiText('Не подключён'))));b.append(aiAvatar(p),label,node('span','›','agent-chevron'));b.onclick=()=>showAgentConfig(p).catch(e=>toast(e.message));list.append(b);}modal(uiText('Мои ИИ'),node('p',uiText('У каждого свой ключ, модель и лимит. Вызывай нужного по @имени.')),list,btn(uiText('Назад в профиль'),showProfile));}
async function showGptConfig(){return showAgentList();}
// Explicit click only, checks persisted key and model; no generation.
function grokAccessSummary(d){
 const statuses={unconfigured:'Сохрани API-ключ Grok, чтобы проверить доступ.',vault_error:'Не удалось прочитать сохранённый ключ Grok. Проверь настройки.',unauthorized:'Grok не принял ключ (HTTP 401). Причина блокировки неизвестна.',forbidden:'Grok запретил проверку (HTTP 403). Причина блокировки или ограничения неизвестна.',timeout:'Проверка Grok не завершилась вовремя.',rate:'Grok ограничил частоту запросов (HTTP 429).',unavailable:'Grok временно недоступен.',network:'Не удалось связаться с Grok.',other_http:'Grok отклонил проверку. Причина неизвестна.',cancelled:'Проверка отменена.',bad_response:'Grok вернул непонятный результат.'};
 if(d?.status!=='ok')return uiText(Object.hasOwn(statuses,d?.status)?statuses[d.status]:'Grok вернул непонятный результат.');
 const flag=v=>uiText(v==='yes'?'Да':v==='no'?'Нет':'Неизвестно'),acl=v=>uiText(v==='allowed'?'Разрешено по ACL':v==='denied'?'Нет разрешения в ACL':'Неизвестно');
 return uiText('Ключ заблокирован: ')+flag(d.keyBlocked)+' · '+uiText('Ключ отключён: ')+flag(d.keyDisabled)+' · '+uiText('Команда заблокирована: ')+flag(d.teamBlocked)+' · '+uiText('Доступ к Responses: ')+acl(d.endpoint)+' · '+uiText('Доступ к сохранённой модели: ')+acl(d.model)+'. '+uiText('Это проверка прав ключа, а не пробный запрос модели.')+(d.endpoint==='unknown'?' '+uiText('Точное право Responses не подтверждено. Проверь в кабинете Grok.'):'');
}
function grokAccessControl(title){
 const session=key,box=node('div'),result=node('small',''),help=node('small',uiText('Проверяется сохранённый ключ и его права в Grok. Без сообщений, генерации и расхода лимита ИИ.'));
 result.setAttribute('role','status');let pending=false;
 const current=()=>key===session&&result.isConnected&&$('modal').open&&$('modal-title').textContent===title;
 const button=btn(uiText('Проверить доступ Grok'),async()=>{
  if(pending||!current())return;pending=true;button.disabled=true;result.textContent=uiText('Проверяем доступ Grok…');
  try{const data=await api('grok-access',{confirm:true});if(current())result.textContent=grokAccessSummary(data);}
  catch{if(current())result.textContent=uiText('Не удалось проверить доступ Grok. Автоповтора нет.');}
  finally{pending=false;if(current())button.disabled=false;}
 });
 box.append(help,button,result);return box;
}
async function showAgentConfig(provider){const info=agentInfo[provider];if(!info)return;const title=uiText('Мой ')+info.name,route=provider==='gpt'?'gpt-config':'agent-config?provider='+encodeURIComponent(provider);modal(title,node('p',uiText('Загружаем настройки…')));const d=await api(route);if(!$('modal').open||$('modal-title').textContent!==title)return;const field=node('input'),model=node('select'),instruction=node('textarea'),limit=node('input');field.type='password';field.autocomplete='new-password';field.placeholder=d.configured?uiText('Ключ сохранён; новый — необязательно'):uiText('Вставь ключ ')+info.service;field.setAttribute('aria-label',uiText('API-ключ ')+info.name);for(const [v,label] of info.models){const o=node('option',uiText(label));o.value=v;model.append(o);}model.value=d.model;model.setAttribute('aria-label',uiText('Модель ')+info.name);instruction.value=d.instructions||'';instruction.rows=3;instruction.maxLength=1500;instruction.placeholder=uiText('Например: отвечай кратко, как мой помощник');instruction.setAttribute('aria-label',uiText('Инструкция для агента'));limit.type='number';limit.min=1;limit.max=100;limit.value=d.limit;limit.setAttribute('aria-label',uiText('Запросов в сутки'));const save=async remove=>{const body={model:model.value,instructions:instruction.value,limit:Number(limit.value)};if(provider!=='gpt')body.provider=provider;if(remove)body.removeKey=true;else if(field.value.trim())body.key=field.value.trim();await api(provider==='gpt'?'gpt-config':'agent-config',body);if(aiDialogEntry)void aiDialogRefresh();field.value='';toast(remove?uiText('Ключ удалён'):uiText('Настройки сохранены. Проверка при первом запросе.'));await showAgentConfig(provider);};const guide=node('a',uiText('Получить API-ключ ')+info.service,'gpt-link');guide.href=info.link;guide.target='_blank';guide.rel='noopener noreferrer';const children=[aiAvatar(provider),node('p',d.configured?uiText('Ключ сохранён на твоём сервере.'):uiText('Агент выключен, пока не добавишь ключ.')),node('small',uiText('API оплачивается отдельно. Ключ хранится зашифрованным на твоём сервере и отправляется только выбранному провайдеру. Не используй ключ от другого сервиса.')),guide,node('label',uiText('API-ключ')),field,node('label',uiText('Модель')),model,node('label',uiText('Инструкция агенту')),instruction,node('label',uiText('Лимит запросов в сутки (UTC)')),limit,node('small',uiText('Сегодня: ')+d.used+uiText(' из ')+d.limit+uiText('. До 600 токенов ответа на запрос.')),btn(uiText('Сохранить'),()=>save(false),'primary')];if(provider==='grok'&&d.configured)children.push(grokAccessControl(title));if(d.configured)children.push(btn(uiText('Удалить ключ'),()=>save(true),'danger'));children.push(btn(uiText('Все агенты'),showAgentList));modal(title,...children);}
function hideGptSecrets(text){return String(text).replace(/\b(?:sk-|xai-|AIza|AQ\.)[A-Za-z0-9_.-]{16,}/g,'[API-ключ скрыт]').replace(/#(?:key|invite|join)=[^\s]+/gi,'#[секретная ссылка скрыта]').replace(/\bBearer\s+[A-Za-z0-9._~-]{16,}/gi,'Bearer [ключ скрыт]');}
function gptContextText(value){const text=hideGptSecrets(value);return text.length>900?text.slice(0,900)+'… [сокращено]':text;}
async function buildGptHistory(contact,requestId,prompt){const data=await api('gpt-context',{contact,prompt}),groups=new Map(),recent=data.recent||[],matches=data.matches||[];for(const m of [...recent,...matches]){let group=groups.get(m.contact);if(!group){group=new Map();groups.set(m.contact,group);}if(!group.has(m.id))group.set(m.id,m);}const decorated=new Map();await Promise.all([...groups].map(async ([cid,group])=>{const rows=await decorateE2eeMessages(cid,[...group.values()]);for(const m of rows)decorated.set(cid+'/'+m.id,m);}));const context={total:data.total??0,chats:data.chats??0,includedChats:0,unavailable:0,shortened:0,entries:[]};const used=new Set(),usedChats=new Set(),firstByChat=new Set();const currentChat=(contacts.find(x=>x.id===contact)?.name||'Контакт').slice(0,85);const numbering=new Map();for(const [cid] of groups){const label=contacts.find(c=>c.id===cid)?.name||'Контакт';const same=contacts.filter(c=>c.name===label);numbering.set(cid,same.length>1?label.slice(0,70)+' ('+(same.findIndex(c=>c.id===cid)+1)+')':label.slice(0,85));}const take=m=>{const tag=m.contact+'/'+m.id;if(used.has(tag))return;used.add(tag);const actual=decorated.get(tag);if(!actual||actual.e2eeDisplay==='unavailable'){context.unavailable++;return;}const original=actual.displayBody??actual.body;if(typeof original!=='string')return;const cleaned=gptContextText(original);if(!cleaned.trim())return;const entry={chat:numbering.get(m.contact)||'Контакт',speaker:m.direction==='out'?'Я':'Собеседник',time:m.created,text:cleaned};if(m.contact===contact)entry.current=true;context.entries.push(entry);if(new TextEncoder().encode(JSON.stringify({contact,id:requestId,prompt,currentChat,context})).length>22800||new TextEncoder().encode(JSON.stringify(context)).length>20200){context.entries.pop();return;}usedChats.add(m.contact);if(cleaned.includes('[сокращено]')||original.length>=1800)context.shortened++;};for(const m of recent){if(!firstByChat.has(m.contact)){firstByChat.add(m.contact);take(m);}}for(const m of matches)take(m);for(const m of recent.filter(x=>x.contact===contact).slice(0,12))take(m);for(const m of recent)take(m);context.includedChats=usedChats.size;context.entries.sort((a,b)=>a.time-b.time);return {context,currentChat};}
async function showGptRequest(text,contact){const provider=providerFor(text),info=agentInfo[provider];if(!info)return;const prompt=gptPrompt(text),title=uiText('Спросить ')+info.name;if(!prompt||prompt.length>3000){toast(uiText('После @')+provider+uiText(' напиши вопрос до 3000 символов'));return;}const c=contacts.find(x=>x.id===contact);if(!c?.peer)return;modal(title,node('p',uiText('Проверяем настройки…')));const d=await api(provider==='gpt'?'gpt-config':'agent-config?provider='+encodeURIComponent(provider));if(!$('modal').open||$('modal-title').textContent!==title)return;if(!d.configured){modal(title,node('p',uiText('Добавь личный API-ключ ')+info.name+uiText(' в профиле. Сообщение пока не отправлено.')),btn(uiText('Настроить ')+info.name,()=>showAgentConfig(provider),'primary'));return;}const progress=node('small',''),result=node('textarea',undefined,'gpt-preview');result.rows=5;result.maxLength=3500;result.hidden=true;result.setAttribute('aria-label',uiText('Ответ ')+info.name+uiText(' для проверки и редактирования'));const sessionKey=key;let requestId=id(),questionId=id(),answerId=id(),wireQuestion=null,wireAnswer=null,called=false,questionSent=false,questionDelivered=false,answerReady=false;const send=btn(uiText('Отправить вопрос и ответ в чат'),async()=>{if(busy||key!==sessionKey||!answerReady)return;if(!result.value.trim()){toast(uiText('Ответ пуст'));return;}busy=true;try{if(!wireQuestion)wireQuestion=await prepareE2eeText(contact,questionId,text);if(!wireAnswer)wireAnswer=await prepareE2eeText(contact,answerId,agentLabel(provider,me,result.value.trim()));result.readOnly=true;progress.textContent=uiText('Отправляем вопрос и проверенный ответ…');if(!questionSent){questionDelivered=(await api('send',{contact,id:questionId,text:wireQuestion})).delivered;questionSent=true;}const answerDelivered=(await api('send',{contact,id:answerId,text:wireAnswer})).delivered;if(active===contact&&$('message').value.trim()===text)setComposerText('');renderInlineGptTools(false);if(progress.isConnected)closeModal();await refresh();if(active===contact)scrollLatest();toast(questionDelivered&&answerDelivered?uiText('Ответ ')+info.name+uiText(' отправлен'):uiText('Вопрос и ответ сохранены; доставка в очереди'));}catch(e){progress.textContent=e.message;send.textContent=uiText('Повторить отправку');}finally{busy=false;}},'primary');send.hidden=true;const copyAnswer=btn(uiText('Скопировать ответ'),()=>copy(result.value));copyAnswer.hidden=true;const generate=btn(uiText('Спросить ')+info.name+uiText(' с историей всех чатов'),async()=>{if(busy||called||key!==sessionKey)return;busy=true;try{progress.textContent=uiText('Собираем доступную историю на твоём сервере…');const history=await buildGptHistory(contact,requestId,prompt);if(key!==sessionKey||!progress.isConnected)return;const n=history.context;progress.textContent=uiText('В запрос войдёт ')+n.entries.length+uiText(' из ')+n.total+uiText(' текстовых сообщений; чатов ')+n.includedChats+uiText(' из ')+n.chats+'.'+(n.unavailable?uiText(' Недоступно для расшифровки: ')+n.unavailable+'.':'');called=true;generate.hidden=true;const reply=await api(provider==='gpt'?'gpt':'agent',{contact,id:requestId,prompt,...history,...(provider==='gpt'?{}:{provider})});if(key!==sessionKey||!progress.isConnected){toast(uiText('Агент ответил, но окно закрыто. В переписку ничего не отправлено.'));return;}result.value=reply.answer;result.hidden=false;send.hidden=false;copyAnswer.hidden=false;answerReady=true;progress.textContent+=uiText(' Проверь ответ перед отправкой: сейчас его видишь только ты.');}catch(e){progress.textContent=e.message;if(called)generate.hidden=true;}finally{busy=false;}},'primary');modal(title,node('small',uiText('Собеседник: ')+(c.name||uiText('Контакт'))),node('p',prompt,'gpt-preview'),node('small',uiText('При запросе ')+info.service+uiText(' получит доступные фрагменты истории всех твоих чатов, включая расшифрованный текст на этом устройстве. Учитываются последние и подходящие по словам сообщения в ограниченном объёме. Запрос расходует твой API-лимит. Вопрос и ответ пока не уйдут собеседнику: сначала проверь ответ.')),node('small',uiText('Осталось запросов сегодня: ')+Math.max(0,d.limit-d.used)),generate,progress,result,send,copyAnswer,btn(uiText('Закрыть'),()=>modalBack()));}

function profileFields(details){
 const box=node('div',undefined,'profile-fields'),phone=node('input'),email=node('input'),links=node('div',undefined,'profile-links'),entries=[];
 const field=(label,input)=>{const wrap=node('label',undefined,'profile-field');wrap.append(node('span',label),input);return wrap;};
 phone.type='tel';phone.autocomplete='tel';phone.placeholder='+7 900 000 00 00';phone.maxLength=40;phone.value=details?.phone||'';
 email.type='email';email.autocomplete='email';email.placeholder='name@example.com';email.maxLength=150;email.value=details?.email||'';
 const add=node('button',uiText('+ Добавить ссылку'),'secondary');add.type='button';add.onclick=()=>addLink('');
 function addLink(value){if(entries.length>=5)return;const row=node('div',undefined,'profile-link-edit'),input=node('input');input.type='url';input.placeholder='https://…';input.maxLength=300;input.value=value;input.setAttribute('aria-label',uiText('Ссылка профиля'));const remove=btn('×',()=>{entries.splice(entries.indexOf(input),1);row.remove();add.disabled=false;},'profile-link-remove');remove.setAttribute('aria-label',uiText('Удалить ссылку'));remove.title=uiText('Удалить ссылку');if(typeof deepActionGlyph==='function')deepActionGlyph(remove,'close');entries.push(input);row.append(input,remove);links.append(row);add.disabled=entries.length>=5;}
 for(const url of details?.links||[])addLink(url);
 box.append(field(uiText('Телефон'),phone),field(uiText('Электронная почта'),email),node('span',uiText('Ссылки'),'profile-field-label'),links,add);
 return {element:box,value:()=>{const p=phone.value.trim(),e=email.value.trim();if(p&&!/^\+?[\d ()-]{3,40}$/.test(p))throw Error(uiText('Проверь номер телефона'));if(e&&!email.checkValidity())throw Error(uiText('Проверь электронную почту'));const urls=entries.map(x=>x.value.trim()).filter(Boolean).map(x=>{try{const u=new URL(x);if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.href.length>300)throw Error();return u.href;}catch{throw Error(uiText('Введи полную ссылку, начиная с https://'));}});return {phone:p,email:e,links:urls};}};
}
function showLanguageSettings(){
 const options=node('div',undefined,'theme-choices language-choices');
 for(const [value,label] of [['ru','Русский'],['en','English']]){
  const b=btn(label,()=>changeInterfaceLanguage(value),'theme-choice');
  b.setAttribute('aria-pressed',String(uiLanguage===value));
  options.append(b);
 }
 modal(uiText('Язык интерфейса'),node('p',uiText('Выбери язык интерфейса только на этом устройстве. Сообщения и язык перевода не изменятся.')),options);
}
function changeInterfaceLanguage(language){
 if(language===uiLanguage)return;
 if(typeof receiverMutationBusy!=='undefined'&&receiverMutationBusy){toast(uiText('Сначала заверши действие с источником API.'));return;}
 if(currentCall||inlineRecord||recordUpload||mediaUploadBusy||busy||aiDialogBusy.size){toast(uiText('Сначала заверши звонок, запись или отправку.'));return;}
 if(groupsMvpBusy||groupsMvpInvite||groupsMvpDraft?.text?.trim()){toast(uiText('Сначала заверши действие в группе.'));return;}
 if($('message').value.trim()||recordDrafts.size||mediaUploadDrafts.size||aiDialogDrafts.size){toast(uiText('Сначала отправь, сохрани или удали черновики.'));return;}
 if(!saveLanguage(localStorage,language)){toast(uiText('Не удалось сохранить язык на этом устройстве.'));return;}
 location.reload();
}
// Personal access key is shown only on explicit request in the authenticated
// owner's current view. Never place the credential in attributes or modal history.
let ownerKeyView=null;
function ownerKeySessionCurrent(epoch){
 return !!key&&!!me&&epoch===syncSession&&!syncTransition&&!document.hidden&&!$('app').hidden;
}
function ownerKeyCurrent(view){
 return !!view&&ownerKeyView===view&&ownerKeySessionCurrent(view.epoch)&&$('modal').open&&$('modal-body').contains(view.screen);
}
function hideOwnerKey(view){
 if(!view)return;
 clearTimeout(view.timer);view.timer=0;
 const selection=document.getSelection?.();
 if(selection&&(view.output.contains(selection.anchorNode)||view.output.contains(selection.focusNode)))selection.removeAllRanges();
 view.output.textContent='';view.output.hidden=true;
 view.revealed=false;view.toggle.textContent=uiText('Показать личный ключ');
}
function clearOwnerKeyView(){
 const view=ownerKeyView;ownerKeyView=null;
 if(!view)return;
 hideOwnerKey(view);view.toggle.disabled=true;
}
function showOwnerKey(){
 const epoch=syncSession;
 if(!ownerKeySessionCurrent(epoch))return;
 const screen=node('div',undefined,'owner-key-screen'),output=node('code',undefined,'owner-key-value');
 output.hidden=true;output.dir='ltr';output.setAttribute('aria-label',uiText('Личный ключ'));
 const view={epoch,screen,output,toggle:null,timer:0,revealed:false};
 const toggle=node('button',uiText('Показать личный ключ'),'primary');
 toggle.type='button';view.toggle=toggle;
 toggle.onclick=()=>{
  if(!ownerKeyCurrent(view)){hideOwnerKey(view);return;}
  if(view.revealed){hideOwnerKey(view);return;}
  output.textContent=key;output.hidden=false;view.revealed=true;toggle.textContent=uiText('Скрыть личный ключ');
  view.timer=setTimeout(()=>{if(ownerKeyView===view)hideOwnerKey(view);},60000);
 };
 screen.append(node('p',uiText('Любой, у кого есть личный ключ, может управлять твоим аккаунтом. Показывай его только себе.'),'sheet-note'),node('p',uiText('Для входа на другом устройстве введи ключ вручную. Он будет скрыт через 60 секунд.'),'sheet-note'),output,toggle);
 modal(uiText('Личный ключ'),screen);ownerKeyView=view;
}
function showProfile(){const profileEpoch=syncSession,fallback=(me||'?').slice(0,1).toUpperCase(),preview=node('div',fallback,'profile-preview logo big'),name=node('input'),picker=node('input'),detail=node('small',uiText('Имя, фото и заполненные поля видны подключённым контактам. Удалить их можно здесь.'));const fields=profileFields(ownDetails),fieldSnapshot=()=>JSON.stringify([...fields.element.querySelectorAll('input')].map(input=>input.value)),originalFields=fieldSnapshot();name.value=me;name.maxLength=50;name.placeholder=uiText('Имя');name.setAttribute('aria-label',uiText('Твоё имя'));picker.type='file';picker.accept='image/*';picker.hidden=true;let selected,loading=false;const save=btn(uiText('Сохранить профиль'),async()=>{if(loading)throw Error(uiText('Подожди, фото обрабатывается'));if(!name.value.trim())throw Error(uiText('Введите имя'));const data={name:name.value.trim(),details:fields.value()};if(selected!==undefined)data.avatar=selected;const d=await api('profile',data);setMyProfile({name:d.name,profile_version:d.version,avatar_present:!!d.avatar,details:d.details});if(d.avatar){avatarCache.set('myself',{version:d.version,promise:Promise.resolve(d.avatar)});}if($('modal-title').textContent===uiText('Мой профиль'))modalBack();toast(uiText('Профиль сохранён'));void refresh();},'primary');const choose=btn(uiText('Выбрать фото'),()=>picker.click());const remove=btn('',()=>{selected=null;avatarImage(preview,null,fallback);remove.hidden=true;},'profile-photo-remove');remove.title=uiText('Убрать фото');remove.setAttribute('aria-label',uiText('Убрать фото'));remove.hidden=!ownAvatarPresent;deepActionGlyph(remove,'close');const photoWrap=node('div',undefined,'profile-photo-wrap');photoWrap.append(preview,remove);picker.onchange=async()=>{const file=picker.files?.[0];if(!file)return;loading=true;save.disabled=true;choose.disabled=true;remove.disabled=true;try{selected=await compressAvatar(file);avatarImage(preview,selected,fallback);remove.hidden=false;}catch(e){toast(e.message);}finally{loading=false;save.disabled=false;choose.disabled=false;remove.disabled=false;picker.value='';}};const hero=node('div',undefined,'sheet-profile-hero'),displayName=node('h2',me||uiText('Мой профиль')),nameField=node('label',undefined,'profile-field');nameField.append(node('span',uiText('Твоё имя')),name);choose.classList.add('sheet-photo-action');hero.append(photoWrap,displayName,choose);name.oninput=()=>{displayName.textContent=name.value.trim()||uiText('Мой профиль');};const editCard=sheetCard(nameField,fields.element);editCard.classList.add('profile-edit-card');detail.classList.add('sheet-note');modal(uiText('Мой профиль'),hero,picker,editCard,detail,save,settingsGroup(settingsRow(uiText('Язык'),'language','blue',()=>{if(loading||selected!==undefined||name.value!==me||fieldSnapshot()!==originalFields){toast(uiText('Сначала сохрани изменения профиля.'));return;}showLanguageSettings();},uiLanguage==='ru'?'Русский':'English'),settingsRow(uiText('Мои ИИ'),'ai','purple',showAgentList),settingsRow(uiText('Личный ключ'),'lock','blue',()=>{if(profileEpoch!==syncSession||!hero.isConnected||!$('modal').open||$('modal-title').textContent!==uiText('Мой профиль'))return;if(loading||save.disabled||selected!==undefined||name.value!==me||fieldSnapshot()!==originalFields){toast(uiText('Сначала сохрани изменения профиля.'));return;}showOwnerKey();})));if(ownAvatarPresent)cachedAvatar(null,ownAvatarVersion).then(data=>{if(selected===undefined)avatarImage(preview,data,fallback);}).catch(()=>{});}


document.addEventListener('visibilitychange',()=>{if(document.hidden)clearOwnerKeyView();});window.addEventListener('pagehide',clearOwnerKeyView);
$('modal').addEventListener('close',()=>{if(!$('modal').open)clearOwnerKeyView();});

let storageByChat={},storageCheckedAt=0,storageLoading=false;
function storageSize(n){n=Number(n)||0;return n>=1048576?(n/1048576).toLocaleString(uiLocale(),{maximumFractionDigits:1})+uiText(' МБ'):n>=1024?(n/1024).toLocaleString(uiLocale(),{maximumFractionDigits:1})+uiText(' КБ'):n+uiText(' Б');}
function chatWeight(id){const v=storageByChat[id];return v?storageSize(v.text.bytes+v.media.bytes):storageCheckedAt?uiText('0 Б'):'…';}
async function refreshStorage(force=false){if(!key||storageLoading||(!force&&Date.now()-storageCheckedAt<30000))return;storageLoading=true;const session=key;try{const result=await api('chat-storage');if(key!==session)return;storageByChat=result;storageCheckedAt=Date.now();renderContacts();}catch{}finally{storageLoading=false;}}
function storageTotals(entries){
 return entries.reduce((total,v)=>({text:{count:total.text.count+(Number(v?.text?.count)||0),bytes:total.text.bytes+(Number(v?.text?.bytes)||0)},media:{count:total.media.count+(Number(v?.media?.count)||0),bytes:total.media.bytes+(Number(v?.media?.bytes)||0)}}),{text:{count:0,bytes:0},media:{count:0,bytes:0}});
}
function storageSummary(v){return uiText('Текст: ')+storageSize(v.text.bytes)+' · '+v.text.count+uiText(' сообщ. | Медиа: ')+storageSize(v.media.bytes)+' · '+v.media.count+uiText(' файлов');}
async function showStorageSettings(){
 const title=uiText('Память и очистка'),session=key,loading=node('p',uiText('Считаем объём…'));
 modal(title,loading);
 try{
  const result=await api('chat-storage');
  if(key!==session||!loading.isConnected||!$('modal').open)return;
  const total=storageTotals(Object.values(result)),linked=contacts.filter(c=>c.peer),known=new Set(linked.map(c=>c.id));
  const bytes=c=>storageTotals([result[c.id]]).text.bytes+storageTotals([result[c.id]]).media.bytes;
  const list=node('div',undefined,'settings-group storage-contact-list');
  for(const c of [...linked].sort((a,b)=>bytes(b)-bytes(a)||(a.name||'').localeCompare(b.name||'','ru'))){
   const amount=storageSize(bytes(c)),detail=storageSummary(storageTotals([result[c.id]])),label=(c.name||uiText('Контакт'))+(c.archived?uiText(' · архив'):'');
   if(c.archived){const row=node('div',undefined,'storage-contact-row');row.append(node('strong',label),node('span',amount),node('small',detail+uiText(' · только для чтения')));list.append(row);}
   else{const row=btn('',()=>showChatStorage(c),'storage-contact-row storage-contact-button');row.append(node('strong',label),node('span',amount),node('small',detail));row.setAttribute('aria-label',uiText('Очистка чата: ')+label+', '+amount);list.append(row);}
  }
  const other=Object.entries(result).filter(([id])=>!known.has(id));
  if(other.length){const totals=storageTotals(other.map(([,v])=>v));const row=node('div',undefined,'storage-contact-row');row.append(node('strong',uiText('Другие данные')),node('span',storageSize(totals.text.bytes+totals.media.bytes)),node('small',storageSummary(totals)));list.append(row);}
  modal(title,sheetCard(node('h2',storageSize(total.text.bytes+total.media.bytes),'storage-total'),node('small',storageSummary(total))),node('small',uiText('Объём содержимого без служебных данных базы. Незавершённые загрузки не учитываются.')),...(list.childNodes.length?[node('h3',uiText('По чатам')),list]:[node('p',uiText('Пока нет подключённых чатов'))]));
 }catch(e){if(key===session&&loading.isConnected&&$('modal').open)modal(title,node('p',e.message),btn(uiText('Повторить'),showStorageSettings,'primary'));}
}
function showChatStorage(c){
 c=contacts.find(x=>x.id===c.id);if(!c?.peer||c.archived){toast(uiText('Этот чат недоступен для очистки'));return;}
 const title=uiText('Очистка чата'),session=key,type=node('select'),from=node('input'),to=node('input'),summary=node('p',uiText('Считаем объём…')),hint=node('small',uiText('Даты включительно, по времени телефона. Пустые поля — без ограничения.'));
 for(const [value,label] of [['media',uiText('Медиа и файлы')],['text',uiText('Текстовые сообщения')],['all',uiText('Вся переписка')]]){const option=node('option',label);option.value=value;type.append(option);}
 type.setAttribute('aria-label',uiText('Что удалить'));from.type=to.type='date';from.setAttribute('aria-label',uiText('Начальная дата'));to.setAttribute('aria-label',uiText('Конечная дата'));
 const dates=node('div',undefined,'storage-dates');for(const [label,input] of [[uiText('С'),from],[uiText('По'),to]]){const box=node('label',label);box.append(input);dates.append(box);}
 const range=()=>{const start=from.value?new Date(from.value+'T00:00:00'):null,end=to.value?new Date(to.value+'T00:00:00'):null;if(end)end.setDate(end.getDate()+1);if(start&&end&&start>=end)throw Error(uiText('Дата «С» должна быть не позже даты «По»'));return {contact:c.id,kind:type.value,from:start?start.getTime():null,to:end?end.getTime():null};};
 const updateSummary=v=>summary.textContent=storageSummary(v);
 modal(title,node('p',c.name||uiText('Контакт')),summary,node('small',uiText('Объём содержимого, без служебных данных базы. Незавершённые загрузки не учитываются.')),node('label',uiText('Что удалить')),type,dates,hint,btn(uiText('Проверить и очистить'),async()=>{
  const params=range(),data=await api('chat-cleanup',params);if(key!==session||!summary.isConnected||!$('modal').open)return;
  const selected=params.kind==='all'?[data.text,data.media]:[data[params.kind]],count=selected.reduce((n,v)=>n+v.count,0),bytes=selected.reduce((n,v)=>n+v.bytes,0);
  if(!count){toast(uiText('За этот период ничего нет'));return;}
  const prompt=node('p',uiText('Будет удалено с твоего сервера: ')+count+uiText(' сообщ. / файлов (')+storageSize(bytes)+').');
  modal(uiText('Подтвердить очистку'),prompt,node('small',uiText('Контакт останется. У собеседника история сохранится. Новые сообщения могут поступать после очистки.')),btn(uiText('Удалить выбранное'),async()=>{
   if(key!==session||!prompt.isConnected||!$('modal').open||!contacts.some(x=>x.id===c.id&&x.peer&&!x.archived))throw Error(uiText('Чат или сеанс изменился'));
   const result=await api('chat-cleanup',{...params,confirm:true});if(key!==session)return;chatCache.delete(c.id);chatFetches.delete(c.id);storageByChat[c.id]=result.storage;
   if(active===c.id){clearChatSearch();clearInlineRecordedPlayers();messages=[];more=false;renderMessages(true);}contactRenderSig='';renderContacts();if(prompt.isConnected&&$('modal').open)void showStorageSettings();await refresh();toast(uiText('История очищена'));
  },'danger'),btn(uiText('Назад'),()=>showChatStorage(c)));
 },'primary'));
 api('chat-cleanup',{contact:c.id,kind:'all'}).then(v=>{if(summary.isConnected)updateSummary(v);}).catch(e=>{if(summary.isConnected)summary.textContent=e.message;});
}

// Calls use direct WebRTC (STUN only). No TURN service, recording or paid relay.
let currentCall=null,callPolling=false,callPollTimer=null,callEpoch=0,lastCallDiagnostic=null,callUsageByContact={},callUsageMonth='',callUsageChecked=0;
const seenCallEvents=new Set();
function callBytes(n){if(n>=1e9)return (n/1e9).toLocaleString(uiLocale(),{maximumFractionDigits:1})+uiText(' ГБ');if(n>=1e6)return (n/1e6).toLocaleString(uiLocale(),{maximumFractionDigits:1})+uiText(' МБ');if(n>=1000)return Math.round(n/1000)+uiText(' КБ');return (n||0)+uiText(' Б');}
async function refreshCallUsage(force=false){if(!key||!me||syncTransition||(!force&&Date.now()-callUsageChecked<60000))return;callUsageChecked=Date.now();const session=key,epoch=callEpoch,syncEpoch=syncSession;try{const d=await api('call-usage');if(key!==session||epoch!==callEpoch||syncEpoch!==syncSession||syncTransition)return;callUsageMonth=d.month;callUsageByContact=Object.fromEntries(d.contacts.map(c=>[c.contact,c.bytes]));renderContacts();}catch{}}
function updateChatCallActions(c){const peer=!!c?.peer,callable=peer&&!c.archived;$('chat-call-actions').hidden=!peer;$('chat-call-audio').hidden=!callable;$('chat-call-video').hidden=!callable;}
function startChatHeaderCall(mode){
 const c=contacts.find(x=>x.id===active);if(!c?.peer||c.archived)return;
 if(currentCall){toast(uiText('Звонок уже идёт'));return;}return startCall(c,mode);
}
$('chat-call-audio').onclick=()=>startChatHeaderCall('audio');
$('chat-call-video').onclick=()=>startChatHeaderCall('video');
function contactProfileAvatar(c){const avatar=node('div',undefined,'avatar contact-profile-avatar');paintAvatar(avatar,(c.name||'?').slice(0,1).toUpperCase(),c.id,c.profile_version,!!c.avatar_present);return avatar;}
async function showRepairConnection(c,oldLink){
 const title=uiText('Восстановление связи');modal(title,node('p',uiText('Проверяем пару без изменения переписки…')));
 const d=await api('reconnect-check',{contact:c.id,...(oldLink?{oldLink}:{})});
 if(!$('modal').open||$('modal-title').textContent!==title)return;
 if(d.status==='matched'){modal(title,node('p',uiText('Подключение подтверждено. Создавать замену не нужно.')),btn(uiText('Назад'),modalBack));return;}
 if(!['unverified','different-id','different-secret'].includes(d.status)){modal(title,node('p',d.status==='upgrade-needed'?uiText('Собеседнику нужно обновить сервер.'):uiText('Не удалось проверить подключение. Оба сервера должны быть доступны.')),btn(uiText('Повторить'),()=>showRepairConnection(c,oldLink),'primary'),btn(uiText('Назад'),modalBack));return;}
 const evidence=d.status==='different-id'?uiText('Старая ссылка подтверждает другой активный идентификатор на сервере собеседника.'):d.status==='different-secret'?uiText('Старая ссылка подтверждает другой секрет подключения.'):uiText('Собеседник не подтвердил текущую пару (403). Это может быть несовпадение идентификаторов, ключей или другая ошибка доступа; само по себе не доказывает поломку.');
 const oldField=node('input');oldField.placeholder=uiText('Старая ссылка (если есть)');oldField.autocomplete='off';oldField.setAttribute('aria-label',uiText('Старая ссылка собеседника'));
 const fresh=node('input');fresh.placeholder=uiText('Новая ссылка восстановления от собеседника');fresh.autocomplete='off';fresh.setAttribute('aria-label',uiText('Новая ссылка восстановления'));
 const explain=uiText('Обе стороны должны подтвердить восстановление. Старая переписка и её ключи останутся в архиве только для чтения. Будет создан отдельный чат; защищённый чат потребует новой сверки ключей.');
 modal(title,node('p',evidence),node('small',explain),oldField,btn(uiText('Проверить старую ссылку'),()=>{const link=validInvite(oldField.value.trim());if(!link||new URL(link).origin!==c.peer)throw Error(uiText('Нужна старая ссылка этого собеседника'));return showRepairConnection(c,link);}),btn(uiText('Создать новую ссылку восстановления'),()=>modal(uiText('Подтвердить создание ссылки'),node('p',explain),node('p',uiText('Передайте ссылку вручную этому собеседнику. Создание ссылки само по себе не архивирует чат.')),btn(uiText('Подтверждаю создание'),async()=>{const r=await api('reconnect-invite',{contact:c.id,confirm:true});modal(uiText('Ссылка восстановления'),node('p',uiText('Передай эту ссылку только выбранному собеседнику. Он должен открыть старый чат → «Профиль контакта» → «Проверить и восстановить», вставить ссылку и подтвердить восстановление.')),...linkBox(r.link));await refresh();},'primary'),btn(uiText('Отмена'),modalBack)),'primary'),fresh,btn(uiText('Принять новую ссылку восстановления'),()=>{const link=validInvite(fresh.value.trim());if(!link||new URL(link).origin!==c.peer)throw Error(uiText('Нужна новая ссылка этого собеседника'));modal(uiText('Подтвердить восстановление'),node('p',explain),btn(uiText('Подтверждаю восстановление'),async()=>{const r=await api('reconnect-accept',{contact:c.id,link,confirm:true});closeModal();await refresh();const next=contacts.find(x=>x.id===r.id);if(next)select(next,true);toast(uiText('Связь восстановлена; старый чат сохранён в архиве'));},'primary'),btn(uiText('Отмена'),modalBack));},'primary'),btn(uiText('Назад'),modalBack));
}
// Profile action glyphs use the existing outline paths; the filter's two masks
// are restricted to SourceAlpha, so both shadows stay inside the glyphs. Each
// icon has its own ID (including retained modal history), no hidden SVG dependency.
let profileRecessSerial=0;
function profileRecessIcon(name,source=null){
 const shared=!source&&['phone','chat','video','search'].includes(name);
 const svg=source||uiIcon(name,23),ns='http://www.w3.org/2000/svg',fid='profile-recess-'+(++profileRecessSerial);
 const make=(tag,attrs={})=>{const el=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));return el;};
 const defs=make('defs'),filter=make('filter',{id:fid,x:0,y:0,width:24,height:24,filterUnits:'userSpaceOnUse',primitiveUnits:'userSpaceOnUse','color-interpolation-filters':'sRGB'});
 const inner=(key,dx,dy,blur,color,opacity)=>{
  filter.append(make('feOffset',{in:'SourceAlpha',dx,dy,result:key+'Offset'}),
    make('feGaussianBlur',{in:key+'Offset',stdDeviation:blur,result:key+'Blur'}),
    make('feComposite',{in:'SourceAlpha',in2:key+'Blur',operator:'out',result:key+'Mask'}),
    make('feFlood',{'flood-color':color,'flood-opacity':opacity,result:key+'Color'}),
    make('feComposite',{in:key+'Color',in2:key+'Mask',operator:'in',result:'inner'+key}));
 };
 // The lower/right porcelain lip is lit outside the cavity; the cavity's
 // own upper/left wall is dark. No cast shadow outside the symbol.
 if(shared){const tone=typeof UI_NAV_RECESS!=='undefined'?UI_NAV_RECESS:{shade:[.5,.6,.4,'#15191f',.76],light:[-.35,-.45,.35,'#e4e9f0',.30]};svg.setAttribute('stroke-width','1.5');for(const shape of svg.children)shape.setAttribute('stroke-width','1.5');inner('Shade',...tone.shade);inner('Light',...tone.light);}
 else{filter.append(make('feOffset',{in:'SourceAlpha',dx:.7,dy:.85,result:'lipOffset'}),
   make('feGaussianBlur',{in:'lipOffset',stdDeviation:.23,result:'lipBlur'}),
   make('feComposite',{in:'lipBlur',in2:'SourceAlpha',operator:'out',result:'lipMask'}),
   make('feFlood',{class:'profile-recess-lip','flood-color':'#ffffff','flood-opacity':.8,result:'lipColor'}),
   make('feComposite',{in:'lipColor',in2:'lipMask',operator:'in',result:'porcelainLip'}));
 inner('Shade',1.05,1.15,.42,'#090d13',.97);inner('Light',-.45,-.6,.42,'#bcc6d2',.37);}
 const merge=make('feMerge');for(const inName of (shared?['SourceGraphic','innerShade','innerLight']:['porcelainLip','SourceGraphic','innerShade','innerLight']))merge.append(make('feMergeNode',{in:inName}));filter.append(merge);defs.append(filter);
 const glyph=make('g',{filter:'url(#'+fid+')'});glyph.append(...svg.children);svg.append(defs,glyph);return svg;
}
// Actual action glyphs use the same local recessed SourceAlpha filter.
function deepActionGlyph(button,name){button.replaceChildren(profileRecessIcon(name));}
function agentGearProfileButton(c,profileAnchor){
 const button=btn('',()=>showAgentCheckSettings(c,profileAnchor),'agent-gear-button'),label=uiText('Настройки агента');button.setAttribute('aria-label',label);button.title=label;
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),gear=document.createElementNS(ns,'polygon'),hole=document.createElementNS(ns,'circle');
 for(const [k,v] of Object.entries({width:20,height:20,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.5','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,String(v));
 gear.setAttribute('points','9.83,3.89 10.09,2.18 13.91,2.18 14.17,3.89 16.20,4.73 17.59,3.71 20.29,6.41 19.27,7.80 20.11,9.83 21.82,10.09 21.82,13.91 20.11,14.17 19.27,16.20 20.29,17.59 17.59,20.29 16.20,19.27 14.17,20.11 13.91,21.82 10.09,21.82 9.83,20.11 7.80,19.27 6.41,20.29 3.71,17.59 4.73,16.20 3.89,14.17 2.18,13.91 2.18,10.09 3.89,9.83 4.73,7.80 3.71,6.41 6.41,3.71 7.80,4.73');hole.setAttribute('cx','12');hole.setAttribute('cy','12');hole.setAttribute('r','3.6');svg.append(gear,hole);button.append(svg);return button;
}
function showContactProfile(c){
 c=contacts.find(x=>x.id===c.id)||c;if(!c.peer)return;
 const hero=node('div',undefined,'contact-profile-hero'),nameRow=node('div',undefined,'contact-profile-name');nameRow.append(node('h2',c.name||uiText('Контакт')));if(!c.archived){const status=node('span',undefined,'contact-connected-dot');status.setAttribute('role','img');status.setAttribute('aria-label',uiText('Подключён'));status.title=uiText('Подключён');nameRow.append(status);}hero.append(contactProfileAvatar(c),nameRow);if(c.archived)hero.append(node('small',uiText('Архив · только для чтения')));else if(typeof agentCheckForContact==='function'&&agentCheckForContact(c)){const agentRow=node('div',undefined,'agent-contact-profile-row');agentRow.append(node('small',uiText('Агент'),'agent-contact-profile-label'),agentGearProfileButton(c,hero));hero.append(agentRow);}
 const actions=node('div',undefined,'contact-profile-actions');
 const action=(icon,label,fn)=>{const b=btn('',fn,'profile-action');const glyph=node('span',undefined,'profile-action-icon');glyph.append(profileRecessIcon(icon));b.setAttribute('aria-label',label);b.title=label;b.append(glyph);if(c.archived&&icon==='chat')b.append(node('span',label,'profile-action-label'));return b;};
 const call=mode=>{if(currentCall){toast(uiText('Звонок уже идёт'));return;}return startCall(c,mode);};
 actions.append(action('chat',c.archived?uiText('Архив'):uiText('Чат'),()=>{closeModal();select(c,true);}));if(!c.archived)actions.append(action('phone',uiText('Звонок'),()=>call('audio')),action('video',uiText('Видео'),()=>call('video')));
 const info=node('div',undefined,'contact-profile-info');
 function infoRow(label,value,href){const row=node('div',undefined,'contact-profile-row'),v=node(href?'a':'span',value);if(href){v.href=href;if(/^https?:/.test(href)){v.target='_blank';v.rel='noopener noreferrer';}}row.append(node('small',label),v);info.append(row);}
 const details=c.details||{};
 if(details.phone)infoRow(uiText('Телефон'),details.phone,'tel:'+details.phone.replace(/[^+0-9]/g,''));
 if(details.email)infoRow(uiText('Почта'),details.email,'mailto:'+details.email.split('@').map(encodeURIComponent).join('@'));
 for(const link of details.links||[]){try{const u=new URL(link);if(['https:','http:'].includes(u.protocol)&&!u.username&&!u.password)infoRow(uiText('Ссылка'),u.href,u.href);}catch{}}
 const total=Object.values(callUsageByContact).reduce((a,b)=>a+b,0);
 infoRow(uiText('Трафик звонков за месяц'),callBytes(contactCallBytes(contacts,c.peer,callUsageByContact)));
 infoRow(uiText('Всего по контактам'),callBytes(total));
 if(lastCallDiagnostic?.contact===c.id)infoRow(uiText('Последняя диагностика звонка'),callDiagnosticText(lastCallDiagnostic.code));
 const more=node('details',undefined,'contact-profile-more');more.append(node('summary',uiText('О подключении')),node('small',c.peer),node('small',uiText('Прямые звонки без платного ретранслятора. Для звонка у обоих должна быть открыта «Связь». Трафик — расход интернета, не квота Cloudflare.')),...(c.archived?[node('small',uiText('Архив защищён от изменения и удаления; старые ключи остаются в браузере.'))]:[...(typeof showAgentCheckSettings==='function'&&!agentCheckForContact(c)?[btn(uiText(typeof agentCheckCanImport==='function'&&agentCheckCanImport(c)?'Перенести метку и расписание':'Пометить как агента'),()=>toggleAgentContact(c,hero))]:[]),btn(uiText('Проверить и восстановить'),()=>showRepairConnection(c)),btn(uiText('Удалить контакт и историю'),()=>confirmRemoveContact(c),'danger')]));
 const related=contactConnections(contacts,c.peer).filter(x=>x.id!==c.id);
 const otherChats=node('details',undefined,'contact-profile-more');
 if(related.length){otherChats.append(node('summary',uiText('Другие подключения (')+related.length+')'),node('small',uiText('Старые переписки и ключи шифрования сохранены.')));for(const x of related){const stamp=Number(x.last_message_at)||Number(x.created)||0,label=(x.name||uiText('Контакт'))+(stamp?' · '+new Date(stamp).toLocaleString(uiLocale(),{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'')+(x.e2ee_secure?uiText(' · защищённый'):'')+(x.archived?uiText(' · архив'):'');otherChats.append(btn(label,()=>{closeModal();select(x,true);}));}}
 modal(uiText('Профиль контакта'),hero,actions,info,...(related.length?[otherChats]:[]),more);
}
function confirmRemoveContact(c){modal(uiText('Удалить контакт?'),node('p',uiText('Сообщения исчезнут только с твоего сервера. У собеседника история сохранится.')),btn(uiText('Удалить'),async()=>{if(currentCall?.contact===c.id)void endCall(currentCall,true);await api('remove',{id:c.id});ordinaryDropDraft(c.id);removeRecordContact(c.id);discardMediaUploadDraft(c.id);renderMediaUploadDraft();chatCache.delete(c.id);chatFetches.delete(c.id);if(active===c.id){clearInlineRecordedPlayers();active=null;messages=[];clearChatSearch();$('composer').hidden=true;updateChatCallActions(null);$('chat-search-toggle').hidden=true;$('e2ee-toggle').hidden=true;$('chat-menu').hidden=true;$('peer-name').textContent=uiText('Переписка');$('app').classList.remove('chat-open');} closeModal();await refresh();renderMessages(true);},'danger'));}
const CALL_DIAGNOSTICS=Object.freeze({
 'PERMISSION-UNSUPPORTED':'Браузер не поддерживает доступ к микрофону или WebRTC. Открой «Связь» в актуальном Safari.',
 'PERMISSION-DENIED':'Доступ к микрофону или камере не разрешён. Проверь разрешения Safari и iOS.',
 'PERMISSION-DEVICE':'Микрофон или камера не найдены либо заняты другим приложением.',
 'PERMISSION-PROFILE':'Камера не поддерживает предложенный режим.',
 'PERMISSION-TIMEOUT':'Не получено разрешение или медиапоток от устройства.',
 'PERMISSION-FAILED':'Не удалось получить доступ к микрофону или камере.',
 'SIGNAL-OLD':'Сервер собеседника не поддерживает сигнал звонка или недоступен по этому пути.',
 'SIGNAL-AUTH':'Сервер собеседника не подтвердил подключение. Проверь связь контакта.',
 'SIGNAL-CONTACT':'Контакт не подключён.',
 'SIGNAL-CLOSED':'Собеседник уже завершил вызов или сигнал конфликтует.',
 'SIGNAL-BUSY':'Слишком много сигналов звонка. Повтори позднее.',
 'SIGNAL-PAYLOAD':'Не удалось передать корректный сигнал звонка.',
 'SIGNAL-NETWORK':'Не удалось передать сигнал серверу собеседника. Проверь интернет и доступность сервера.',
 'SIGNAL-POLL':'Не удалось получить события звонка; повторяем запрос.',
 'SIGNAL-NO-ANSWER':'Ответ не получен. Оба участника должны держать приложение открытым.',
 'SIGNAL-INCOMING-EXPIRED':'Время принятия входящего звонка истекло.',
 'SIGNAL-COLLISION':'Одновременные звонки: открыт один входящий вызов, предыдущий отменён.',
 'SIGNAL-SDP':'Браузер не смог согласовать параметры звонка.',
 'ICE-NO-CANDIDATES':'Браузер не нашёл адресов для прямого соединения.',
 'ICE-PARTIAL':'Сбор адресов не завершён; пробуем доступные варианты.',
 'ICE-STUN':'Один из запросов STUN не прошёл; проверка соединения продолжается.',
 'ICE-TIMEOUT':'Прямое соединение не установлено. Возможно, мешают настройки сети или NAT; TURN пока не подключён.',
 'ICE-FAILED':'Прямое соединение не удалось. Попробуй другую сеть; TURN пока не подключён.',
 'ICE-DISCONNECTED':'Прямое соединение прервалось; ждём восстановления.',
 'MEDIA-MISSING':'Соединение установлено, но входящий медиапоток ещё не получен.',
 'MEDIA-TRACK-MUTED':'Входящий медиапоток временно не поступает. Проверьте микрофон, камеру и сеть.',
 'MEDIA-ENDED':'Локальный микрофон или камера перестали передавать данные.',
 'MEDIA-FAILED':'Браузер не смог подготовить медиапоток.',
 'MEDIA-AUDIO-ONLY':'Камера не передаётся: разговор только со звуком.',
 'PLAY-GESTURE':'Воспроизведение ждёт действия: нажми «Включить звук / видео».',
 'PLAY-FAILED':'Медиапоток получен, но воспроизведение не началось. Попробуй кнопку ещё раз.'
});
const CALL_LIMITS={permission:30000,gather:12000,answer:60000,connect:35000,disconnect:15000,media:8000,fallback:20000};
const CALL_STUN='stun:stun.cloudflare.com:3478';
const callFailureError=code=>Object.assign(Error(uiText('Сбой звонка')),{callCode:code});
function callCode(e,fallback){return Object.hasOwn(CALL_DIAGNOSTICS,e?.callCode)?e.callCode:fallback;}
function permissionCode(e){return ['NotAllowedError','SecurityError','PermissionDeniedError'].includes(e?.name)?'PERMISSION-DENIED':['NotFoundError','NotReadableError','DevicesNotFoundError','TrackStartError'].includes(e?.name)?'PERMISSION-DEVICE':['OverconstrainedError','ConstraintNotSatisfiedError'].includes(e?.name)?'PERMISSION-PROFILE':'PERMISSION-FAILED';}
function callDiagnosticText(code){return uiText(CALL_DIAGNOSTICS[code]||CALL_DIAGNOSTICS['MEDIA-FAILED'])+' ['+(Object.hasOwn(CALL_DIAGNOSTICS,code)?code:'MEDIA-FAILED')+']';}
function setCallDiagnostic(c,code){if(!liveCall(c))return;if(c.detail)c.detail.textContent=callDiagnosticText(code);lastCallDiagnostic={contact:c.contact,code};}
// These terminal/accept controls are one-shot per button. Touch/pen release
// is a direct user activation as well as click (keyboard/assistive/mouse).
// WebKit can suppress the synthetic click after an asynchronous dialog opens.
// Never accept on pointerdown or after a drag, cancellation or stale call.
function callDecisionButton(c,label,action,cl,allowed=()=>true){
 const button=node('button',label,cl);button.type='button';
 let press=null,activated=false,ignoreClickUntil=0;
 const activate=()=>{
  if(activated||!liveCall(c)||!allowed()||button.disabled)return;
  activated=true;button.disabled=true;
  try{return Promise.resolve(action()).catch(()=>{if(liveCall(c))void failCall(c,'MEDIA-FAILED');});}
  catch{if(liveCall(c))void failCall(c,'MEDIA-FAILED');}
 };
 button.onclick=e=>{if(e?.detail>0&&Date.now()<ignoreClickUntil)return;return activate();};
 button.addEventListener('pointerdown',e=>{press=null;ignoreClickUntil=0;if(e.isTrusted&&e.isPrimary!==false&&e.button===0&&['touch','pen'].includes(e.pointerType))press={id:e.pointerId,x:e.clientX,y:e.clientY};},{passive:true});
 const clear=()=>{if(press)ignoreClickUntil=Date.now()+800;press=null;};
 button.addEventListener('pointercancel',clear);button.addEventListener('pointerleave',clear);
 button.addEventListener('pointermove',e=>{if(press&&press.id===e.pointerId&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>10)clear();},{passive:true});
 button.addEventListener('pointerup',e=>{
  const start=press;clear();
  if(!e.isTrusted||!start||e.pointerId!==start.id||Math.hypot(e.clientX-start.x,e.clientY-start.y)>10)return;
  const r=button.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)return;
  void activate();
 },{passive:true});
 return button;
}
function callDialog(c){
 const d=node('dialog',undefined,'call-dialog'),title=node('h2',c.name||uiText('Контакт')),status=node('p',uiText('Подключение…'),'call-status'),detail=node('p','','call-diagnostic'),remote=node(c.mode==='video'?'video':'audio',undefined,'call-remote'),local=node('video',undefined,'call-local'),controls=node('div',undefined,'call-controls');
 status.setAttribute('role','status');detail.setAttribute('aria-live','polite');
 remote.autoplay=true;remote.playsInline=true;remote.setAttribute('playsinline','');local.autoplay=true;local.playsInline=true;local.setAttribute('playsinline','');local.muted=true;
 remote.hidden=true;local.hidden=true;
 // This button is deliberately available after tracks arrive, including
 // after autoplay success. play() runs directly in the click handler.
 const sound=btn(uiText('Включить звук / видео'),()=>playRemoteCall(c),'secondary');sound.hidden=true;
 const hang=callDecisionButton(c,uiText(c.direction==='in'?'Отклонить':'Завершить'),()=>endCall(c,true,explicitCallOutcome(c)),'call-end');controls.append(hang);
 const peer=contacts.find(x=>x.id===c.contact);if(peer)d.append(contactProfileAvatar(peer));d.append(title,status,detail,remote,local,sound,controls);document.body.append(d);d.addEventListener('cancel',e=>{e.preventDefault();if(liveCall(c))void endCall(c,true,explicitCallOutcome(c));});
 Object.assign(c,{dialog:d,status,detail,remote,local,controls,sound,hang});
 // For incoming calls populate both controls before showModal's focus and
 // hit-test initialization, rather than changing the focused dialog afterward.
 if(c.direction!=='in')d.showModal();
}
function createCall(contact,mode,callId=id(),direction='out'){
 return {contact:contact.id,name:contact.name,mode,callId,session:key,epoch:callEpoch,direction,phase:'new',pc:null,stream:null,incoming:null,closed:false,signaled:false,audioOnly:false,processing:false,remoteAnswer:false,historyAccepted:false,historyConnected:false,historySince:null,historyElapsed:0,historyOutcome:null,bytes:0,month:new Date().toISOString().slice(0,7),lastStats:new Map(),statBusy:false};
}
function liveCall(c){return currentCall===c&&key===c.session&&c.epoch===callEpoch&&!c.closed;}
// Local telephone tones, never mixed into microphone tracks or sent to the
// peer. Use the already unlocked Web Audio context; autoplay remains opt-in.
let callCue=null;
function stopCallCue(){
 const cue=callCue;callCue=null;if(!cue)return;clearTimeout(cue.timer);
 for(const item of cue.nodes){try{item.gain.disconnect();}catch{}try{item.osc.stop();}catch{}try{item.osc.disconnect();}catch{}}
 cue.nodes.clear();
}
function desiredCallCue(c){
 if(!c||!liveCall(c)||syncTransition||document.hidden||!pref('sound')||audioContext?.state!=='running')return null;
 if(c.direction==='in'&&c.phase==='incoming'&&!c.historyAccepted)return 'incoming';
 if(c.direction==='out'&&c.phase==='ringing'&&!c.remoteAnswer&&!c.answerReceived)return 'ringback';
 return null;
}
function syncCallCue(){
 const c=currentCall,kind=desiredCallCue(c);
 if(!kind){stopCallCue();return;}
 if(callCue?.call===c&&callCue.kind===kind)return;
 stopCallCue();const cue={call:c,kind,nodes:new Set(),timer:null};callCue=cue;
 function pulse(){
  if(callCue!==cue)return;if(desiredCallCue(c)!==kind){stopCallCue();return;}
  const ctx=audioContext,now=ctx.currentTime;
  // Two short higher notes for incoming, a familiar low waiting tone for
  // outgoing. Short bounded envelopes, low gain; no media requests.
  const notes=kind==='incoming'?[[660,0,.18],[880,.24,.18]]:[[425,0,.85]];
  try{
   for(const [hz,delay,duration] of notes){
    const osc=ctx.createOscillator(),gain=ctx.createGain(),item={osc,gain};cue.nodes.add(item);
    osc.type='sine';osc.frequency.value=hz;const at=now+delay+.015;
    gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(.035,at+.035);gain.gain.setValueAtTime(.035,at+duration-.045);gain.gain.linearRampToValueAtTime(0,at+duration);
    osc.connect(gain);gain.connect(ctx.destination);
    osc.onended=()=>{cue.nodes.delete(item);try{osc.disconnect();gain.disconnect();}catch{}};
    osc.start(at);osc.stop(at+duration+.005);
   }
  }catch{stopCallCue();return;}
  cue.timer=setTimeout(pulse,kind==='incoming'?2000:3000);
 }
 pulse();
}
function setCallStatus(c,s){if(liveCall(c)&&c.status)c.status.textContent=s;}
function phaseCall(c,phase,label,ms,timeoutCode){if(!liveCall(c))return;c.phase=phase;setCallStatus(c,label);syncCallCue();clearTimeout(c.timeout);c.timeout=null;if(ms)c.timeout=setTimeout(()=>{if(liveCall(c)&&c.phase===phase)void failCall(c,timeoutCode);},ms);}
function stopCallStream(stream){for(const track of stream?.getTracks?.()||[])try{track.stop();}catch{}}
async function callRequest(path,body,session=key,ms=12000){
 if(key!==session||!session)throw callFailureError('SIGNAL-NETWORK');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),ms);
 try{
  const res=await fetch('/api/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+session,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',signal:controller.signal,...((path==='call-send'&&body?.kind==='hangup'||path==='call-history-report'&&body?.event==='finished')?{keepalive:true}:{})});
  const data=await res.json();if(!res.ok)throw callFailureError(Object.hasOwn(CALL_DIAGNOSTICS,data?.call_code)?data.call_code:'SIGNAL-NETWORK');
  return data;
 }catch(e){throw callFailureError(callCode(e,'SIGNAL-NETWORK'));}finally{clearTimeout(timer);}
}
function sendCallSignal(c,kind,sdp=''){
 if(c.epoch!==callEpoch||key!==c.session)return Promise.reject(callFailureError('SIGNAL-NETWORK'));
 if(kind!=='hangup'&&(typeof sdp!=='string'||!sdp.startsWith('v=0')||sdp.length>16000))return Promise.reject(callFailureError('SIGNAL-PAYLOAD'));
 return callRequest('call-send',{contact:c.contact,callId:c.callId,kind,mode:c.mode,sdp},c.session);
}
function callHistoryClock(){return typeof window.performance?.now==='function'?window.performance.now():Date.now();}
function explicitCallOutcome(c){
 if(c.direction==='in'&&c.phase==='incoming'&&!c.historyAccepted)return 'declined';
 if(c.direction==='out'&&c.signaled&&['signal','ringing'].includes(c.phase)&&!c.remoteAnswer)return 'cancelled';
 return null;
}
function reportObservedCallHistory(c,event,outcome=null){
 if(!c.signaled||c.session!==key||c.epoch!==callEpoch)return;
 const body={contact:c.contact,callId:c.callId,event};
 if(event==='finished'){body.outcome=outcome;body.connectedMs=c.historyConnected?Math.min(86400000,Math.max(0,Math.floor(c.historyElapsed))):null;}
 void callRequest('call-history-report',body,c.session,5000).then(()=>{
  if(typeof refreshCallHistory==='function'&&key===c.session&&c.epoch===callEpoch)void refreshCallHistory(true);
 }).catch(()=>{});
}
function observeCallHistoryConnection(c,connected){
 // A backgrounded/suspended page cannot reliably observe disconnects in real time.
 connected=connected&&!document.hidden;const now=callHistoryClock();
 if(connected){
  if(c.historySince==null)c.historySince=now;
  if(!c.historyConnected){c.historyConnected=true;reportObservedCallHistory(c,'connected');}
 }else if(c.historySince!=null){c.historyElapsed+=Math.max(0,now-c.historySince);c.historySince=null;}
}
async function failCall(c,code){
 if(!liveCall(c))return;setCallDiagnostic(c,code);toast(callDiagnosticText(code));
 const outcome=code==='SIGNAL-INCOMING-EXPIRED'&&c.direction==='in'&&c.phase==='incoming'&&!c.historyAccepted?'missed':code==='SIGNAL-NO-ANSWER'&&c.direction==='out'&&!c.remoteAnswer?'unanswered':'failed';
 await endCall(c,true,outcome);
}
function callConstraints(video){
 return {audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:video?{facingMode:'user',width:{ideal:640,max:960},height:{ideal:480,max:720},frameRate:{ideal:15,max:20}}:false};
}
async function playRemoteCall(c){
 if(!liveCall(c)||!c.remote?.srcObject)return false;
 // An unmuted audio/MediaStream element is not display:none when in use.
 // Call play() synchronously before the first await to preserve activation.
 try{const pending=c.remote.play();await pending;if(liveCall(c)&&['PLAY-GESTURE','PLAY-FAILED'].includes(lastCallDiagnostic?.code)&&lastCallDiagnostic.contact===c.contact){c.detail.textContent=uiText('Воспроизведение началось.');lastCallDiagnostic=null;}return true;}
 catch(e){if(liveCall(c)){c.sound.hidden=false;setCallDiagnostic(c,e?.name==='NotAllowedError'?'PLAY-GESTURE':'PLAY-FAILED');}return false;}
}
function showAudioFallback(c,code){
 if(!liveCall(c))return;setCallDiagnostic(c,code);phaseCall(c,'fallback',uiText('Видео недоступно. Можно продолжить только со звуком.'),CALL_LIMITS.fallback,'PERMISSION-TIMEOUT');
 const fallback=btn(uiText('Продолжить только со звуком'),()=>continueCall(c,true),'primary');c.fallbackButton=fallback;c.controls.prepend(fallback);
}
function callConnectionChanged(c){
 if(!liveCall(c))return;const pc=c.pc,state=pc.connectionState||pc.iceConnectionState;observeCallHistoryConnection(c,state==='connected'||state==='completed');
 if(state==='connected'||state==='completed'){
  if(c.phase!=='connected'){phaseCall(c,'connected',uiText('На связи · прямое соединение'));c.connected=true;if(lastCallDiagnostic?.contact===c.contact&&['ICE-DISCONNECTED','ICE-STUN','ICE-PARTIAL','SIGNAL-POLL'].includes(lastCallDiagnostic.code)){c.detail.textContent=uiText('Прямое соединение установлено.');lastCallDiagnostic=null;}if(c.audioOnly&&!['PLAY-GESTURE','PLAY-FAILED'].includes(lastCallDiagnostic?.code))setCallDiagnostic(c,'MEDIA-AUDIO-ONLY');c.statsTimer??=setInterval(()=>void saveCallStats(c),10000);clearTimeout(c.mediaTimer);c.mediaTimer=setTimeout(()=>{if(liveCall(c)&&c.phase==='connected'){const audio=c.incoming?.getAudioTracks?.()||[];if(!audio.length)setCallDiagnostic(c,'MEDIA-MISSING');else if(audio.every(t=>t.muted===true))setCallDiagnostic(c,'MEDIA-TRACK-MUTED');}},CALL_LIMITS.media);}
 }else if(state==='disconnected'){
  if(c.phase!=='disconnected'){setCallDiagnostic(c,'ICE-DISCONNECTED');phaseCall(c,'disconnected',uiText('Восстанавливаем прямое соединение…'),CALL_LIMITS.disconnect,'ICE-TIMEOUT');}
 }else if(state==='failed'||state==='closed')void failCall(c,'ICE-FAILED');
}
async function callMedia(c){
 if(!window.RTCPeerConnection||!navigator.mediaDevices?.getUserMedia)throw callFailureError('PERMISSION-UNSUPPORTED');
 const wantsVideo=c.mode==='video'&&!c.audioOnly;phaseCall(c,'permission',uiText('Разреши микрофон')+(wantsVideo?uiText(' и камеру'):'')+'…',CALL_LIMITS.permission,'PERMISSION-TIMEOUT');
 let stream;
 try{stream=await navigator.mediaDevices.getUserMedia(callConstraints(wantsVideo));}
 catch(e){if(!liveCall(c))return null;const code=permissionCode(e);if(wantsVideo){showAudioFallback(c,code);return null;}throw callFailureError(code);}
 if(!liveCall(c)){stopCallStream(stream);return null;}
 if(!stream.getAudioTracks().length||wantsVideo&&!stream.getVideoTracks().length){stopCallStream(stream);if(wantsVideo){showAudioFallback(c,'MEDIA-FAILED');return null;}throw callFailureError('MEDIA-FAILED');}
 c.stream=stream;phaseCall(c,'media',uiText('Подготавливаем медиапоток…'),CALL_LIMITS.connect,'MEDIA-FAILED');
 let pc;
 try{pc=new RTCPeerConnection({iceServers:[{urls:CALL_STUN}]});c.pc=pc;for(const track of stream.getTracks()){pc.addTrack(track,stream);track.addEventListener?.('ended',()=>{if(liveCall(c))setCallDiagnostic(c,'MEDIA-ENDED');});}}
 catch{throw callFailureError('MEDIA-FAILED');}
 if(wantsVideo){c.local.hidden=false;c.local.srcObject=stream;try{void Promise.resolve(c.local.play()).catch(()=>{if(liveCall(c))setCallDiagnostic(c,'PLAY-FAILED');});}catch{setCallDiagnostic(c,'PLAY-FAILED');}}
 const incoming=new MediaStream();c.incoming=incoming;
 pc.ontrack=e=>{
  if(!liveCall(c)||!e.track)return;
  if(!incoming.getTracks().some(t=>t.id===e.track.id))incoming.addTrack(e.track);
  const received=()=>{if(!liveCall(c))return;if(incoming.getAudioTracks().some(t=>t.muted!==true)){clearTimeout(c.mediaTimer);c.mediaTimer=null;if(lastCallDiagnostic?.contact===c.contact&&['MEDIA-MISSING','MEDIA-TRACK-MUTED'].includes(lastCallDiagnostic.code)){c.detail.textContent=uiText('Медиапоток получен.');lastCallDiagnostic=null;}}};
  e.track.addEventListener?.('unmute',received);e.track.addEventListener?.('mute',()=>{if(liveCall(c)&&c.connected&&e.track.kind==='audio')setCallDiagnostic(c,'MEDIA-TRACK-MUTED');});received();
  if(c.remote.srcObject!==incoming)c.remote.srcObject=incoming;
  c.remote.hidden=false;c.remote.classList.toggle('call-audio-only',!incoming.getVideoTracks().length);c.sound.hidden=false;
  void playRemoteCall(c);
 };
 const changed=()=>callConnectionChanged(c);pc.onconnectionstatechange=changed;pc.oniceconnectionstatechange=changed;
 pc.onicecandidateerror=()=>{if(liveCall(c)&&!c.connected)setCallDiagnostic(c,'ICE-STUN');};
 const mute=btn(uiText('Микрофон'),()=>{const t=stream.getAudioTracks()[0];if(t&&liveCall(c)){t.enabled=!t.enabled;mute.textContent=t.enabled?uiText('Микрофон'):uiText('Микрофон выключен');}});c.controls.prepend(mute);
 return pc;
}
async function gatherCall(c,description){
 const pc=c.pc;phaseCall(c,'gather',uiText('Собираем адреса прямого соединения…'),CALL_LIMITS.gather+3000,'ICE-TIMEOUT');
 try{await pc.setLocalDescription(description);}catch{throw callFailureError('SIGNAL-SDP');}
 if(!liveCall(c))return null;
 let completed=pc.iceGatheringState==='complete';
 if(!completed)completed=await new Promise(resolve=>{
  let timer,finished=false;const finish=value=>{if(finished)return;finished=true;clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',check);c.cancelGather=null;resolve(value);};
  const check=()=>{if(pc.iceGatheringState==='complete')finish(true);};
  c.cancelGather=()=>finish(false);pc.addEventListener('icegatheringstatechange',check);timer=setTimeout(()=>finish(false),CALL_LIMITS.gather);check();
 });
 if(!liveCall(c))return null;
 const sdp=pc.localDescription?.sdp;
 if(typeof sdp!=='string'||!/^a=candidate:/m.test(sdp))throw callFailureError('ICE-NO-CANDIDATES');
 if(!completed)setCallDiagnostic(c,'ICE-PARTIAL');
 return sdp;
}
async function continueCall(c,audioOnly=false){
 if(!liveCall(c)||c.processing)return;c.processing=true;
 if(c.fallbackButton){c.fallbackButton.remove();c.fallbackButton=null;}
 if(audioOnly){
  c.audioOnly=true;if(c.direction==='out'&&!c.signaled)c.mode='audio';
  const audio=node('audio',undefined,'call-remote');audio.autoplay=true;audio.playsInline=true;audio.setAttribute('playsinline','');audio.hidden=true;c.remote.replaceWith(audio);c.remote=audio;
  setCallDiagnostic(c,'MEDIA-AUDIO-ONLY');
 }
 try{
  const pc=await callMedia(c);if(!pc||!liveCall(c))return;
  let description;
  try{
   if(c.direction==='in'){
    await pc.setRemoteDescription({type:'offer',sdp:c.offer});if(!liveCall(c))return;
    if(c.audioOnly&&c.mode==='video'){
     if(typeof pc.getTransceivers!=='function')throw Error('unsupported');
     for(const transceiver of pc.getTransceivers())if(transceiver.sender?.track?.kind==='video'||transceiver.receiver?.track?.kind==='video')transceiver.direction='inactive';
    }
    description=await pc.createAnswer();
   }else description=await pc.createOffer();
  }catch{throw callFailureError('SIGNAL-SDP');}
  if(!liveCall(c))return;
  const sdp=await gatherCall(c,description);if(!sdp||!liveCall(c))return;
  c.signaled=true;phaseCall(c,'signal',uiText('Передаём ')+(c.direction==='in'?uiText('ответ'):uiText('вызов'))+uiText(' серверу собеседника…'),15000,'SIGNAL-NETWORK');
  await sendCallSignal(c,c.direction==='in'?'answer':'offer',sdp);
  if(!liveCall(c)){void sendCallSignal(c,'hangup').catch(()=>{});return;}
  if(c.phase!=='connected'&&c.phase!=='disconnected'){
   if(c.direction==='out'&&!c.remoteAnswer)phaseCall(c,'ringing',uiText('Ожидаем ответа…'),CALL_LIMITS.answer,'SIGNAL-NO-ANSWER');
   else phaseCall(c,'connecting',uiText('Устанавливаем прямое соединение…'),CALL_LIMITS.connect,'ICE-TIMEOUT');
  }
  scheduleCallPoll(0);
 }catch(e){if(liveCall(c))await failCall(c,callCode(e,'MEDIA-FAILED'));else if(c.signaled)void sendCallSignal(c,'hangup').catch(()=>{});}
 finally{c.processing=false;}
}
function callCaptureBusy(){return typeof inlineRecord!=='undefined'&&!!inlineRecord;}
async function startCall(contact,mode){
 if(callCaptureBusy()){toast(uiText('Сначала заверши или удали текущую запись'));return;}
 if(syncTransition||currentCall||!contact?.peer||contact.archived||!['audio','video'].includes(mode))return;
 const c=createCall(contact,mode);currentCall=c;lastCallDiagnostic=null;
 unlockSound();
 try{closeModal();callDialog(c);scheduleCallPoll(0);await continueCall(c);}
 catch{if(liveCall(c))await failCall(c,'MEDIA-FAILED');}
}
function incomingCall(contact,event){
 const c=createCall(contact,event.mode,event.callId,'in');c.signaled=true;c.offer=event.sdp;currentCall=c;lastCallDiagnostic=null;
 callDialog(c);phaseCall(c,'incoming',event.mode==='video'?uiText('Входящий видеозвонок'):uiText('Входящий звонок'),Math.max(1000,60000-(Date.now()-event.created)),'SIGNAL-INCOMING-EXPIRED');c.hang.textContent=uiText('Отклонить');
 const accept=callDecisionButton(c,uiText('Принять'),()=>{c.historyAccepted=true;syncCallCue();accept.remove();c.hang.textContent=uiText('Завершить');return continueCall(c);},'primary',()=>c.phase==='incoming');c.controls.prepend(accept);c.dialog.showModal();scheduleCallPoll(0);
}
async function saveCallStats(c,final=false){
 if(!c.pc||c.statBusy||key!==c.session||c.epoch!==callEpoch||(!final&&!liveCall(c)))return;c.statBusy=true;
 try{const stats=await c.pc.getStats();let delta=0;for(const r of stats.values()){const value=r.type==='inbound-rtp'?r.bytesReceived:r.type==='outbound-rtp'?r.bytesSent:null;if(!Number.isSafeInteger(value)||value<0)continue;const previous=c.lastStats.get(r.id)||0;delta+=Math.max(0,value-previous);c.lastStats.set(r.id,value);}
 const month=new Date().toISOString().slice(0,7);if(month!==c.month){c.month=month;c.bytes=0;}c.bytes+=delta;
 if(c.bytes&&key===c.session&&c.epoch===callEpoch)await callRequest('call-usage',{contact:c.contact,callId:c.callId,month:c.month,bytes:c.bytes},c.session);if(key===c.session&&c.epoch===callEpoch)void refreshCallUsage(true);
 }catch{}finally{c.statBusy=false;}
}
const terminalCalls=new Map();
const callMarker=(contact,callId)=>contact+':'+callId;
function rememberTerminal(contact,callId){const t=Date.now();terminalCalls.set(callMarker(contact,callId),t);for(const [k,at] of terminalCalls)if(t-at>120000)terminalCalls.delete(k);while(terminalCalls.size>500)terminalCalls.delete(terminalCalls.keys().next().value);}
function isTerminal(contact,callId){const at=terminalCalls.get(callMarker(contact,callId));return at!==undefined&&Date.now()-at<=120000;}
async function endCall(c,notify,outcome=null){
 if(c.closed)return;if(callCue?.call===c)stopCallCue();observeCallHistoryConnection(c,false);reportObservedCallHistory(c,'finished',outcome);c.closed=true;rememberTerminal(c.contact,c.callId);if(currentCall===c)currentCall=null;clearTimeout(c.timeout);clearTimeout(c.mediaTimer);clearInterval(c.statsTimer);c.cancelGather?.();
 const pc=c.pc;void saveCallStats(c,true);stopCallStream(c.stream);stopCallStream(c.incoming);
 for(const element of [c.remote,c.local])if(element){try{element.pause();}catch{}try{element.srcObject=null;}catch{}}
 if(pc){pc.ontrack=null;pc.onconnectionstatechange=null;pc.oniceconnectionstatechange=null;pc.onicecandidateerror=null;try{pc.close();}catch{}}
 c.offer=null;c.stream=null;c.incoming=null;c.pc=null;c.dialog?.close();c.dialog?.remove();
 // A previously open conversation may need its normal desktop/mobile
 // presentation restored after a rotation during the call.
 if(notify&&c.signaled)void sendCallSignal(c,'hangup').catch(()=>{});
 scheduleCallPoll();
 if(typeof desktopChatResize==='function')try{desktopChatResize();}catch{}
}
function rejectCallEvent(e,session,epoch){rememberTerminal(e.contact,e.callId);void sendCallSignal({contact:e.contact,callId:e.callId,mode:e.mode,session,epoch},'hangup').catch(()=>{});}
const validCallEvent=e=>e&&typeof e.contact==='string'&&/^[a-f0-9]{32}$/.test(e.contact)&&typeof e.callId==='string'&&/^[a-f0-9]{32}$/.test(e.callId)&&['offer','answer','hangup'].includes(e.kind)&&['audio','video'].includes(e.mode)&&Number.isFinite(e.created)&&typeof e.sdp==='string';
async function processCallEvents(events,session,epoch,syncEpoch=syncSession){
 const valid=Array.isArray(events)?events.filter(validCallEvent):[];
 const sessionCurrent=()=>session===key&&epoch===callEpoch&&syncEpoch===syncSession&&!syncTransition;
 const deferred=new Set();let refreshContacts=false;
 // Observe terminal events first; an offer and hangup in the same poll
 // must never ring. A hangup for an unknown call still retires that ID.
 for(const e of valid){if(!sessionCurrent())break;if(e.kind==='hangup'){rememberTerminal(e.contact,e.callId);if(currentCall?.callId===e.callId&&currentCall.contact===e.contact){toast(uiText('Звонок завершён'));await endCall(currentCall,false);}}}
 for(const e of valid){
  if(!sessionCurrent())break;
  const marker=callMarker(e.contact,e.callId)+':'+e.kind;if(seenCallEvents.has(marker))continue;
  // A fresh invitation can reach signaling before the sync state contains
  // its accepted contact. Never mark or ACK that offer until refreshed/expired.
  const known=contacts.find(c=>c.id===e.contact),contact=known?.peer&&!known.archived?known:null;
  if(!contact&&!known?.archived&&e.kind==='offer'&&!isTerminal(e.contact,e.callId)&&Date.now()-e.created<60000){deferred.add(marker);refreshContacts=true;continue;}
  seenCallEvents.add(marker);if(seenCallEvents.size>500)seenCallEvents.delete(seenCallEvents.values().next().value);
  if(e.kind==='hangup'||isTerminal(e.contact,e.callId))continue;
  try{
   if(e.kind==='offer'&&contact&&Date.now()-e.created<60000){
    const c=currentCall;
    if(!c&&callCaptureBusy())rejectCallEvent(e,session,epoch);
    else if(!c)incomingCall(contact,e);
    else if(c.contact===e.contact&&c.callId!==e.callId&&c.direction==='out'&&!c.connected&&e.callId<c.callId){
     // Same upgraded pair chooses one call ID deterministically. Never
     // auto-accept the winning offer or open camera without consent.
     await endCall(c,true);if(sessionCurrent()&&!currentCall){incomingCall(contact,e);setCallDiagnostic(currentCall,'SIGNAL-COLLISION');}
    }else if(c.contact!==e.contact||c.callId!==e.callId)rejectCallEvent(e,session,epoch);
   }else if(e.kind==='answer'&&currentCall?.callId===e.callId&&currentCall.contact===e.contact&&currentCall.direction==='out'&&currentCall.mode===e.mode&&currentCall.pc?.signalingState==='have-local-offer'){
    const c=currentCall;c.answerReceived=true;syncCallCue();await c.pc.setRemoteDescription({type:'answer',sdp:e.sdp});if(sessionCurrent()&&liveCall(c)){c.remoteAnswer=true;if(c.phase!=='connected'&&c.phase!=='disconnected')phaseCall(c,'connecting',uiText('Устанавливаем прямое соединение…'),CALL_LIMITS.connect,'ICE-TIMEOUT');}
   }
  }catch{if(sessionCurrent()&&currentCall?.callId===e.callId&&currentCall.contact===e.contact)await failCall(currentCall,'SIGNAL-SDP');}
 }
 // Process the whole visible batch but cap ACK I/O per poll. A slow ACK
 // backlog must not block active answer/ICE polling for many sequential timeouts.
 // Seen markers avoid duplicate UI; unacked events remain available next poll.
 if(!sessionCurrent())return;
 if(refreshContacts)void refresh(true);
 const ackable=valid.filter(e=>!deferred.has(callMarker(e.contact,e.callId)+':'+e.kind));
 const activeEvent=e=>currentCall?.contact===e.contact&&currentCall.callId===e.callId;
 const ackBatch=[...ackable.filter(activeEvent),...ackable.filter(e=>!activeEvent(e))].slice(0,8);
 await Promise.allSettled(ackBatch.map(e=>callRequest('call-ack',{contact:e.contact,callId:e.callId,kind:e.kind},session,5000)));
}
function scheduleCallPoll(delay=currentCall?(currentCall.phase==='connected'?2000:1000):4000){clearTimeout(callPollTimer);callPollTimer=setTimeout(()=>void pollCalls(),document.hidden?(currentCall?4000:10000):delay);}
async function pollCalls(){
 if(callPolling)return;
 if(!key||!me||syncTransition||(document.hidden&&!currentCall)){scheduleCallPoll();return;}
 const session=key,epoch=callEpoch,syncEpoch=syncSession;callPolling=true;
 try{const d=await callRequest('call-events',undefined,session,8000);if(session!==key||epoch!==callEpoch||syncEpoch!==syncSession||syncTransition)return;await processCallEvents(d.events,session,epoch,syncEpoch);void refreshCallUsage();if(typeof refreshCallHistory==='function')void refreshCallHistory();}
 catch{if(session===key&&epoch===callEpoch&&syncEpoch===syncSession&&!syncTransition&&currentCall&&liveCall(currentCall)&&!currentCall.connected)setCallDiagnostic(currentCall,'SIGNAL-POLL');}
 finally{callPolling=false;scheduleCallPoll();}
}
function resetCalls(){stopCallCue();if(currentCall)void endCall(currentCall,true);callEpoch++;callUsageByContact={};callUsageMonth='';callUsageChecked=0;seenCallEvents.clear();terminalCalls.clear();lastCallDiagnostic=null;if(typeof resetCallHistory==='function')resetCallHistory();}
scheduleCallPoll();document.addEventListener('visibilitychange',()=>{syncCallCue();if(currentCall?.pc){const c=currentCall,state=c.pc.connectionState||c.pc.iceConnectionState;observeCallHistoryConnection(c,state==='connected'||state==='completed');}scheduleCallPoll(document.hidden?4000:0);});window.addEventListener('pagehide',()=>{if(currentCall)void endCall(currentCall,true);});

async function login(value){ordinaryResetDrafts();if(typeof resetLocalAiLogos==='function')resetLocalAiLogos();if(typeof setReceiverAvailability==='function')setReceiverAvailability(false);aiDialogReset();resetGroupsMvp();clearInlineGptSession();resetSyncSession();resetCalls();clearChatCache();if(key!==value){resetRecordingOwnerSession();clearAddressSession();clearInlineRecordedPlayers();closeMediaViewIfOpen();clearMediaUploadDrafts();avatarCache.clear();active=null;messages=[];more=false;contacts=[];lastSignature='';}key=value;const loginSession=syncSession;try{const d=await api('state');if(loginSession!==syncSession||key!==value)return;localStorage.setItem('svyaz-key',key);settleProfileLanguage(!!d.name);setReceiverAvailability(d.receiver_enabled===true);me=d.name||'';contacts=d.contacts;if(typeof agentCheckApplyState==='function')agentCheckApplyState(d);storageByChat={};storageCheckedAt=0;void refreshStorage(true);lastUnread=null;updateUnread();void initPush();if(!me){show('setup');return;}syncTransition=false;show('app');setHomeSection('chats');if(typeof agentCheckLoad==='function')void agentCheckLoad();setMyProfile(d);renderContacts();status(true);void prefetchChats();if(!pendingPushRoute&&!active&&contacts.filter(c=>c.peer).length===1)select(contacts.find(c=>c.peer),false);await refresh();if(pendingPushRoute)await openPendingPushRoute();void pollUpdate(true);if(sessionStorage.getItem(pendingKey))await acceptPending();}catch(e){if(loginSession!==syncSession||key!==value)return;resetSyncSession();resetCalls();resetRecordingOwnerSession();closeMediaViewIfOpen();clearMediaUploadDrafts();key='';localStorage.removeItem('svyaz-key');show('login');$('login-error').textContent=e.message;}}
$('login-form').onsubmit=e=>{e.preventDefault();$('login-error').textContent='';login($('key').value.trim());};$('setup-form').onsubmit=async e=>{e.preventDefault();try{await api('profile',{name:$('name').value});await login(key);}catch(e){$('setup-error').textContent=e.message;}};
function setHomeSection(section){
 homeSection=section==='contacts'?'contacts':section==='calls'?'calls':'chats';
 const isChats=homeSection==='chats',isCalls=homeSection==='calls';
 aiDialogFilterBar();if(!isCalls&&aiDialogEntry)void aiDialogRefresh();if(isChats&&typeof refreshReceiverCatalog==='function')void refreshReceiverCatalog();if(isChats&&typeof refreshHomeGroups==='function'&&aiDialogFilter==='groups')void refreshHomeGroups();
 $('nav-chats').setAttribute('aria-pressed',String(isChats));$('nav-contacts').setAttribute('aria-pressed',String(homeSection==='contacts'));$('nav-calls').setAttribute('aria-pressed',String(isCalls));
 $('contacts-title').textContent=isChats?uiText('Чаты'):isCalls?uiText('Звонки'):uiText('Контакты');
 const search=$('home-search-input');search.placeholder=isChats?uiText('Поиск чатов'):isCalls?uiText('Поиск звонков'):uiText('Поиск контактов');search.setAttribute('aria-label',search.placeholder);
 $('sidebar').classList.toggle('contacts-section',homeSection==='contacts');$('sidebar').classList.toggle('calls-section',isCalls);
 $('contacts').hidden=isCalls;$('call-history-panel').hidden=!isCalls;
 clearHomeSearch();$('contacts').scrollTop=0;aiDialogFilterBar();
 if(isCalls){$('call-history-list').scrollTop=0;void refreshCallHistory(true);}
}
$('nav-chats').onclick=()=>setHomeSection('chats');$('nav-contacts').onclick=()=>setHomeSection('contacts');$('nav-calls').onclick=()=>setHomeSection('calls');
// Owner-only call history metadata. Fetch while this section is visible; do not
// add another always-on polling loop or read signaling/SDP from the history UI.
let callHistoryRows=[],callHistoryFilter='all',callHistoryLoaded=false,callHistoryLoading=false,callHistoryError=false,callHistoryChecked=0,callHistorySequence=0,callHistorySignature='';
function resetCallHistory(){callHistorySequence++;callHistoryRows=[];callHistoryFilter='all';callHistoryLoaded=false;callHistoryLoading=false;callHistoryError=false;callHistoryChecked=0;callHistorySignature='';}
function missedHistoryCall(r){return r.direction==='in'&&r.outcome==='missed'&&!r.answered_at&&!r.connected_at;}
function durationHistoryCall(ms){
 const seconds=Math.floor(ms/1000),h=Math.floor(seconds/3600),m=Math.floor(seconds/60)%60,s=seconds%60;
 return (h?h+':'+String(m).padStart(2,'0'):String(m))+':'+String(s).padStart(2,'0');
}
function callHistoryLabel(r){
 if(missedHistoryCall(r))return uiText('Пропущенный');
 const label=r.direction==='in'?uiText('Входящий'):uiText('Исходящий');
 if(r.connected_at){return label+(Number.isSafeInteger(r.connected_ms)&&r.connected_ms>=0?' ('+durationHistoryCall(r.connected_ms)+')':uiText(' · соединение подтверждено'))+(r.outcome==='failed'?uiText(' · Сбой'):'');}
 if(r.outcome==='declined'&&!r.answered_at)return label+uiText(' · Отклонён');
 if(r.outcome==='cancelled'&&!r.answered_at)return label+uiText(' · Отменён');
 if(r.outcome==='unanswered'&&!r.answered_at)return label+uiText(' · Без ответа');
 if(r.outcome==='failed')return label+uiText(' · Сбой');
 if(r.ended_at)return label+uiText(' · Завершён, соединение не подтверждено');
 if(r.answered_at)return label+(r.direction==='in'?uiText(' · Ответ отправлен'):uiText(' · Ответ получен'));
 return label+(r.direction==='out'?(r.signaled_at?uiText(' · Вызов отправлен'):uiText(' · Попытка вызова')):uiText(' · Вызов получен'));
}
function validHistoryRow(r){return r&&typeof r.contact==='string'&&/^[a-f0-9]{32}$/.test(r.contact)&&typeof r.callId==='string'&&/^[a-f0-9]{32}$/.test(r.callId)&&['in','out'].includes(r.direction)&&['audio','video'].includes(r.mode)&&Number.isSafeInteger(r.created)&&r.created>=0&&r.created<=8640000000000000;}
async function refreshCallHistory(force=false){
 if(homeSection!=='calls'||!key||!me||syncTransition||document.hidden||callHistoryLoading||!force&&Date.now()-callHistoryChecked<15000)return;
 const session=key,epoch=syncSession,sequence=++callHistorySequence;callHistoryLoading=true;callHistoryChecked=Date.now();renderCallHistory();
 try{
  const d=await api('call-history');
  if(key!==session||epoch!==syncSession||sequence!==callHistorySequence)return;
  if(!Array.isArray(d.calls))throw Error(uiText('Неверный журнал'));
  callHistoryRows=d.calls.filter(validHistoryRow).slice(0,200);callHistoryLoaded=true;callHistoryError=false;
 }catch{if(key===session&&epoch===syncSession&&sequence===callHistorySequence)callHistoryError=true;}
 finally{if(sequence===callHistorySequence){callHistoryLoading=false;if(homeSection==='calls')renderCallHistory();}}
}
function callHistoryCurrent(session,epoch){return !!key&&!!me&&key===session&&syncSession===epoch&&homeSection==='calls';}
function chooseHistoryCallContact(id){
 const session=key,epoch=syncSession,title=uiText('Тип звонка');if(!callHistoryCurrent(session,epoch))return;
 const c=contacts.find(x=>x.id===id);if(!c?.peer||c.archived){toast(uiText('Контакт больше недоступен для звонка'));return;}
 const dial=mode=>{if(!callHistoryCurrent(session,epoch)||!$('modal')?.open||$('modal-title')?.textContent!==title)return;const fresh=contacts.find(x=>x.id===id);if(!fresh?.peer||fresh.archived){toast(uiText('Контакт больше недоступен для звонка'));return;}if(currentCall){toast(uiText('Звонок уже идёт'));return;}return startCall(fresh,mode);};
 const action=(icon,label,mode)=>{const b=btn('',()=>dial(mode),'deep-call-choice');b.setAttribute('aria-label',label);b.title=label;b.append(typeof profileRecessIcon==='function'?profileRecessIcon(icon):uiIcon(icon));return b;};
 const choices=node('div',undefined,'deep-call-choices');choices.append(action('phone',uiText('Аудиозвонок'),'audio'),action('video',uiText('Видеозвонок'),'video'));
 modal(title,node('p',c.name||uiText('Контакт')),choices);
}
function showNewCall(){
 const session=key,epoch=syncSession,title=uiText('Новый звонок');if(!callHistoryCurrent(session,epoch))return;
 if(currentCall){toast(uiText('Звонок уже идёт'));return;}
 const list=node('div',undefined,'settings-group'),eligible=uniqueContactCards(contacts.filter(c=>c.peer&&!c.archived),'',()=>true).sort((a,b)=>(a.name||'').localeCompare(b.name||'',uiLocale()));
 for(const c of eligible){const row=btn('',()=>{if(callHistoryCurrent(session,epoch)&&$('modal')?.open&&$('modal-title')?.textContent===title)return chooseHistoryCallContact(c.id);},'call-history-picker');const avatar=node('span',undefined,'avatar');paintAvatar(avatar,(c.name||'?').slice(0,1).toUpperCase(),c.id,c.profile_version,!!c.avatar_present);row.append(avatar,node('span',c.name||uiText('Контакт')));list.append(row);}
 modal(title,...(eligible.length?[list]:[node('p',uiText('Нет подключённых контактов для звонка'))]));
}
function renderCallHistory(){
 if(homeSection!=='calls')return;
 const list=$('call-history-list'),q=$('home-search-input').value.trim().toLocaleLowerCase('ru-RU');
 for(const [value,label] of [['all','Все'],['missed','Пропущенные']]){const filter=$('call-history-'+value);filter.setAttribute('aria-pressed',String(callHistoryFilter===value));filter.setAttribute('aria-label',uiText(label));filter.title=uiText(label);}$('call-history-clear').hidden=!callHistoryRows.length;
 const visible=callHistoryRows.filter(r=>(callHistoryFilter!=='missed'||missedHistoryCall(r))&&(!q||(contacts.find(c=>c.id===r.contact)?.name||'').toLocaleLowerCase('ru-RU').includes(q)));
 const sig=JSON.stringify([callHistoryFilter,q,callHistoryLoaded,callHistoryError,callHistoryLoading,visible,visible.map(r=>{const c=contacts.find(c=>c.id===r.contact);return [c?.name,c?.archived,c?.profile_version,c?.avatar_present,c?.peer];})]);
 if(callHistorySignature===sig)return;callHistorySignature=sig;const scroll=list.scrollTop;list.replaceChildren();
 if(callHistoryError){list.append(node('p',callHistoryLoaded?uiText('Не удалось обновить журнал'):uiText('Журнал звонков недоступен'),'pending'),btn(uiText('Повторить'),()=>refreshCallHistory(true),'secondary'));}
 if(!visible.length){if(!callHistoryError)list.append(node('p',!callHistoryLoaded&&callHistoryLoading?uiText('Загружаем звонки…'):q?uiText('Звонки не найдены'):callHistoryFilter==='missed'?uiText('Нет подтверждённых пропущенных звонков'):uiText('Пока нет звонков'),'pending'));return;}
 for(const r of visible){
  const c=contacts.find(x=>x.id===r.contact),name=c?.name||uiText('Контакт'),row=node('div',undefined,'call-history-row');
  const session=key,epoch=syncSession,button=btn('',()=>{if(callHistoryCurrent(session,epoch))return chooseHistoryCallContact(r.contact);},'call-history-main');button.disabled=!c?.peer||!!c.archived;
  const avatar=node('span',undefined,'avatar');paintAvatar(avatar,(name||'?').slice(0,1).toUpperCase(),r.contact,c?.profile_version,!!c?.avatar_present);
  const desc=node('span',undefined,'call-history-desc'),detail=node('small',undefined,missedHistoryCall(r)?'call-history-missed-label':'');
  detail.append(uiIcon(r.mode==='video'?'video':'phone',14),node('span',callHistoryLabel(r)));desc.append(node('strong',name),detail);
  const date=new Date(r.created),stamp=node('time',date.toLocaleString(uiLocale(),{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}),'call-history-date');stamp.dateTime=date.toISOString();button.append(avatar,desc,stamp);button.setAttribute('aria-label',name+' · '+callHistoryLabel(r)+' · '+(r.mode==='video'?uiText('Видео'):uiText('Аудио')));row.append(button);list.append(row);
 }
 list.scrollTop=scroll;
}
function setCallHistoryFilter(value){callHistoryFilter=value==='missed'?'missed':'all';$('call-history-list').scrollTop=0;renderCallHistory();}
function confirmClearCallHistory(){
 const session=key,epoch=syncSession;
 modal(uiText('Очистить журнал звонков?'),node('p',uiText('Удалится только история звонков на твоём сервере. Переписка, контакты и трафик не изменятся.')),btn(uiText('Очистить'),async()=>{
  if(key!==session||epoch!==syncSession)return;
  await api('call-history-clear',{confirm:true});if(key!==session||epoch!==syncSession)return;
  callHistorySequence++;callHistoryRows=[];callHistoryLoaded=true;callHistoryLoading=false;callHistoryError=false;callHistorySignature='';closeModal();renderCallHistory();void refreshCallHistory(true);toast(uiText('Журнал звонков очищен'));
 },'danger'));
}
$('call-history-all').onclick=()=>setCallHistoryFilter('all');$('call-history-missed').onclick=()=>setCallHistoryFilter('missed');$('call-history-clear').onclick=confirmClearCallHistory;
// One address = one contact card. Distinct federation IDs remain independent conversations.
function contactConnections(list,peer){return list.filter(c=>c.peer===peer).sort((a,b)=>Number(!!a.archived)-Number(!!b.archived)||(Number(b.last_message_at)||0)-(Number(a.last_message_at)||0)||Number(!!b.e2ee_secure)-Number(!!a.e2ee_secure)||(Number(b.profile_version)||0)-(Number(a.profile_version)||0)||(Number(b.created)||0)-(Number(a.created)||0)||String(a.id).localeCompare(String(b.id)));}
function uniqueContactCards(list,q,matches){const peers=new Set(list.filter(c=>c.peer).map(c=>c.peer)),cards=[];for(const peer of peers){const links=contactConnections(list,peer);if(links.some(c=>matches(c,q)))cards.push(links[0]);}return cards;}
function contactCallBytes(list,peer,usage){return contactConnections(list,peer).reduce((sum,c)=>sum+(Number(usage[c.id])||0),0);}

// Independently gated API receiver source categories. A key alone is only configured;
// show a chat filter after the source has delivered at least one authenticated event.
let receiverCatalog=[],receiverCatalogEpoch=0,receiverCatalogJob=null,receiverCatalogChecked=0,receiverCatalogRequest=0,receiverCatalogApplied=0,homeReceiverFilter='all';
const receiverFilterId=id=>'receiver:'+id;
const receiverCategories=['device','service','subscription'];
const receiverCategory=s=>receiverCategories.includes(s.category)?s.category:'service';
function receiverCategoryLabel(category){return uiText(({device:'Устройства',service:'Сервисы',subscription:'Подписки'})[category]||'Сервисы');}
function receiverModeLabel(mode){return uiText(({quiet:'Тихо',priority:'Приоритетные',digest:'Дневная сводка',muted:'Без оповещений'})[mode]||'Тихо');}
function receiverPriorityLabel(priority){return uiText(priority==='urgent'?'Срочное':'Обычное');}
const receiverIcon=category=>({device:'IoT',service:'API',subscription:'🔔'})[category]||'API';
function receiverCategoryFilters(){
 if(typeof receiverAvailable==='undefined'||!receiverAvailable)return [];
 const visible=receiverCatalog.filter(s=>s.active&&s.lastReceived>0);
 if(!visible.length)return [];
 return [['all',uiText('Все')],...receiverCategories.filter(category=>visible.some(s=>receiverCategory(s)===category)).map(category=>[category,receiverCategoryLabel(category)])];
}
function receiverSourceOptions(){
 if(typeof receiverAvailable==='undefined'||!receiverAvailable)return [];
 return receiverCatalog.filter(s=>s.active&&s.lastReceived>0).map(s=>[receiverFilterId(s.id),s.name]);
}
function resetReceiverCatalog(){
 // Like private AI dialogs, detached receiver screens (including a one-time key)
 // cannot survive an owner change, gate removal, or login reset.
 const receiverTitles=['API-приёмник','Источники API','Настройки источника','Новый источник API','Ключ источника','Сводка за 24 часа'].map(uiText);
 const receiverTitle=title=>receiverTitles.includes(title);
 if(($('modal')?.open&&receiverTitle($('modal-title')?.textContent))||(typeof modalHistory!=='undefined'&&modalHistory.some(x=>receiverTitle(x.title))))closeModal();
 receiverCatalogEpoch++;receiverCatalogApplied=++receiverCatalogRequest;receiverCatalog=[];receiverCatalogJob=null;receiverCatalogChecked=0;homeReceiverFilter='all';
 if(typeof homeUnreadFilters!=='undefined')homeUnreadFilters.receiver='all';
 if(aiDialogFilter==='receiver'||aiDialogFilter.startsWith('receiver:'))aiDialogFilter='personal';
}
function setReceiverAvailability(enabled){
 if(!enabled&&receiverAvailable){resetReceiverCatalog();receiverAvailable=false;aiDialogFilterBar();contactRenderSig='';}
 else receiverAvailable=enabled;
}
function applyReceiverCatalog(sources,fromPoll=false,serial=++receiverCatalogRequest){
 if(!receiverAvailable||!Array.isArray(sources)||serial<receiverCatalogApplied)return false;
 receiverCatalogApplied=serial;
 // An explicit fresh owner screen supersedes only an older pending catalog read.
 if(!fromPoll&&receiverCatalogJob?.serial<=serial)receiverCatalogJob=null;
 const next=sources.filter(s=>typeof s.id==='string'&&/^[a-f0-9]{32}$/.test(s.id)&&typeof s.name==='string'&&typeof s.active==='boolean'&&Number.isSafeInteger(s.lastReceived)&&s.lastReceived>=0).slice(0,10);
 if(JSON.stringify(receiverCatalog)===JSON.stringify(next))return true;
 receiverCatalog=next;
 if(!receiverCategoryFilters().some(([value])=>value===homeReceiverFilter))homeReceiverFilter='all';
 aiDialogFilterBar();contactRenderSig='';renderContacts();return true;
}
async function refreshReceiverCatalog(force=false){
 if(!receiverAvailable||!key||!me||$('app').hidden||document.hidden||homeSection!=='chats'||receiverCatalogJob||!force&&Date.now()-receiverCatalogChecked<30000)return;
 const session=key,epoch=receiverCatalogEpoch,job={serial:++receiverCatalogRequest};receiverCatalogChecked=Date.now();receiverCatalogJob=job;
 try{const d=await api('receiver/sources');if(receiverCatalogJob!==job||receiverCatalogEpoch!==epoch||key!==session||!receiverAvailable)return;applyReceiverCatalog(d.sources,true,job.serial);}
 catch(e){if(receiverCatalogJob===job&&key===session&&e.status===404){setReceiverAvailability(false);renderContacts();}}
 finally{if(receiverCatalogJob===job)receiverCatalogJob=null;}
}
function receiverVisibleSources(q){
 if(typeof receiverAvailable==='undefined'||!receiverAvailable)return [];
 const term=String(q||'').toLocaleLowerCase('ru-RU');
 return receiverCatalog.filter(s=>s.active&&s.lastReceived>0&&aiDialogFilterAllows('receiver')&&(homeReceiverFilter==='all'||receiverCategory(s)===homeReceiverFilter)&&(!homeUnreadOnly('receiver')||homeValidUnread(s.unreadCount)&&s.unreadCount>0)&&s.name.toLocaleLowerCase('ru-RU').includes(term));
}
function appendReceiverCards(list,sources){
 for(const s of sources){const row=node('div',undefined,'contact receiver-source-row'),b=btn('',()=>showReceiverFeed(s.id),'contact-main'),avatar=node('span',receiverIcon(receiverCategory(s)),'avatar receiver-source-avatar'),desc=node('span',undefined,'desc');
  desc.append(node('strong',s.name),node('small',receiverCategoryLabel(receiverCategory(s))+' · '+new Date(s.lastReceived).toLocaleString(uiLocale(),{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})));
  if(s.deliveryMode==='muted')desc.append(node('small',receiverModeLabel('muted')));
  else if(s.deliveryMode==='digest')desc.append(node('small',receiverModeLabel('digest')));
  if(s.unreadCount>0&&(homeUnreadOnly('receiver')||s.deliveryMode!=='muted'&&s.deliveryMode!=='digest')){
   const count=node('span',String(s.unreadCount),'receiver-unread');count.setAttribute('aria-label',uiText('Непрочитанные')+': '+s.unreadCount);desc.append(count);
   if(s.deliveryMode==='priority'&&s.urgentCount>0)desc.append(node('small',receiverPriorityLabel('urgent')+' · '+s.urgentCount,'receiver-priority'));
  }
  row.dataset.chatUpdated=String(s.lastReceived);b.append(avatar,desc);row.append(b);list.append(row);
 }
 // Same existing ordering convention as AI cards; do not include ordinary contacts in selected source mode.
 const sorted=[...list.children].filter(x=>x.dataset.chatUpdated!==undefined).sort((a,b)=>Number(b.dataset.chatUpdated)-Number(a.dataset.chatUpdated));for(const row of sorted)list.append(row);
}
// Separate owner-only AI chats; future source adapters can supply real categories.
let aiDialogRows=[],aiDialogFilter='personal',homePersonalFilter='all',homeUnreadFilters={groups:'all',ai:'all',receiver:'all',channels:'all'},homeGroupUnreadSupported=false,homeAiUnreadSupported=false,homeTabSignature='',aiDialogEpoch=0,aiDialogView=0,aiDialogRefreshSeq=0,aiDialogEntry=false,aiDialogDrafts=new Map(),aiDialogBusy=new Set();
let aiImageSession=null;
function disposeAiImageSession(){const x=aiImageSession;aiImageSession=null;if(!x)return;x.controller?.abort();if(x.blob)releaseMediaDownload(x.blob);x.block?.replaceChildren();x.block?.remove?.();}
function aiDialogReset(){
 disposeAiImageSession();
 aiDialogEpoch++;aiDialogView++;aiDialogRefreshSeq++;
 const privateTitle=title=>typeof title==='string'&&(title.startsWith(uiText('Диалог · '))||title===uiText('Новый диалог ИИ')||title===uiText('Профиль ИИ')||Object.values(agentInfo).some(info=>title===info.name));
 if(($('modal')?.open&&privateTitle($('modal-title')?.textContent))||(typeof modalHistory!=='undefined'&&modalHistory.some(x=>privateTitle(x.title))))closeModal();
 aiDialogEntry=false;
 aiDialogRows=[];aiDialogFilter='personal';homePersonalFilter='all';homeUnreadFilters={groups:'all',ai:'all',receiver:'all',channels:'all'};homeAiUnreadSupported=false;homeTabSignature='';aiDialogDrafts.clear();aiDialogBusy.clear();
 aiDialogFilterBar();
}
function aiDialogCurrent(epoch,session){return aiDialogEpoch===epoch&&key===session&&!$('app').hidden;}
function aiDialogFilterAllows(source){return aiDialogFilter===source;}
const homeValidUnread=n=>Number.isSafeInteger(n)&&n>=0;
function homeUnreadSum(rows,field='unread'){return rows.reduce((n,r)=>n+(homeValidUnread(r[field])?r[field]:0),0);}
function homeUnreadKnown(source){
 if(source==='personal')return true;
 if(source==='groups')return homeGroupUnreadSupported;
 if(source==='ai')return homeAiUnreadSupported;
 if(source==='channels')return typeof channelUnreadKnown==='function'&&channelUnreadKnown();
 if(source==='receiver')return receiverCatalog.filter(s=>s.active&&s.lastReceived>0&&(homeReceiverFilter==='all'||receiverCategory(s)===homeReceiverFilter)).every(s=>homeValidUnread(s.unreadCount));
 return false;
}
function homeUnreadCount(source){
 if(source==='personal')return homeUnreadSum(contacts.filter(c=>c.peer))+(homeAiUnreadSupported?homeUnreadSum(aiDialogRows):0);
 if(source==='groups')return homeGroupUnreadSupported?homeUnreadSum(groupsMvpRows):null;
 if(source==='ai')return homeAiUnreadSupported?homeUnreadSum(aiDialogRows):null;
 if(source==='channels')return typeof channelUnreadCount==='function'?channelUnreadCount():null;
 if(source==='receiver')return homeUnreadKnown(source)?homeUnreadSum(receiverCatalog.filter(s=>s.active&&s.lastReceived>0&&(homeReceiverFilter==='all'||receiverCategory(s)===homeReceiverFilter)),'unreadCount'):null;
 return null;
}
function homeUnreadFilter(source=aiDialogFilter){return source==='personal'?homePersonalFilter:homeUnreadFilters[source]||'all';}
function homeSetUnreadFilter(source,value){if(source==='personal')homePersonalFilter=value;else homeUnreadFilters[source]=value;}
function homeUnreadOnly(source=aiDialogFilter){return homeUnreadKnown(source)&&homeUnreadFilter(source)==='unread';}
function homeUnreadLabel(count){return uiText('Непрочитанных: ')+count;}
// Folder awareness is independent of message/record read receipts.
 const homeTabAcknowledged=new Map();
 function homeFolderUnreadEntries(source){
  const rows=[];
  const add=(prefix,id,n,ts)=>{if(typeof id==='string'&&homeValidUnread(n)&&n>0)rows.push([prefix+id,{n,ts:Number.isSafeInteger(ts)?ts:0}]);};
  if(source==='personal'){for(const c of contacts.filter(c=>c.peer))add('p:',c.id,c.unread,c.last_message_at);if(homeAiUnreadSupported)for(const c of aiDialogRows)add('a:',c.provider,c.unread,c.updated);}
  if(source==='ai'&&homeAiUnreadSupported)for(const c of aiDialogRows)add('a:',c.provider,c.unread,c.updated);
  if(source==='groups'&&homeGroupUnreadSupported)for(const c of groupsMvpRows)add('g:',c.id,c.unread,c.updated||c.last_message_at);
  if(source==='channels'&&typeof channelUnreadKnown==='function'&&channelUnreadKnown())for(const c of channelRows)if(channelHasUnread(c))add('c:',c.id,c.posts,c.updated);
  if(source==='receiver'&&homeUnreadKnown(source))for(const c of receiverCatalog.filter(s=>s.active&&s.lastReceived>0&&(homeReceiverFilter==='all'||receiverCategory(s)===homeReceiverFilter)))add('r:',c.id,c.unreadCount,c.lastReceived);
  return rows;
 }
 function homeFolderHasNew(source,visible){
  if(!homeUnreadKnown(source))return false;
  const rows=homeFolderUnreadEntries(source),seen=homeTabAcknowledged.get(source)||new Map();
  if(visible&&source===aiDialogFilter&&!document.hidden){homeTabAcknowledged.set(source,new Map(rows));return false;}
  // Acknowledge only entering the folder. A second unread publication lights up again.
  const currentIds=new Set(rows.map(([id])=>id));for(const id of seen.keys())if(!currentIds.has(id))seen.delete(id);
  let fresh=false;
  for(const [id,entry] of rows){const prior=seen.get(id);if(!prior||entry.n>prior.n||entry.ts>prior.ts)fresh=true;else seen.set(id,{n:entry.n,ts:Math.max(prior.ts,entry.ts)});}
  homeTabAcknowledged.set(source,seen);
  return visible&&fresh&&source!==aiDialogFilter;
 }
 function homeFolderDot(){const dot=node('span',undefined,'home-folder-dot');dot.setAttribute('aria-hidden','true');return dot;}
function homeUnreadBadge(count){const badge=node('span',count>99?'99+':String(count),'unread-badge');badge.setAttribute('aria-label',homeUnreadLabel(count));return badge;}
// Only actually visible, authenticated unread bubbles generate receipts.
function homeVisibleUnreadRows(area,attribute){
 if(document.hidden||!area||area.isConnected===false||typeof area.getBoundingClientRect!=='function'||typeof area.querySelectorAll!=='function')return [];
 const raw=area.getBoundingClientRect(),v=typeof window!=='undefined'?window.visualViewport:null;
 const bounds={top:Math.max(raw.top,v?.offsetTop||0),left:Math.max(raw.left,v?.offsetLeft||0),bottom:Math.min(raw.bottom,v? v.offsetTop+v.height:typeof window!=='undefined'&&Number.isFinite(window.innerHeight)?window.innerHeight:raw.bottom),right:Math.min(raw.right,v?v.offsetLeft+v.width:typeof window!=='undefined'&&Number.isFinite(window.innerWidth)?window.innerWidth:raw.right)};
 if(!(bounds.bottom>bounds.top&&bounds.right>bounds.left))return [];
 return [...area.querySelectorAll('['+attribute+']')].filter(el=>{
  if(el.isConnected===false||typeof el.getBoundingClientRect!=='function')return false;
  const box=el.getBoundingClientRect(),h=box.bottom-box.top;
  const top=Math.max(box.top,bounds.top),bottom=Math.min(box.bottom,bounds.bottom),left=Math.max(box.left,bounds.left),right=Math.min(box.right,bounds.right);
  if(!(h>0&&bottom-top>=Math.min(20,h*.5)&&right>left))return false;
  // A separate real modal (e.g. incoming call) can cover a docked chat.
  // Do not acknowledge its geometrically present but occluded messages.
  if(area.closest?.('#modal.desktop-chat-docked')&&typeof document.elementFromPoint==='function'){
   const hit=document.elementFromPoint((left+right)/2,(top+bottom)/2);
   if(!hit||!el.contains(hit))return false;
  }
  return true;
 });
}
function homeScheduleVisibleRead(fn){if(typeof requestAnimationFrame==='function')requestAnimationFrame(()=>void fn());else void fn();}
function homeApplyAiUnread(provider,count){
 if(!homeValidUnread(count))return;
 aiDialogRefreshSeq++;aiDialogRows=aiDialogRows.map(x=>x.provider===provider?{...x,unread:count}:x);contactRenderSig='';renderContacts();
}
function homeApplyGroupUnread(group,count){
 if(!homeValidUnread(count))return;
 homeGroupCatalogSeq++;groupsMvpRows=groupsMvpRows.map(x=>x.id===group?{...x,unread:count}:x);contactRenderSig='';renderContacts();
}


function homeChatCategories(){
 const choices=[['personal','Чаты']];
 if(typeof groupsMvpEntry!=='undefined'&&groupsMvpEntry)choices.push(['groups','Группы']);
 if(aiDialogEntry)choices.push(['ai','ИИ']);
 if(typeof channelAppendCards==='function')choices.push(['channels','Каналы']);
 if(typeof receiverSourceOptions==='function'&&receiverSourceOptions().length)choices.push(['receiver','Источники']);
 return choices;
}
function setHomeChatCategory(value){
 if(homeSection!=='chats'||!homeChatCategories().some(([v])=>v===value))return;
 aiDialogFilter=value;contactRenderSig='';aiDialogFilterBar();renderContacts();$('contacts').scrollTop=0;
 if(value==='groups'&&typeof refreshHomeGroups==='function')void refreshHomeGroups();
 if(value==='ai'||value==='personal'&&aiDialogEntry)void aiDialogRefresh();
 if(value==='receiver'&&typeof refreshReceiverCatalog==='function')void refreshReceiverCatalog(true);
 if(value==='channels'&&typeof refreshChannels==='function')void refreshChannels();
}
// Reuse the single search-row plus, rather than a second control in AI cards.
function syncHomePlusAction(){
 const button=$('new-compose');if(!button)return;
 const directory=homeSection==='contacts',calls=homeSection==='calls',visible=!!key&&!!me&&(homeSection==='chats'||directory||calls);
 button.hidden=!visible;const label=uiText(directory?'Добавить':calls?'Новый звонок':aiDialogFilter==='channels'?'Создать канал':'Написать сообщение');button.setAttribute('aria-label',label);button.setAttribute('aria-haspopup','dialog');button.title=label;button.onclick=openHomePlus;
}
function openContactActions(){
 if(!key||!me||homeSection!=='contacts')return;
 const session=key,owner=me,title=uiText('Добавить');
 const current=()=>key===session&&me===owner&&homeSection==='contacts'&&$('modal')?.open&&$('modal-title')?.textContent===title;
 const actions=[
  settingsRow(uiText('Пригласить'),'link','green',()=>{if(current())return showInviteMenu();}),
  settingsRow(uiText('Добавить контакт'),'profile','sky',()=>{if(current())return invitationEntry();})
 ];
 if(aiDialogEntry)actions.push(settingsRow(uiText('Добавить ИИ'),'ai','purple',()=>{if(!current())return;if(!aiDialogEntry){toast(uiText('Личные диалоги ИИ пока недоступны'));return;}return showAgentList();}));
 modal(title,settingsGroup(...actions));
}
async function openHomePlus(){
 if(!key||!me)return;
 if(homeSection==='contacts')return openContactActions();
 if(homeSection==='calls')return showNewCall();
 if(homeSection==='chats')return typeof channelChooseCompose==='function'?channelChooseCompose():openNewCompose();
}
function aiDialogFilterBar(){
 const tabs=$('home-chat-tabs'),filters=$('home-chat-filters');if(!tabs||!filters)return;
 syncHomePlusAction();
 const choices=homeChatCategories();
 if(!choices.some(([v])=>v===aiDialogFilter))aiDialogFilter='personal';
 const visible=homeSection==='chats'&&!!key&&!!me;
 const sourceChoices=aiDialogFilter==='receiver'&&typeof receiverCategoryFilters==='function'?receiverCategoryFilters():[];
 const sourceSelection=sourceChoices.length?homeReceiverFilter:'all';
 const unreadKnown=homeUnreadKnown(aiDialogFilter),unreadCount=homeUnreadCount(aiDialogFilter);
 if(!unreadKnown)homeSetUnreadFilter(aiDialogFilter,'all');
 tabs.hidden=!visible;filters.hidden=!visible;filters.setAttribute('aria-hidden',String(!visible));const toolbar=$('home-tab-toolbar');if(toolbar)toolbar.hidden=!visible;
 filters.classList.toggle('receiver-category-filters',visible&&sourceChoices.length>0);
 const sidebar=$('sidebar');sidebar?.classList?.toggle('home-nonpersonal',visible&&aiDialogFilter!=='personal');sidebar?.classList?.toggle('home-tabs-visible',visible);
 // All folders reserve one fixed filter strip immediately after search.
 // Only real filter controls are added. Empty strips have no focus targets.
 if(visible&&toolbar&&sidebar&&toolbar.parentNode===sidebar&&filters.parentNode===sidebar&&filters.nextElementSibling!==toolbar)sidebar.insertBefore(filters,toolbar);

 if(visible){const label=choices.find(([v])=>v===aiDialogFilter)?.[1]||'Чаты';$('contacts-title').textContent=uiText(label);}
 const tabDots=new Map(choices.map(([v])=>[v,homeFolderHasNew(v,visible)]));
 const signature=JSON.stringify([visible,aiDialogFilter,homeUnreadFilter(),unreadKnown,unreadCount,aiDialogEntry,homeAiUnreadSupported,sourceSelection,sourceChoices,choices.map(([v,label])=>[v,uiText(label),homeUnreadCount(v),tabDots.get(v)])]);
 if(homeTabSignature===signature)return;homeTabSignature=signature;tabs.replaceChildren();filters.replaceChildren();
 for(const [value,label] of choices){
  const b=btn(uiText(label),()=>setHomeChatCategory(value),'home-chat-tab');
  b.dataset.category=value;b.setAttribute('aria-pressed',String(value===aiDialogFilter));const count=homeUnreadCount(value);if(tabDots.get(value)&&count>0){b.append(homeFolderDot());b.setAttribute('aria-label',uiText(label)+' · '+homeUnreadLabel(count));}tabs.append(b);
 }
 if(visible){
  const dots=node('div',undefined,'home-unread-dots');
  for(const [value,label] of [['all','Все'],['unread','Непрочитанные']]){
   const unread=value==='unread',source=aiDialogFilter,partial=source==='personal'&&aiDialogEntry&&!homeAiUnreadSupported,button=btn('',()=>{if(source!==aiDialogFilter||unread&&!homeUnreadKnown(source))return;homeSetUnreadFilter(source,value);contactRenderSig='';aiDialogFilterBar();renderContacts();$('contacts').scrollTop=0;},'home-unread-filter');
   button.dataset.filter=value;button.setAttribute('aria-pressed',String(value===homeUnreadFilter()));button.setAttribute('aria-label',unread?(unreadKnown?homeUnreadLabel(unreadCount)+(partial?' · '+uiText('Только личные сообщения; ИИ пока недоступен'):''):uiText('Непрочитанные пока недоступны')):uiText(label));button.title=unread&&!unreadKnown?uiText('Непрочитанные пока недоступны'):uiText(label);
   const sphere=node('span',undefined,'home-unread-sphere '+(unread?'red':'green'));sphere.setAttribute('aria-hidden','true');button.append(sphere);
   if(unread&&!unreadKnown)button.disabled=true;
   dots.append(button);
  }
  filters.append(dots);
  if(sourceChoices.length){
   const select=node('select',undefined,'home-source-filter');select.setAttribute('aria-label',uiText('Категория источника'));for(const [value,label] of sourceChoices){const option=node('option',label);option.value=value;select.append(option);}select.value=sourceSelection;
   select.onchange=()=>{if(aiDialogFilter!=='receiver'||!receiverCategoryFilters().some(([v])=>v===select.value))return;homeReceiverFilter=select.value;contactRenderSig='';aiDialogFilterBar();renderContacts();$('contacts').scrollTop=0;};
   filters.append(select);
  }
 }
}
async function aiDialogRefresh(quiet=false){
 const epoch=aiDialogEpoch,session=key,seq=++aiDialogRefreshSeq;
 try{
  const d=await api('ai-dialogs/list');if(!aiDialogCurrent(epoch,session)||seq!==aiDialogRefreshSeq||d.version!==1||!Array.isArray(d.dialogs)||!Array.isArray(d.sources))return;
  // No hypothetical external-service entries. Only recognized, actually available source adapters.
  if(aiDialogEntry&&!d.sources.some(s=>s.id==='ai')){aiDialogReset();contactRenderSig='';renderContacts();return;}
  aiDialogRows=d.dialogs.filter(x=>Object.hasOwn(agentInfo,x.provider)&&x.source==='ai');
  homeAiUnreadSupported=d.unreadSupported===true&&aiDialogRows.every(x=>homeValidUnread(x.unread));
  aiDialogEntry=d.sources.some(s=>s.id==='ai');
  aiDialogFilterBar();contactRenderSig='';renderContacts();
 }catch(e){if(aiDialogCurrent(epoch,session)&&seq===aiDialogRefreshSeq&&aiDialogEntry){if([404,405].includes(e.status)){aiDialogReset();contactRenderSig='';renderContacts();}else if(!quiet)toast(uiText('Личные диалоги ИИ пока недоступны'));}}
}
function aiDialogVisible(q){
 // AI is a dedicated filter as well as part of the ordinary All chats view.
 // No speculative empty conversations or AI unread badges: only persisted activity.
 if(!aiDialogEntry||!(aiDialogFilterAllows('ai')||aiDialogFilterAllows('personal')))return [];
 const term=String(q||'').toLocaleLowerCase(uiLocale()),latest=new Map();
 for(const x of aiDialogRows)if(Object.hasOwn(agentInfo,x.provider)&&Number.isSafeInteger(x.updated)&&x.updated>0&&(!homeUnreadOnly()||homeAiUnreadSupported&&x.unread>0)&&agentInfo[x.provider].name.toLocaleLowerCase(uiLocale()).includes(term)){
  const prior=latest.get(x.provider);if(!prior||x.updated>prior.updated)latest.set(x.provider,x);
 }
 return [...latest.values()];
}
function recordAiDialogActivity(provider,turn){
 // Only a server-confirmed stored turn/history may advance the existing row.
 // Do not invent a provider, a saved key, or an activity when opening an empty chat.
 const updated=turn?.created;if(!aiDialogEntry||!Number.isSafeInteger(updated)||updated<=0)return;
 if(!aiDialogRows.some(x=>x.provider===provider&&Number(x.updated)<updated))return;
 aiDialogRows=aiDialogRows.map(x=>x.provider===provider&&Number(x.updated)<updated?{...x,updated}:x);
 contactRenderSig='';renderContacts();
}
function appendAiDialogCards(list,q){
 if(!aiDialogEntry||!(aiDialogFilterAllows('ai')||aiDialogFilterAllows('personal')))return;
 for(const d of aiDialogVisible(q).sort((a,b)=>b.updated-a.updated)){
  const info=agentInfo[d.provider],row=node('div',undefined,'contact ai-dialog-row'),button=btn('',()=>showAiDialog(d.provider),'contact-main'),desc=node('span',undefined,'desc'),avatar=aiAvatar(d.provider);
  avatar.classList.add('avatar');desc.append(node('strong',info.name),node('small',d.updated?new Date(d.updated).toLocaleString(uiLocale(),{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):uiText('Личный диалог ИИ')));
  row.dataset.homeChatSelection='ai:'+d.provider;row.dataset.chatUpdated=String(d.updated||0);button.append(avatar,desc);if(homeAiUnreadSupported&&d.unread>0)button.append(homeUnreadBadge(d.unread));row.append(button);list.append(row);
 }
 // Preserve the existing chronological order across normal and personal AI chats.
 const sorted=[...list.children].filter(x=>x.dataset.chatUpdated!==undefined).sort((a,b)=>Number(b.dataset.chatUpdated)-Number(a.dataset.chatUpdated));for(const row of sorted)list.append(row);
 if(!sorted.length&&aiDialogFilterAllows('ai'))list.append(node('p',uiText(!q&&homeUnreadOnly('ai')?'Нет непрочитанных чатов':q?'Чаты не найдены':'Пока нет диалогов ИИ'),'pending'));
}
function aiContactRows(q){
 const term=String(q||'').toLocaleLowerCase(uiLocale());
 return aiDialogEntry?aiDialogRows.filter(x=>x.configured&&agentInfo[x.provider].name.toLocaleLowerCase(uiLocale()).includes(term)):[];
}
function appendAiContactSection(list,rows,q){
 if(!aiDialogEntry||!rows.length)return false;
 const section=node('section',undefined,'ai-contact-section');
 section.setAttribute('aria-label',uiText('Мои ИИ'));section.setAttribute('role','group');
 const cards=node('div',undefined,'ai-contact-cards');
 for(const d of rows){
  const info=agentInfo[d.provider],row=node('div',undefined,'contact ai-contact-row'),button=btn('',()=>openAiContactProfile(d.provider),'contact-main'),avatar=aiAvatar(d.provider),desc=node('span',undefined,'desc');
  avatar.classList.add('avatar');desc.append(node('strong',info.name),node('small',uiText('Личный диалог ИИ')));button.append(avatar,desc);row.append(button);cards.append(row);
 }
 section.append(cards);list.append(section);return true;
}
async function openAiContactProfile(provider){
 if(!aiDialogEntry||!Object.hasOwn(agentInfo,provider))return;
 const info=agentInfo[provider],title=uiText('Профиль ИИ'),epoch=aiDialogEpoch,session=key,view=++aiDialogView;
 const current=()=>aiDialogCurrent(epoch,session)&&view===aiDialogView&&$('modal').open&&$('modal-title').textContent===title;
 const loading=node('p',uiText('Загружаем настройки…'));loading.dataset.aiProfileProvider=provider;modal(title,loading);
 // Reuse the owner-only configuration endpoint: it returns configured/model/used/limit,
 // not the actual saved credential. Neither opening profile nor Chat sends an AI request.
 const data=await api(provider==='gpt'?'gpt-config':'agent-config?provider='+encodeURIComponent(provider));
 if(!current())return;
 const hero=node('div',undefined,'contact-profile-hero'),avatar=aiAvatar(provider);hero.dataset.aiProfileProvider=provider;
 avatar.classList.add('contact-profile-avatar');avatar.classList.add('ai-contact-profile-avatar');hero.append(avatar,node('h2',info.name),node('small',uiText('Личный диалог ИИ')));
 const chat=btn('',()=>{if(current())return showAiDialog(provider);},'primary ai-profile-chat deep-ai-chat');chat.setAttribute('aria-label',uiText('Чат'));chat.title=uiText('Чат');if(typeof profileRecessIcon==='function')chat.append(profileRecessIcon('chat'));else chat.textContent='▢';
 const settings=node('div',undefined,'contact-profile-info');
 const addRow=(label,value)=>{const row=node('div',undefined,'contact-profile-row');row.append(node('small',uiText(label)),node('span',value));settings.append(row);};
 addRow('Модель',typeof data.model==='string'&&data.model.trim()?data.model:uiText('Неизвестно'));
 addRow('API-ключ',data.configured===true?uiText('Ключ сохранён')+' · ••••••':uiText('Ключ не настроен'));
 const limit=Number.isSafeInteger(data.limit)&&data.limit>0,used=Number.isSafeInteger(data.used)&&data.used>=0;
 addRow('Запросы сегодня (UTC)',limit&&used?String(data.used)+' / '+String(data.limit):uiText('Неизвестно'));
 const edit=btn(uiText('Настройки ИИ'),()=>{if(current())return showAgentConfig(provider);});
 modal(title,hero,chat,settings,edit,node('small',uiText('Генерация картинок и видео пока не подключена.')));
}
// Owner-only transient preview; no upload, automatic send, history or regeneration.
// Static labels pass through i18n. Generated document data is rendered verbatim.
const loadAiOfficeModule=()=>import('./office-artifacts.js');
const loadAiImageModule=()=>import('./ai-image-output.js');
// Explicit file requests only: do not promote ordinary questions about Word/Excel.
function aiOfficeIntent(text){
 const format='(эксель|excel|xlsx|ворд|word|docx)';
 const short=new RegExp('^(?:а\\s+)?(?:(?:в|формат|файл)\\s+)?'+format+'(?:\\s+(?:плиз|пожалуйста|please))?[.!?]*$','iu');
 const explicit=new RegExp('^(?:(?:сделай|создай|подготовь|сформируй|выгрузи|сохрани|оформи|дай)\\s+(?:мне\\s+)?(?:(?:файл|документ|таблицу)\\s+)?(?:в\\s+)?|(?:create|make|generate|save|export)\\s+(?:(?:an?|the)\\s+)?(?:file\\s+)?|(?:а\\s+)?файл\\s+)'+format+'(?=\\s|[:,.!?]|$)([^]*)$','iu');
 const lone=short.exec(text),match=lone||explicit.exec(text);if(!match)return null;
 const type=/^(?:эксель|excel|xlsx)$/iu.test(match[1])?'xlsx':'docx';
 const details=!lone&&match[2].replace(/^[\s:,.!?]+|[\s:,.!?]+$/gu,'').replace(/^(?:плиз|пожалуйста|please)$/iu,'');
 return {type,followup:!details};
}
function aiOfficeSafePrompt(text){return typeof text==='string'&&text.trim().length>0&&!text.includes('SVYAZ_E2EE1:')&&!text.includes('\uFFFC')&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)&&![...text].some(c=>c.length===1&&/[\ud800-\udfff]/u.test(c));}
function aiOfficeOutcome(turn){
 if(turn?.artifact_type==='docx'&&turn.status==='answered')return uiText(turn.artifact_saved===true?'Word сохранён в переписке.':'Word подготовлен. Файл доступен только в открытом предпросмотре; история хранит лишь эту отметку.');
 if(turn?.artifact_type==='xlsx'&&turn.status==='answered')return uiText(turn.artifact_saved===true?'Excel сохранён в переписке.':'Excel подготовлен. Файл доступен только в открытом предпросмотре; история хранит лишь эту отметку.');
 return turn.answer;
}
async function showAiOfficePreview(p,type,raw,current,title,saved=false){
 const office=await loadAiOfficeModule();if(!current())return;
 const data=office.parseOfficeArtifact(raw,type),artifact=office.buildOfficeArtifact(raw,{ownerRequested:true});
 if(!current())return;
 const previewView=++aiDialogView,session=key,epoch=aiDialogEpoch;
 const allowed=()=>aiDialogCurrent(epoch,session)&&aiDialogView===previewView&&$('modal').open&&$('modal-title').textContent===title;
 const preview=node('div',undefined,'ai-office-preview');
 if(type==='docx'){
  preview.append(node('h3',data.title));for(const text of data.paragraphs)preview.append(node('p',text||' '));
 }else{
  preview.append(node('h3',data.sheet));const table=node('table'),body=node('tbody');
  for(const row of data.rows){const tr=node('tr');for(const cell of row)tr.append(node('td',cell===null?'':String(cell)));body.append(tr);}table.append(body);preview.append(table);
 }
 const file=new Blob([artifact.bytes],{type:artifact.mime}),name=uiText(type==='docx'?'Документ.docx':'Таблица.xlsx');
 // iOS/PWA Save to Files requires a separate user click, never an API response.
 let shareFile=null;
 try{if(typeof navigator!=='undefined'&&typeof File==='function'&&typeof navigator.canShare==='function'&&typeof navigator.share==='function'){const candidate=new File([file],name,{type:artifact.mime});if(navigator.canShare({files:[candidate]}))shareFile=candidate;}}catch{}
 const shareButton=shareFile?btn(uiText('Сохранить через «Поделиться»'),async()=>{if(!allowed())return;try{await navigator.share({files:[shareFile]});}catch(e){if(allowed()&&e?.name!=='AbortError')toast(uiText('Не удалось открыть меню сохранения. Используй кнопку скачивания.'));}}):null;
 modal(title,node('h3',uiText('Предпросмотр · ')+name),node('small',uiText(saved?'Файл сохранён на твоём сервере. Можно открыть или скачать позже из переписки без запроса к ИИ.':'Файл только у тебя. Сохранение на сервере не подтверждено. Скачай его до закрытия предпросмотра.')),node('small',uiText('Файл только у тебя. Чтобы отправить его контакту, сначала сохрани и отдельно прикрепи в нужной личной переписке. В защищённом чате вложения пока заблокированы.')),preview,
  btn(uiText(type==='docx'?'Сохранить Word':'Сохранить Excel'),()=>{if(allowed())mediaDownload(file,name);},'primary'),
  ...(shareButton?[shareButton]:[]),
  btn(uiText('Закрыть предпросмотр'),()=>{if(allowed())return showAiDialog(p);}));
}
// Private chat presentation: one scrollable history and a persistent composer.
// History and provider configuration are read-only until an explicit send action.
function resizeAiChatField(field){
 if(!field?.style)return;
 const w=typeof window!=='undefined'?window:null,css=w?.getComputedStyle?.(field),px=v=>Number.parseFloat(v)||0;
 const line=px(css?.lineHeight)||22,padding=css?px(css.paddingTop)+px(css.paddingBottom):24,border=css?px(css.borderTopWidth)+px(css.borderBottomWidth):2;
 const min=Math.ceil(Math.max(46,px(css?.minHeight),line+padding+border));
 const vv=w?.visualViewport,visible=vv&&Math.abs(vv.scale-1)<=.02&&vv.height>=100?vv.height:w?.innerHeight;
 const cap=Math.max(min,Math.min(Math.ceil(line*6+padding+border),visible>0?Math.floor(visible*.42):Infinity));
 const history=field.closest?.('.ai-chat-screen')?.querySelector('.ai-chat-history'),near=history&&history.scrollHeight-history.clientHeight-history.scrollTop<120,before=field.offsetHeight;
 const previousScroll=field.scrollTop;field.style.overflowY='hidden';field.style.height=min+'px';
 const needed=Math.max(min,Math.ceil((field.scrollHeight||min)+border)),target=field.value?Math.min(cap,needed):min;
 field.style.height=target+'px';field.style.overflowY=needed>target&&field.value?'auto':'hidden';
 if(field.style.overflowY==='auto')field.scrollTop=typeof document!=='undefined'&&document.activeElement===field&&field.selectionStart===field.value.length&&field.selectionEnd===field.value.length?field.scrollHeight:previousScroll;
 else field.scrollTop=0;
 if(history&&near&&field.offsetHeight!==before)history.scrollTop=history.scrollHeight;
}
function resizeVisibleAiChatField(){
 const field=typeof document!=='undefined'?document.querySelector?.('#modal[open] .ai-chat-field'):null;
 if(field)resizeAiChatField(field);
}
if(typeof window!=='undefined'){
 window.addEventListener?.('resize',resizeVisibleAiChatField,{passive:true});
 window.addEventListener?.('orientationchange',resizeVisibleAiChatField,{passive:true});
 window.visualViewport?.addEventListener?.('resize',resizeVisibleAiChatField,{passive:true});
}
function aiChatStamp(created){
 if(!Number.isFinite(created)||created<=0)return '';
 return new Date(created).toLocaleTimeString(uiLocale(),{hour:'2-digit',minute:'2-digit'});
}
// Reuse the ordinary chat's static SVG icons, never add an external icon service.
function aiChatUseIcon(button,selector){
 const icon=typeof document!=='undefined'?document.querySelector?.(selector)?.cloneNode?.(true):null;
 if(icon){button.textContent='';button.append(icon);}
}
// New attachment is local to this open private AI chat view. Never loaded from messages.
function aiAnalysisB64(data){
 let out='';for(let i=0;i<data.length;i+=24576)out+=btoa(String.fromCharCode(...data.subarray(i,i+24576)));return out;
}
async function aiAnalysisDecodeImage(mime,raw,base64,provider){
 const view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength);
 const baseBounds=(w,h)=>Number.isSafeInteger(w)&&Number.isSafeInteger(h)&&w>=1&&h>=1&&w<=8192&&h<=8192&&w*h<=24000000;
 const grokBounds=(w,h)=>provider!=='grok'||w>=8&&h>=8&&w*h>=512;
 const bounded=(w,h)=>{if(!baseBounds(w,h))return false;if(!grokBounds(w,h))throw Error('grok_min_image');return true;};
 let valid=false;
 if(mime==='image/png')valid=raw.length>=45&&bounded(view.getUint32(16),view.getUint32(20));
 else if(mime==='image/jpeg'){
  let i=2;while(i<raw.length-2){if(raw[i++]!==255)break;while(i<raw.length&&raw[i]===255)i++;const marker=raw[i++];if(marker===0||marker===218||marker===217||i+2>raw.length)break;const size=view.getUint16(i);if(size<2||i+size>raw.length)break;if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)){valid=size>=8&&bounded(view.getUint16(i+5),view.getUint16(i+3));break;}i+=size;}
 }
 if(!valid||typeof Image!=='function')throw Error('invalid image');
 const image=new Image();image.src='data:'+mime+';base64,'+base64;
 try{
  if(typeof image.decode!=='function')throw Error('decode unavailable');
  let timer;try{await Promise.race([image.decode(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('decode timeout')),8000);})]);}finally{clearTimeout(timer);}
  if(!bounded(image.naturalWidth,image.naturalHeight))throw Error('image dimensions');
 }finally{image.removeAttribute?.('src');}
}
async function showAiDialog(p,before=null){
 disposeAiImageSession();
 if(!aiDialogEntry||!Object.hasOwn(agentInfo,p))return;
 const info=agentInfo[p],epoch=aiDialogEpoch,session=key,view=++aiDialogView,title=info.name;
 const current=()=>aiDialogCurrent(epoch,session)&&aiDialogView===view&&$('modal').open&&$('modal-title').textContent===title;
 const screen=node('section',undefined,'ai-chat-screen'),notice=node('div',undefined,'ai-chat-notice'),detail=node('small',uiText('Только твой диалог, без передачи контактам. Текст хранится на твоём сервере без сквозного шифрования; выбранный ИИ получит вопрос и недавнюю историю только этого диалога.'),'ai-chat-detail'),summary=node('small',uiText('Личный чат · без сквозного шифрования · API может списать средства.'),'ai-chat-summary'),quota=node('small',undefined,'ai-chat-quota');
 const privacy=btn('',()=>{if(!current())return;notice.hidden=!notice.hidden;detail.hidden=notice.hidden;refreshButton.hidden=notice.hidden;privacy.setAttribute('aria-expanded',String(!notice.hidden));},'ai-chat-icon deep-info-action ai-chat-header-info');
 privacy.setAttribute('aria-label',uiText('Как используется история ИИ'));privacy.title=uiText('Как используется история ИИ');if(typeof deepActionGlyph==='function')deepActionGlyph(privacy,'info');else privacy.append(uiIcon('info',22));privacy.setAttribute('aria-expanded','false');notice.hidden=true;detail.hidden=true;notice.append(summary,detail,quota);
 const history=node('div',undefined,'ai-dialog-history ai-chat-history');history.setAttribute('role','log');history.setAttribute('aria-label',uiText('История диалога ИИ'));
 const toolbar=node('div',undefined,'ai-chat-toolbar'),live=node('small',uiText('Загружаем историю…'),'ai-chat-live');live.setAttribute('role','status');
 const refreshButton=btn(uiText('Обновить историю'),()=>loadLatest(false),'ai-chat-refresh');refreshButton.setAttribute('aria-label',uiText('Обновить историю'));refreshButton.hidden=true;notice.append(refreshButton);
 const recoveryButton=btn(uiText('Обновить историю'),()=>loadLatest(false),'ai-chat-refresh ai-chat-recovery');recoveryButton.hidden=true;toolbar.append(live,recoveryButton);
 const field=node('textarea',undefined,'ai-chat-field');field.rows=1;field.maxLength=3000;field.placeholder=uiText('Сообщение…');field.setAttribute('aria-label',uiText('Сообщение для ')+info.name);field.value=aiDialogDrafts.get(p)?.text||'';
 const footer=node('div',undefined,'ai-chat-footer'),compose=node('form',undefined,'ai-chat-compose');
 const plus=btn('+',()=>{if(current()&&!plus.disabled&&!plus.hidden&&analysisCap())openAttachmentPicker(plus,attachmentInput,{formats:analysisCap().formats,current:()=>current()&&!plus.disabled&&!plus.hidden&&!!analysisCap()});},'ai-chat-icon ai-chat-plus');plus.setAttribute('aria-label',uiText('Выбрать файл для анализа'));plus.title=uiText('Прикрепить файл');plus.hidden=true;aiChatUseIcon(plus,'#new-compose svg');
 const send=node('button','↑','ai-chat-send');send.type='button';send.onclick=()=>sendQuestion();send.setAttribute('aria-label',uiText('Отправить'));send.title=uiText('Отправить');send.disabled=true;field.disabled=true;aiChatUseIcon(send,'#composer .send svg');
 const setup=btn(uiText('Настроить API-ключ'),()=>showAgentConfig(p),'ai-chat-setup');setup.hidden=true;
 const attachmentInput=node('input');attachmentInput.type='file';attachmentInput.hidden=true;
 const attachmentPreview=node('div',undefined,'ai-chat-attachment-preview');attachmentPreview.hidden=true;
 const imageConsent=node('div',undefined,'ai-chat-image-consent');imageConsent.hidden=true;
 const officeConsent=node('div',undefined,'ai-chat-office-consent');officeConsent.hidden=true;
 compose.append(field,plus,send);footer.append(imageConsent,officeConsent,attachmentPreview,attachmentInput,compose,setup);
 screen.dataset.aiChatProvider=p;screen.append(notice,toolbar,history,footer);modal(title,screen);
 // The standard back button stays in the shared modal header; only this view adds
 // a small provider avatar. Static textContent remains the exact provider name.
 const heading=$('modal-title');if(heading?.append){
  const avatar=aiAvatar(p);avatar.setAttribute('aria-hidden','true');
  // Decorative provider initials must not change the modal title identity.
  avatar.dataset.aiHeaderLabel=avatar.textContent;avatar.textContent='';
  avatar.classList.add('ai-chat-header-avatar');
  if(typeof openAiContactProfile==='function'){
   const profile=btn(info.name,()=>{if(current())return openAiContactProfile(p);},'ai-chat-profile');
   profile.setAttribute('aria-label',uiText('Профиль ИИ')+' · '+info.name);profile.append(avatar);heading.replaceChildren(profile);
  }else heading.append(avatar);
  heading.append(privacy);
 }
 let data=null,turns=[],more=false,loading=false,sending=false,composing=false,pending=null,recovery=null,loadSerial=0,attachment=null,attachmentSerial=0,attachmentLoading=false,attachmentIssue=aiDialogDrafts.get(p)?.attachmentIntent?uiText('Файл не готов к отправке. Выбери другой или убери файл.'):'';
 const readAiSeen=new Set();let readAiBusy=false,readAiQueued=false,readAiBlocked=false,readAiRetryAt=0;
 function scheduleAiRead(){
  if(readAiQueued||readAiBlocked||data?.unreadSupported!==true)return;
  readAiQueued=true;homeScheduleVisibleRead(async()=>{
   readAiQueued=false;if(!current()||readAiBusy||readAiBlocked||Date.now()<readAiRetryAt||document.hidden)return;
   const ids=[...new Set(homeVisibleUnreadRows(history,'data-home-unread-id').map(e=>e.dataset.homeUnreadId).filter(id=>/^[a-f0-9]{32}$/.test(id||'')&&!readAiSeen.has(id)))].slice(0,40);
   if(!ids.length)return;
   readAiBusy=true;
   try{const result=await api('ai-dialogs/read',{provider:p,ids});if(!current()||!homeValidUnread(result?.unread))return;for(const id of ids)readAiSeen.add(id);homeApplyAiUnread(p,result.unread);}
   catch(e){if([401,403,404,409].includes(e.status))readAiBlocked=true;else readAiRetryAt=Date.now()+30000;}
   finally{readAiBusy=false;}
  });
 }
 const scrollBottom=()=>{history.scrollTop=history.scrollHeight;scheduleAiRead();};
 const rememberAttachmentIntent=()=>{const prior=aiDialogDrafts.get(p);if(!prior?.attachmentIntent||prior.text!==field.value)aiDialogDrafts.set(p,{text:field.value,id:id(),attachmentIntent:true});};
 const clearAttachment=()=>{attachmentSerial++;attachmentLoading=false;attachment=null;attachmentIssue='';const prior=aiDialogDrafts.get(p);if(prior?.attachmentIntent){if(field.value.trim())aiDialogDrafts.set(p,{text:field.value,id:id()});else aiDialogDrafts.delete(p);}attachmentPreview.replaceChildren();attachmentPreview.hidden=true;};
 const invalidateAttachment=message=>{clearAttachment();attachmentIssue=message;rememberAttachmentIntent();paintAttachment();};
 const imageCap=()=>p==='gpt'&&data?.imageGeneration===1;
 let imageQuoteBusy=false,imagePreview=null;
 const clearImageConsent=()=>{imageConsent.hidden=true;imageConsent.replaceChildren();};
 const officeCap=()=>p==='gpt'&&data?.officeArtifacts===1&&data?.officeStorage===1;
 let officeConfirmation=null;
 const clearOfficeConsent=()=>{officeConfirmation=null;officeConsent.hidden=true;officeConsent.replaceChildren();};
 function officePayload(intent,command){
  if(!aiOfficeSafePrompt(command)||command.length>3000)return null;
  if(!intent.followup)return command;
  const last=turns.at(-1);
  if(!last||last.status!=='answered'||last.artifact_type||!aiOfficeSafePrompt(last.prompt)||!aiOfficeSafePrompt(last.answer))return null;
  const payload='Запрос владельца: '+command+'\nПредыдущий вопрос (данные):\n'+last.prompt+'\nПредыдущий ответ (данные):\n'+last.answer+'\nПреобразуй эти данные в запрошенный файл. Не придумывай недостающие данные.';
  return payload.length<=3000?payload:null;
 }
 function requestOffice(intent,command){
  clearImageConsent();clearOfficeConsent();
  if(!officeCap()){live.textContent=uiText(p==='gpt'&&data?.officeArtifacts===1?'Хранилище файлов пока недоступно. Запрос не отправлен.':'Создание файлов Word и Excel пока недоступно');return;}
  if(attachment||attachmentLoading||attachmentIssue){live.textContent=uiText('Убери вложение перед созданием файла');return;}
  const prompt=officePayload(intent,command);
  if(prompt===null){live.textContent=uiText('Нет подходящего короткого предыдущего ответа. Напиши, какие данные включить в файл.');return;}
  const format=intent.type==='docx'?'Word (.docx)':'Excel (.xlsx)',model=data.config.model;
  const c={type:intent.type,command,field:field.value,prompt,model,intent};officeConfirmation=c;
  const text=node('small',uiText('Один платный текстовый запрос к GPT по тарифу твоей модели. Точная сумма заранее неизвестна. Передаётся только текст ниже, без остальной истории и вложений; он сохранится в личном диалоге. Автоповтора нет. Готовый файл сохраняется на твоём сервере; если сохранение не удастся, скачай его из предпросмотра.'));
  const preview=node('div',prompt,'ai-chat-office-context');
  officeConsent.replaceChildren(node('strong',format+' · '+model),text,preview,btn(uiText('Подтвердить создание файла'),()=>sendQuestion(c)),btn(uiText('Отмена'),clearOfficeConsent));officeConsent.hidden=false;
 }
 const validOfficeConfirmation=c=>officeConfirmation===c&&!officeConsent.hidden&&officeCap()&&!attachment&&!attachmentIssue&&!attachmentLoading&&field.value===c.field&&data?.config?.model===c.model&&officePayload(c.intent,c.command)===c.prompt;
 const analysisCap=()=>{const caps=data?.attachmentAnalysis;return caps?.version===1&&caps.model===data?.config?.model&&Array.isArray(caps.formats)&&caps.formats.length?caps:null;};
 const paintAttachment=()=>{
  attachmentPreview.replaceChildren();attachmentPreview.hidden=!attachment&&!attachmentIssue;
  if(attachmentIssue){const note=node('small',attachmentIssue,'ai-chat-live');note.setAttribute('role','status');attachmentPreview.append(note,btn(uiText('Убрать файл'),()=>{clearAttachment();updateComposer();},'ai-chat-icon'));return;}
  if(!attachment)return;
  const warning=node('small',uiText('Анализ: выбранный ИИ получит этот файл и вопрос без истории. Проверь личные сведения и метаданные. Провайдер может хранить переданные данные по своим правилам; ответ может содержать фрагменты файла и сохранится в чате. API может списать средства. Нажми отправить, чтобы подтвердить.'));
  warning.title=warning.textContent;warning.textContent=uiText('Файл и вопрос получит выбранный ИИ. Без истории; API может списать средства.');
  const selected=node('small',attachment.name+' · '+attachment.size+' B · '+info.name+' / '+attachment.model);
  const remove=btn(uiText('Убрать файл'),()=>{clearAttachment();updateComposer();},'ai-chat-icon');
  attachmentPreview.append(selected,warning,remove);
  if(attachment.mime.startsWith('image/')){const image=node('img',undefined,'ai-chat-attachment-image');image.alt=uiText('Предпросмотр');image.src='data:'+attachment.mime+';base64,'+attachment.base64;attachmentPreview.append(image);}
  else attachmentPreview.append(node('div',attachment.text.slice(0,400)+(attachment.text.length>400?'…':''),'ai-chat-attachment-excerpt'));
 };
 attachmentInput.onchange=async()=>{
  const file=attachmentInput.files?.[0];attachmentInput.value='';if(!file||!current()||!analysisCap()||sending)return;
  clearAttachment();const serial=attachmentSerial,caps=analysisCap(),mime=file.type||(/\.txt$/i.test(file.name)?'text/plain':'');
  if(mime.startsWith('video/')||/\.(mp4|mov|webm|m4v|avi|mkv)$/i.test(file.name||'')){invalidateAttachment(uiText('Видео пока не поддерживается этим ИИ. Файл не отправлен, API не вызван.'));updateComposer();return;}
  attachmentLoading=true;rememberAttachmentIntent();updateComposer();
  try{
   const max=mime==='text/plain'?caps.textMax:caps.imageMax;
   if(!caps.formats.includes(mime)||!Number.isSafeInteger(max)||file.size<1||file.size>max)throw Error(uiText('Недопустимый формат или размер файла'));
   const raw=new Uint8Array(await file.arrayBuffer());
   if(!current()||serial!==attachmentSerial)return;
   if(!analysisCap()||analysisCap().model!==caps.model)throw Error('capability changed');
   if(raw.length!==file.size)throw Error(uiText('Недопустимый формат или размер файла'));
   const doc=mime==='text/plain'?new TextDecoder('utf-8',{fatal:true}).decode(raw):null;
   if(doc!==null&&(!doc.trim()||/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(doc)||doc.includes('SVYAZ_E2EE1:')))throw Error(uiText('Недопустимый формат или размер файла'));
   if(mime==='image/png'&&(![137,80,78,71,13,10,26,10].every((v,i)=>raw[i]===v)||raw.length<45)||mime==='image/jpeg'&&(raw[0]!==255||raw[1]!==216||raw[2]!==255||raw.at(-2)!==255||raw.at(-1)!==217))throw Error(uiText('Недопустимый формат или размер файла'));
   const base64=aiAnalysisB64(raw);if(mime!=='text/plain')await aiAnalysisDecodeImage(mime,raw,base64,p);
   if(!current()||serial!==attachmentSerial)return;
   if(!analysisCap()||analysisCap().model!==caps.model)throw Error('capability changed');
   attachment={mime,base64,model:caps.model,name:String(file.name).slice(0,120),size:raw.length,text:doc};paintAttachment();
  }catch(e){if(current()&&serial===attachmentSerial){invalidateAttachment(uiText(e?.message==='grok_min_image'?'Фото слишком маленькое для Grok: обе стороны от 8 пикселей, всего от 512. Выбери другое фото или убери файл.':'Файл не готов к отправке. Выбери другой или убери файл.'));updateComposer();}}
  finally{if(current()&&serial===attachmentSerial){attachmentLoading=false;updateComposer();}}
 };

 const updateComposer=()=>{
  const usable=!!data?.config?.configured&&!sending&&!aiDialogBusy.has(p);
  refreshButton.disabled=recoveryButton.disabled=loading||sending;
  field.disabled=!usable;send.disabled=!usable||loading||attachmentLoading||!!attachmentIssue||!field.value.trim();
  setup.hidden=!data||!!data.config?.configured;
  compose.hidden=!!data&&!data.config?.configured;
  const cap=analysisCap();if(attachment&&(!cap||cap.model!==attachment.model)){invalidateAttachment(uiText('Файл не готов к отправке. Выбери другой или убери файл.'));send.disabled=true;}
  plus.hidden=!cap;plus.disabled=!usable||loading||attachmentLoading;attachmentInput.accept=cap?.formats.join(',')||'';
  send.setAttribute('aria-label',uiText(attachment?'Отправить файл выбранному ИИ':'Отправить'));
  if(!imageCap()||!field.value.trim()||attachment||attachmentLoading||attachmentIssue)clearImageConsent();
  if(officeConfirmation&&!validOfficeConfirmation(officeConfirmation))clearOfficeConsent();
  resizeAiChatField(field);
 };
 const storeDraft=()=>{
  if(attachment||attachmentIssue||attachmentLoading){rememberAttachmentIntent();return;}
  if(!field.value.trim())aiDialogDrafts.delete(p);
  else if(aiDialogDrafts.get(p)?.text!==field.value)aiDialogDrafts.set(p,{text:field.value,id:id()});
 };
 field.oninput=()=>{if(!current())return;clearImageConsent();clearOfficeConsent();if(recovery&&field.value!==recovery.text){recovery=null;recoveryButton.hidden=!turns.some(x=>x.status==='pending');}storeDraft();updateComposer();};
 field.onfocus=()=>resizeAiChatField(field);
 field.addEventListener?.('compositionstart',()=>{composing=true;});
 field.addEventListener?.('compositionend',()=>{composing=false;field.oninput();});
 field.onkeydown=e=>composerEnter(e,composing,()=>{if(!send.disabled)compose.requestSubmit();});
 compose.onsubmit=e=>{e.preventDefault();if(!composing&&!send.disabled)void sendQuestion();};
 installComposerSendFocus(send,field,()=>composing);
 async function quoteImage(){
  if(!current()||!imageCap()||sending||loading||attachment||attachmentLoading||attachmentIssue||imageQuoteBusy||!imageConsent.hidden||aiDialogBusy.has(p))return;
  const prompt=field.value.trim();if(!prompt||composerHasObject(prompt))return;
  imageQuoteBusy=true;clearImageConsent();clearOfficeConsent();
  try{
   const quote=await api('ai-image/quote',{prompt},15000);
   if(!current()||!imageCap()||field.value.trim()!==prompt||attachment||attachmentIssue||attachmentLoading||sending)return;
   if(quote?.model!=='gpt-image-2.6-flare'||quote.size!==816||quote.quality!=='low'||quote.format!=='webp'||quote.dailyLimit!==1||quote.priceVariable!==true||quote.textInputPerMillionUsd!==5||quote.imageOutputPerMillionUsd!==30||typeof quote.signature!=='string'||typeof quote.id!=='string'||!Number.isSafeInteger(quote.expires))throw Error(uiText('Генерация изображений пока недоступна'));
   const warning=node('small',uiText('OpenAI · GPT-Image-2.6 Flare · 816×816 · 1 изображение. Примерно $0.022 за изображение плюс входной текст. Тарифы: $5 за 1 млн входных текстовых токенов и $30 за 1 млн выходных токенов изображения. Это оценка, а не максимум; точная сумма заранее не известна. Автоповтора нет. Доступ проекта проверится при запросе. Только описание, без истории и файлов. Один запрос в день; результат временный, скачай его.'));
   const confirm=btn(uiText('Подтвердить платную генерацию'),()=>generateImage(prompt,quote));
   imageConsent.replaceChildren(warning,confirm,btn(uiText('Отмена'),clearImageConsent));imageConsent.hidden=false;
  }catch(e){if(current())live.textContent=e.message||uiText('Генерация изображений пока недоступна');}
  finally{imageQuoteBusy=false;}
 }
 async function generateImage(prompt,quote){
  if(!current()||!imageCap()||imageConsent.hidden||sending||loading||attachment||attachmentLoading||attachmentIssue||aiDialogBusy.has(p)||field.value.trim()!==prompt||quote.expires<Date.now())return;
  clearImageConsent();disposeAiImageSession();imagePreview=null;recovery=null;recoveryButton.hidden=true;
  const controller=new AbortController(),operation={controller,blob:null,block:null};aiImageSession=operation;
  aiDialogBusy.add(p);sending=true;live.textContent=uiText('Создаём изображение…');updateComposer();
  imageConsent.replaceChildren(node('small',uiText('Отмена может не остановить уже оплаченный запрос.')),btn(uiText('Отменить ожидание'),()=>{controller.abort();clearImageConsent();if(current())live.textContent=uiText('Изображение не получено. Запрос мог быть оплачен. Автоповтора нет.');}));imageConsent.hidden=false;
  const timer=setTimeout(()=>controller.abort(),135000);
  try{
   const request=await fetch('/api/ai-image/generate',{method:'POST',headers:{Authorization:'Bearer '+session,'Content-Type':'application/json'},cache:'no-store',redirect:'error',signal:controller.signal,body:JSON.stringify({prompt,id:quote.id,expires:quote.expires,signature:quote.signature,consent:true})});
   const mod=await loadAiImageModule();
   if(!request.ok){const explanation=await mod.readImageFailure(request);if(current())live.textContent=uiText(explanation);return;}
   const bytes=await mod.readImageEnvelope(request);
   if(!current()||aiImageSession!==operation||controller.signal.aborted)return;
   const preview=await mod.prepareImagePreview(bytes,{signal:controller.signal});
   if(!current()||aiImageSession!==operation||controller.signal.aborted)return;
   operation.blob=preview.blob;preview.canvas.setAttribute('role','img');preview.canvas.setAttribute('aria-label',uiText('Сгенерированное изображение'));
   const block=node('div',undefined,'ai-generated-image');operation.block=block;
   block.append(node('div',prompt,'ai-chat-message'),preview.canvas,node('small',uiText('Изображение временное. Скачай его, пока чат открыт.')),btn(uiText('Скачать изображение'),()=>{if(current()&&aiImageSession===operation)mediaDownload(preview.blob,'svyaz-image.webp');}));
   imagePreview={operation,block};field.value='';aiDialogDrafts.delete(p);paintHistory();scrollBottom();live.textContent='';
  }catch{if(current())live.textContent=uiText('Изображение не получено. Запрос мог быть оплачен. Автоповтора нет.');}
  finally{clearTimeout(timer);if(aiDialogEpoch===epoch){aiDialogBusy.delete(p);sending=false;if(current()){if(controller.signal.aborted&&live.textContent===uiText('Создаём изображение…'))live.textContent=uiText('Изображение не получено. Запрос мог быть оплачен. Автоповтора нет.');clearImageConsent();updateComposer();}}}
 }
 const quotaReached=()=>!!data?.config?.configured&&Number.isSafeInteger(data.config.used)&&Number.isSafeInteger(data.config.limit)&&data.config.limit>0&&data.config.used>=data.config.limit;
 const setQuota=()=>{quota.textContent=data?.config?.configured?uiText('Запросы сегодня (UTC)')+': '+data.config.used+' / '+data.config.limit:'';};
 let officeReadBusy=false;
 async function openStoredOffice(turn,download=false){
  if(!current()||officeReadBusy||turn.artifact_saved!==true||!['docx','xlsx'].includes(turn.artifact_type))return;
  officeReadBusy=true;live.textContent=uiText('Загружаем сохранённый файл…');
  try{
   const result=await api('ai-dialogs/artifact?provider='+encodeURIComponent(p)+'&id='+encodeURIComponent(turn.id),undefined,15000);
   if(!current())return;
   if(result?.id!==turn.id||result.provider!==p||result.type!==turn.artifact_type||typeof result.artifactJson!=='string'||result.artifactJson.length>16384)throw Error('invalid artifact');
   if(download){
    const office=await loadAiOfficeModule();if(!current())return;
    const artifact=office.buildOfficeArtifact(result.artifactJson,{ownerRequested:true});
    if(!current()||artifact.name.endsWith('.'+turn.artifact_type)===false)throw Error('invalid artifact type');
    mediaDownload(new Blob([artifact.bytes],{type:artifact.mime}),uiText(turn.artifact_type==='docx'?'Документ.docx':'Таблица.xlsx'));live.textContent=uiText('Если загрузка не началась, открой файл и нажми «Сохранить».');
   }else await showAiOfficePreview(p,turn.artifact_type,result.artifactJson,current,title,true);
  }catch{if(current())live.textContent=uiText('Не удалось открыть сохранённый файл. Запрос к ИИ не выполнялся.');}
  finally{officeReadBusy=false;}
 }
 const paintHistory=()=>{
  history.replaceChildren();
  if(more&&turns.length){const older=btn(uiText('Предыдущие'),()=>loadOlder(),'ai-chat-older');older.disabled=loading;history.append(older);}
  const row=(direction,bubble)=>{
   const item=node('div',undefined,'message-row '+direction+' ai-chat-message-row');
   const avatar=direction==='in'?aiAvatar(p):node('span',(me||'?').slice(0,1).toUpperCase(),'avatar message-avatar');
   avatar.setAttribute('aria-hidden','true');
   if(direction==='out'&&typeof ownAvatarPresent!=='undefined'&&ownAvatarPresent)paintAvatar(avatar,(me||'?').slice(0,1).toUpperCase(),null,ownAvatarVersion,true);
   item.append(avatar,bubble);history.append(item);
  };
  let previousDay='';
  for(const turn of turns){
   if(Number.isFinite(turn.created)&&turn.created>0){
    const day=new Date(turn.created).toLocaleDateString(uiLocale(),{day:'numeric',month:'long',year:'numeric'});
    if(day!==previousDay){history.append(node('div',day,'day'));previousDay=day;}
   }
   const question=node('div',undefined,'bubble out ai-dialog-bubble ai-dialog-out');question.append(node('div',turn.prompt,'ai-chat-message'));
   const stamp=aiChatStamp(turn.created);if(stamp)question.append(node('time',stamp,'ai-chat-time'));row('out',question);
   if(turn.status==='answered'){const answer=node('div',aiOfficeOutcome(turn),'bubble ai-dialog-bubble ai-dialog-in');if(typeof turn.answer==='string'&&/(?:^|\n)\s*```svg(?:\s|$)/i.test(turn.answer))answer.append(node('small',uiText('Это текстовый SVG-код, а не полученное изображение. Код не выполняется.'),'ai-dialog-status'));if(turn.artifact_saved===true&&['docx','xlsx'].includes(turn.artifact_type)){const card=node('div',undefined,'ai-office-file-card');card.append(node('strong',turn.artifact_type==='docx'?'Word · .docx':'Excel · .xlsx'),btn(uiText('Открыть файл'),()=>openStoredOffice(turn)),btn(uiText('Скачать файл'),()=>openStoredOffice(turn,true)));answer.append(card);}else if(['docx','xlsx'].includes(turn.artifact_type))answer.append(node('small',uiText('Файл не был сохранён. Из этой отметки восстановить его нельзя.'),'ai-dialog-status'));if(turn.unread===true&&/^[a-f0-9]{32}$/.test(turn.id||''))answer.dataset.homeUnreadId=turn.id;row('in',answer);}
   else history.append(node('small',turn.status==='pending'?uiText('Ответ пока не подтверждён. Повтор автоматически не выполняется.'):(uiServerError(turn.error)||uiText('Ответ не получен. Запрос мог быть оплачен.')),'ai-dialog-status'));
  }
  if(pending&&!turns.some(x=>x.id===pending.id)){row('out',node('div',pending.text,'bubble out ai-dialog-bubble ai-dialog-out'));history.append(node('small',uiText('ИИ отвечает…'),'ai-dialog-status'));}
  if(imagePreview&&aiImageSession===imagePreview.operation)row('in',imagePreview.block);
  if(!turns.length&&!pending&&!imagePreview)history.append(node('small',uiText('Начни личный диалог с ')+info.name+'. '+summary.textContent,'ai-chat-empty'));
 };
 const historyPath=cursor=>'ai-dialogs/history?provider='+encodeURIComponent(p)+(cursor?'&before='+cursor.created+'&beforeId='+encodeURIComponent(cursor.id):'');
 async function loadLatest(initial=false){
  // Never let an earlier history snapshot overwrite an in-flight send result.
  if(!current()||loading||sending)return false;
  const serial=++loadSerial;loading=true;refreshButton.disabled=true;updateComposer();live.textContent=uiText('Загружаем историю…');
  try{
   const next=await api(historyPath(initial?before:null));
   if(!current()||serial!==loadSerial)return;
   data=next;turns=Array.isArray(next.turns)?next.turns:[];more=!!next.more;for(const turn of turns.slice(-1))recordAiDialogActivity(p,turn);
   // A failed HTTP transport can already have created a turn. Reflect stored
   // status instead of resending it automatically.
   const recovered=recovery&&turns.find(x=>x.id===recovery.id);
   if(recovered){
    // Attachment recovery may have a new local draft ID. Clear only the exact
    // restored draft observed before this read, never a newly typed draft.
    if(aiDialogDrafts.get(p)?.id===recovery.draftId&&field.value===recovery.text){
     if(recovery.chosen)clearAttachment();aiDialogDrafts.delete(p);field.value='';
    }
    recovery=null;
   }
   const stored=turns.find(x=>x.id===aiDialogDrafts.get(p)?.id);
   if(stored&&!sending){aiDialogDrafts.delete(p);field.value='';}
   if(pending&&turns.some(x=>x.id===pending.id))pending=null;
   const storedPending=turns.some(x=>x.status==='pending');
   recoveryButton.hidden=!storedPending&&!recovery?.ambiguous;
   paintHistory();setQuota();updateComposer();scrollBottom();
   live.textContent=quotaReached()?uiText('Дневной лимит запросов ИИ исчерпан'):recovery?.notice||(storedPending?uiText('Ответ пока не подтверждён. Повтор автоматически не выполняется.'):'');
   return true;
  }catch(e){if(current()){live.textContent=recovery?.notice?recovery.notice+' '+uiText('Не удалось загрузить историю'):(e.message||uiText('Не удалось загрузить историю'));recoveryButton.hidden=!recovery?.ambiguous&&!turns.some(x=>x.status==='pending');if(e.status===404){field.disabled=true;send.disabled=true;plus.hidden=true;setup.hidden=true;data=null;setQuota();void aiDialogRefresh();}}return false;}
  finally{if(current()){loading=false;refreshButton.disabled=false;const older=history.querySelector?.('.ai-chat-older');if(older)older.disabled=false;updateComposer();}}
 }
 async function loadOlder(){
  if(!current()||loading||sending||!more||!turns.length)return;
  const oldHeight=history.scrollHeight,oldTop=history.scrollTop,serial=++loadSerial;loading=true;refreshButton.disabled=true;updateComposer();
  try{
   const next=await api(historyPath(turns[0]));if(!current()||serial!==loadSerial)return;
   const seen=new Set(turns.map(x=>x.id));turns=[...(next.turns||[]).filter(x=>!seen.has(x.id)),...turns];more=!!next.more;paintHistory();history.scrollTop=history.scrollHeight-oldHeight+oldTop;scheduleAiRead();
  }catch(e){if(current())live.textContent=e.message||uiText('Не удалось загрузить историю');}
  finally{if(current()){loading=false;refreshButton.disabled=false;const older=history.querySelector?.('.ai-chat-older');if(older)older.disabled=false;updateComposer();}}
 }
 history.addEventListener?.('scroll',()=>{scheduleAiRead();if(history.scrollTop<30&&history.scrollHeight>history.clientHeight+30)void loadOlder();},{passive:true});
 async function sendQuestion(officeConfirm=null){
  if(!current()||!data?.config?.configured||sending||loading||attachmentLoading||attachmentIssue||aiDialogBusy.has(p)||composing)return;
  if(officeConfirm&&!validOfficeConfirmation(officeConfirm))return;
  const artifactType=officeConfirm?.type;
  const text=field.value.trim();if(!text)return;
  if(composerHasObject(text)){toast(uiText(composerObjectHint));return;}
  const officeIntent=aiOfficeIntent(text);
  if(!officeConfirm&&officeIntent){requestOffice(officeIntent,text);return;}
  const channelIntent=typeof channelCommand==='function'?channelCommand(text):null;
  if(channelIntent){if(attachment||artifactType){toast(uiText('Убери вложение перед созданием канала'));return;}const commandDraft=field.value;channelOpenCreate({...channelIntent,provider:p},()=>{if(aiDialogCurrent(epoch,session)&&aiDialogDrafts.get(p)?.text===commandDraft)aiDialogDrafts.delete(p);});return;}
  // Grok needs the owner-selected attachment, not an assumed prior photo.
  const grokPhotoIntent=p==='grok'&&/^(?:(?:а\s+)?(?:что|кто)\s+(?:(?:тут|здесь)\s+)?на\s+(?:(?:этом|этой|последнем|последней)\s+)?(?:фото|фотографии|изображении|картинке|снимке)|(?:посмотри|проанализируй|опиши|распознай|прочитай|разбери|оцени)\s+(?:(?:мне|это|эту|этот|данное|данную|пожалуйста)\s+){0,3}(?:фото|фотографию|изображение|картинку|снимок|скриншот)|(?:what(?:'s| is)\s+(?:in|on)\s+(?:this|the)\s+(?:photo|image|picture)|(?:describe|analyze|analyse|read)\s+(?:(?:this|the)\s+)?(?:image|photo|picture|screenshot)))(?=\s|[,.!?…:]|$)/iu.test(text);
  if(!officeConfirm&&grokPhotoIntent&&!attachment){
   live.textContent=uiText(analysisCap()?.formats.some(x=>x==='image/png'||x==='image/jpeg')?'Прикрепи фото через плюс в этом личном чате Grok, проверь предпросмотр и нажми отправить. Запрос пока не отправлен.':'Анализ фото Grok недоступен: проверь модель grok-4.7 и включение анализа вложений на сервере. Запрос пока не отправлен.');return;
  }
  const imageIntent=/^(?:(?:создай|сделай|нарисуй|сгенерируй)\s+(?:мне\s+)?(?:картинку|изображение|рисунок)|(?:create|generate|draw|make)\s+(?:(?:me|an|a|the)\s+){0,2}(?:image|picture|illustration))(?=\s|[:,.!?]|$)/iu.test(text);
  if(!officeConfirm&&imageIntent){if(attachment){toast(uiText('Убери файл'));return;}if(!imageCap()){live.textContent=uiText('Генерация изображений пока недоступна');return;}await quoteImage();return;}
  // The owner may have changed today's limit in another view. Refresh it
  // read-only on the explicit Send action before attempting a paid request.
  if(quotaReached()){
   const beforeText=field.value;
   if(!await loadLatest(false)||!current()||field.value!==beforeText||quotaReached()||!data?.config?.configured||attachmentIssue||attachmentLoading)return;
  }
  if(officeConfirm&&!validOfficeConfirmation(officeConfirm)){clearOfficeConsent();return;}
  const requestPrompt=officeConfirm?.prompt||text;
  if(officeConfirm)clearOfficeConsent();
  const chosen=attachment;if(chosen&&(!analysisCap()||analysisCap().model!==chosen.model))return;
  const previous=aiDialogDrafts.get(p),draft=!chosen&&previous?.text===field.value&&previous.artifactType===artifactType&&previous.officePrompt===officeConfirm?.prompt&&previous.officeModel===officeConfirm?.model?previous:{text:field.value,id:id(),artifactType,...(officeConfirm?{officePrompt:requestPrompt,officeModel:officeConfirm.model}:{})};
  recovery=null;recoveryButton.hidden=true;if(chosen){aiDialogDrafts.delete(p);clearAttachment();}else aiDialogDrafts.set(p,draft);aiDialogBusy.add(p);sending=true;pending={id:draft.id,text};field.value='';live.textContent=uiText('ИИ отвечает…');updateComposer();paintHistory();scrollBottom();
  let refreshAfter=false;
  try{
   const result=await api(chosen?'ai-dialogs/analyze':'ai-dialogs/send',{provider:p,id:draft.id,prompt:requestPrompt,consent:true,...(chosen?{analysisConsent:true,model:chosen.model,attachment:{mime:chosen.mime,base64:chosen.base64}}:{}),...(artifactType?{artifactType,model:officeConfirm.model,persistOffice:true}:{})},65000);
   if(!aiDialogCurrent(epoch,session))return;
   const turn=result?.turn;
   if(turn?.id!==draft.id||typeof turn.prompt!=='string'||!['pending','answered','error'].includes(turn.status)||turn.status==='answered'&&(typeof turn.answer!=='string'||!turn.answer.trim()))throw Error(uiText('Ответ не получен. Запрос мог быть оплачен.'));
   if(aiDialogDrafts.get(p)?.id===draft.id)aiDialogDrafts.delete(p);
   if(result?.turn?.id===draft.id)recordAiDialogActivity(p,result.turn);
   void aiDialogRefresh();
   if(current()){
    if(result?.turn?.id===draft.id){turns=turns.filter(x=>x.id!==draft.id);turns.push(result.turn);pending=null;paintHistory();scrollBottom();}
    if(artifactType&&typeof result.artifactJson==='string'){
     try{await showAiOfficePreview(p,artifactType,result.artifactJson,current,title,result.turn?.artifact_saved===true);}catch{if(current()){toast(uiText('Не удалось создать файл. Автоповтора нет.'));refreshAfter=true;}}
    }else refreshAfter=true;
   }
  }catch(e){if(current()){
   pending=null;if(chosen){field.value=draft.text;invalidateAttachment(uiText('Выбери файл заново или убери его. Автоповтора нет.'));}else field.value=aiDialogDrafts.get(p)?.text||'';
   const ambiguous=!Number.isInteger(e.status)||e.status>=500||e.status===408;
   const notice=(e.message||uiText('Ответ не получен. Запрос мог быть оплачен.'))+' '+uiText('Не повторяем автоматически.');
   const restored=aiDialogDrafts.get(p);recovery={id:draft.id,draftId:restored?.id,text:field.value,chosen:!!chosen,notice,ambiguous};
   paintHistory();live.textContent=notice;recoveryButton.hidden=!ambiguous;
   if(e.status===404){data=null;setQuota();void aiDialogRefresh();}
   else if(ambiguous||e.status===429)refreshAfter=true; // GET only; never retry POST.
  }}
  finally{
   if(aiDialogEpoch===epoch){aiDialogBusy.delete(p);sending=false;if(current()){updateComposer();if(refreshAfter){await loadLatest(false);if(current()&&!field.disabled&&typeof document!=='undefined'&&document.activeElement===send)field.focus?.();}}}
  }
 }
 if(attachmentIssue)paintAttachment();
 await loadLatest(true);
 // If this provider was reopened during a request, wait locally for its
 // existing in-flight operation; never call the provider again. The old view
 // may have saved an answer or left a retryable draft.
 if(current()&&aiDialogBusy.has(p)&&typeof setTimeout==='function'){
  const waitForExisting=()=>{if(!current())return;if(aiDialogBusy.has(p)){setTimeout(waitForExisting,250);return;}field.value=aiDialogDrafts.get(p)?.text||'';void loadLatest(false);};
  setTimeout(waitForExisting,250);
 }
}

// Owner-only manual channels; no feed subscription, external fetch, or AI call.
let channelEpoch=0,channelSequence=0,channelStatus='unknown',channelRows=[],channelJob=null;
 // Local-only read markers keyed by the server's unique channel IDs, no text, keys or history.
 const channelSeenSlot='svyaz-channel-seen-v1';
 let channelSeen=null,homeFolderPollAt=0;
 function channelReadMarkers(){
  if(channelSeen)return channelSeen;channelSeen=new Map();
  try{const rows=JSON.parse(localStorage.getItem(channelSeenSlot)||'[]');if(Array.isArray(rows))for(const pair of rows.slice(0,30)){
   if(Array.isArray(pair)&&pair.length===2&&channelIdValid(pair[0])&&Number.isSafeInteger(pair[1]?.updated)&&pair[1].updated>0&&Number.isSafeInteger(pair[1]?.posts)&&pair[1].posts>=0&&pair[1].posts<=200)channelSeen.set(pair[0],{updated:pair[1].updated,posts:pair[1].posts});
  }}catch{}return channelSeen;
 }
 function channelUnreadPosts(c){
  if(!c||c.posts<=0)return 0;const seen=channelReadMarkers().get(c.id);if(!seen)return c.posts;
  return Math.min(c.posts,Math.max(0,c.posts-seen.posts,c.updated>seen.updated?1:0));
 }
 function channelHasUnread(c){return channelUnreadPosts(c)>0;}
 function channelUnreadKnown(){return channelStatus==='ready';}
 function channelUnreadCount(){return channelUnreadKnown()?channelRows.reduce((n,c)=>n+channelUnreadPosts(c),0):null;}
 function channelMarkSeen(c){
  if(!channelRowValid(c)||document.hidden)return;
  const marks=channelReadMarkers(),old=marks.get(c.id);
  if(old&&old.updated>c.updated)return;
  marks.delete(c.id);marks.set(c.id,{updated:c.updated,posts:c.posts});
  while(marks.size>30)marks.delete(marks.keys().next().value);
  try{localStorage.setItem(channelSeenSlot,JSON.stringify([...marks]));}catch{}
  channelRows=channelRows.map(row=>row.id===c.id&&row.updated<=c.updated&&row.posts<=c.posts?c:row);
  channelPaintCatalog();
 }
 function refreshHomeFolderIndicators(now=Date.now()){
  if(!key||!me||document.hidden||$('app').hidden||homeSection!=='chats'||now-homeFolderPollAt<30000)return;
  homeFolderPollAt=now;
  void refreshChannels(true);
  if(aiDialogEntry)void aiDialogRefresh(true);
  if(typeof refreshHomeGroups==='function'&&typeof groupsMvpEntry!=='undefined'&&groupsMvpEntry)void refreshHomeGroups(true);
 }
const channelCreateReceipts=new Map(),channelPostDrafts=new Map();
const channelIdValid=v=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
function channelAvatarDataValid(value){return typeof value==='string'&&value.length<=11500&&/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);}
function channelAvatarElement(c,cls='avatar'){
 const wrap=node('span',undefined,cls);
 if(channelAvatarDataValid(c?.avatar)){const image=node('img',undefined,'avatar-photo');image.src=c.avatar;image.alt='';wrap.append(image);}
 else wrap.append(uiIcon('chat',24));
 return wrap;
}
function channelSourceUrl(raw){
 // Only plain public-looking HTTPS source URLs, visibly identical to the text.
 // Never fetch or embed them. The browser navigates exclusively on user click.
 if(typeof raw!=='string'||raw.length>2048||/[\p{Cc}\p{Cf}]/u.test(raw))return null;
 try{const u=new URL(raw),host=u.hostname.toLowerCase().replace(/\.$/,'');
  if(u.protocol!=='https:'||u.username||u.password||u.port||!host.includes('.')||/^\d+(?:\.\d+){3}$/.test(host)||host.startsWith('[')||/\.(?:local|localhost|internal|test|invalid|onion)$/.test(host)||host==='localhost')return null;
  return u;
 }catch{return null;}
}
function channelPostText(text,current=()=>true){
 const p=node('p'),pattern=/(^|[\s\(\[\{<"«])https:\/\/[^\s<>"'«»]+/giu;let end=0,match,found=false;
 while((match=pattern.exec(text))){
  const start=match.index+match[1].length,raw=match[0].slice(match[1].length);
  let link=raw.replace(/[.,;:!?]+$/u,'');
  for(const [open,close] of [['(',')'],['[',']'],['{','}']]){
   while(link.endsWith(close)&&link.split(close).length>link.split(open).length)link=link.slice(0,-1);
  }
  const url=channelSourceUrl(link);if(!url)continue;
  if(start>end)p.append(node('span',text.slice(end,start)));
  const action=node('button',uiText('Источник')+' · '+url.hostname,'channel-source-link');action.type='button';action.title=url.href;
  action.setAttribute('aria-label',uiText('Открыть источник: ')+link);
  action.onclick=()=>{if(current())window.open(url.href,'_blank','noopener,noreferrer');};
  p.append(action);end=start+link.length;found=true;
 }
 if(!found){p.textContent=text;return p;}
 if(end<text.length)p.append(node('span',text.slice(end)));
 return p;
}
// Existing notes can contain a numbered/Markdown digest. Only explicit,
// separated headings produce distinct visual cards; the stored note remains
// unchanged, including introductory text and every full body.
function channelPostSections(text){
 const lines=String(text||'').split(/\r?\n/),headings=[];
 const titleOf=line=>{
  const m=line.trim().match(/^(?:#{1,3}\s+|\d{1,2}[.)]\s+)(.+)$/u)||line.trim().match(/^\*\*(.{1,140})\*\*$/u);
  if(!m)return null;const title=m[1].replace(/^\*\*|\*\*$/g,'').trim();
  return title&&title.length<=140&&!/https?:\/\//i.test(title)?title:null;
 };
 lines.forEach((line,index)=>{const title=titleOf(line);if(title)headings.push({index,title});});
 if(headings.length>=2&&headings.every((h,i)=>lines.slice(h.index+1,headings[i+1]?.index??lines.length).some(x=>x.trim()))){
  const result=[],intro=lines.slice(0,headings[0].index).join('\n').trim();if(intro)result.push({title:'',body:intro});
  for(let i=0;i<headings.length;i++){const h=headings[i];result.push({title:h.title,body:lines.slice(h.index+1,headings[i+1]?.index??lines.length).join('\n').trim()});}
  return result;
 }
 const first=lines.findIndex(x=>x.trim());
 if(first>=0&&first<lines.length-1){
  const candidate=lines[first].trim(),explicit=titleOf(candidate),body=lines.slice(first+1).join('\n').trim();
  // A short plain first line with a blank separator is a real supplied title,
  // not text created by the client. Otherwise keep the original note whole.
  if(body&&(explicit||(!lines[first+1].trim()&&candidate.length<=110&&!/https?:\/\//i.test(candidate))))return [{title:explicit||candidate,body}];
 }
 return [{title:'',body:String(text||'')}];
}
function channelFeedArticle(post,section,current){
 const row=node('article',undefined,'channel-feed-post');
 if(section.title)row.append(node('h3',section.title,'channel-feed-post-title'));
 if(section.body)row.append(channelPostText(section.body,current));
 const stamp=node('time',new Date(post.created).toLocaleString(uiLocale()),'channel-feed-stamp');if(Number.isFinite(new Date(post.created).getTime()))stamp.dateTime=new Date(post.created).toISOString();row.append(stamp);
 return row;
}
function channelOpenAvatar(c){
 if(!channelIdValid(c?.id)||!key||!me||$('app').hidden)return;
 const epoch=channelEpoch,session=key,screen=node('section',undefined,'channel-create-screen');screen.dataset.channelView='avatar';
 const current=()=>channelScreenCurrent(screen,epoch,session),picker=node('input'),preview=node('div',undefined,'channel-avatar-preview-wrap'),notice=node('small',uiText('Личное фото канала хранится только на твоём сервере.'),'sheet-note');
 let avatar=channelAvatarDataValid(c.avatar)?c.avatar:null,original=avatar,busy=false;
 picker.type='file';picker.accept='image/jpeg,image/png';picker.hidden=true;
 function paint(){preview.replaceChildren(channelAvatarElement({avatar},'avatar channel-avatar-preview'));remove.disabled=busy||!avatar;save.disabled=busy||avatar===original;choose.disabled=busy;}
 const choose=btn(uiText('Выбрать фото'),()=>picker.click());
 const remove=btn(uiText('Убрать фото'),()=>{if(!current()||busy)return;avatar=null;paint();});
 const save=node('button',uiText('Сохранить фото'),'primary');save.type='button';
 picker.onchange=async()=>{
  const file=picker.files?.[0];picker.value='';if(!file||!current()||busy)return;
  if(!['image/jpeg','image/png'].includes(file.type)){notice.textContent=uiText('Выбери JPEG или PNG');return;}
  busy=true;paint();
  try{const result=await compressAvatar(file,10943);if(!current())return;if(!channelAvatarDataValid(result))throw Error(uiText('Неверный формат или размер фото'));avatar=result;}
  catch(e){if(current())notice.textContent=e.message;}
  finally{busy=false;if(current())paint();}
 };
 save.onclick=async()=>{
  if(!current()||busy||avatar===original)return;
  const value=avatar;busy=true;paint();
  try{const result=await api('channels/avatar',{channel:c.id,avatar:value,consent:true});if(!channelOwner(epoch,session))return;
   if(result?.channel!==c.id||result.avatar!==value)throw Error(uiText('Фото канала не подтверждено. Повтори вручную.'));
   original=value;if(!current())return;closeModal();void refreshChannels();await channelOpenFeed(c.id);
  }catch(e){if(current())notice.textContent=e.message||uiText('Фото канала не подтверждено. Повтори вручную.');}
  finally{busy=false;if(current())paint();}
 };
 screen.append(preview,picker,choose,remove,notice,save,btn(uiText('Открыть канал'),async()=>{if(!current()||busy)return;closeModal();await channelOpenFeed(c.id);}));
 paint();modal(uiText('Фото канала'),screen);
}
function channelRowValid(c){return !!c&&channelIdValid(c.id)&&typeof c.title==='string'&&c.title.length>0&&c.title.length<=60&&typeof c.topic==='string'&&c.topic.length<=500&&Object.hasOwn(agentInfo,c.provider)&&Number.isSafeInteger(c.created)&&Number.isSafeInteger(c.updated)&&Number.isSafeInteger(c.posts)&&c.posts>=0&&c.posts<=200&&(!Object.hasOwn(c,'avatar')||c.avatar===null||channelAvatarDataValid(c.avatar));}
function channelOwner(epoch,session){return epoch===channelEpoch&&!!key&&key===session&&!!me&&!$('app').hidden;}
function channelScreenCurrent(screen,epoch,session){return channelOwner(epoch,session)&&$('modal')?.open&&[...$('modal-body').children].includes(screen);}
function resetChannels(){
 channelEpoch++;channelSequence++;channelRows=[];channelStatus='unknown';channelJob=null;channelSeen=null;homeFolderPollAt=0;if(typeof homeTabAcknowledged!=='undefined')homeTabAcknowledged.clear();channelCreateReceipts.clear();channelPostDrafts.clear();
 const channelScreen=x=>x?.dataset?.channelView;
 if(($('modal')?.open&&[...$('modal-body').children].some(channelScreen))||modalHistory.some(x=>x.children?.some(channelScreen)))closeModal();
}
function channelPaintCatalog(){if(homeSection==='chats'){if(typeof aiDialogFilterBar==='function')aiDialogFilterBar();if(aiDialogFilter==='channels'&&typeof renderContacts==='function'){contactRenderSig='';renderContacts();}}}
function channelGateUnavailable(){channelStatus='off';channelRows=[];channelPaintCatalog();}
async function refreshChannels(background=false){
 if(!key||!me||$('app').hidden)return false;
 if(channelJob)return channelJob;
 const epoch=channelEpoch,session=key,serial=++channelSequence;
 if(!background||channelStatus!=='ready'){channelStatus='loading';channelPaintCatalog();}
 const job=(async()=>{
  try{
   const data=await api('channels/list');
   if(!channelOwner(epoch,session)||serial!==channelSequence)return false;
   if(data?.version!==1||data.manualOnly!==true||!Array.isArray(data.channels)||data.channels.length>30||!data.channels.every(channelRowValid))throw Error(uiText('Не удалось загрузить каналы'));
   const changed=channelStatus!=='ready'||JSON.stringify(channelRows)!==JSON.stringify(data.channels);channelRows=data.channels;channelStatus='ready';if(changed)channelPaintCatalog();return true;
  }catch(e){
   if(!channelOwner(epoch,session)||serial!==channelSequence)return false;
   if([404,405].includes(e.status))channelGateUnavailable();else if(!background||channelStatus!=='ready'){channelStatus='error';channelRows=[];channelPaintCatalog();}
   return false;
  }
 })();
 channelJob=job;try{return await job;}finally{if(channelJob===job)channelJob=null;}
}
function channelAppendCards(list,q){
 const ready=channelStatus==='ready';
 if(!ready){const label=channelStatus==='off'?'Каналы пока недоступны на твоём сервере':channelStatus==='loading'?'Загружаем каналы…':channelStatus==='error'?'Не удалось загрузить каналы':'Личные каналы';
  list.append(node('p',uiText(label),'pending'));if(channelStatus!=='loading')list.append(btn(uiText('Проверить доступность'),()=>refreshChannels(),'home-empty-action'));return;}
 const term=String(q||'').toLocaleLowerCase(uiLocale());
 const rows=channelRows.filter(c=>(!homeUnreadOnly('channels')||channelHasUnread(c))&&(c.title+' '+c.topic).toLocaleLowerCase(uiLocale()).includes(term)).sort((a,b)=>b.updated-a.updated);
 for(const c of rows){const row=node('div',undefined,'contact channel-chat-row'),b=btn('',()=>channelOpenFeed(c.id),'contact-main'),avatar=channelAvatarElement(c),desc=node('span',undefined,'desc');
  row.dataset.homeChatSelection='channel:'+c.id;desc.append(node('strong',c.title),node('small',agentInfo[c.provider].name+' · '+c.posts+' '+uiText('записей')));b.append(avatar,desc);const unread=channelUnreadPosts(c);if(unread>0)b.append(homeUnreadBadge(unread));row.append(b);list.append(row);}
 if(!rows.length&&(q||homeUnreadOnly('channels')))list.append(node('p',uiText(q?'Каналы не найдены':'Нет непрочитанных чатов'),'pending'));
}
function channelCommand(text){
 // Anchored affirmative imperatives only. Questions, quotations, negations,
 // commands embedded in other sentences, are ordinary AI messages.
 const source=String(text||'').trim();if(!source||source.length>3000)return null;
 const m=source.match(/^(?:создай|сделай|создайте|сделайте)\s+(?:мне\s+)?(?:новостной\s+)?канал(?:\s+(?:на\s+тему|про|о|об)\s+|\s*[:,—–]\s*|\s+|$)([^\r\n]*)$/iu)||source.match(/^(?:create|make)\s+(?:me\s+)?(?:a\s+)?(?:news\s+)?channel(?:\s+(?:about|on|for)\s+|\s*[:,—–]\s*|\s+|$)([^\r\n]*)$/iu);
 if(!m||/\?\s*$/.test(source))return null;
 const topic=m[1].trim().replace(/^["«]|["»]$/g,'').slice(0,500);
 return {title:topic.slice(0,60),topic};
}
function channelCreateId(fields){const signature=JSON.stringify(fields);let receipt=channelCreateReceipts.get(signature);if(!receipt){receipt=id();if(channelCreateReceipts.size>=30)channelCreateReceipts.delete(channelCreateReceipts.keys().next().value);channelCreateReceipts.set(signature,receipt);}return {signature,id:receipt};}
function channelChooseCompose(){
 if(homeSection!=='chats'||!key||!me)return;
 if(aiDialogFilter==='channels')return channelOpenCreate();
 const epoch=channelEpoch,session=key,screen=node('section');screen.dataset.channelView='choose';
 const current=()=>channelScreenCurrent(screen,epoch,session);
 screen.append(settingsGroup(settingsRow(uiText(groupsMvpEntry?'Группа':'Написать сообщение'),'profile','sky',()=>{if(current())return openNewCompose();}),settingsRow(uiText('Канал'),'ai','purple',()=>{if(current())return channelOpenCreate();})));
 modal(uiText('Создать'),screen);
}
function channelOpenCreate(initial={},onCreated=null){
 if(!key||!me||$('app').hidden)return;
 const epoch=channelEpoch,session=key,screen=node('section',undefined,'channel-create-screen');screen.dataset.channelView='create';
 const current=()=>channelScreenCurrent(screen,epoch,session),title=node('input'),topic=node('textarea'),provider=node('select'),notice=node('p',uiText('Проверяем доступность каналов…'),'sheet-note');
 title.maxLength=60;title.placeholder=uiText('Название канала');title.value=String(initial.title||'').slice(0,60);title.setAttribute('aria-label',title.placeholder);
 topic.maxLength=500;topic.placeholder=uiText('Тема канала');topic.value=String(initial.topic||'').slice(0,500);topic.setAttribute('aria-label',topic.placeholder);
 provider.setAttribute('aria-label',uiText('ИИ для канала'));for(const [p,info] of Object.entries(agentInfo)){const option=node('option',info.name);option.value=p;provider.append(option);}provider.value=Object.hasOwn(agentInfo,initial.provider)?initial.provider:'gpt';
 let busy=false;
 const create=node('button',uiText('Создать канал'),'primary');create.type='button';create.onclick=async()=>{
  if(!current()||channelStatus!=='ready'||busy)return;
  const values={title:title.value.trim(),topic:topic.value.trim(),provider:provider.value};
  if(!values.title||!values.topic||values.title.length>60||values.topic.length>500||!Object.hasOwn(agentInfo,values.provider)){notice.textContent=uiText('Укажи название и тему канала');return;}
  const receipt=channelCreateId(values);busy=true;create.disabled=true;
  try{
   const result=await api('channels/create',{action:'create-channel',consent:true,id:receipt.id,...values});
   if(!channelOwner(epoch,session))return;
   if(!channelRowValid(result?.channel)||result.channel.id!==receipt.id||result.channel.title!==values.title||result.channel.topic!==values.topic||result.channel.provider!==values.provider)throw Error(uiText('Создание не подтверждено. Повтори вручную.'));
   channelCreateReceipts.delete(receipt.signature);channelRows=[result.channel,...channelRows.filter(x=>x.id!==receipt.id)];channelPaintCatalog();
   if(!current())return;
   if(typeof onCreated==='function')onCreated();closeModal();if(homeSection==='chats')setHomeChatCategory('channels');await channelOpenFeed(receipt.id);
  }catch(e){if(!current())return;if([404,405].includes(e.status))channelGateUnavailable();notice.textContent=(e.message||uiText('Создание не подтверждено. Повтори вручную.'))+' '+uiText('Автоповтора нет.');}
  finally{busy=false;if(current())create.disabled=channelStatus!=='ready';}
 };create.disabled=true;
 screen.append(node('p',uiText('Личный канал хранится только на твоём сервере. Сейчас записи добавляются вручную. ИИ не получает запросов и не собирает новости автоматически.')),title,topic,provider,notice,create);
 modal(uiText('Новый канал'),screen);
 void refreshChannels().then(ok=>{if(!current())return;notice.textContent=uiText(ok?'Выбери тему и ИИ. Создание канала бесплатно, без вызова API ИИ.':channelStatus==='off'?'Каналы пока недоступны на твоём сервере':'Не удалось загрузить каналы');create.disabled=!ok;});
}
async function channelPhotoPrepare(file){
 if(!file||!['image/jpeg','image/png'].includes(file.type)||!file.size||file.size>20*1024*1024)throw Error(uiText('Выбери JPEG или PNG до 20 МБ'));
 const url=URL.createObjectURL(file);try{
  const image=new Image();image.src=url;await image.decode();const w=image.naturalWidth,h=image.naturalHeight;if(!w||!h||w*h>40_000_000)throw Error(uiText('Слишком большое разрешение фото. Выбери меньший файл.'));
  const canvas=node('canvas'),ctx=canvas.getContext('2d');if(!ctx)throw Error(uiText('Браузер не поддерживает изменение размера фото'));
  for(const size of [1280,960,720]){const scale=Math.min(1,size/Math.max(w,h));canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
   for(const quality of [.84,.72,.6]){const data=canvas.toDataURL('image/jpeg',quality),prefix='data:image/jpeg;base64,';if(data.startsWith(prefix)&&data.length-prefix.length<=699048&&atob(data.slice(prefix.length)).length<=524288)return data.slice(prefix.length);}
  }throw Error(uiText('Не удалось уменьшить фото'));
 }finally{URL.revokeObjectURL(url);}
}
// Same-origin owner-authenticated photo only. No URL in a message is ever
// used as an image source. Bound the actual response before decoding.
async function channelPhotoRead(response){
 const size=Number(response.headers.get('content-length'));
 if(!response.ok||response.headers.get('content-type')!=='image/jpeg'||!Number.isSafeInteger(size)||size<1||size>524288){try{await response.body?.cancel();}catch{}throw Error(uiText('Не удалось открыть фото'));}
 const reader=response.body?.getReader();if(!reader)throw Error(uiText('Не удалось открыть фото'));
 const raw=new Uint8Array(size);let offset=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;if(!value||offset+value.length>size){await reader.cancel();throw Error(uiText('Не удалось открыть фото'));}raw.set(value,offset);offset+=value.length;}}
 finally{reader.releaseLock();}
 if(offset!==size)throw Error(uiText('Не удалось открыть фото'));return raw;
}
function channelPhotoOpen(row,post,current,session,controllers){
 const open=btn(uiText('Показать фото'),()=>open.channelPhotoLoad(true),'secondary channel-post-photo-open');
 open.channelPhotoLoad=async explicit=>{
  if(!current()||!row.isConnected||open.disabled||open.dataset.photoLoaded||!channelIdValid(post.channel)||!channelIdValid(post.id)||post.photo!==1)return;
  open.disabled=true;const controller=new AbortController();controllers.add(controller);const timer=setTimeout(()=>controller.abort(),15000);
  try{
   const url='/api/channels/photo?channel='+encodeURIComponent(post.channel)+'&id='+encodeURIComponent(post.id),r=await fetch(url,{headers:{Authorization:'Bearer '+session},cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   const raw=await channelPhotoRead(r);if(!current()||!row.isConnected||controller.signal.aborted)return;
   // Use a bounded local data URI after reading; unlike a revoked blob URL,
   // it remains renderable when the same channel sheet is suspended for Back.
   const image=node('img');image.alt=uiText('Фото записи');image.className='channel-post-photo';image.src='data:image/jpeg;base64,'+aiAnalysisB64(raw);await image.decode();
   if(current()&&row.isConnected&&!controller.signal.aborted){open.dataset.photoLoaded='true';open.replaceWith(image);}
  }catch(e){if(explicit&&current()&&!controller.signal.aborted)toast(e.message||uiText('Не удалось открыть фото'));}
  finally{clearTimeout(timer);controllers.delete(controller);open.disabled=false;}
 };
 return open;
}
function suspendChannelPhotos(){const screen=[...($('modal-body')?.children||[])].find(x=>x.dataset?.channelView==='feed');screen?.channelPhotoSuspend?.();}
function channelPostValid(c,p){return !!p&&channelIdValid(p.id)&&p.channel===c&&p.source==='owner'&&typeof p.text==='string'&&p.text.length<=4000&&Number.isSafeInteger(p.created)&&(!Object.hasOwn(p,'photo')||p.photo===0||p.photo===1);}
async function channelOpenFeed(channel){
 if(!channelIdValid(channel)||!key||!me||$('app').hidden)return;
 $('app').classList.remove?.('chat-open');
 const epoch=channelEpoch,session=key,screen=node('section',undefined,'channel-chat-screen');screen.dataset.channelView='feed';screen.dataset.channelChatId=channel;
 const current=()=>channelScreenCurrent(screen,epoch,session),heading=node('div',undefined,'channel-feed-heading'),identity=node('div',undefined,'channel-avatar-line'),history=node('div',undefined,'channel-feed-history'),notice=node('small',uiText('Загружаем канал…'),'channel-feed-notice'),field=node('textarea'),form=node('div',undefined,'channel-feed-compose'),actions=node('div',undefined,'channel-feed-actions');
 const title=node('strong',uiText('Канал'),'channel-feed-title');title.id='channel-feed-title';
 const desc=node('div',undefined,'channel-avatar-desc');desc.append(title);
 const menu=node('button','⋯','channel-feed-menu');menu.type='button';menu.title=uiText('Действия канала');menu.setAttribute('aria-label',menu.title);menu.setAttribute('aria-expanded','false');
 const openMenu=on=>{actions.hidden=!on;menu.setAttribute('aria-expanded',String(on));};
 menu.onclick=()=>{if(current())openMenu(actions.hidden);};menu.disabled=false;
 const paintHeading=c=>{title.textContent=c.title;identity.replaceChildren(channelAvatarElement(c),desc);};
 paintHeading(channelRows.find(c=>c.id===channel)||{title:uiText('Канал')});heading.append(identity,menu);screen.channelHeader=heading;
 field.maxLength=4000;field.placeholder=uiText('Добавить заметку…');field.setAttribute('aria-label',field.placeholder);field.value=channelPostDrafts.get(channel)?.text||'';
 field.disabled=true;history.setAttribute('role','log');form.hidden=true;actions.hidden=true;
 let loaded=false,busy=false,more=false,nextBefore=null,posts=[],channelData=null,photos=false,preparing=false,photo=channelPostDrafts.get(channel)?.jpeg||null,photoObserver=null;
 const photoControllers=new Set(),photoTargets=[];
 screen.channelPhotoSuspend=()=>{photoObserver?.disconnect();photoObserver=null;for(const c of photoControllers)c.abort();};
 screen.channelPhotoResume=()=>{
  photoObserver?.disconnect();photoObserver=null;if(!current()||typeof IntersectionObserver!=='function')return;
  photoObserver=new IntersectionObserver(entries=>{for(const entry of entries){if(!entry.isIntersecting||!current()||document.hidden)continue;const button=entry.target;photoObserver?.unobserve(button);void button.channelPhotoLoad(false);}}, {root:history,rootMargin:'0px',threshold:0.1});
  for(const target of photoTargets)if(target.isConnected&&!target.dataset.photoLoaded)photoObserver.observe(target);
 };
 const picker=node('input'),preview=node('div',undefined,'channel-photo-draft');picker.type='file';picker.accept='image/jpeg,image/png';picker.hidden=true;
 const choose=btn(uiText('Фото записи'),()=>{if(current()&&photos&&!busy&&!preparing&&!form.hidden)picker.click();},'secondary');choose.hidden=true;
 const remember=()=>{const value=field.value,old=channelPostDrafts.get(channel);if(!value.trim()&&!photo)channelPostDrafts.delete(channel);else if(old?.text!==value||old?.jpeg!==photo)channelPostDrafts.set(channel,{text:value,jpeg:photo,id:id()});};
 function paintPhoto(){preview.replaceChildren();if(!photo)return;const image=node('img');image.src='data:image/jpeg;base64,'+photo;image.alt=uiText('Фото записи');preview.append(image,btn(uiText('Убрать фото'),()=>{if(current()&&!busy&&!preparing){photo=null;remember();paintPhoto();}},'secondary'));}
 picker.onchange=async()=>{const file=picker.files?.[0];picker.value='';if(!file||!current()||busy||!photos||form.hidden)return;preparing=true;send.disabled=true;choose.disabled=true;try{const jpeg=await channelPhotoPrepare(file);if(current()&&photos){photo=jpeg;remember();paintPhoto();}}catch(e){if(current())toast(e.message);}finally{preparing=false;if(current()){send.disabled=!loaded;choose.disabled=!loaded;}}};
 field.oninput=()=>{if(current())remember();};
 const render=()=>{screen.channelPhotoSuspend();photoTargets.length=0;history.replaceChildren();if(more&&channelIdValid(nextBefore))history.append(btn(uiText('Загрузить предыдущие'),()=>load(nextBefore),'older'));
  if(!posts.length)history.append(node('p',uiText('Пока нет записей. Добавляй заметки вручную; автоматических новостей нет.'),'pending'));
  for(const post of [...posts].sort((a,b)=>a.created-b.created||a.id.localeCompare(b.id))){
   const sections=channelPostSections(post.text),imageIndex=Math.max(0,sections.findIndex(section=>section.title));sections.forEach((section,i)=>{const row=channelFeedArticle(post,section,current);if(i===imageIndex&&post.photo===1&&photos){const photoButton=channelPhotoOpen(row,post,current,session,photoControllers);row.prepend(photoButton);photoTargets.push(photoButton);}history.append(row);});
  }
  screen.channelPhotoResume();
 };
 function unavailable(){screen.channelPhotoSuspend();photoTargets.length=0;photos=false;choose.hidden=true;channelGateUnavailable();loaded=false;field.disabled=true;send.disabled=true;add.disabled=true;avatarAction.hidden=true;form.hidden=true;openMenu(false);history.replaceChildren();}
 async function load(before=null){
  if(!current()||busy||preparing)return;busy=true;openMenu(false);
  try{
   const data=await api('channels/posts?channel='+encodeURIComponent(channel)+(before?'&before='+encodeURIComponent(before):''));
   if(!current())return;
   if(!channelRowValid(data?.channel)||data.channel.id!==channel||!Array.isArray(data.posts)||data.posts.length>200||!data.posts.every(p=>channelPostValid(channel,p))||typeof data.more!=='boolean'||(data.more&&!channelIdValid(data.nextBefore)))throw Error(uiText('Не удалось загрузить канал'));
   const dedup=new Map((before?[...posts,...data.posts]:data.posts).map(p=>[p.id,p]));posts=[...dedup.values()];more=data.more;nextBefore=data.nextBefore;
   channelData=data.channel;paintHeading(channelData);avatarAction.hidden=data.avatarSupported!==true;photos=data.photoSupported===true;choose.hidden=!photos;paintPhoto();notice.textContent='';notice.hidden=true;loaded=true;menu.disabled=false;add.disabled=false;field.disabled=false;send.disabled=false;render();if(!before){history.scrollTop=history.scrollHeight;channelMarkSeen(channelData);}
  }catch(e){if(current()){if([404,405].includes(e.status))unavailable();notice.hidden=false;notice.textContent=e.message||uiText('Не удалось загрузить канал');}}
  finally{busy=false;}
 }
 const send=node('button',uiText('Добавить запись'),'primary');send.type='button';send.onclick=async()=>{
  if(!current()||!loaded||busy||preparing||form.hidden||!field.value.trim()||field.value.trim().length>4000||photo&&!photos)return;remember();const draft=channelPostDrafts.get(channel);if(!draft)return;busy=true;send.disabled=true;field.disabled=true;choose.disabled=true;
  try{
   const result=await api(draft.jpeg?'channels/photo-post':'channels/post',{channel,id:draft.id,text:draft.text.trim(),consent:true,...(draft.jpeg?{jpeg:draft.jpeg}:{})});
   if(!channelOwner(epoch,session))return;
   if(!channelPostValid(channel,result?.post)||result.post.id!==draft.id||(draft.jpeg?result.post.photo!==1:result.post.photo===1))throw Error(uiText('Запись не подтверждена. Повтори вручную.'));
   if(channelPostDrafts.get(channel)?.id===draft.id)channelPostDrafts.delete(channel);if(!current())return;posts=[...posts.filter(x=>x.id!==draft.id),result.post];if(field.value===draft.text){field.value='';photo=null;paintPhoto();form.hidden=true;}notice.textContent='';notice.hidden=true;render();history.scrollTop=history.scrollHeight;if(channelData){channelData={...channelData,posts:Math.min(200,Math.max(channelData.posts,posts.length)),updated:Math.max(channelData.updated,result.post.created)};channelMarkSeen(channelData);}void refreshChannels(true);
  }catch(e){if(current()){notice.hidden=false;notice.textContent=(e.message||uiText('Запись не подтверждена. Повтори вручную.'))+' '+uiText('Автоповтора нет.');if([404,405].includes(e.status))unavailable();}}
  finally{busy=false;if(current()){send.disabled=!loaded;field.disabled=!loaded;choose.disabled=!loaded;}}
 };send.disabled=true;
 const add=btn(uiText('Добавить запись'),()=>{if(!current()||!loaded||busy)return;openMenu(false);form.hidden=false;field.focus?.();},'channel-feed-action');
 add.disabled=true;
 const refresh=btn(uiText('Обновить'),()=>load(),'channel-feed-action');
 const avatarAction=btn(uiText('Фото канала'),()=>{if(current()&&!busy&&!preparing&&channelData){openMenu(false);channelOpenAvatar(channelData);}},'channel-feed-action');
 avatarAction.hidden=true;actions.append(add,refresh,avatarAction);
 const cancel=btn(uiText('Закрыть'),()=>{if(!current()||busy||preparing)return;remember();form.hidden=true;},'secondary');
 form.append(picker,preview,field,choose,send,cancel);screen.append(actions,notice,history,form);modal(uiText('Канал'),screen);await load();
}

// Owner-marked external contact schedules. Local-only preferences; never poll
// a peer/provider or infer a schedule from its display name, arrival history or @.
let contactDirectoryFilter='all';
let agentCheckSchedules=new Map(),agentCheckOwner='',agentCheckSlot='',agentCheckEpoch=0,agentCheckTimer=0,agentCheckLoadJob=null,agentCheckServer=null,agentCheckServerOwner='',agentCheckWriteSeq=0;
const agentCheckMinute=60000;
function agentCheckScheduleValid(v){
 return !!v&&typeof v.contact==='string'&&v.contact.length>0&&v.contact.length<=128&&typeof v.peer==='string'&&v.peer.length<=512&&v.peer.length>0&&(v.anchor===null&&v.period===0||Number.isSafeInteger(v.anchor)&&v.anchor>=Date.UTC(2000,0,1)&&v.anchor<Date.UTC(2100,0,1)&&Number.isSafeInteger(v.period)&&v.period>=0&&v.period<=10080);
}
function agentCheckDue(schedule,created){
 if(!agentCheckScheduleValid(schedule)||schedule.anchor===null||!Number.isSafeInteger(created)||created<=0)return null;
 if(schedule.anchor>created)return schedule.anchor;
 if(!schedule.period)return null;
 const span=schedule.period*agentCheckMinute,due=schedule.anchor+(Math.floor((created-schedule.anchor)/span)+1)*span;
 return Number.isSafeInteger(due)&&due>created&&due<=8640000000000000?due:null;
}
function agentCheckState(schedule,latest,lastKnown,now=Date.now()){
 // Latest known confirmed outgoing message only. Missing/stale cache, new
 // incoming or unconfirmed delivery never imply a waiting agent.
 if(!agentCheckScheduleValid(schedule)||!latest||latest.direction!=='out'||!latest.delivered||!Number.isSafeInteger(latest.created)||latest.created<=0||Number(lastKnown)>latest.created)return null;
 if(schedule.anchor===null)return {kind:'unknown'};
 const due=agentCheckDue(schedule,latest.created);
 if(due===null)return {kind:'unknown'};
 if(now>=due)return {kind:'late',due};
 return {kind:'countdown',due,seconds:Math.max(1,Math.ceil((due-now)/1000))};
}
function agentCheckFormat(seconds){
 const m=Math.floor(seconds/60),s=String(seconds%60).padStart(2,'0');
 return m>=60?Math.floor(m/60)+':'+String(m%60).padStart(2,'0')+':'+s:String(m).padStart(2,'0')+':'+s;
}
function agentCheckStop(){if(agentCheckTimer)clearTimeout(agentCheckTimer);agentCheckTimer=0;}
function agentCheckReset(){
 contactDirectoryFilter='all';agentCheckStop();agentCheckEpoch++;agentCheckSchedules.clear();agentCheckOwner='';agentCheckSlot='';agentCheckLoadJob=null;agentCheckServer=null;agentCheckServerOwner='';agentCheckWriteSeq++;
 if(typeof document!=='undefined'){for(const el of document.querySelectorAll?.('[data-agent-check-contact]')||[])el.hidden=true;for(const el of document.querySelectorAll?.('.agent-contact-avatar')||[])el.classList?.remove?.('agent-contact-avatar');}
}
async function agentCheckLoad(){
 const owner=key;if(!owner||!me)return false;
 if(agentCheckOwner===owner&&agentCheckSlot)return true;
 if(agentCheckLoadJob?.owner===owner)return agentCheckLoadJob.promise;
 const epoch=++agentCheckEpoch;agentCheckStop();agentCheckSchedules.clear();agentCheckOwner='';agentCheckSlot='';
 const job={owner,promise:null};agentCheckLoadJob=job;
 job.promise=(async()=>{try{
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('svyaz-agent-check-v1\0'+owner)));
  if(epoch!==agentCheckEpoch||key!==owner||!me)return false;
  const slot='svyaz-agent-check-v1:'+Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
  const raw=localStorage.getItem(slot);let rows=[];
  if(raw&&raw.length<=65536)try{const parsed=JSON.parse(raw);if(Array.isArray(parsed))rows=parsed.slice(0,128);}catch{}
  agentCheckSchedules=new Map(rows.filter(agentCheckScheduleValid).map(v=>[v.contact,v]));
  agentCheckOwner=owner;agentCheckSlot=slot;contactRenderSig='';renderContacts();if(active){const c=contacts.find(x=>x.id===active);if(c&&typeof setPeerProfile==='function')setPeerProfile(c);renderMessages(true);}return true;
 }catch{return agentCheckServerOwner===owner&&!!agentCheckServer&&key===owner&&epoch===agentCheckEpoch;}finally{if(agentCheckLoadJob===job)agentCheckLoadJob=null;}})();
 return job.promise;
}
function agentCheckServerRowValid(v){return agentCheckScheduleValid(v)&&(v.marked===0||v.marked===1)&&typeof v.revision==='string'&&/^[a-f0-9]{32}$/.test(v.revision)&&(v.marked===1||v.anchor===null&&v.period===0);}
function agentCheckApplyState(d){
 const before=agentCheckServer?JSON.stringify([...agentCheckServer]):null;
 agentCheckServer=Array.isArray(d.agent_checks)?new Map(d.agent_checks.filter(agentCheckServerRowValid).map(v=>[v.contact,v])):null;
 agentCheckServerOwner=key;
 if(before!==(agentCheckServer?JSON.stringify([...agentCheckServer]):null)){contactRenderSig='';lastSignature='';}
}
function agentCheckServerRow(c){
 if(!c?.peer||c.archived||!agentCheckServer||!agentCheckServerOwner||!key||agentCheckServerOwner!==key)return null;
 const v=agentCheckServer.get(c.id);return v?.peer===c.peer?v:null;
}
function agentCheckLegacy(c){
 if(!c?.peer||c.archived||!agentCheckSlot||!agentCheckOwner||!key||agentCheckOwner!==key)return null;
 const v=agentCheckSchedules.get(c.id);return v?.peer===c.peer?v:null;
}
function agentCheckCanImport(c){return agentCheckServerOwner===key&&!!agentCheckServer&&!agentCheckServerRow(c)&&!!agentCheckLegacy(c);}
function agentCheckForContact(c){
 if(agentCheckServer&&agentCheckServerOwner===key){const v=agentCheckServerRow(c);return v?.marked===1?v:null;}
 return agentCheckLegacy(c);
}
function agentMarkedAvatar(el,contact){
 const c=contact&&contacts.find(x=>x.id===contact),marked=!!agentCheckForContact(c);
 el.classList?.toggle?.('agent-contact-avatar',marked);
}
function agentCheckContactState(c,mode,now){
 const schedule=agentCheckForContact(c);if(!schedule)return null;
 const cached=chatCache.get(c.id),validCache=cached&&cached.tag===chatTag(c);
 // The owner-only state response carries only last-message metadata for marked agents.
 // It lets another device render the countdown before any history has been opened.
 if(mode==='list'){
  const remote=agentCheckServerRow(c),created=remote?.latest_created;
  const local=validCache?cached.items?.at(-1):null;
  if(Number.isSafeInteger(created)&&created>0&&local?.created===created&&local.direction!==remote.latest_direction)return null;
  if(Number.isSafeInteger(created)&&created>0&&(!local||local.created<=created))
   return agentCheckState(schedule,{created,direction:remote.latest_direction,delivered:remote.latest_delivered===1},c.last_message_at,now);
 }
 if(!validCache)return null;
 // For chat, current visible items must still be the latest cache snapshot.
 const items=mode==='chat'&&active===c.id?messages:cached.items;
 const latest=items?.at(-1);
 if(mode==='chat'&&(active!==c.id||latest?.id!==cached.items?.at(-1)?.id))return null;
 return agentCheckState(schedule,latest,c.last_message_at,now);
}
function agentCheckMarker(c,mode){
 if(!agentCheckForContact(c))return null;
 const el=node('small',undefined,'agent-check-timer agent-check-'+mode);el.dataset.agentCheckContact=c.id;el.dataset.agentCheckMode=mode;el.hidden=true;
 return el;
}
function agentCheckTick(){
 agentCheckStop();if(typeof document==='undefined'||document.hidden||!key||!me||(agentCheckOwner!==key&&agentCheckServerOwner!==key))return;
 let run=false;const now=Date.now();
 for(const el of document.querySelectorAll?.('[data-agent-check-contact]')||[]){
  const c=contacts.find(x=>x.id===el.dataset.agentCheckContact),mode=el.dataset.agentCheckMode;
  const state=c?agentCheckContactState(c,mode,now):null;el.hidden=!state;if(!state)continue;
  const countdown=state.kind==='countdown',late=state.kind==='late',clock=countdown?agentCheckFormat(state.seconds):'';
  const full=countdown?uiText('До плановой проверки: ')+clock:late?uiText('Проверка задерживается'):uiText('Расписание не задано');
  const label=mode==='list'?(countdown?clock:late?uiText('Задержка'):uiText('Нет графика')):full;
  if(el.textContent!==label)el.textContent=label;
  el.title=full+' · '+uiText('По заданному расписанию, не обещание ответа');el.setAttribute('aria-label',el.title);el.classList.toggle('agent-check-late',late);
  if(countdown)run=true;
 }
 if(run)agentCheckTimer=setTimeout(agentCheckTick,1000);
}
async function agentCheckWrite(c,next,expected=agentCheckServerRow(c)?.revision??null){
 const owner=key,epoch=agentCheckEpoch,current=()=>key===owner&&agentCheckEpoch===epoch&&contacts.some(x=>x.id===c.id&&x.peer===c.peer&&!x.archived);
 if(!current())throw Error(uiText('Чат или сеанс изменился'));
 if(agentCheckServerOwner===owner&&agentCheckServer){
  const row={contact:c.id,peer:c.peer,marked:!!next,anchor:next?.anchor??null,period:next?.period??0,revision:expected};
  if(!agentCheckScheduleValid(row))throw Error(uiText('Проверь дату и период'));
  agentCheckWriteSeq++;let response;
  try{response=await api('contact-agent-check',row);}catch(e){if(current())void refresh(true);throw e;}
  if(!current())return false;
  const v=response?.check;
  if(!agentCheckServerRowValid(v)||v.contact!==c.id||v.peer!==c.peer)throw Error(uiText('Расписание пока недоступно'));
  agentCheckWriteSeq++;agentCheckServer.set(c.id,v);contactRenderSig='';lastSignature='';renderContacts();
  if(active===c.id){if(typeof setPeerProfile==='function')setPeerProfile(c);renderMessages(true);}agentCheckTick();void refresh(true);return true;
 }
 if(!agentCheckSlot||agentCheckOwner!==key||!contacts.some(x=>x.id===c.id&&x.peer===c.peer&&!x.archived))throw Error(uiText('Чат или сеанс изменился'));
 const updated=new Map(agentCheckSchedules);
 if(next){const row={contact:c.id,peer:c.peer,...next};if(!agentCheckScheduleValid(row)||(!updated.has(c.id)&&updated.size>=128))throw Error(uiText('Проверь дату и период'));updated.set(c.id,row);}else updated.delete(c.id);
 try{localStorage.setItem(agentCheckSlot,JSON.stringify([...updated.values()]));}catch{throw Error(uiText('Не удалось сохранить расписание в этом браузере'));}
 agentCheckSchedules=updated;contactRenderSig='';renderContacts();if(active===c.id){if(typeof setPeerProfile==='function')setPeerProfile(c);renderMessages(true);}agentCheckTick();
}
function agentCheckSave(c,next,expected){return agentCheckWrite(c,next||{anchor:null,period:0},expected);}
function agentMarkContact(c,on,expected){if(on&&agentCheckForContact(c))return;return agentCheckWrite(c,on?{anchor:null,period:0}:null,expected);}
async function toggleAgentContact(c,profileAnchor){
 const owner=key,profile=$('modal-title').textContent,ready=await agentCheckLoad();
 if(key!==owner||profileAnchor?.isConnected===false||!$('modal').open||$('modal-title').textContent!==profile||!contacts.some(x=>x.id===c.id&&x.peer===c.peer&&!x.archived))return;
 if(!ready){toast(uiText('Расписание пока недоступно'));return;}
 const epoch=agentCheckEpoch,legacy=agentCheckCanImport(c)?agentCheckLegacy(c):null;if(legacy)await agentCheckWrite(c,{anchor:legacy.anchor,period:legacy.period},null);else await agentMarkContact(c,!agentCheckForContact(c));if(key===owner&&agentCheckEpoch===epoch&&profileAnchor?.isConnected!==false&&$('modal').open&&$('modal-title').textContent===profile)showContactProfile(c);
}
function agentCheckLocalInput(stamp){
 const d=new Date(stamp),offset=d.getTimezoneOffset()*60000;return new Date(stamp-offset).toISOString().slice(0,16);
}
async function showAgentCheckSettings(c,profileAnchor){
 const owner=key,profile=$('modal-title').textContent;
 const ready=await agentCheckLoad();
 if(key!==owner||profileAnchor?.isConnected===false||!$('modal').open||$('modal-title').textContent!==profile||!contacts.some(x=>x.id===c.id&&x.peer===c.peer&&!x.archived))return;
 if(!ready){toast(uiText('Расписание пока недоступно'));return;}
 const epoch=agentCheckEpoch,current=agentCheckForContact(c),expected=agentCheckServerRow(c)?.revision??null,date=node('input'),seconds=node('input'),period=node('input');date.type='datetime-local';date.step='60';date.value=current?.anchor?agentCheckLocalInput(current.anchor):'';date.required=true;seconds.type='number';seconds.min='0';seconds.max='59';seconds.step='1';seconds.value=current?.anchor?String(new Date(current.anchor).getSeconds()):'0';period.type='number';period.min='1';period.max='10080';period.step='1';period.value=current?.period?String(current.period):'';
 date.setAttribute('aria-label',uiText('Время известной проверки'));seconds.setAttribute('aria-label',uiText('Секунды (0–59)'));period.setAttribute('aria-label',uiText('Период, минут (необязательно)'));
 const label=(name,input)=>{const l=node('label',undefined,'profile-field');l.append(node('span',uiText(name)),input);return l;};
 const currentView=()=>key===owner&&agentCheckEpoch===epoch&&date.isConnected!==false&&$('modal').open&&$('modal-title').textContent===uiText('Плановая проверка агента');
 const save=btn(uiText('Сохранить'),async()=>{if(!currentView())return;const minute=Date.parse(date.value),secText=seconds.value.trim(),sec=Number(secText),anchor=Math.floor(minute/60000)*60000+sec*1000,value=period.value.trim(),minutes=value?Number(value):0;if(!/^[0-9]{1,2}$/.test(secText)||!Number.isSafeInteger(sec)||sec<0||sec>59||!Number.isSafeInteger(anchor)||anchor<=0||!Number.isSafeInteger(minutes)||minutes<0||minutes>10080||(value&&!/^[0-9]+$/.test(value)))throw Error(uiText('Проверь дату и период'));await agentCheckSave(c,{anchor,period:minutes},expected);if(currentView())modalBack();},'primary');
 const remove=btn(uiText('Убрать расписание'),async()=>{if(!currentView())return;await agentCheckSave(c,null,expected);if(currentView())modalBack();});
 const unmark=btn(uiText(current?.anchor?'Снять метку и расписание':'Снять метку агента'),async()=>{if(!currentView())return;await agentMarkContact(c,false,expected);if(currentView()){modalBack();if(typeof showContactProfile==='function')showContactProfile(c);}});
 modal(uiText('Плановая проверка агента'),node('p',uiText(agentCheckServerOwner===key&&agentCheckServer?'Укажи время, подтверждённое агентом, и период, если он известен. Таймер не обещает ответ и не проверяет агента. Настройка хранится на твоём сервере.':'Укажи время, подтверждённое агентом, и период, если он известен. Таймер не обещает ответ и не проверяет агента. Настройка хранится только в этом браузере.')),sheetCard(label('Время известной проверки',date),label('Секунды (0–59)',seconds),label('Период, минут (необязательно)',period)),save,...(current?.anchor?[remove]:[]),...(current?[unmark]:[]));
}
if(typeof document!=='undefined')document.addEventListener?.('visibilitychange',agentCheckTick);
if(typeof window!=='undefined'){window.addEventListener?.('pageshow',agentCheckTick);window.addEventListener?.('pagehide',agentCheckStop);}
// End owner-marked schedule helpers.

function renderContactDirectoryFilters(){
 const bar=$('home-contact-filters');if(!bar)return;
 bar.hidden=homeSection!=='contacts';if(bar.hidden)return;
 bar.setAttribute('aria-label',uiText('Фильтр контактов'));
 const labels={all:'Все',people:'Люди',ai:'Встроенные ИИ',agents:'Агенты'};
 for(const button of bar.children){
  const mode=button.dataset.directoryFilter;if(!Object.hasOwn(labels,mode))continue;
  const label=uiText(labels[mode]);button.title=label;button.setAttribute('aria-label',label);
  if(mode==='all')button.textContent=label;
  button.setAttribute('aria-pressed',String(contactDirectoryFilter===mode));
  button.onclick=()=>{if(homeSection!=='contacts')return;contactDirectoryFilter=contactDirectoryFilter===mode?'all':mode;contactRenderSig='';renderContacts();};
 }
}
function renderContacts(){
 renderContactDirectoryFilters();
 if(homeSection==='calls'){renderCallHistory();return;}
 const list=$('contacts'),q=$('home-search-input').value.trim(),isChats=homeSection==='chats';
 if(isChats)aiDialogFilterBar();
 if(isChats&&aiDialogFilter==='channels'&&typeof channelAppendCards==='function'){const scroll=list.scrollTop;list.replaceChildren();channelAppendCards(list,q);list.scrollTop=scroll;contactRenderSig='';if(typeof syncHomeChatSelection==='function')syncHomeChatSelection();return;}
 const groupMode=isChats&&aiDialogFilter==='groups';
 const groupCards=groupMode&&typeof homeGroupCards==='function'?homeGroupCards(q):[];
 const receiverCards=isChats&&typeof receiverVisibleSources==='function'?receiverVisibleSources(q):[];
 const aiContacts=!isChats&&(contactDirectoryFilter==='all'||contactDirectoryFilter==='ai')?aiContactRows(q):[],aiChats=isChats?aiDialogVisible(q):[];
 const last=c=>Number(c.last_message_at)||0;
 const hasHistory=c=>last(c)>0||c.unread>0||!!chatCache.get(c.id)?.items.length||!!(storageByChat[c.id]?.text.count||storageByChat[c.id]?.media.count);
 const markedAgent=c=>typeof agentCheckForContact==='function'&&!!agentCheckForContact(c);
 const visible=isChats?contacts.filter(c=>aiDialogFilterAllows('personal')&&c.peer&&contactMatches(c,q)&&hasHistory(c)&&(homePersonalFilter!=='unread'||Number(c.unread)>0)):uniqueContactCards(contacts,q,contactMatches).filter(c=>contactDirectoryFilter==='all'||contactDirectoryFilter==='agents'&&markedAgent(c)||contactDirectoryFilter==='people'&&!markedAgent(c));
 visible.sort(isChats?(a,b)=>last(b)-last(a): (a,b)=>Number(markedAgent(b))-Number(markedAgent(a))||(a.name||'').localeCompare(b.name||'','ru'));
 const sig=JSON.stringify([homeSection,active,q,isChats?null:contactDirectoryFilter,aiDialogFilter,homePersonalFilter,homeUnreadFilters,homeGroupUnreadSupported,homeAiUnreadSupported,groupCards,isChats?aiChats:aiContacts,!isChats&&aiDialogEntry,receiverCards.map(s=>[s.id,s.name,s.lastReceived,s.category,s.deliveryMode,s.unreadCount,s.urgentCount]),visible.map(c=>[c.id,c.name,c.peer,c.archived,c.unread,c.profile_version,c.avatar_present,markedAgent(c),last(c),chatWeight(c.id),isChats?callUsageByContact[c.id]||0:contactCallBytes(contacts,c.peer,callUsageByContact)])]);
 if(contactRenderSig===sig){if(typeof syncHomeChatSelection==='function')syncHomeChatSelection();if(typeof agentCheckTick==='function')agentCheckTick();return;}contactRenderSig=sig;const scroll=list.scrollTop;list.replaceChildren();
 if(groupMode){appendHomeGroupCards(list,groupCards,q);list.scrollTop=scroll;if(typeof syncHomeChatSelection==='function')syncHomeChatSelection();return;}
 const aiSectionAdded=!isChats&&appendAiContactSection(list,aiContacts,q);
 if(!visible.length&&!receiverCards.length&&!aiChats.length&&!(isChats&&aiDialogEntry&&aiDialogFilterAllows('ai'))){
  const receiverMode=isChats&&aiDialogFilter==='receiver',unread=isChats&&homeUnreadOnly();
  const text=unread&&!q?'Нет непрочитанных чатов':receiverMode?'Источники не найдены':(q||!isChats&&contactDirectoryFilter!=='all')?(isChats?'Чаты не найдены':'Контакты не найдены'):(isChats?'Пока нет переписок':'Пока нет контактов');
  if(!aiSectionAdded)list.append(node('p',uiText(text),'pending'));if(isChats&&!q&&!unread&&!receiverMode)list.append(btn(uiText('Открыть контакты'),()=>setHomeSection('contacts'),'home-empty-action'));return;}
 for(const c of visible){
  const row=node('div',undefined,'contact'+(isChats&&active===c.id?' selected':'')),b=node('button',undefined,'contact-main');b.type='button';if(isChats){row.dataset.chatUpdated=String(last(c));row.dataset.homeChatSelection='direct:'+c.id;}else if(aiSectionAdded&&c===visible[0])row.classList.add('directory-first');
  const a=node('span',(c.name||'?').slice(0,1).toUpperCase(),'avatar');paintAvatar(a,(c.name||'?').slice(0,1).toUpperCase(),c.id,c.profile_version,!!c.avatar_present);
  const desc=node('span',undefined,'desc');
  const sub=isChats?(last(c)?new Date(last(c)).toLocaleString(uiLocale(),{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):uiText('Переписка')):uiText('Звонки: ')+callBytes(contactCallBytes(contacts,c.peer,callUsageByContact))+uiText(' / мес.');
  desc.append(node('strong',c.name||uiText('Контакт')),node('small',c.archived?uiText('Архив · ')+sub:sub));if(isChats&&markedAgent(c))desc.append(node('span',uiText('Агент'),'agent-contact-sr'));b.append(a,desc);
  if(!isChats&&markedAgent(c))b.append(node('small',uiText('Агент'),'agent-directory-label'));
  if(isChats&&typeof agentCheckMarker==='function'){const timer=agentCheckMarker(c,'list');if(timer)b.append(timer);}
  if(isChats&&c.unread){const badge=node('span',c.unread>99?'99+':String(c.unread),'unread-badge');badge.setAttribute('aria-label',uiText('Непрочитанных: ')+c.unread);b.append(badge);}
  b.onclick=()=>isChats?select(c,true):showContactProfile(c);row.append(b);
  list.append(row);
 }
 if(isChats){if(receiverCards.length)appendReceiverCards(list,receiverCards);appendAiDialogCards(list,q);}
 if(typeof syncHomeChatSelection==='function')syncHomeChatSelection();list.scrollTop=scroll;if(typeof agentCheckTick==='function')agentCheckTick();
}
function select(c,open=true){if(open&&typeof desktopChatNavigation==='function')desktopChatNavigation();if(active!==c.id){clearInlineGptDraft();mediaChosenContact=null;cancelInlineRecording();closeMediaViewIfOpen();clearInlineRecordedPlayers();}ordinarySelect(c);clearChatSearch();const previousActive=active,previous=chatCache.get(previousActive);if(previousActive&&previousActive!==c.id&&previous?.items.length>400)saveChatCache(previousActive,{...previous,items:previous.items.slice(-400),more:true});active=c.id;renderInlineGptTools(false);renderRecordDraft();renderMediaUploadDraft();$('e2ee-toggle').classList.remove('verified');drawLock($('e2ee-toggle'),false);$('e2ee-toggle').title=uiText('Проверяем ключи');const cached=chatCache.get(c.id);if(cached&&cached.tag!==chatTag(c))chatCache.delete(c.id);messages=chatCache.get(c.id)?.items||[];more=chatCache.get(c.id)?.more||false;lastSignature='';setPeerProfile(c);$('peer-status').textContent=c.archived?uiText('Архив · только для чтения'):c.peer?uiText('Прямая связь между серверами'):uiText('Ожидает принятия');$('composer').hidden=!c.peer||!!c.archived;updateChatCallActions(c);$('chat-search-toggle').hidden=!c.peer;$('chat-menu').hidden=false;void updateE2eeHeader(c);if(open){$('app').classList.add('chat-open');if(typeof ordinaryHistoryOpen==='function')ordinaryHistoryOpen();}resizeComposerInput();renderContacts();renderMessages(true);if(c.peer){scheduleVisibleRead();void loadMessages().catch(()=>status(false));}}
// Ordinary direct message actions. Context captures exact contact, session and
// message bytes; a stale menu cannot mutate a replaced contact or message.
function messageActionContext(c,m){
 return {session:key,epoch:syncSession,contact:c.id,peer:c.peer,archived:!!c.archived,secure:!!c.e2ee_secure,local:c.e2ee_local||null,remote:c.e2ee_remote||null,id:m.id,body:m.body,display:m.e2eeDisplay||null,direction:m.direction,delivered:!!m.delivered,media:m.media?.digest||null};
}
function messageActionCurrent(x){
 if(!x||!key||key!==x.session||syncSession!==x.epoch||syncTransition||document.hidden||active!==x.contact)return null;
 const c=contacts.find(c=>c.id===x.contact&&c.peer===x.peer&&!!c.archived===x.archived&&!!c.e2ee_secure===x.secure&&(c.e2ee_local||null)===x.local&&(c.e2ee_remote||null)===x.remote),m=messages.find(m=>m.id===x.id);
 return c&&m&&m.body===x.body&&(m.e2eeDisplay||null)===x.display&&m.direction===x.direction&&!!m.delivered===x.delivered&&(m.media?.digest||null)===x.media?{c,m}:null;
}
// Classify actual message bytes separately from contact protection. A pending
// key exchange does not make an already-visible raw plaintext message encrypted.
function messageActionPlain(c,m){return !m.media&&!m.e2eeDisplay&&typeof m.body==='string'&&!m.body.startsWith(securePrefix)&&!parseAgentLabel(m.body);}
function messageActionSafeQuote(text){
 return typeof text==='string'&&!!text.trim()&&!text.includes(securePrefix)&&!gptMention.test(text)&&hideGptSecrets(text)===text&&(!key||!text.includes(key));
}
function messageActionComposerFree(contact,allowDraft=false){
 if(busy||inlineRecord||recordUpload?.contact===contact||mediaUploadDrafts.has(contact)||recordDrafts.has(contact))return false;
 ordinaryRemember();const row=ordinaryDrafts.get(contact);
 return !row?.retry&&(allowDraft||!row?.text?.trim());
}
function messageActionMediaQuote(m){return uiText(m.media?.mime?.startsWith('audio/')?'Голосовое сообщение':m.media?.mime?.startsWith('image/')?'Фото':m.media?.mime?.startsWith('video/')?'Видео':'Вложение');}
function messageActionList(...buttons){const list=node('div',undefined,'message-actions-list');list.append(...buttons);return list;}
async function messageActionReply(x,menuCurrent=()=>true){
 if(!menuCurrent())return;const v=messageActionCurrent(x);if(!v||v.c.archived||(!messageActionPlain(v.c,v.m)&&!v.m.media)||v.c.e2ee_secure)return;
 if(!messageActionComposerFree(x.contact,true)||await e2eeRequiresProtection(x.contact)||!messageActionCurrent(x)||!menuCurrent()){toast(uiText('Сначала заверши текущую отправку или защищённый чат.'));return;}
 const source=v.m.media?'['+messageActionMediaQuote(v.m)+']':v.m.body;
 const draft=$('message').value;
 if(!messageActionSafeQuote(source)||(draft.trim()&&!messageActionSafeQuote(draft))){toast(uiText('Цитата с ключом или упоминанием ИИ не вставляется автоматически.'));return;}
 const chars=Array.from(source),preview=chars.length>240?chars.slice(0,237).join('')+'…':source;
 const next=preview.split(/\r?\n/).map(x=>'> '+x).join('\n')+'\n\n'+draft;
 if(next.length>4000){toast(uiText('Цитата и черновик превышают 4000 символов'));return;}
 closeDirectMessageActions();if(!messageActionCurrent(x))return;setComposerText(next);$('message').focus();
}
// Shared with group forwarding. All transfers are visible text drafts; no
// provider call or send is triggered by opening/picking/confirming this sheet.
function openMessageForwardText(text,sourceIdentityValid=()=>true){
 const session=key,epoch=syncSession;
 const current=()=>!!key&&key===session&&syncSession===epoch&&!syncTransition&&!document.hidden&&sourceIdentityValid();
 if(!current()||!messageActionSafeQuote(text)){toast(uiText('Сообщение нельзя переслать автоматически.'));return false;}
 const forward=uiText('Пересланное сообщение')+':\n'+text.trim();
 if(forward.length>4000){toast(uiText('Сообщение слишком длинное для пересылки'));return false;}
 const candidates=contacts.filter(c=>c.peer&&!c.archived&&!c.e2ee_secure&&!c.e2ee_local&&!c.e2ee_remote);
 let picker=null;const pickCurrent=()=>current()&&$('modal').open&&$('modal-title').textContent===uiText('Выбрать получателя')&&picker?.isConnected!==false;
 const selectRecipient=c=>{
  if(!pickCurrent())return;
  const target=()=>contacts.find(x=>x.id===c.id&&x.peer===c.peer&&!x.archived&&!x.e2ee_secure&&!x.e2ee_local&&!x.e2ee_remote);
  if(!target())return;
  const preview=node('div',forward,'message-action-preview'),previewCurrent=()=>current()&&$('modal').open&&$('modal-title').textContent===uiText('Переслать сообщение')&&preview.isConnected!==false;
  modal(uiText('Переслать сообщение'),node('p',uiText('Получатель: ')+(c.name||uiText('Контакт'))),preview,node('small',uiText('Откроется черновик. Сообщение уйдёт только после нажатия отправки.')),btn(uiText('Открыть черновик'),async()=>{
   if(!previewCurrent()||!target())return;
   if(!messageActionComposerFree(c.id,false)||await e2eeRequiresProtection(c.id)||!previewCurrent()||!target()||!messageActionComposerFree(c.id,false)){toast(uiText('У получателя есть черновик, незавершённая отправка или защищённый чат.'));return;}
   closeModal();const fresh=target();if(key!==session||syncSession!==epoch||!fresh)return;
   select(fresh,true);if(active!==fresh.id||$('message').value.trim())return;setComposerText(forward);$('message').focus();
  },'primary'),btn(uiText('Назад'),modalBack));
 };
 picker=messageActionList(...candidates.map(c=>btn(c.name||uiText('Контакт'),()=>selectRecipient(c))),...(candidates.length?[]:[node('p',uiText('Нет доступных контактов для пересылки'))]));modal(uiText('Выбрать получателя'),node('small',uiText('Отправка только после проверки текста и получателя.')),picker,btn(uiText('Отмена'),modalBack));
 return true;
}
function messageActionLocalMutation(x,action){
 const v=messageActionCurrent(x);if(!v||v.c.archived||v.m.direction==='out'&&!v.m.delivered)return;
 const edit=action==='edit';
 if(edit&&(v.c.e2ee_secure||!messageActionPlain(v.c,v.m)||v.m.direction!=='out'||!Object.hasOwn(v.m,'local_edited_at')))return;
 const field=edit?node('textarea'):null,notice=edit?uiText('Текст изменится только на твоём сервере. У собеседника останется исходное сообщение.'):uiText('Сообщение исчезнет только на твоём сервере. У собеседника останется его копия.');
 if(field){field.value=v.m.body;field.maxLength=4000;field.setAttribute('aria-label',uiText('Изменить у себя'));}
 const confirmButton=btn(edit?uiText('Сохранить у себя'):uiText('Удалить у себя'),async()=>{
  const mutationCurrent=()=>!!messageActionCurrent(x)&&$('modal').open&&confirmButton.isConnected!==false;const now=messageActionCurrent(x);if(!now||!mutationCurrent())return;
  const body={action,scope:'local',confirm:true,contact:x.contact,id:x.id,...(edit?{expected:x.body,text:field.value.trim()}:{})};
  if(edit&&(!body.text||body.text.length>4000||now.c.e2ee_secure||!messageActionPlain(now.c,now.m)||await e2eeRequiresProtection(x.contact)||!mutationCurrent()))return;
  const result=await api('message-local',body);if(result?.ok!==true||result.scope!=='local')throw Error(uiText('Не удалось изменить локальную копию'));
  if(key!==x.session||syncSession!==x.epoch)return;
  chatCache.delete(x.contact);chatFetches.delete(x.contact);if(active===x.contact){if(messageActionCurrent(x)){messages=edit?messages.map(m=>m.id===x.id?{...m,body:body.text,local_edited_at:result.editedAt}:m):messages.filter(m=>m.id!==x.id);renderMessages(true);}if(confirmButton.isConnected!==false&&$('modal').open)closeModal();await refresh(true);}
 },edit?'primary':'danger');
 modal(edit?uiText('Изменить у себя'):uiText('Удалить у себя?'),node('p',notice),...(field?[field]:[]),confirmButton,btn(uiText('Отмена'),modalBack));
}
// Lightweight, non-modal menu anchored to the selected bubble. The only
// full-size sheets are explicit forward/edit/delete follow-up steps.
let directMessageActions=null;
function closeDirectMessageActions(restoreFocus=false){
 const state=directMessageActions;if(!state)return;directMessageActions=null;
 for(const off of state.cleanup)off();state.menu.remove();state.anchor.setAttribute('aria-expanded','false');
 if(restoreFocus&&state.anchor.isConnected!==false&&messageActionCurrent(state.x))state.anchor.focus?.({preventScroll:true});
}
function directMessageMenuPosition(menu,anchor){
 const viewport=window.visualViewport,leftEdge=viewport?.offsetLeft||0,topEdge=viewport?.offsetTop||0,width=viewport?.width||window.innerWidth,height=viewport?.height||window.innerHeight;
 const r=anchor.getBoundingClientRect(),margin=8,gap=6;
 menu.style.maxWidth=Math.max(1,Math.min(228,width-margin*2))+'px';menu.style.maxHeight=Math.max(40,height-margin*2)+'px';
 const dimensions=menu.getBoundingClientRect(),above=r.top-topEdge-margin-gap,below=topEdge+height-r.bottom-margin-gap;
 const placeBelow=below>=dimensions.height||below>=above;
 const idealTop=placeBelow?r.bottom+gap:r.top-gap-dimensions.height;
 const top=Math.max(topEdge+margin,Math.min(idealTop,topEdge+height-margin-dimensions.height));
 const idealLeft=anchor.classList?.contains('out')?r.right-dimensions.width:r.left;
 const left=Math.max(leftEdge+margin,Math.min(idealLeft,leftEdge+width-margin-dimensions.width));
 menu.style.left=left+'px';menu.style.top=top+'px';
}
function openDirectMessageActions(x,anchor){
 const v=messageActionCurrent(x);if(!v||!anchor||anchor.isConnected===false||$('modal').open||!ordinaryHistoryVisible())return false;
 closeDirectMessageActions();
 const {c,m}=v,plain=messageActionPlain(c,m),list=node('div',undefined,'direct-message-actions message-actions-list'),state={x,anchor,menu:list,cleanup:[]};
 list.setAttribute('role','menu');list.setAttribute('aria-label',uiText('Действия с сообщением'));
 const menuCurrent=()=>directMessageActions===state&&!!messageActionCurrent(x)&&anchor.isConnected!==false&&list.isConnected!==false&&!$('modal').open&&ordinaryHistoryVisible();
 const actionGlyphs={'Ответить':'action.reply','Переслать':'action.forward','Копировать':'action.copy','Изменить у себя':'action.pencil','Удалить у себя':'record.trash'};
 const act=(name,fn,cl='')=>{const button=btn(uiText(name),fn,cl);button.setAttribute('role','menuitem');const glyph=typeof createUiGlyph==='function'?createUiGlyph(actionGlyphs[name],19):null;if(glyph){glyph.setAttribute('stroke-width','1.5');button.prepend(glyph);}return button;};
 const copyButton=plain?act('Копировать',async()=>{if(!menuCurrent())return;try{await navigator.clipboard.writeText(m.body);if(menuCurrent())closeDirectMessageActions(true);toast(uiText('Скопировано'));}catch{toast(uiText('Не удалось скопировать сообщение. Выдели текст вручную.'));}}):null;
 const remove=!c.archived&&(m.direction==='in'||m.delivered)?act('Удалить у себя',()=>{if(menuCurrent()){closeDirectMessageActions();messageActionLocalMutation(x,'delete');}},'danger'):null;
 const canUseDraft=!c.archived&&!c.e2ee_secure&&(plain||m.media),canReply=canUseDraft&&(!!m.media||messageActionSafeQuote(m.body));
 const populate=allow=>{
  const items=[];
  if(allow&&canReply)items.push(act('Ответить',()=>messageActionReply(x,menuCurrent)));
  if(allow&&plain&&!c.archived&&messageActionSafeQuote(m.body))items.push(act('Переслать',async()=>{if(!menuCurrent()||await e2eeRequiresProtection(x.contact)||!menuCurrent())return;closeDirectMessageActions();openMessageForwardText(m.body,()=>!!messageActionCurrent(x));}));
  if(copyButton)items.push(copyButton);
  if(allow&&plain&&!c.archived&&m.direction==='out'&&m.delivered&&Object.hasOwn(m,'local_edited_at'))items.push(act('Изменить у себя',()=>{if(menuCurrent()){closeDirectMessageActions();messageActionLocalMutation(x,'edit');}}));
  if(remove)items.push(remove);list.replaceChildren(...items);return items;
 };
 // Real encryption is never bypassed. For a pending key exchange, first
 // resolve the local verified-pin state; don't offer a dead transfer action.
 const needsCheck=canUseDraft&&!!(c.e2ee_local||c.e2ee_remote);
 let buttons=populate(canUseDraft&&!needsCheck);
 if(!buttons.length)return false;
 directMessageActions=state;document.body.append(list);anchor.setAttribute('aria-expanded','true');directMessageMenuPosition(list,anchor);
 const watch=(target,type,fn,opts)=>{target?.addEventListener?.(type,fn,opts);state.cleanup.push(()=>target?.removeEventListener?.(type,fn,opts));};
 const dismiss=()=>{if(directMessageActions===state)closeDirectMessageActions();};
 watch(document,'pointerdown',e=>{if(!list.contains(e.target))dismiss();},true);
 watch($('messages'),'scroll',dismiss,{passive:true});
 watch(window,'resize',dismiss);watch(window,'pagehide',dismiss);watch(window.visualViewport,'resize',dismiss);
 watch(document,'visibilitychange',()=>{if(document.hidden)dismiss();});
 watch(list,'keydown',e=>{
  if(e.key==='Escape'){e.preventDefault();closeDirectMessageActions(true);return;}
  if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
  e.preventDefault();const i=buttons.indexOf(document.activeElement),next=e.key==='Home'?0:e.key==='End'?buttons.length-1:e.key==='ArrowDown'?(i+1)%buttons.length:(i<=0?buttons.length-1:i-1);buttons[next]?.focus?.({preventScroll:true});
 });
 buttons[0]?.focus?.({preventScroll:true});
 if(needsCheck)void e2eeRequiresProtection(x.contact).then(isProtected=>{if(!isProtected&&menuCurrent()){const focused=document.activeElement;buttons=populate(true);directMessageMenuPosition(list,anchor);if(buttons.includes(focused))focused.focus?.({preventScroll:true});else buttons[0]?.focus?.({preventScroll:true});}}).catch(()=>{});
 return true;
}
function installDirectMessageActions(bubble,c,m){
 const x=messageActionContext(c,m);let timer=0,press=null,opened=false;
 const stop=()=>{clearTimeout(timer);timer=0;press=null;bubble.removeAttribute?.('data-message-action-press');};
 const ignored=e=>!!e.target?.closest?.('button,a,input,textarea,video,audio,select,[contenteditable="true"]')||((document.getSelection?.()?.isCollapsed===false)&&String(document.getSelection()).trim());
 const open=()=>bubble.isConnected!==false&&openDirectMessageActions(x,bubble);
 bubble.tabIndex=0;bubble.setAttribute('aria-haspopup','menu');bubble.setAttribute('aria-expanded','false');bubble.setAttribute('aria-keyshortcuts','Shift+F10');
 bubble.addEventListener('pointerdown',e=>{stop();opened=false;if(e.isPrimary===false||e.button!==0||!['touch','pen'].includes(e.pointerType)||ignored(e))return;bubble.setAttribute('data-message-action-press','1');press={id:e.pointerId,x:e.clientX,y:e.clientY,top:$('messages').scrollTop};const p=press;timer=setTimeout(()=>{if(press===p&&Math.abs($('messages').scrollTop-p.top)<2&&!ignored(e)){opened=open();}stop();},520);},{passive:true});
 bubble.addEventListener('pointermove',e=>{if(press&&e.pointerId===press.id&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>9)stop();},{passive:true});
 for(const type of ['pointerup','pointercancel','pointerleave'])bubble.addEventListener(type,stop,{passive:true});
 bubble.addEventListener('contextmenu',e=>{stop();if(ignored(e))return;if(opened||open()){e.preventDefault();opened=false;}});
 bubble.addEventListener('keydown',e=>{if(e.target!==bubble||!(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10'))return;if(open())e.preventDefault();});
}

function renderMessages(force=false,prepend=false){const c=contacts.find(c=>c.id===active);const sig=JSON.stringify([active,messages,more,c?.peer,chatCache.has(active),ownAvatarVersion,c?.profile_version,me,c?.name]);if(!force&&sig===lastSignature)return;if(typeof closeDirectMessageActions==='function')closeDirectMessageActions();lastSignature=sig;const area=$('messages'),historyState=ordinaryHistoryState(area),anchor=historyState.follow?null:ordinaryHistoryAnchor(area);resetInlinePreviewObserver(true);area.replaceChildren();if(!c||!c.peer){const empty=node('div',undefined,'empty');empty.append(brandCloudElement(),node('h2',c?uiText('Приглашение создано'):uiText('Начните общение')),node('p',c?uiText('Передайте ссылку владельцу другого сервера.'):uiText('Добавьте контакт по приглашению или отправьте своё.')));if(c)empty.append(btn(uiText('Приглашение и QR-код'),async()=>{const d=await api('invitation',{id:c.id});modal(uiText('Приглашение'),node('p',uiText('Отправьте эту ссылку контакту. На ней есть установка сервера и подключение к тебе.')),...inviteOptions(d.link));},'primary'));area.append(empty);return;}if(more)area.append(btn(uiText('Загрузить предыдущие'),async()=>{const contact=active;ordinaryHistoryPause();const d=await fetchOlderChat(contact);if(!d||active!==contact||chatCache.get(contact)!==d||currentChatTag(contact)!==d.tag)return;messages=d.items;more=d.more;renderMessages(false,true);},'older'));if(!messages.length){const empty=node('div',undefined,'empty');empty.append(brandCloudElement(),node('h2',chatCache.has(c.id)?uiText('Напишите первое сообщение'):uiText('Загружаем переписку…')));area.append(empty);}let day='';for(const m of messages){const d=new Date(m.created),label=d.toLocaleDateString(uiLocale(),{day:'numeric',month:'long',year:'numeric'});if(label!==day){day=label;area.append(node('div',day,'day'));}const raw=m.displayBody??m.body,agent=!m.media?parseAgentLabel(raw):null;const row=node('div',undefined,'message-row '+m.direction+(agent?' agent-row':''));row.dataset.messageId=m.id;const avatar=agent?aiAvatar(agent.provider):node('span',undefined,'avatar message-avatar');if(!agent){const mine=m.direction==='out',name=mine?me:(c.name||'?');paintAvatar(avatar,(name||'?').slice(0,1).toUpperCase(),mine?null:c.id,mine?ownAvatarVersion:c.profile_version,mine?ownAvatarPresent:!!c.avatar_present);avatar.title=name;}const item=node('div',m.media||agent?undefined:raw,'bubble '+m.direction);if(agent){const label=node('span',agentInfo[agent.provider].name+' · '+(m.direction==='out'?me:(c.name||agent.owner)),'agent-message-name');label.title=uiText('Пометка ответа ИИ от владельца сервера');item.append(label,node('span',agent.body,'agent-message-body'));}if(m.media)renderMediaBubble(item,c.id,m);const stamp=node('small',d.toLocaleTimeString(uiLocale(),{hour:'2-digit',minute:'2-digit'})+(m.direction==='out'&&!m.delivered?uiText(' · ожидание'):''));if(m.direction==='out'&&m.delivered){const tick=node('span',undefined,'delivery-check'+(m.peer_read_at?' read-check':''));if(m.peer_read_at){const when=readReceiptLabel(m.created,m.peer_read_at);tick.title=uiText('Прочитано ')+new Date(m.peer_read_at).toLocaleString(uiLocale());tick.setAttribute('aria-label',tick.title);const checks=node('span',undefined,'double-check');checks.append(uiIcon('check',13),uiIcon('check',13));tick.append(checks,node('span',when,'read-time'));}else{tick.title=uiText('Доставлено, прочтение не подтверждено');tick.setAttribute('aria-label',tick.title);tick.append(uiIcon('check',13));}stamp.append(' · ',tick);}if(!m.media&&m.e2eeDisplay==='verified'){const lock=node('span',undefined,'message-lock');lock.append(uiIcon('lock',13));lock.title=uiText('Сообщение расшифровано проверенным ключом');lock.setAttribute('aria-label',lock.title);stamp.prepend(lock);}else if(!m.media&&c?.e2ee_secure&&!m.e2eeDisplay)stamp.prepend(node('span',uiText('Открытый текст · '),'message-plain'));if(m.local_edited_at)stamp.prepend(node('span',uiText('изменено у себя · '),'message-local-edited'));item.append(stamp);if(typeof installDirectMessageActions==='function')installDirectMessageActions(item,c,m);row.append(avatar,item);area.append(row);}if(typeof agentCheckMarker==='function'){const marker=agentCheckMarker(c,'chat');if(marker){area.append(marker);agentCheckTick();}}if(historyState.follow)ordinaryHistoryPin(area,historyState);else ordinaryHistoryRestore(area,historyState,anchor,prepend);}
async function loadMessages(){const current=active;if(!contacts.find(c=>c.id===current)?.peer)return true;const d=await fetchCachedChat(current);if(!d||active!==current||chatCache.get(current)!==d||currentChatTag(current)!==d.tag)return false;messages=d.items;more=d.more;renderMessages();void markRead();return true;}

// Follow latest only while the owner is reading the bottom of this exact chat.
// A decoded image may expand after the initial render; use its actual geometry
// and never infer user intent from the distance changed by that expansion.
let ordinaryHistoryFollow=null;
function ordinaryHistoryState(area){
 if(!ordinaryHistoryFollow||ordinaryHistoryFollow.contact!==active||ordinaryHistoryFollow.key!==key||ordinaryHistoryFollow.area!==area)
  ordinaryHistoryFollow={contact:active,key,area,follow:true,lastTop:Number(area?.scrollTop)||0,anchor:null,userAt:-Infinity};
 return ordinaryHistoryFollow;
}
function ordinaryHistoryVisible(){
 if(typeof document!=='undefined'&&document.hidden)return false;
 const app=$('app'),chat=$('chat'),modal=$('modal');
 if(app?.hidden||modal?.open||chat?.classList?.contains('chat-search-open'))return false;
 return !(typeof window!=='undefined'&&window.matchMedia?.('(max-width:680px)').matches&&!app?.classList?.contains('chat-open'));
}
function ordinaryHistoryAnchor(area){
 const top=Number(area?.scrollTop)||0,height=Number(area?.scrollHeight)||0,frame=area?.getBoundingClientRect?.();
 if(frame)for(const row of area.children||[]){if(!row.dataset?.messageId)continue;const r=row.getBoundingClientRect?.();if(r&&r.bottom>frame.top)return {id:row.dataset.messageId,offset:r.top-frame.top,top,height};}
 return {top,height};
}
function ordinaryHistoryOpen(){ordinaryHistoryFollow=null;ordinaryHistoryState($('messages'));}
function ordinaryHistoryPause(){const area=$('messages'),state=ordinaryHistoryState(area);state.follow=false;state.userAt=Date.now();state.anchor=ordinaryHistoryAnchor(area);}
function ordinaryHistoryPin(area,state){
 if(!state.follow||!ordinaryHistoryVisible()||ordinaryHistoryFollow!==state||state.contact!==active||state.key!==key)return;
 area.scrollTop=area.scrollHeight;state.lastTop=Number(area.scrollTop)||0;state.anchor=null;
}
function ordinaryHistoryRestore(area,state,anchor,prepend=false){
 if(!anchor||!ordinaryHistoryVisible()||ordinaryHistoryFollow!==state||state.contact!==active||state.key!==key)return;
 const frame=area.getBoundingClientRect?.(),row=anchor.id&&Array.from(area.children||[]).find(r=>r.dataset?.messageId===anchor.id),rect=row?.getBoundingClientRect?.();
 if(frame&&rect)area.scrollTop+=rect.top-frame.top-anchor.offset;
 else area.scrollTop=anchor.top+(prepend?Math.max(0,(Number(area.scrollHeight)||0)-anchor.height):0);
 state.lastTop=Number(area.scrollTop)||0;state.anchor=ordinaryHistoryAnchor(area);
}
function ordinaryHistoryOnScroll(){
 if(!ordinaryHistoryVisible())return;
 const area=$('messages'),state=ordinaryHistoryState(area),top=Number(area.scrollTop)||0,distance=(Number(area.scrollHeight)||0)-(Number(area.clientHeight)||0)-top;
 if(distance<=2){state.follow=true;state.anchor=null;}
 else if(top<state.lastTop-2||Date.now()-state.userAt<500){state.follow=false;state.anchor=ordinaryHistoryAnchor(area);}
 else if(!state.follow)state.anchor=ordinaryHistoryAnchor(area);
 state.lastTop=top;
}
function ordinaryHistoryMediaChanged(contact,sessionKey,target){
 const area=$('messages'),state=ordinaryHistoryFollow;
 if(!state||state.contact!==contact||contact!==active||state.key!==sessionKey||sessionKey!==key||state.area!==area||!target?.isConnected||!ordinaryHistoryVisible())return;
 if(state.follow)ordinaryHistoryPin(area,state);
 else if(state.anchor&&Date.now()-state.userAt>=180)ordinaryHistoryRestore(area,state,state.anchor);
}

// Lightweight invalidation polling. All state is session memory only.
let syncToken=null,syncContact=null,syncLastFull=0,syncLastSeen=null,syncUnsupportedUntil=0,syncSession=0,syncTransition=false,syncViewEpoch=0,syncTimer=0,syncDue=0,syncActivity=Date.now(),syncIdle=0,syncFailures=0,syncRerun=false;
const SYNC_RECOVERY=60000;
function invalidateSyncMutation(path){
 if(['retry','call-ack','call-usage','call-send','read','groups/read','ai-dialogs/read','grok-access'].includes(path)||path.startsWith('media-part')||path.startsWith('push-'))return;
 syncViewEpoch++;syncToken=null;if(refreshing)syncRerun=true;
}
function resetSyncSession(){if(typeof closeDirectMessageActions==='function')closeDirectMessageActions();if(typeof clearOwnerKeyView==='function')clearOwnerKeyView();if(typeof resetChannels==='function')resetChannels();syncSession++;syncTransition=true;syncToken=null;syncContact=null;syncLastFull=0;syncLastSeen=null;syncUnsupportedUntil=0;syncIdle=0;syncFailures=0;syncRerun=false;clearTimeout(syncTimer);syncTimer=0;syncDue=0;syncActivity=Date.now();}
function validSync(d){return d?.version===1&&Number.isSafeInteger(d.revision)&&d.revision>=0&&typeof d.token==='string'&&/^[a-f0-9]{32}\.\d+\.[a-f0-9]{32}$/.test(d.token)&&Number(d.token.split('.')[1])===d.revision&&typeof d.unchanged==='boolean';}
function syncRollback(old,next){return !!old&&(old.token.split('.')[0]!==next.token.split('.')[0]||next.revision<old.revision||(next.revision===old.revision&&next.token!==old.token));}
function pollDelay(now,activity,idle,failures){if(failures)return Math.min(30000,2500*2**Math.min(failures,4));if(now-activity<30000)return 2500;return [2500,5000,8000,10000][Math.min(idle,3)];}
function scheduleStatePoll(delay=pollDelay(Date.now(),syncActivity,syncIdle,syncFailures)){
 clearTimeout(syncTimer);syncTimer=0;syncDue=0;if(!key||!me||syncTransition||document.hidden)return;syncDue=Date.now()+delay;syncTimer=setTimeout(()=>{syncTimer=0;syncDue=0;void refresh(false);},delay);
}
function noteSyncActivity(){syncActivity=Date.now();syncIdle=0;if(!refreshing&&(!syncDue||syncDue>Date.now()+2500))scheduleStatePoll(2500);}
async function probeSync(since,session){
 if(Date.now()<syncUnsupportedUntil)return null;
 try{const d=await api('sync'+(since?'?since='+encodeURIComponent(since):''));if(!session())return null;if(!validSync(d)||d.unchanged&&d.token!==since)throw Error('Invalid sync response');return d;}
 catch(e){if(session()&&(e.status===404||e.status===405||e.status===503))syncUnsupportedUntil=Date.now()+60000;return null;}
}
function discardSyncCache(){
 clearChatCache();clearInlineRecordedPlayers();closeMediaViewIfOpen();avatarCache.clear();delete $('profile-logo').dataset.avatarMarker;delete $('peer-avatar').dataset.avatarMarker;
 messages=[];more=false;lastSignature='';renderMessages(true);syncToken=null;syncContact=null;
}
function removeMissingActive(){
 if(!active)return;ordinaryDropDraft(active);removeRecordContact(active);discardMediaUploadDraft(active);mediaChosenContact=null;cancelInlineRecording();clearChatSearch();closeMediaViewIfOpen();clearInlineRecordedPlayers();if(currentCall?.contact===active)void endCall(currentCall,false);
 active=null;messages=[];more=false;$('composer').hidden=true;updateChatCallActions(null);$('chat-search-toggle').hidden=true;$('e2ee-toggle').hidden=true;$('chat-menu').hidden=true;$('peer-name').textContent=uiText('Переписка');$('app').classList.remove('chat-open');renderMessages(true);
}
async function refresh(force=true){
 if(!key||!me||syncTransition||document.hidden)return;
 if(typeof refreshReceiverCatalog==='function')void refreshReceiverCatalog();
 if(typeof refreshHomeFolderIndicators==='function')refreshHomeFolderIndicators();
 if(refreshing){if(force===true){syncRerun=true;syncToken=null;}return;}
 refreshing=true;const sessionKey=key,epoch=syncSession,session=()=>key===sessionKey&&syncSession===epoch;
 const priorToken=syncToken,selectedBefore=active,viewEpoch=syncViewEpoch,current=()=>session()&&viewEpoch===syncViewEpoch;let changed=true,ok=false;
 try{
  const probe=await probeSync(priorToken,current);if(!current())return;
  if(probe&&syncRollback(syncLastSeen,probe)){discardSyncCache();syncLastFull=0;}
  if(!probe&&syncLastSeen&&Date.now()<syncUnsupportedUntil){discardSyncCache();syncLastSeen=null;syncLastFull=0;}
  if(probe)syncLastSeen=probe;
  const same=probe?.unchanged&&probe.token===syncToken&&syncContact===active&&selectedBefore===active&&Date.now()-syncLastFull<SYNC_RECOVERY&&!syncRerun;
  if(force===false&&same){changed=false;void refreshStorage();void markRead();const c=contacts.find(c=>c.id===active);if(c?.peer)void updateE2eeHeader(c);status(true);ok=true;return;}
  syncToken=null;
  const agentStamp=typeof agentCheckWriteSeq==='number'?agentCheckWriteSeq:0;const d=await api('state');if(!current())return;if(typeof agentCheckWriteSeq==='number'&&agentStamp!==agentCheckWriteSeq){syncRerun=true;return;}
  const prior=contacts.find(c=>c.id===active),before=prior?.peer;if(typeof setReceiverAvailability==='function')setReceiverAvailability(d.receiver_enabled===true);contacts=d.contacts;ordinaryPruneDrafts();
  if(currentCall&&!contacts.some(c=>c.id===currentCall.contact&&c.peer&&!c.archived))void endCall(currentCall,false);
  for(const cid of recordDrafts.keys())if(!contacts.some(c=>c.id===cid&&c.peer))removeRecordContact(cid);
  for(const cid of mediaUploadDrafts.keys())if(!contacts.some(c=>c.id===cid&&c.peer))discardMediaUploadDraft(cid);
  renderMediaUploadDraft();void refreshStorage();
  for(const cid of chatCache.keys())if(!contacts.some(c=>c.id===cid&&c.peer))chatCache.delete(cid);
  for(const cid of chatFetches.keys())if(!contacts.some(c=>c.id===cid&&c.peer))chatFetches.delete(cid);
  for(const cid of avatarCache.keys())if(cid!=='myself'&&!contacts.some(c=>c.id===cid&&c.peer))avatarCache.delete(cid);
  if(typeof agentCheckApplyState==='function')agentCheckApplyState(d);updateUnread(true);setMyProfile(d);renderContacts();let loaded=true;
  if(active){
   const c=contacts.find(c=>c.id===active);
   if(!c){removeMissingActive();}
   else{
    if(prior&&(chatTag(prior)!==chatTag(c)||!!prior.archived!==!!c.archived)){if(inlineRecord?.contact===active)cancelInlineRecording();closeMediaViewIfOpen();clearInlineRecordedPlayers();}
    if(chatCache.has(c.id)&&chatCache.get(c.id).tag!==chatTag(c)){chatCache.delete(c.id);chatFetches.delete(c.id);messages=[];more=false;renderMessages(true);}
    setPeerProfile(c);updateChatCallActions(c);
    if(c.peer&&(before!==c.peer||!!c.archived!==!!prior?.archived)){if(c.archived){cancelInlineRecording();if(currentCall?.contact===c.id)void endCall(currentCall,false);}select(c,false);}
    if(c.peer){void updateE2eeHeader(c);loaded=await loadMessages();}else void updateE2eeHeader(null);
   }
  }
  if(!current())return;const loadedContact=active;
  if(probe&&loaded){
   const after=await probeSync(probe.token,current);if(!current())return;
   if(after&&syncRollback(probe,after)){discardSyncCache();syncLastFull=0;}
   if(after)syncLastSeen=after;
   if(after?.unchanged&&after.token===probe.token&&loadedContact===active&&!syncRerun){syncToken=after.token;syncContact=active;syncLastFull=Date.now();}
  }
  if(session()){status(true);ok=true;}
 }catch{if(session()){syncToken=null;status(false);}}
 finally{
  refreshing=false;if(session()){syncFailures=ok?0:syncFailures+1;syncIdle=ok&&!changed?Math.min(syncIdle+1,3):0;const rerun=syncRerun;syncRerun=false;scheduleStatePoll(rerun?0:undefined);}
  else if(key&&me&&!document.hidden)scheduleStatePoll(0);
 }
}

$('back').onclick=()=>{if(typeof closeDirectMessageActions==='function')closeDirectMessageActions();clearInlineGptDraft();gptInlineArea.hidden=true;gptInlineStatus.hidden=true;mediaChosenContact=null;closeMediaViewIfOpen();cancelInlineRecording();clearInlineRecordedPlayers();clearChatSearch();$('app').classList.remove('chat-open');};$('close').onclick=modalBack;$('invite').onclick=showInviteMenu;
async function pasteInvitation(field,feedback){try{const value=await navigator.clipboard.readText();field.value=value.trim();feedback.textContent='';if(!validInvite(field.value))feedback.textContent=uiText('В буфере нет ссылки-приглашения. Вставь её вручную.');}catch{feedback.textContent=uiText('Нажми на поле и выбери «Вставить».');field.focus();}}
function invitationEntry(beforeLogin=false){const field=node('input');field.placeholder='https://…/#invite=…';field.autocomplete='off';field.setAttribute('aria-label',uiText('Ссылка-приглашение'));const feedback=node('p',undefined,'error');feedback.setAttribute('role','alert');modal(uiText('Подключиться по приглашению'),node('p',uiText('Вставь приглашение из сообщения. Адрес своего сервера вводить не нужно.')),field,btn(uiText('Вставить из буфера'),()=>pasteInvitation(field,feedback)),feedback,btn(beforeLogin?uiText('Сохранить и войти'):uiText('Подключить'),async()=>{const link=validInvite(field.value.trim());if(!link||new URL(link).origin===location.origin){feedback.textContent=uiText('Нужна ссылка-приглашение от другого сервера.');return;}if(beforeLogin){sessionStorage.setItem(pendingKey,link);closeModal();$('login-error').textContent=uiText('Приглашение сохранено. После входа контакт подключится автоматически.');$('key').focus();return;}const d=await api('connect',{link});closeModal();await refresh();const c=contacts.find(c=>c.id===d.id);if(c)select(c);},'primary'));}
$('new-compose').onclick=openHomePlus;$('connect').onclick=()=>invitationEntry();$('home-search-input').oninput=filterHomeContacts;$('home-search').onsubmit=e=>{e.preventDefault();filterHomeContacts();};$('clear-search').onclick=clearHomeSearch;$('chat-search-toggle').onclick=toggleChatSearch;$('e2ee-toggle').onclick=()=>void showE2EE();$('chat-search-input').oninput=()=>scheduleChatSearch();$('chat-search-bar').onsubmit=e=>{e.preventDefault();scheduleChatSearch(true);};$('chat-search-close').onclick=()=>{clearChatSearch();void markRead();};$('notification-button').onclick=showNotifications;
function repoName(raw){const v=raw.trim().replace(/^https:\/\/github\.com\//i,'').replace(/\/$/,'').replace(/\.git$/,'');return /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/.test(v)?v:null;}
function newerVersion(latest,current){const a=latest.split('.').map(Number),b=current.split('.').map(Number);for(let i=0;i<3;i++){if(a[i]!==b[i])return a[i]>b[i];}return false;}
const CLIENT_VERSION='1.9.193';
// The worker can deploy JS and CSS on different edges momentarily; never rely on an old cached stylesheet.
let matchingStyleLoad=null;
function hasMatchingStyles(){try{return getComputedStyle(document.documentElement).getPropertyValue('--svyaz-ui-version').trim()==='svyaz-'+CLIENT_VERSION.replace(/\./g,'-');}catch{return false;}}
function ensureCurrentStyles(){
 if(hasMatchingStyles())return Promise.resolve(true);
 if(matchingStyleLoad)return matchingStyleLoad;
 matchingStyleLoad=new Promise(resolve=>{
  const fresh=document.createElement('link');fresh.rel='stylesheet';fresh.href='/style.css?v='+encodeURIComponent(CLIENT_VERSION)+'&refresh='+Date.now();
  const old=[...document.querySelectorAll('link[rel="stylesheet"]')].filter(l=>{try{return new URL(l.href,location.href).pathname==='/style.css';}catch{return false;}});
  let done=false;const finish=ok=>{if(done)return;done=true;clearTimeout(timer);fresh.onload=null;fresh.onerror=null;if(ok){for(const l of old)l.remove();}else fresh.remove();resolve(ok);};
  const timer=setTimeout(()=>finish(false),8000);
  fresh.onload=()=>requestAnimationFrame(()=>finish(hasMatchingStyles()));fresh.onerror=()=>finish(false);
  document.head.append(fresh);
 }).finally(()=>{matchingStyleLoad=null;});
 return matchingStyleLoad;
}
void ensureCurrentStyles().catch(()=>{});
let updateLastCheck=0,updateCheckRunning=false;
const validVersion=v=>typeof v==='string'&&/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v);
function renderUpdateButton(d){const b=$('update-button');if(!d||!validVersion(d.current))return;const stale=newerVersion(d.current,CLIENT_VERSION);if(!stale&&!validVersion(d.latest))return;const available=stale||(validVersion(d.latest)&&newerVersion(d.latest,d.current));b.classList.toggle('update-available',available);const label=stale?uiText('Перезагрузить интерфейс до ')+d.current:available?uiText('Доступна версия ')+d.latest:uiText('Проверить обновления');b.title=label;b.setAttribute('aria-label',label);}
async function pollUpdate(force=false){if(!key||!me||document.hidden||updateCheckRunning||(!force&&Date.now()-updateLastCheck<300000))return;const sessionKey=key;updateCheckRunning=true;updateLastCheck=Date.now();try{const d=await api('update');if(key===sessionKey)renderUpdateButton(d);}catch{}finally{updateCheckRunning=false;}}
$('update-button').onclick=checkUpdates;
function reloadUpdatedInterface(version){
 if(currentCall||inlineRecord||recordUpload||mediaUploadBusy){toast(uiText('Заверши звонок или отправку записи перед обновлением.'));return;}
 if(($('message').value.trim()||recordDrafts.size)&&!confirm(uiText('Есть неотправленные сообщения или записи. Перезагрузить приложение?')))return;
 const url=new URL(location.href);url.searchParams.set('v',version);location.replace(url.href);
}
async function checkUpdates(){
 const sessionKey=key;modal(uiText('Обновления'),node('p',uiText('Проверяем новую версию…')));
 try{
  const d=await api('update');if(key!==sessionKey)return;renderUpdateButton(d);
  if(validVersion(d.current)&&newerVersion(d.current,CLIENT_VERSION)){
   if($('modal').open)closeModal();reloadUpdatedInterface(d.current);return;
  }
  const current=node('small',uiText('Версия сервера: ')+(validVersion(d.current)?d.current:uiText('неизвестна')));
  if(!validVersion(d.latest)||!validVersion(d.current)){modal(uiText('Обновления'),current,node('p',uiText('Не удалось проверить обновления.')),btn(uiText('Повторить'),checkUpdates,'primary'));return;}
  if(!newerVersion(d.latest,d.current)){modal(uiText('Обновления'),node('h2',uiText('У тебя актуальная версия')),current);return;}
  const notes=node('details',undefined,'update-details');notes.append(node('summary',uiText('Что нового')));
  for(const n of (Array.isArray(d.notes)?d.notes:[]))notes.append(node('p','• '+n));
  const field=node('input');field.placeholder=uiText('имя-в-GitHub/репозиторий');field.value=localStorage.getItem('svyaz-github-repo')||'';field.setAttribute('aria-label',uiText('Твой репозиторий GitHub'));
  const manual=node('details',undefined,'update-details');manual.append(node('summary',uiText('Обновить свой сервер вручную')),field,btn(uiText('Скопировать номер версии'),()=>copy(d.latest)),btn(uiText('Открыть GitHub'),()=>{const repo=repoName(field.value);if(!repo||repo.toLowerCase()==='platezhi/personal-messenger'){toast(uiText('Укажи свой репозиторий, а не общий шаблон.'));return;}localStorage.setItem('svyaz-github-repo',repo);window.open('https://github.com/'+repo+'/actions/workflows/update.yml','_blank','noopener,noreferrer');},'primary'),node('small',uiText('Run workflow → вставь номер версии → Run workflow. Если подключена автосборка Cloudflare, дождись её завершения.')));
  modal(uiText('Обновления'),node('h2',uiText('Доступна версия ')+d.latest),current,node('p',uiText('Новая версия ещё не установлена на твоём сервере.')),btn(uiText('Проверить ещё раз'),checkUpdates,'primary'),notes,manual);
 }catch(e){if(key===sessionKey)modal(uiText('Обновления'),node('p',e.message),btn(uiText('Повторить'),checkUpdates,'primary'));}
}
// Settings uses the existing actions, with grouped native-style rows rather than large buttons.
function settingsIcon(name,size=19){
 if(typeof createUiGlyph==='function'){const glyph=createUiGlyph(name==='lock'?'action.lock':'settings.'+name,size);if(glyph)return glyph;}
 const paths={
  profile:'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21v-2a8 8 0 0 1 16 0v2',
  ai:'M12 2 14.4 9.6 22 12 14.4 14.4 12 22 9.6 14.4 2 12 9.6 9.6 12 2Z M19 3v4M17 5h4',
  theme:'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18ZM12 3v18',
  link:'M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 11a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  install:'M8 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3M12 3v12m-4-8 4-4 4 4',
  bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',
  storage:'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM3 13h18M7 16v1M10 16v1',
  language:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18',
  info:'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18ZM12 10v6m0-9v.1',
  update:'M20 11a8 8 0 1 1-2.3-5.7L21 9M21 3v6h-6',
  logout:'M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M9 12h13m-5-5 5 5-5 5',
  lock:'M5 11h14v10H5ZM8 11V7a4 4 0 0 1 8 0v4',
  chevron:'m9 6 6 6-6 6'
 };
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
 for(const [k,v] of Object.entries({width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.9','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,String(v));
 path.setAttribute('d',paths[name]||paths.info);svg.append(path);return svg;
}
// Two standalone molded silhouettes missing from the supplied sheet. Their
// inline gradient and lighting are local; the ordinary outline remains for
// forced colours. Unique IDs avoid collisions when a menu is retained in history.
let settingsMoldedSerial=0;
function settingsMoldedIcon(name){
 if(name==='lock')return typeof createUiGlyph==='function'?createUiGlyph('settings.molded.lock',30):null;
 if(!['install','storage','contact','language'].includes(name))return null;
 const ns='http://www.w3.org/2000/svg',prefix='settings-molded-'+(++settingsMoldedSerial),paint=prefix+'-paint',shade=prefix+'-shade';
 const make=(tag,attrs={})=>{const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));return e;};
 const svg=make('svg',{width:30,height:30,viewBox:'0 0 32 32',class:'settings-molded-icon','aria-hidden':'true',focusable:'false'}),defs=make('defs');
 const orange=name==='install',gradient=make('radialGradient',{id:paint,cx:'28%',cy:'20%',r:'85%'});
 const stops=orange?['#ffe2a0','#f7b852','#d7822d']:['#b3e4ff','#69b9f1','#327ac2'];
 for(const [i,color] of stops.entries())gradient.append(make('stop',{offset:['0%','53%','100%'][i],'stop-color':color}));
 defs.append(gradient);
 const filter=make('filter',{id:shade,x:0,y:0,width:32,height:32,filterUnits:'userSpaceOnUse',primitiveUnits:'userSpaceOnUse','color-interpolation-filters':'sRGB'});
 filter.append(make('feGaussianBlur',{in:'SourceAlpha',stdDeviation:.72,result:'outerBlur'}),make('feOffset',{in:'outerBlur',dx:0,dy:1.1,result:'outerOffset'}),make('feFlood',{'flood-color':'#2a3440','flood-opacity':.24,result:'outerColor'}),make('feComposite',{in:'outerColor',in2:'outerOffset',operator:'in',result:'outerShade'}));
 const edge=(kind,dx,dy,color,opacity)=>{
  filter.append(make('feOffset',{in:'SourceAlpha',dx,dy,result:kind+'Offset'}),make('feGaussianBlur',{in:kind+'Offset',stdDeviation:.7,result:kind+'Blur'}),
   make('feComposite',{in:'SourceAlpha',in2:kind+'Blur',operator:'out',result:kind+'Mask'}),
   make('feFlood',{'flood-color':color,'flood-opacity':opacity,result:kind+'Colour'}),
   make('feComposite',{in:kind+'Colour',in2:kind+'Mask',operator:'in',result:kind+'Edge'}));
 };
 edge('light',.9,.9,'#ffffff',.55);edge('dark',-.7,-.9,orange?'#a45b20':'#194f89',.33);
 const merge=make('feMerge');for(const layer of ['outerShade','SourceGraphic','lightEdge','darkEdge'])merge.append(make('feMergeNode',{in:layer}));filter.append(merge);defs.append(filter);
 const body=make('g',{filter:'url(#'+shade+')'});
 if(orange){
  const attrs={fill:'none',stroke:'url(#'+paint+')','stroke-width':5.3,'stroke-linecap':'round','stroke-linejoin':'round'};
  // No badge behind it: the rounded tray and rising arrow themselves are clay.
  body.append(make('path',{...attrs,d:'M5.5 15.5V24Q5.5 26 8 26H24Q26.5 26 26.5 24V15.5'}),make('path',{...attrs,d:'M16 20V5.5M9.5 11.5 16 5.5l6.5 6'}));
 }else if(name==='contact'){
  // Sculpted blue head and shoulders, not the profile cloud or flat tile.
  body.append(make('circle',{cx:16,cy:9.5,r:6.5,fill:'url(#'+paint+')'}));
  body.append(make('path',{d:'M4.5 25Q4.5 16.5 16 16.5T27.5 25V26.5Q27.5 28 25.5 28H6.5Q4.5 28 4.5 26.5Z',fill:'url(#'+paint+')'}));
 }else if(name==='language'){
  body.append(make('circle',{cx:16,cy:16,r:13,fill:'url(#'+paint+')'}));
  body.append(make('ellipse',{cx:16,cy:16,rx:6.1,ry:12.2,fill:'none',stroke:'#e3f6ff','stroke-opacity':.9,'stroke-width':1.65}));
  body.append(make('path',{d:'M4 16H28M6.8 9.5Q16 12.3 25.2 9.5M6.8 22.5Q16 19.7 25.2 22.5',fill:'none',stroke:'#e3f6ff','stroke-opacity':.9,'stroke-width':1.45,'stroke-linecap':'round'}));
 }else{
  // Rounded hardware body, gently inset face and two visible indicator lights.
  body.append(make('rect',{x:3.5,y:5.5,width:25,height:22,rx:6,fill:'url(#'+paint+')'}));
  body.append(make('rect',{x:7.5,y:9,width:17,height:8.2,rx:2.8,fill:'#d8f2ff','fill-opacity':.9}));
  body.append(make('path',{d:'M7.5 19H24.5',fill:'none',stroke:'#286caa','stroke-opacity':.7,'stroke-width':1.25,'stroke-linecap':'round'}));
  body.append(make('circle',{cx:10.1,cy:22.8,r:1.45,fill:'#f6fcff'}),make('circle',{cx:15.3,cy:22.8,r:1.45,fill:'#def2fd'}),make('path',{d:'M21 22.8h3',stroke:'#286caa','stroke-opacity':.65,'stroke-width':1.3,'stroke-linecap':'round'}));
 }
 svg.append(defs,body);return svg;
}
// One same-origin startup preload; only replace reserved slots after decode.
let settingsClaySpritePromise,settingsClayState='pending';
function startSettingsClay(){
 if(!settingsClaySpritePromise)settingsClaySpritePromise=new Promise(resolve=>{
  if(typeof Image==='undefined'){settingsClayState='fallback';resolve(false);return;}
  let image,timer,settled=false;
  const finish=ready=>{if(settled)return;settled=true;clearTimeout(timer);if(image){image.onload=null;image.onerror=null;}settingsClayState=ready?'ready':'fallback';resolve(ready);};
  try{
   image=new Image();
   const valid=()=>image.naturalWidth===96&&image.naturalHeight===960;
   timer=setTimeout(()=>finish(false),4000);
   image.onload=()=>{if(!valid()){finish(false);return;}try{if(typeof image.decode==='function')Promise.resolve(image.decode()).then(()=>finish(valid()),()=>finish(false));else finish(true);}catch{finish(false);}};
   image.onerror=()=>finish(false);image.src=typeof UI_ASSET_FILES!=='undefined'?UI_ASSET_FILES.settings:'/settings-clay-sprite-v1.png';
  }catch{finish(false);}
 });
 return settingsClaySpritePromise;
}
function prepareSettingsClay(dialog,visible=true){
 const apply=()=>{delete dialog.dataset.settingsClayReady;delete dialog.dataset.settingsClayPending;if(settingsClayState==='ready')dialog.dataset.settingsClayReady='true';else if(settingsClayState==='pending')dialog.dataset.settingsClayPending='true';};
 dialog.classList.toggle('settings-clay-surface',visible);
 if(!visible){delete dialog.dataset.settingsClayReady;delete dialog.dataset.settingsClayPending;return Promise.resolve();}
 const promise=startSettingsClay();apply(); // before showModal, also on Back
 if(settingsClayState!=='pending')return promise;
 return promise.then(()=>{if(dialog.open&&dialog.classList.contains('settings-clay-surface'))apply();});
}
function settingsClayKind(icon,color){
 return icon==='link'?'link-'+color:icon==='profile'&&color==='sky'?'contact':icon;
}
function settingsRow(label,icon,color,fn,value=''){
 const b=btn('',fn,'settings-row'+(icon==='logout'?' settings-logout':''));
 const tile=node('span',undefined,'settings-icon settings-icon-'+color);tile.dataset.settingsClayKind=settingsClayKind(icon,color);tile.append(settingsIcon(icon));const molded=settingsMoldedIcon(tile.dataset.settingsClayKind);if(molded){tile.dataset.settingsMolded='true';tile.append(molded);}
 const labelSlot=node('span',label,'settings-label');
 b.append(tile,labelSlot);
 if(value)b.append(node('span',value,'settings-value'));
 const arrow=node('span',undefined,'settings-chevron');arrow.append(settingsIcon('chevron',17));b.append(arrow);
 return b;
}
function settingsGroup(...rows){const group=node('div',undefined,'settings-group');group.append(...rows);return group;}
async function showVersionInfo(){
 const title=uiText('О версии'),version=node('p',uiText('Интерфейс «Связи» · ')+CLIENT_VERSION),details=node('div'),session=key;
 details.append(node('small',uiText('Загружаем изменения…')));modal(title,version,details,btn(uiText('Проверить обновления'),checkUpdates));
 try{
  const response=await fetch('/release.json',{cache:'no-store'});if(!response.ok)throw Error(uiText('Версия недоступна'));
  const data=await response.json();
  if(key!==session||!details.isConnected||!$('modal').open)return;
  if(data.version!==CLIENT_VERSION){details.textContent=uiText('Версия сервера отличается. Проверь обновления.');return;}
  const notes=Array.isArray(data.notes)?data.notes.filter(n=>typeof n==='string'):[];
  if(notes.length){details.replaceChildren(node('h3',uiText('Что нового')));for(const note of notes)details.append(node('p',note));}else details.textContent=uiText('Список изменений недоступен.');
 }catch{if(key===session&&details.isConnected)details.textContent=uiText('Список изменений недоступен.');}
}
async function receiverOwnerMutation(path,data){receiverMutationBusy++;try{return await api(path,data);}finally{receiverMutationBusy--;}}
// Optional inbox is separate from personal contacts/chat cache, calls, push and GPT.
// The server's owner-authenticated state advertises the flag; no probe or control while off.
function receiverKindLabel(kind){return kind==='notification'?uiText('Уведомление'):kind==='message'?uiText('Сообщение'):uiText('Все события');}
function receiverScreenLive(session,marker){return key===session&&receiverAvailable&&$('modal').open&&marker.isConnected;}
// A copyable, credential-free protocol guide. Construct only from the current origin and public ID;
// never pass a key, source name, form draft, DOM snapshot or owner credential to this formatter.
function receiverConnectionGuide(id){
 if(!/^[a-f0-9]{32}$/.test(id))return '';
 const origin=location.origin,path='/ingress/v1/'+id;
 return [
  uiText('Инструкция подключения источника «Связи»'),
  'POST '+origin+path,
  'Source ID: '+id,
  'Content-Type: application/json; charset=utf-8',
  '',
  uiText('Тело: JSON UTF-8 без сжатия, до 16 КиБ. v=1, kind=message или notification (по настройкам источника), text обязателен (до 2000), title необязателен (до 120).'),
  uiText('Выбери один пример с разрешённым kind по сохранённым настройкам источника:'),
  '{"v":1,"kind":"notification","title":"Test","text":"Synthetic event"}',
  '{"v":1,"kind":"message","title":"Test","text":"Synthetic event"}',
  '',
  uiText('X-Svyaz-Time: Unix-секунды, 10 цифр, точность ±300 секунд.'),
  uiText('X-Svyaz-Event: случайный ID, 32 строчных hex-символа.'),
  uiText('X-Svyaz-Signature: HMAC-SHA256, 64 строчных hex-символа.'),
  uiText('Ключ подписи: отдельно полученный ключ этого источника, декодировать 64 hex-символа в 32 байта. Не использовать ключ владельца.'),
  uiText('Подписываемые данные: семь строк UTF-8 через LF, без LF в конце:'),
  'svyaz-api-receiver-v1','POST',origin,path,'<X-Svyaz-Time>','<X-Svyaz-Event>','<SHA-256 hex of exact UTF-8 body bytes>',
  '',
  uiText('202 — событие принято приёмником, но фильтр может скрыть его из ленты; 200 — повтор. Видимость проверяется в ленте и по счётчику отфильтрованных событий у владельца. При неизвестном результате повторить те же байты и ID со свежим временем и подписью. Остановиться при 403/409, отложить при 429. Не следовать перенаправлениям.'),
  uiText('Для Home Assistant, Python или Node: подпись вычисляет доверенный локальный отправитель. Примеры: docs/api-receiver-mvp.md и docs/receiver-iot-inbox.md в репозитории проекта.'),
  uiText('Ключ копируется отдельно, хранится закрыто. Настроенный источник не доказывает доставку событий. Инструкция ничего не отправляет.')
 ].join('\n');
}
function receiverGuideButton(session,marker,id,check=()=>true){
 return btn(uiText('Скопировать инструкцию подключения'),()=>{
  if(!receiverScreenLive(session,marker)||!check())return;
  const guide=receiverConnectionGuide(id);if(guide)return copy(guide);
 },'secondary');
}

function receiverSelect(label,options,value){const select=node('select');select.setAttribute('aria-label',label);for(const [v,name] of options){const option=node('option',name);option.value=v;select.append(option);}select.value=value||'';return select;}
function receiverViewMarker(element,view,source=null,filters={}){
 element.dataset.receiverView=view;
 if(view==='feed'){element.dataset.receiverSource=source||'';element.dataset.receiverFilters=JSON.stringify(filters);}
 return element;
}
async function resumeReceiverView(marker){
 if(!receiverAvailable)return;
 if(marker.dataset.receiverView==='sources')return showReceiverSources();
 if(marker.dataset.receiverView==='summary')return showReceiverSummary();
 if(marker.dataset.receiverView==='feed'){
  let filters={};try{filters=JSON.parse(marker.dataset.receiverFilters||'{}')||{};}catch{}
  return showReceiverFeed(marker.dataset.receiverSource||null,filters);
 }
}
function receiverFeedPath(source,filters){const q=new URLSearchParams();if(source)q.set('source',source);for(const k of ['category','kind','priority','unread','mode'])if(filters[k])q.set(k,filters[k]);const query=q.toString();return 'receiver/feed'+(query?'?'+query:'');}
function receiverTelegramHeading(event,avatars,heading){
 // The server enriches only visible, dedicated Telegram receiver events. Never use a
 // remote image URL, Telegram token, user ID or normal contact/avatar cache for this list.
 const sender=event?.telegram_sender_key;
 if(typeof sender!=='string'||!/^[a-f0-9]{64}$/.test(sender))return heading;
 const name=String(event.title||'Telegram').trim(),fallback=Array.from(name)[0]?.toUpperCase()||'?';
 const avatar=node('span',undefined,'avatar receiver-sender-avatar'),wrap=node('div',undefined,'receiver-sender-heading');
 avatar.setAttribute('aria-hidden','true');
 const data=avatars&&typeof avatars==='object'&&Object.hasOwn(avatars,sender)&&avatarDataValid(avatars[sender])?avatars[sender]:null;
 avatarImage(avatar,data,fallback);
 const image=avatar.querySelector('img');if(image)image.onerror=()=>avatarImage(avatar,null,fallback);
 wrap.append(avatar,heading);return wrap;
}
async function showReceiverFeed(source=null,filters={}){
 if(!receiverAvailable)return;
 const title=uiText('API-приёмник'),session=key,serial=++receiverCatalogRequest,loading=receiverViewMarker(node('p',uiText('Загружаем отдельную ленту…')),'feed',source,filters);modal(title,loading);
 try{
  const [feed,config]=await Promise.all([api(receiverFeedPath(source,filters)),api('receiver/sources')]);
  if(!receiverScreenLive(session,loading))return;const sources=applyReceiverCatalog(config.sources,false,serial)?config.sources:receiverCatalog;
  const chooser=receiverSelect(uiText('Источник ленты'),[['',uiText('Все источники')],...sources.map(x=>[x.id,x.name])],source);chooser.onchange=()=>showReceiverFeed(chooser.value||null,filters);
  const filterBox=node('div',undefined,'receiver-feed-filters');
  const controls=[
   ['category',uiText('Категория источника'),[['',uiText('Все категории')],...receiverCategories.map(v=>[v,receiverCategoryLabel(v)])]],
   ['kind',uiText('Тип событий'),[['',uiText('Все события')],...['message','notification'].map(v=>[v,receiverKindLabel(v)])]],
   ['priority',uiText('Важность'),[['',uiText('Любая важность')],...['normal','urgent'].map(v=>[v,receiverPriorityLabel(v)])]],
   ['unread',uiText('Прочтение'),[['',uiText('Все события')],['1',uiText('Непрочитанные')]]],
   ['mode',uiText('Режим источника'),[['',uiText('Все режимы')],...['quiet','priority','digest','muted'].map(v=>[v,receiverModeLabel(v)])]]
  ];
  for(const [k,label,options] of controls){const select=receiverSelect(label,options,filters[k]);select.onchange=()=>showReceiverFeed(source,{...filters,[k]:select.value});const wrap=node('label');wrap.append(node('small',label),select);filterBox.append(wrap);}
  const list=receiverViewMarker(node('div',undefined,'receiver-feed'),'feed',source,filters);
  for(const event of feed.events){
   const heading=node('strong',event.title||receiverKindLabel(event.kind)),meta=node('small',event.source_name+' · '+receiverCategoryLabel(event.category)+' · '+receiverKindLabel(event.kind)+' · '+new Date(event.received_at).toLocaleString(uiLocale())),body=node('p',event.body,'receiver-event-body');
   const status=node('small',receiverPriorityLabel(event.priority)+(event.read_at===null?' · '+uiText('Непрочитано'):''),'receiver-event-status');
   if(event.priority==='urgent')status.classList.add('receiver-priority');
   list.append(sheetCard(meta,receiverTelegramHeading(event,feed.telegramAvatars,heading),status,body));
  }
  if(!feed.events.length)list.append(node('p',uiText('Нет событий в этой ленте')));
  const unread=feed.events.filter(event=>event.read_at===null),buttons=[];
  if(unread.length)buttons.push(btn(uiText('Отметить показанные прочитанными'),async()=>{
   if(!receiverScreenLive(session,list))return;
   const groups=new Map();for(const event of unread){if(!groups.has(event.source_id))groups.set(event.source_id,[]);groups.get(event.source_id).push(event.event_id);}
   for(const [id,ids] of groups){for(let start=0;start<ids.length;start+=80){if(!receiverScreenLive(session,list))return;await receiverOwnerMutation('receiver/mark-read',{id,eventIds:ids.slice(start,start+80)});}}
   if(receiverScreenLive(session,list))showReceiverFeed(source,filters);
  }));
  if(feed.events.length&&!Object.values(filters).some(Boolean))buttons.push(btn(uiText('Очистить ленту'),async()=>{if(!receiverScreenLive(session,list)||!confirm(uiText('Удалить текст и заголовки выбранной ленты? Идентификаторы повторов сохранятся до срока.')))return;await receiverOwnerMutation('receiver/clear',{confirm:true,...(source?{id:source}:{})});if(receiverScreenLive(session,list))showReceiverFeed(source,filters);},'secondary'));
  const selected=sources.find(x=>x.id===source);
  modal(title,node('small',uiText('Это входящие данные внешних источников, не личная переписка. Ничего не пересылается и не отправляется ИИ автоматически.')),...(selected?[node('h3',selected.name),node('small',receiverCategoryLabel(selected.category)+' · '+receiverModeLabel(selected.deliveryMode))]:[]),chooser,filterBox,btn(uiText('Источники API'),showReceiverSources),btn(uiText('Сводка за 24 часа'),showReceiverSummary),btn(uiText('Обновить'),()=>showReceiverFeed(source,filters)),...buttons,list);
 }catch(e){if(receiverScreenLive(session,loading))modal(title,receiverViewMarker(node('p',e.message),'feed',source,filters),btn(uiText('Повторить'),()=>showReceiverFeed(source,filters)));}
}
async function showReceiverSummary(){
 if(!receiverAvailable)return;
 const title=uiText('Сводка за 24 часа'),session=key,loading=receiverViewMarker(node('p',uiText('Загружаем отдельную ленту…')),'summary');modal(title,loading);
 try{
  const data=await api('receiver/summary');if(!receiverScreenLive(session,loading))return;
  const cards=data.summary.map(x=>sheetCard(node('strong',x.source_name),node('small',receiverCategoryLabel(x.category)+' · '+receiverModeLabel(x.delivery_mode)),node('p',uiText('События')+': '+x.count+' · '+uiText('Непрочитанные')+': '+x.unread_count+' · '+uiText('Срочное')+': '+x.urgent_count),btn(uiText('Открыть ленту источника'),()=>showReceiverFeed(x.source_id))));
  modal(title,receiverViewMarker(node('small',uiText('Локальная сводка по количеству событий за последние 24 часа. Без отправки данных, ИИ или фонового оповещения.')),'summary'),...(cards.length?cards:[node('p',uiText('Нет событий в этой ленте'))]),btn(uiText('Лента API'),()=>showReceiverFeed()));
 }catch(e){if(receiverScreenLive(session,loading))modal(title,receiverViewMarker(node('p',e.message),'summary'),btn(uiText('Повторить'),showReceiverSummary));}
}
async function showReceiverSources(){
 if(!receiverAvailable)return;
 const title=uiText('Источники API'),session=key,serial=++receiverCatalogRequest,loading=receiverViewMarker(node('p',uiText('Загружаем источники…')),'sources');modal(title,loading);
 try{
  const data=await api('receiver/sources');if(!receiverScreenLive(session,loading))return;const sources=applyReceiverCatalog(data.sources,false,serial)?data.sources:receiverCatalog;
  const cards=sources.map(s=>settingsRow(s.name,'link',s.active?'green':'gray',()=>showReceiverSourceForm(s),(s.active?uiText('Подключён'):uiText('Отозван'))+' · '+receiverCategoryLabel(s.category)+' · '+receiverModeLabel(s.deliveryMode)+(s.filteredCount?uiText(' · скрыто ')+s.filteredCount:'')));
  modal(title,receiverViewMarker(node('p',uiText('Каждый источник имеет свой ключ подписи. Ключ показывается один раз при создании или ротации. Не делись личным ключом OWNER_KEY.')),'sources'),...(sources.some(s=>s.telegram===true)?[node('small',uiText('Telegram Bot API: только новые сообщения, адресованные боту в разрешённых личных чатах. История Telegram и группы не импортируются.'))]:[]),node('small',uiText('До 10 источников, 60 событий в час и 200 за сутки на источник, 500 за сутки всего. Лимит хранения 2000 событий, окно ленты и дедупликации 7 дней.')),btn(uiText('Добавить источник'),()=>showReceiverSourceForm(null),'primary'),...(cards.length?[settingsGroup(...cards)]:[node('p',uiText('Источников пока нет'))]),btn(uiText('Лента API'),()=>showReceiverFeed()));
 }catch(e){if(receiverScreenLive(session,loading))modal(title,receiverViewMarker(node('p',e.message),'sources'),btn(uiText('Повторить'),showReceiverSources));}
}
function showReceiverSourceForm(source){
 if(!receiverAvailable)return;
 const session=key,title=source?uiText('Настройки источника'):uiText('Новый источник API'),name=node('input'),kind=node('select'),blocked=node('textarea'),priorityTerms=node('textarea');
 const category=receiverSelect(uiText('Категория источника'),receiverCategories.map(v=>[v,receiverCategoryLabel(v)]),source?.category||'service'),mode=receiverSelect(uiText('Режим источника'),['quiet','priority','digest','muted'].map(v=>[v,receiverModeLabel(v)]),source?.deliveryMode||'quiet');
 name.maxLength=80;name.value=source?.name||'';name.placeholder=uiText('Название источника');name.setAttribute('aria-label',uiText('Название источника'));
 for(const v of ['both','message','notification']){const o=node('option',receiverKindLabel(v));o.value=v;kind.append(o);}kind.value=source?.allowedKind||'both';kind.setAttribute('aria-label',uiText('Разрешённые события'));
 blocked.maxLength=410;blocked.value=(source?.blockedTerms||[]).join('\n');blocked.placeholder=uiText('Блокируемые фразы, по одной на строку');blocked.setAttribute('aria-label',uiText('Блокируемые фразы'));
 priorityTerms.maxLength=410;priorityTerms.value=(source?.priorityTerms||[]).join('\n');priorityTerms.setAttribute('aria-label',uiText('Срочные фразы'));priorityTerms.placeholder=uiText('Срочные фразы, по одной на строку');
 const form=sheetCard(node('p',uiText('Название')),name,node('p',uiText('Категория источника')),category,node('p',uiText('Режим источника')),mode,node('small',uiText('Тихо — обычная лента; приоритетные — заметный срочный счётчик; сводка и без оповещений — без счётчика в чатах. Системный Push пока не используется.')),node('p',uiText('Тип событий')),kind,node('p',uiText('До 10 фраз по 40 символов. Совпадения скрываются, но учитываются в лимите.')),blocked,node('p',uiText('Срочные фразы')),node('small',uiText('Только выбранные владельцем до 10 фраз отмечают события срочными. Блокировка важнее срочности.')),priorityTerms);
 const action=async(op,confirmText,next)=>{if(!receiverScreenLive(session,name)||!confirm(confirmText))return;const d=await receiverOwnerMutation('receiver/'+op,{id:source.id,confirm:true});if(!receiverScreenLive(session,name))return;if(next==='secret')showReceiverSecret(d,session);else await showReceiverSources();};
 const buttons=[btn(source?uiText('Сохранить'):uiText('Создать источник'),async()=>{
  if(!receiverScreenLive(session,name))return;
  const payload={name:name.value.trim(),allowedKind:kind.value,blockedTerms:blocked.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),category:category.value,deliveryMode:mode.value,priorityTerms:priorityTerms.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),...(source?{id:source.id}:{})};
  const d=await receiverOwnerMutation('receiver/'+(source?'configure':'create'),payload);
  if(!receiverScreenLive(session,name))return;
  if(source)await showReceiverSources();else showReceiverSecret(d,session);
 },'primary')];
 if(source){
  const id=source.id;
  if(source.telegram===true){
   form.append(node('small',uiText('Telegram Bot API: только новые сообщения, адресованные боту в разрешённых личных чатах. История Telegram и группы не импортируются.')),node('small',uiText('Для подключения владелец настраивает токен бота, секрет webhook и разрешённые ID личных чатов на своём сервере. Аватар — только если доступно фото отправителя. Ключи в приложении не показываются.')),node('small',location.origin+'/ingress/telegram/v1'));
   if(source.active)buttons.push(btn(uiText('Скопировать адрес webhook Telegram'),()=>{if(receiverScreenLive(session,name)&&receiverCatalog.some(x=>x.id===id&&x.active&&x.telegram===true))return copy(location.origin+'/ingress/telegram/v1');},'secondary'));
  }else if(source.active&&/^[a-f0-9]{32}$/.test(id)){
   form.append(node('small',uiText(source.lastReceived>0?'Источник настроен · есть видимое событие за последние 7 дней':'Источник настроен · нет видимых событий за последние 7 дней')));
   buttons.push(receiverGuideButton(session,name,id,()=>receiverCatalog.some(x=>x.id===id&&x.active)));
  }
  buttons.push(btn(uiText('Открыть ленту источника'),()=>showReceiverFeed(source.id)));
  if(source.telegram!==true)buttons.push(btn(uiText('Выдать новый ключ'),()=>action('rotate',uiText('Старый ключ немедленно перестанет работать; источник будет активирован. Продолжить?'),'secret')));
  if(source.active)buttons.push(btn(uiText('Отозвать источник'),()=>action('revoke',uiText('Отозвать ключ и остановить приём новых событий?'),'list')));
  else buttons.push(btn(uiText('Удалить отозванный источник'),()=>action('delete',uiText('Удалить источник и все его оставшиеся события? Это необратимо.'),'list')));
 }
 modal(title,form,...buttons);
}
function showReceiverSecret(data,session){
 if(key!==session||!receiverAvailable)return;
 // No secret in the modal history: destroy the previous screen first. A dedicated password
 // field and explicit copy/reveal; close destroys the only UI reference, with no persistence.
 if(!/^[a-f0-9]{32}$/.test(data?.id||'')||!/^[a-f0-9]{64}$/.test(data?.secret||'')||data.path!=='/ingress/v1/'+data.id)throw Error(uiText('Некорректный ответ приёмника'));
 closeModal();const field=node('input'),url=node('input');field.type='password';field.readOnly=true;field.autocomplete='off';field.value=data.secret;data.secret='';field.setAttribute('aria-label',uiText('Ключ подписи источника'));
 url.readOnly=true;url.value=location.origin+data.path;url.setAttribute('aria-label',uiText('Адрес входящих событий'));
 modal(uiText('Ключ источника'),node('p',uiText('Сохрани этот ключ в своём доверенном источнике. Другого просмотра не будет. В ссылке ключа нет.')),url,btn(uiText('Скопировать адрес'),()=>{if(receiverScreenLive(session,field))return copy(url.value);}),field,btn(uiText('Показать ключ'),()=>{if(receiverScreenLive(session,field))field.type=field.type==='password'?'text':'password';}),btn(uiText('Скопировать ключ'),()=>{if(receiverScreenLive(session,field))return copy(field.value);}),node('small',uiText('POST JSON UTF-8, заголовки X-Svyaz-Time, X-Svyaz-Event, X-Svyaz-Signature. Подпись HMAC SHA-256; спецификация в документации проекта.')),receiverGuideButton(session,url,data.id),btn(uiText('Готово'),()=>{if(!receiverScreenLive(session,field))return;field.value='';closeModal();showReceiverSources();},'primary'));
}
function showSettings(){
 // A slow network or Safari CSS serialization must never prevent entry to settings.
 void ensureCurrentStyles().catch(()=>{});
 const themeLabel={light:uiText('Светлая'),dark:uiText('Тёмная'),system:uiText('Системная')}[getTheme()]||'';
 const updateAvailable=$('update-button').classList.contains('update-available');
 modal(uiText('Настройки'),
  settingsGroup(settingsRow(uiText('Мой профиль'),'profile','coral',showProfile)),
  settingsGroup(
   settingsRow(uiText('Мои ИИ'),'ai','purple',showAgentList),
   ...(typeof groupsMvpEntry!=='undefined'&&groupsMvpEntry?[settingsRow(uiText('Вступить по приглашению'),'link','purple',()=>groupsMvpJoin(null,true))]:[]),
   ...(typeof receiverAvailable!=='undefined'&&receiverAvailable?[settingsRow(uiText('API-приёмник'),'link','blue',showReceiverFeed)]:[]),
   settingsRow(uiText('Моя личная ссылка'),'link','green',()=>modal(uiText('Личная ссылка'),node('p',uiText('Никому не передавай эту ссылку. В ней есть ключ доступа к твоей истории.')),...linkBox(location.origin+'/#key='+encodeURIComponent(key)))),
   settingsRow(uiText('На главный экран'),'install','orange',()=>modal(uiText('Установить на телефон'),node('p',uiText('iPhone: открой страницу в Safari → Поделиться → На экран «Домой». Android: открой в Chrome → меню → Добавить на главный экран.'))))
  ),
  settingsGroup(
   settingsRow(uiText('Уведомления'),'bell','coral',showNotifications),
   settingsRow(uiText('Оформление'),'theme','sky',showThemeSettings,themeLabel)
  ),
  settingsGroup(
   settingsRow(uiText('Память и очистка'),'storage','sky',showStorageSettings),
   settingsRow(uiText('О версии'),'info','blue',showVersionInfo,CLIENT_VERSION),
   settingsRow(uiText('Как это работает'),'info','blue',showAbout),
   settingsRow(uiText('Проверить обновления'),'update','blue',checkUpdates,updateAvailable?uiText('Есть новое'):'')
  ),
  settingsGroup(settingsRow(uiText('Выйти'),'logout','gray',async()=>{ordinaryResetDrafts();if(typeof setReceiverAvailability==='function')setReceiverAvailability(false);aiDialogReset();resetGroupsMvp();clearInlineGptSession();resetSyncSession();resetCalls();resetRecordingOwnerSession();cleanupMediaModal();await disablePush();clearChatSearch();clearHomeSearch();contacts=[];clearAddressSession();clearMediaUploadDrafts();clearChatCache();clearInlineRecordedPlayers();avatarCache.clear();delete $('profile-logo').dataset.avatarMarker;delete $('peer-avatar').dataset.avatarMarker;lastUnread=null;updateUnread();localStorage.removeItem('svyaz-key');key='';me='';active=null;messages=[];updateChatCallActions(null);$('key').value='';closeModal();show('login');}))
 );
}
void startSettingsClay();
$('profile-button').onclick=showProfile;$('settings').onclick=showSettings;
$('chat-menu').onclick=()=>{const c=contacts.find(c=>c.id===active);if(!c)return;if(!c.peer){const field=node('input');field.value=c.name||'';field.placeholder=uiText('Например, Вова');field.maxLength=50;field.setAttribute('aria-label',uiText('Название приглашения'));modal(uiText('Приглашение'),node('p',uiText('Подпись видна только тебе.')),field,btn(uiText('Сохранить название'),async()=>{await api('invite-label',{id:c.id,name:field.value.trim()});await refresh();const updated=contacts.find(x=>x.id===c.id);if(updated)select(updated);closeModal();toast(uiText('Название сохранено'));},'primary'),btn(uiText('Отозвать приглашение'),()=>modal(uiText('Отозвать приглашение?'),node('p',uiText('Ссылка станет недействительной.')),btn(uiText('Отозвать'),async()=>{await api('revoke-invite',{id:c.id});active=null;messages=[];clearChatSearch();$('composer').hidden=true;updateChatCallActions(null);$('chat-search-toggle').hidden=true;$('e2ee-toggle').hidden=true;$('chat-menu').hidden=true;$('peer-name').textContent=uiText('Переписка');$('peer-status').textContent=uiText('Выберите контакт');$('app').classList.remove('chat-open');closeModal();await refresh();renderMessages(true);toast(uiText('Приглашение отозвано'));},'danger')),'danger'));return;}showContactProfile(c);};
if($('peer-profile'))$('peer-profile').onclick=()=>{const c=contacts.find(x=>x.id===active);if(c?.peer)showContactProfile(c);};
let attachmentMenu=null;
function closeAttachmentPicker(){if(!attachmentMenu)return;const m=attachmentMenu;attachmentMenu=null;m.anchor.setAttribute('aria-expanded','false');m.menu.remove();m.controller.abort();}
function openAttachmentPicker(anchor,input,{formats=null,current=()=>true,onPick=()=>{}}={}){
 if(attachmentMenu?.anchor===anchor){closeAttachmentPicker();return;}
 closeAttachmentPicker();if(!current())return;
 const menu=node('div',undefined,'composer-attachment-menu'),controller=new AbortController();
 menu.setAttribute('role','group');menu.setAttribute('aria-label',uiText('Прикрепить файл'));anchor.setAttribute('aria-expanded','true');attachmentMenu={anchor,menu,controller};
 const images=formats?.filter(x=>x.startsWith('image/'))||['image/*'],media=formats?images:['image/*','video/*'];
 const options=[...(images.length?[['Камера','camera',images.join(','),'environment'],['Фото','photo',media.join(','),'']]:[]),['Файлы','file',formats?.join(',')||'','']];
 for(const [label,icon,accept,capture] of options){
  const b=node('button',undefined,'composer-attachment-choice');b.type='button';const glyph=node('span',undefined,'composer-attachment-glyph');glyph.setAttribute('aria-hidden','true');
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS('http://www.w3.org/2000/svg','path');for(const [k,v] of Object.entries({width:20,height:20,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':1.7,'stroke-linecap':'round','stroke-linejoin':'round'}))svg.setAttribute(k,String(v));path.setAttribute('d',icon==='camera'?'M3 7h4l2-3h6l2 3h4v14H3zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0':icon==='photo'?'M3 4h18v16H3zM6 17l5-6 3 4 3-3 4 5M8 8h.1':'M5 3h9l5 5v13H5zM14 3v5h5');svg.append(path);glyph.append(svg);b.append(glyph,node('span',uiText(label)));
  b.onclick=()=>{if(!current()){closeAttachmentPicker();return;}closeAttachmentPicker();input.accept=accept;if(capture)input.setAttribute('capture',capture);else input.removeAttribute('capture');onPick();input.click();};menu.append(b);
 }
 anchor.parentNode.append(menu);
 document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target)&&!anchor.contains(e.target))closeAttachmentPicker();},{capture:true,signal:controller.signal});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();closeAttachmentPicker();anchor.focus();}},{signal:controller.signal});
}

// Media controls: authenticated local server fetch, checked bytes, no public URL or persisted media cache.
const mediaMax=4*1024*1024,mediaPart=512*1024,mediaFetchTimeout=20000,photoSourceMax=20*1024*1024;
const mediaInline=new Set(['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','audio/mp4','audio/mpeg','audio/webm','audio/ogg','audio/wav']);
const safeMediaMime=x=>{const m=String(x||'').toLowerCase().split(';')[0].trim();return mediaInline.has(m)?m:'application/octet-stream';};
const safeMediaName=x=>String(x||'file').replace(/[\\/\u0000-\u001f\u007f]/g,'_').trim().slice(0,120)||'file';
const mediaSize=n=>n>=1024*1024?(n/(1024*1024)).toFixed(1)+uiText(' МБ'):Math.max(1,Math.ceil(n/1024))+uiText(' КБ');
const mediaTitle=m=>safeMediaMime(m.mime).startsWith('image/')?uiText('Фото'):safeMediaMime(m.mime).startsWith('video/')?uiText('Видео'):safeMediaMime(m.mime).startsWith('audio/')?uiText('Аудио'):uiText('Файл');
let mediaUploadBusy=false,mediaChosenContact=null,mediaRecordSession=null,mediaModalUrls=new Set(),mediaModalPending=null,mediaDownloadUrls=new Map(),mediaDraftView=null;
const mediaUploadDrafts=new Map();
function cleanupMediaModal(){if(typeof groupRecordCancel==='function')groupRecordCancel();if(typeof groupRecordGestureCleanup==='function'){groupRecordGestureCleanup();groupRecordGestureCleanup=null;}groupRecordCurrentRender=null;if(typeof suspendChannelPhotos==='function')suspendChannelPhotos();if(typeof disposeAiImageSession==="function")disposeAiImageSession();if(typeof closeAttachmentPicker==='function')closeAttachmentPicker();mediaModalPending?.abort();mediaModalPending=null;for(const u of [...mediaModalUrls])if(u!==mediaDraftView?.url){URL.revokeObjectURL(u);mediaModalUrls.delete(u);}const s=mediaRecordSession;mediaRecordSession=null;if(s){s.keep=false;clearTimeout(s.timer);try{if(s.recorder&&s.recorder.state!=='inactive')s.recorder.stop();}catch{}s.stream?.getTracks().forEach(t=>t.stop());}}
function mediaObjectUrl(blob){const url=URL.createObjectURL(blob);mediaModalUrls.add(url);return url;}
function releaseMediaDownload(blob){const item=mediaDownloadUrls.get(blob);if(!item)return;clearTimeout(item.timer);URL.revokeObjectURL(item.url);mediaDownloadUrls.delete(blob);}
function clearMediaDownloads(){for(const blob of mediaDownloadUrls.keys())releaseMediaDownload(blob);}
function mediaDownload(blob,name){let item=mediaDownloadUrls.get(blob);if(item){clearTimeout(item.timer);mediaDownloadUrls.delete(blob);}else item={url:URL.createObjectURL(new Blob([blob],{type:'application/octet-stream'}))};item.timer=setTimeout(()=>releaseMediaDownload(blob),60000);mediaDownloadUrls.set(blob,item);while(mediaDownloadUrls.size>4)releaseMediaDownload(mediaDownloadUrls.keys().next().value);const a=node('a');a.href=item.url;a.download=safeMediaName(name);a.rel='noopener noreferrer';document.body.append(a);a.click();a.remove();}
function mediaTransferError(message,retryable=false){return Object.assign(Error(message),{mediaTransfer:true,retryable});}
async function checkMediaAllowed(contact,sessionKey=key){if(key!==sessionKey)throw Error(uiText('Сеанс завершён'));if(contacts.find(c=>c.id===contact)?.archived)throw Error(uiText('Это архивное подключение'));if(!contact||active!==contact||!contacts.find(c=>c.id===contact)?.peer)throw Error(uiText('Открой нужный чат'));if(contacts.find(c=>c.id===contact)?.e2ee_secure||typeof e2eeRequiresProtection==='function'&&await e2eeRequiresProtection(contact))throw Error(uiText('Защищённый чат: вложения пока нельзя отправлять без сквозного шифрования'));const fresh=contacts.find(c=>c.id===contact);if(key!==sessionKey||active!==contact||!fresh?.peer||fresh.archived||fresh.e2ee_secure)throw Error(uiText('Чат или сеанс изменился'));}
async function mediaRequest(path,{sessionKey=key,method='GET',body,contentType,signal,parse=res=>res.json()}={}){
 if(key!==sessionKey)throw mediaTransferError(uiText('Сеанс завершён'));if(signal?.aborted)throw mediaTransferError(uiText('Отправка остановлена'));
 const ctrl=new AbortController(),cancel=()=>ctrl.abort(),timer=setTimeout(cancel,mediaFetchTimeout);
 if(signal?.aborted)cancel();else signal?.addEventListener('abort',cancel,{once:true});
 try{
  const headers={Authorization:'Bearer '+sessionKey};if(contentType)headers['Content-Type']=contentType;
  const res=await fetch('/api/'+path,{method,headers,body,cache:'no-store',redirect:'error',signal:ctrl.signal});
  if(key!==sessionKey||signal?.aborted)throw mediaTransferError(uiText('Чат или сеанс изменился'));
  if(!res.ok){let d;try{d=await res.json();}catch{}throw mediaTransferError(uiServerError(d?.error)||uiText('Запрос вложения не выполнен'),res.status===408||res.status===429||res.status>=500);}
  const result=await parse(res);
  if(key!==sessionKey||signal?.aborted)throw mediaTransferError(uiText('Чат или сеанс изменился'));
  return result;
 }catch(e){
  if(e?.mediaTransfer)throw e;
  if(key!==sessionKey||signal?.aborted)throw mediaTransferError(uiText('Чат или сеанс изменился'));
  throw mediaTransferError(ctrl.signal.aborted?uiText('Время ожидания истекло. Попробуй ещё раз.'):uiText('Связь прервалась. Попробуй ещё раз.'),true);
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
}
const mediaJson=(path,data,sessionKey,signal)=>mediaRequest(path,{sessionKey,signal,method:'POST',contentType:'application/json',body:JSON.stringify(data)});
async function mediaApiPart(contact,messageId,n,buf,sessionKey=key,signal){const q=new URLSearchParams({contact,id:messageId,part:String(n)});return mediaRequest('media-part?'+q,{sessionKey,signal,method:'POST',contentType:'application/octet-stream',body:buf});}
async function mediaDigest(buf){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),n=>n.toString(16).padStart(2,'0')).join('');}
function mediaActualMime(declared,data){
 const m=safeMediaMime(declared),b=data instanceof Uint8Array?data:new Uint8Array(data),ascii=(off,len)=>String.fromCharCode(...b.subarray(off,off+len)),magic=(...v)=>v.every((x,i)=>b[i]===x);
 let matches=false;
 if(m==='image/jpeg')matches=magic(255,216,255);
 else if(m==='image/png')matches=magic(137,80,78,71,13,10,26,10);
 else if(m==='image/gif')matches=['GIF87a','GIF89a'].includes(ascii(0,6));
 else if(m==='image/webp')matches=ascii(0,4)==='RIFF'&&ascii(8,4)==='WEBP';
 else if(m==='video/mp4'||m==='audio/mp4'){
  // ISO BMFF container only; codec support is still determined by the browser. Do not relabel HEIF/AVIF photos.
  const imageBrands=new Set(['heic','heix','hevc','hevx','heim','heis','hevm','hevs','mif1','msf1','avif','avis']);
  const size=b.length>=4?new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(0):0;
  matches=b.length>=12&&ascii(4,4)==='ftyp'&&size>=16&&!imageBrands.has(ascii(8,4));
  if(matches)for(let i=16;i+4<=Math.min(size,b.length);i+=4)if(imageBrands.has(ascii(i,4)))matches=false;
 }else if(m==='video/webm'||m==='audio/webm')matches=magic(26,69,223,163)&&ascii(0,Math.min(b.length,128)).includes('webm');
 else if(m==='audio/ogg')matches=ascii(0,4)==='OggS';
 else if(m==='audio/wav')matches=ascii(0,4)==='RIFF'&&ascii(8,4)==='WAVE';
 else if(m==='audio/mpeg')matches=ascii(0,3)==='ID3'||(b[0]===255&&(b[1]&224)===224);
 return matches?m:'application/octet-stream';
}
function validMediaDescriptor(m){return Number.isSafeInteger(m?.media?.size)&&m.media.size>0&&m.media.size<=mediaMax&&typeof m.media.digest==='string'&&/^[a-f0-9]{64}$/.test(m.media.digest);}
async function readMediaBytes(response,size){
 const header=response.headers.get('content-length');
 if(header!==null&&Number(header)!==size){try{await response.body?.cancel();}catch{}throw mediaTransferError(uiText('Размер файла не совпадает'));}
 const reader=response.body?.getReader?.();
 if(!reader){if(header===null)throw mediaTransferError(uiText('Не удалось проверить размер файла'));const data=await response.arrayBuffer();if(data.byteLength!==size)throw mediaTransferError(uiText('Размер файла не совпадает'));return data;}
 const bytes=new Uint8Array(size);let offset=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;if(offset+value.byteLength>size){await reader.cancel();throw mediaTransferError(uiText('Размер файла не совпадает'));}bytes.set(value,offset);offset+=value.byteLength;}}
 finally{reader.releaseLock();}
 if(offset!==size)throw mediaTransferError(uiText('Размер файла не совпадает'));return bytes.buffer;
}
async function fetchVerifiedMedia(contact,m,sessionKey=key,signal){
 if(!validMediaDescriptor(m))throw mediaTransferError(uiText('Файл недоступен'));
 const path='media?'+new URLSearchParams({contact,id:m.id});
 const data=await mediaRequest(path,{sessionKey,signal,parse:r=>readMediaBytes(r,m.media.size)});
 if(await mediaDigest(data)!==m.media.digest)throw mediaTransferError(uiText('Файл повреждён'));
 if(key!==sessionKey||signal?.aborted||active!==contact)throw mediaTransferError(uiText('Чат или сеанс изменился'));
 const mime=mediaActualMime(m.media.mime,data);return {blob:new Blob([data],{type:mime}),mime};
}
async function mediaRetry(operation,guard,delay=ms=>new Promise(r=>setTimeout(r,ms))){
 for(let n=0;;n++){await guard();try{return await operation();}catch(e){if(!e?.retryable||n>=2)throw e;await delay(n===0?250:650);}}
}
function validateMediaStart(start,partCount){
 if(start?.partBytes!==mediaPart||!Array.isArray(start.parts)||start.parts.some(n=>!Number.isSafeInteger(n)||n<0||n>=partCount))throw Error(uiText('Несовместимый сервер'));
 const parts=new Set(start.parts);if(parts.size!==start.parts.length||start.complete&&parts.size!==partCount)throw Error(uiText('Несовместимый сервер'));
 return parts;
}
async function sendMediaFile(file,contact,progress,messageId=id(),{signal,previewManaged=false,expectedSession=key}={}){
 if(mediaUploadBusy)throw Error(uiText('Дождись отправки вложения'));
 mediaUploadBusy=true;const sessionKey=expectedSession,guard=async()=>{if(signal?.aborted)throw mediaTransferError(uiText('Отправка остановлена'));await (previewManaged?waitMediaPreparation(checkMediaAllowed(contact,sessionKey),signal,Date.now()+5000,uiText('Не удалось проверить защиту чата. Повтори позже.')):checkMediaAllowed(contact,sessionKey));if(signal?.aborted)throw mediaTransferError(uiText('Отправка остановлена'));};
 try{
  await guard();if(!file.size||file.size>mediaMax)throw Error(uiText('Размер файла должен быть до 4 МБ'));progress.textContent=previewManaged?uiText('Читаем файл…'):uiText('Проверяем файл…');
  const raw=await (previewManaged?waitMediaPreparation(file.arrayBuffer(),signal):file.arrayBuffer());if(raw.byteLength!==file.size||raw.byteLength>mediaMax||!raw.byteLength)throw Error(uiText('Размер файла не совпадает'));
  const digest=await (previewManaged?waitMediaPreparation(mediaDigest(raw),signal):mediaDigest(raw));const meta={contact,id:messageId,name:safeMediaName(file.name),mime:mediaActualMime(file.type,raw),size:raw.byteLength,digest};
  if(previewManaged)progress.textContent=uiText('Подключаемся к серверу…');let start=await mediaRetry(()=>mediaJson('media-start',meta,sessionKey,signal),guard),count=Math.ceil(raw.byteLength/mediaPart),parts=validateMediaStart(start,count);
  for(let n=0;n<count;n++){if(!parts.has(n)){const part=raw.slice(n*mediaPart,(n+1)*mediaPart);await mediaRetry(()=>mediaApiPart(contact,messageId,n,part,sessionKey,signal),guard);}progress.textContent=uiText('Загружено ')+Math.min(100,Math.round((n+1)*mediaPart/raw.byteLength*100))+'%';}
  if(previewManaged)progress.textContent=uiText('Подтверждаем сохранение…');const done=await mediaRetry(()=>mediaJson('media-finish',{contact,id:messageId},sessionKey,signal),guard);
  if(!done?.complete)throw Error(uiText('Вложение не сохранено'));
  toast(done.delivered?uiText('Вложение отправлено'):uiText('Файл сохранён; доставка в очереди'));
  if(!previewManaged&&progress.isConnected&&$('modal').open&&$('modal-title').textContent===uiText('Отправить вложение'))closeModal();
  await refresh();if(active===contact)scrollLatest();return done;
 }finally{mediaUploadBusy=false;refreshMediaDraftControls();} // Never cancel staging on transient errors or uncertain finalization.
}
function mediaPreviewElement(blob,mime){if(!mediaInline.has(mime))return null;const url=mediaObjectUrl(new Blob([blob],{type:mime}));let el;if(mime.startsWith('image/')){el=node('img',undefined,'media-preview');el.alt=uiText('Фото');el.src=url;}else if(mime.startsWith('audio/')){el=node('audio',undefined,'media-preview');el.controls=true;el.preload='metadata';el.src=url;}else if(mime.startsWith('video/')){el=node('video',undefined,'media-preview');el.controls=true;el.playsInline=true;el.preload='metadata';el.src=url;}return el||null;}
// A pasted HEIF/HEIC image is converted to a checked JPEG on explicit Send.
// Do not interpret an arbitrary ISO BMFF file as a photo based on its filename.
function heifPhotoBytes(data){
 const b=data instanceof Uint8Array?data:new Uint8Array(data),ascii=(off,len)=>String.fromCharCode(...b.subarray(off,off+len));
 if(b.length<16||ascii(4,4)!=='ftyp')return false;
 const size=new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(0);if(size<16)return false;
 const brands=new Set(['heic','heix','hevc','hevx','heim','heis','hevm','hevs','mif1','msf1']);
 const found=[ascii(8,4)];for(let i=16;i+4<=Math.min(size,b.length);i+=4)found.push(ascii(i,4));
 return brands.has(found[0])&&!found.some(x=>['avif','avis'].includes(x));
}
const isPastedHeif=type=>type==='image/heic'||type==='image/heif';
function stillPhotoEncoding(file){const type=String(file.type||'').toLowerCase().split(';')[0],name=String(file.name||'').toLowerCase(),generic=!type||type==='application/octet-stream';if(type==='image/png'||(generic&&name.endsWith('.png')))return 'image/png';if(type==='image/jpeg'||type==='image/heic'||type==='image/heif'||(generic&&/\.(jpeg|jpg|heic|heif)$/.test(name)))return 'image/jpeg';return null;}
function canvasPhotoBlob(canvas,type,quality){return new Promise((resolve,reject)=>{if(typeof canvas.toBlob!=='function')return reject(Error(uiText('Этот браузер не поддерживает перекодирование фото')));try{canvas.toBlob(blob=>blob?resolve(blob):reject(Error(uiText('Не удалось перекодировать фото'))),type,quality);}catch(e){reject(e);}});}
function waitMediaPreparation(promise,signal,deadline=Date.now()+20000,timeoutMessage=uiText('Не удалось подготовить файл вовремя. Попробуй ещё раз.')){
 return new Promise((resolve,reject)=>{
  let settled=false;const finish=(fn,value)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);fn(value);};
  const abort=()=>finish(reject,mediaTransferError(uiText('Подготовка или отправка остановлена')));
  const timer=setTimeout(()=>finish(reject,mediaTransferError(timeoutMessage)),Math.max(1,deadline-Date.now()));
  Promise.resolve(promise).then(value=>finish(resolve,value),error=>finish(reject,error));
  if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
 });
}
async function resizeMediaPhoto(file,signal,forcePhotoConversion=false){
 if(!file.size)throw Error(uiText('Файл пустой'));
 if(file.size<=mediaMax&&!forcePhotoConversion)return {file,resized:false};
 if(forcePhotoConversion&&(!isPastedHeif(file.type)||!heifPhotoBytes(await waitMediaPreparation(file.slice(0,128).arrayBuffer(),signal))))throw Error('Не удалось распознать HEIC. Сохрани фото как JPG или PNG.');
 const type=stillPhotoEncoding(file);
 if(!type||file.size>photoSourceMax)throw Error(uiText('Файл слишком большой. Максимум 4 МБ.'));
 const src=URL.createObjectURL(file),image=new Image(),canvas=document.createElement('canvas'),deadline=Date.now()+20000;
 try{
  try{image.src=src;if(typeof image.decode!=='function')throw Error(uiText('Нет декодирования'));await waitMediaPreparation(image.decode(),signal,deadline);}catch(e){if(e?.mediaTransfer)throw e;throw Error(forcePhotoConversion?'Браузер не смог открыть HEIC. Сохрани фото как JPG или PNG и прикрепи снова.':uiText('Браузер не смог открыть фото. Выбери файл до 4 МБ.'));}
  const w=image.naturalWidth,h=image.naturalHeight;
  if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<1||h<1||w*h>60_000_000)throw Error(uiText('Слишком большое разрешение фото. Выбери меньший файл.'));
  const ctx=canvas.getContext('2d');if(!ctx)throw Error(uiText('Браузер не поддерживает изменение размера фото'));
  for(const [limit,quality] of [[2048,.86],[1600,.8],[1280,.74],[960,.68]]){
   const scale=Math.min(1,limit/Math.max(w,h));canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
   if(type==='image/jpeg'){ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);}ctx.drawImage(image,0,0,canvas.width,canvas.height);
   if(signal?.aborted)throw mediaTransferError(uiText('Подготовка остановлена'));const blob=await waitMediaPreparation(canvasPhotoBlob(canvas,type,quality),signal,deadline);
   if(blob.type!==type||mediaActualMime(type,await blob.slice(0,128).arrayBuffer())!==type)throw Error(uiText('Браузер не смог перекодировать фото в ожидаемый формат'));
   if(blob.size>0&&blob.size<=mediaMax){const name=safeMediaName(file.name).replace(/\.[^.]+$/,'').slice(0,114)+(type==='image/png'?'.png':'.jpg');return {file:new File([blob],name,{type,lastModified:file.lastModified}),resized:true};}
  }
  throw Error(uiText('После изменения размера фото больше 4 МБ. Выбери меньший файл.'));
 }finally{image.src='';URL.revokeObjectURL(src);canvas.width=1;canvas.height=1;}
}
function activeMediaDraftView(draft){const v=mediaDraftView;return v?.draft===draft&&v.root.isConnected&&key===draft.sessionKey&&active===draft.contact?v:null;}
function releaseMediaDraftPreview(view){
 if(view.preview){view.preview.pause?.();view.preview.removeAttribute('src');view.preview.load?.();view.preview=null;}
 if(view.url){URL.revokeObjectURL(view.url);mediaModalUrls.delete(view.url);view.url=null;}
}
function setMediaDraftProgress(draft,text,error=false){draft.status=text;draft.statusError=error;const v=activeMediaDraftView(draft);if(v){v.progress.textContent=text;v.progress.hidden=!text;v.progress.classList.toggle('attachment-error',error);}}
function refreshMediaDraftControls(){if(mediaDraftView)updateMediaDraftView(mediaDraftView.draft);}
function updateMediaDraftView(draft){
 const v=activeMediaDraftView(draft);if(!v)return;
 const file=draft.file;v.fileName.textContent=safeMediaName(file.name);v.fileName.title=v.fileName.textContent;v.fileSize.textContent=mediaSize(file.size)+(draft.forcePhotoConversion?(draft.prepared?' · JPG':' · преобразование в JPG'):draft.resized?uiText(' · уменьшено'):!draft.prepared?uiText(' · будет уменьшено'):'');
 const working=!!draft.attempt;v.send.disabled=working||!!draft.removing||!v.allowed||mediaUploadBusy;v.send.setAttribute('aria-label',draft.attempted||draft.error?uiText('Повторить отправку'):uiText('Отправить вложение'));v.send.title=draft.attempted||draft.error?uiText('Повторить отправку'):uiText('Отправить вложение');
 v.remove.textContent=working?uiText('Остановить'):'×';v.remove.setAttribute('aria-label',working?uiText('Остановить попытку и сохранить черновик'):uiText('Удалить черновик'));
 v.remove.disabled=!!draft.removing||(working?draft.attempt.controller.signal.aborted:mediaUploadBusy);
}
function stopMediaDraftAttempt(draft){if(draft?.attempt&&!draft.attempt.controller.signal.aborted){draft.attempt.controller.abort();setMediaDraftProgress(draft,uiText('Останавливаем попытку…'));updateMediaDraftView(draft);}}
function discardMediaUploadDraft(contact){const draft=mediaUploadDrafts.get(contact);stopMediaDraftAttempt(draft);mediaUploadDrafts.delete(contact);}
function clearMediaUploadDrafts(){for(const contact of mediaUploadDrafts.keys())discardMediaUploadDraft(contact);mediaChosenContact=null;renderMediaUploadDraft();}
function closeInlineMediaDraftView(){
 const v=mediaDraftView;mediaDraftView=null;
 if(v){v.draft.attempt?.controller.abort();releaseMediaDraftPreview(v);}
 const area=$('media-upload-draft'),form=$('composer');if(area){area.replaceChildren();area.hidden=true;}
 if(form){delete form.dataset.mediaDraft;const field=$('message');if(field){field.required=true;field.readOnly=false;}const send=form.querySelector?.('.send');if(send&&!form.classList.contains('recording')){send.disabled=false;send.setAttribute('aria-label',uiText('Отправить'));send.title=uiText('Отправить');}}
}
function renderMediaUploadDraft(){
 const area=$('media-upload-draft');if(!area)return;
 const candidate=mediaUploadDrafts.get(active),draft=candidate?.sessionKey===key?candidate:null;
 if(mediaDraftView?.draft===draft&&draft&&mediaDraftView.root.isConnected){updateMediaDraftView(draft);return;}
 closeInlineMediaDraftView();
 if(draft)void openMediaUploadDraft(draft.contact).catch(e=>toast(e.message));
}
function submitInlineMediaDraft(){
 const draft=mediaUploadDrafts.get(active);if(!draft||draft.sessionKey!==key)return false;
 const v=activeMediaDraftView(draft);if(v?.allowed&&!v.send.disabled&&!draft.attempt&&!mediaUploadBusy){
  const field=$('message'),form=$('composer'),caption=field?.value||'',session=key,contact=active;
  if(caption&&typeof composerHasObject==='function'&&composerHasObject(caption)){toast(uiText(composerObjectHint));return true;}
  if(field)field.readOnly=true;
  void (async()=>{
   try{
    const saved=await attemptMediaUploadDraft(draft);
    // Two existing wire messages, one deliberate click. Only after confirmed
    // media success, in the same conversation with the exact unchanged text.
    if(saved&&caption.trim()&&key===session&&active===contact&&field?.value===caption){
     field.readOnly=false;await form.onsubmit({preventDefault(){},mediaCaption:true});
    }
   }finally{if(field&&key===session&&active===contact)field.readOnly=false;}
  })();
 }
 return true;
}
async function cancelMediaUploadDraft(draft){
 if(mediaUploadBusy||draft.attempt)throw Error(uiText('Сначала останови текущую попытку'));
 if(mediaUploadDrafts.get(draft.contact)!==draft||key!==draft.sessionKey)return;
 // Explicit deletion only; never retract a completed message or cancel on uncertain failure.
 draft.removing=true;mediaUploadBusy=true;updateMediaDraftView(draft);
 try{
  setMediaDraftProgress(draft,uiText('Удаляем черновик…'));
  if(draft.attempted&&contacts.find(c=>c.id===draft.contact)?.archived)toast(uiText('Удаляем только локальный черновик. Архив не изменится'));
  else if(draft.attempted){const result=await mediaJson('media-cancel',{contact:draft.contact,id:draft.messageId},draft.sessionKey);if(result.complete)toast(uiText('Файл уже сохранён и останется в чате'));}
  if(key===draft.sessionKey&&mediaUploadDrafts.get(draft.contact)===draft){
   mediaUploadDrafts.delete(draft.contact);renderMediaUploadDraft();
  }
 }catch(e){draft.error=e.message;setMediaDraftProgress(draft,e.message+uiText(' Черновик сохранён.'),true);throw e;}
 finally{draft.removing=false;mediaUploadBusy=false;refreshMediaDraftControls();}
}
async function refreshMediaDraftPreview(view){
 const draft=view.draft,file=draft.file,epoch=++view.previewEpoch;releaseMediaDraftPreview(view);view.slot.replaceChildren(node('small',uiText('Предпросмотр…'),'attachment-preview-note'));
 let mime,heif=false;try{const head=await waitMediaPreparation(file.slice(0,128).arrayBuffer(),undefined,Date.now()+4000);mime=mediaActualMime(file.type,head);heif=!!draft.forcePhotoConversion&&!draft.prepared&&heifPhotoBytes(head);}catch{mime='application/octet-stream';}
 if(activeMediaDraftView(draft)!==view||draft.file!==file||epoch!==view.previewEpoch||!view.allowed)return;
 // Local HEIC preview only: never introduce raw HEIC into the wire/display MIME allowlist.
 let preview=mediaPreviewElement(file,mime);
 if(heif){preview=node('img',undefined,'media-preview');preview.alt='Фото HEIC';preview.src=mediaObjectUrl(file);}
 if(!preview){view.slot.replaceChildren(node('small',draft.forcePhotoConversion&&!draft.prepared?'Предпросмотр HEIC недоступен. При отправке попробуем преобразовать в JPG.':!draft.prepared?uiText('Предпросмотр исходника недоступен. Фото будет уменьшено при отправке.'):uiText('Предпросмотр формата недоступен. Можно отправить как файл.'),'attachment-preview-note'));return;}
 view.preview=preview;view.url=preview.src;preview.classList.add('attachment-preview-media');view.slot.replaceChildren(preview);
 preview.addEventListener('error',()=>{if(activeMediaDraftView(draft)!==view||view.preview!==preview)return;releaseMediaDraftPreview(view);view.slot.replaceChildren(node('small',draft.forcePhotoConversion&&!draft.prepared?'Браузер не смог показать HEIC. Если преобразование не удастся, сохрани картинку как JPG или PNG.':uiText('Браузер не смог показать предпросмотр. Можно отправить файл.'),'attachment-preview-note'));},{once:true});
}
async function attemptMediaUploadDraft(draft){
 const view=activeMediaDraftView(draft);if(!view?.allowed||draft.attempt||mediaUploadBusy||mediaUploadDrafts.get(draft.contact)!==draft)return;
 const {contact,sessionKey}=draft,controller=new AbortController(),attempt={controller};draft.attempt=attempt;draft.error='';
 const guard=async()=>{if(controller.signal.aborted)throw mediaTransferError(uiText('Отправка остановлена'));await waitMediaPreparation(checkMediaAllowed(contact,sessionKey),controller.signal,Date.now()+5000,uiText('Не удалось проверить защиту чата. Повтори позже.'));if(controller.signal.aborted||mediaUploadDrafts.get(contact)!==draft)throw mediaTransferError(uiText('Чат или сеанс изменился'));};
 updateMediaDraftView(draft);
 try{
  // Expensive photo preparation starts only after Send. The preview remains on screen.
  if(!draft.prepared){
   mediaUploadBusy=true;try{setMediaDraftProgress(draft,draft.forcePhotoConversion?'Преобразуем HEIC в JPG…':uiText('Уменьшаем фото до 4 МБ…'));await guard();const prepared=await resizeMediaPhoto(draft.file,controller.signal,draft.forcePhotoConversion);await guard();Object.assign(draft,prepared,{prepared:true});renderMediaUploadDraft();const current=activeMediaDraftView(draft);if(current)void refreshMediaDraftPreview(current);updateMediaDraftView(draft);}
   finally{mediaUploadBusy=false;refreshMediaDraftControls();}
  }
  await guard();draft.attempted=true;
  const progress={set textContent(value){setMediaDraftProgress(draft,value);},get isConnected(){return !!activeMediaDraftView(draft);}};
  await sendMediaFile(draft.file,contact,progress,draft.messageId,{signal:controller.signal,previewManaged:true,expectedSession:sessionKey});
  if(key===sessionKey&&mediaUploadDrafts.get(contact)===draft){draft.attempt=null;mediaUploadDrafts.delete(contact);renderMediaUploadDraft();return true;}
 }catch(e){
  if(key===sessionKey&&mediaUploadDrafts.get(contact)===draft){draft.error=controller.signal.aborted?uiText('Попытка остановлена. Если файл уже сохранён, отправка не отзывается.'):e.message;setMediaDraftProgress(draft,draft.error+uiText(' Черновик сохранён до перезагрузки.'),true);}
 }finally{if(draft.attempt===attempt)draft.attempt=null;if(mediaDraftView?.draft===draft||!mediaUploadDrafts.has(contact))renderMediaUploadDraft();refreshMediaDraftControls();}
}
async function openMediaUploadDraft(contact){
 const draft=mediaUploadDrafts.get(contact);if(!draft||draft.sessionKey!==key||active!==contact)return;
 const area=$('media-upload-draft'),form=$('composer'),send=form?.querySelector?.('.send');if(!area||!form||!send)return;
 if(mediaDraftView?.draft===draft&&mediaDraftView.root.isConnected&&mediaDraftView.allowed){updateMediaDraftView(draft);return;}
 closeInlineMediaDraftView();
 const root=node('div',undefined,'attachment-inline-content'),slot=node('div',undefined,'attachment-preview-slot'),info=node('div',undefined,'attachment-file-info'),fileName=node('small',undefined,'attachment-file-name'),fileSize=node('small',undefined,'attachment-file-size'),warn=node('small',uiText('Без сквозного шифрования'),'attachment-warning'),progress=node('small',draft.error?draft.error+uiText(' Черновик сохранён.'):draft.status||'','attachment-progress');
 progress.setAttribute('role','status');progress.setAttribute('aria-live','polite');progress.hidden=!progress.textContent;progress.classList.toggle('attachment-error',!!draft.error||!!draft.statusError);
 warn.title=uiText('Вложение не защищено сквозным шифрованием. Не отправляй чувствительные файлы.');info.append(fileName,fileSize,warn);
 const remove=node('button','×','attachment-inline-remove');remove.type='button';
 root.append(slot,info,remove,progress);area.replaceChildren(root);area.hidden=false;form.dataset.mediaDraft='true';const field=$('message');if(field)field.required=false;
 const view={draft,root,slot,info,fileName,fileSize,warn,progress,remove,send,allowed:false,preview:null,url:null,previewEpoch:0};mediaDraftView=view;
 remove.onclick=()=>{if(draft.attempt)stopMediaDraftAttempt(draft);else void cancelMediaUploadDraft(draft).catch(e=>toast(e.message));};
 slot.append(node('small',uiText('Предпросмотр…'),'attachment-preview-note'));updateMediaDraftView(draft);
 try{await waitMediaPreparation(checkMediaAllowed(contact,draft.sessionKey),undefined,Date.now()+5000,uiText('Не удалось проверить защиту чата. Повтори позже.'));}
 catch(e){if(activeMediaDraftView(draft)===view){view.slot.replaceChildren(node('small',e.message,'attachment-preview-note'));warn.textContent=uiText('Отправка недоступна');setMediaDraftProgress(draft,uiText('Черновик сохранён. Можно удалить или закрыть.'),true);}return;}
 if(activeMediaDraftView(draft)!==view)return;view.allowed=true;updateMediaDraftView(draft);void refreshMediaDraftPreview(view);
}
async function showMediaPreview(file,contact,{pastedImageType=''}={}){
 const sessionKey=key;await waitMediaPreparation(checkMediaAllowed(contact,sessionKey),undefined,Date.now()+5000,uiText('Не удалось проверить защиту чата. Повтори позже.'));
 const forcePhotoConversion=isPastedHeif(pastedImageType);
 if(pastedImageType){
  if(!['image/png','image/jpeg','image/webp','image/gif','image/heic','image/heif'].includes(pastedImageType)||file.type!==pastedImageType||!file.size||file.size>photoSourceMax)throw Error('Не удалось получить картинку. Выбери JPG или PNG до 4 МБ.');
  const head=await waitMediaPreparation(file.slice(0,128).arrayBuffer(),undefined,Date.now()+4000,'Не удалось прочитать картинку из буфера.');
  if(key!==sessionKey||active!==contact)throw Error('Чат или сеанс изменился');
  if(!(forcePhotoConversion?heifPhotoBytes(head):mediaActualMime(pastedImageType,head)===pastedImageType))throw Error('Не удалось распознать изображение. Сохрани картинку как JPG или PNG и прикрепи снова.');
 }
 if(mediaUploadDrafts.has(contact)){await openMediaUploadDraft(contact);throw Error(uiText('Сначала отправь или удали предыдущий черновик'));}
 if(mediaUploadBusy)throw Error(uiText('Дождись текущей попытки'));
 if(mediaUploadDrafts.size>=4)throw Error(uiText('Сначала отправь или удали один из черновиков'));
 if(!file.size)throw Error(uiText('Файл пустой'));if(file.size>mediaMax&&(!stillPhotoEncoding(file)||file.size>photoSourceMax))throw Error(uiText('Файл слишком большой. Максимум 4 МБ.'));
 // Keep the selected original in memory; decode or resize only as needed.
 mediaUploadDrafts.set(contact,{file,prepared:file.size<=mediaMax&&!forcePhotoConversion,forcePhotoConversion,resized:false,contact,sessionKey,messageId:id(),attempted:false,error:'',status:''});await openMediaUploadDraft(contact);
}
function addMediaPlaybackControls(slot,element){
 if(element.tagName==='VIDEO'||element.tagName==='AUDIO'){
  const feedback=node('small',''),play=btn(uiText('Воспроизвести со звуком'),async()=>{try{element.muted=false;await element.play();feedback.textContent='';}catch{feedback.textContent=uiText('Воспроизведение не удалось. Попробуй кнопку ▶ в плеере или сохрани файл.');}},'secondary media-play-action');
  element.addEventListener('error',()=>{feedback.textContent=uiText('Браузер не поддерживает этот формат. Файл можно сохранить.');});slot.append(element,play,feedback);
 }else{slot.append(element);element.addEventListener('error',()=>slot.append(node('small',uiText('Предпросмотр недоступен. Файл можно сохранить.'))),{once:true});}
}
async function openMediaMessage(contact,m){
 if(!validMediaDescriptor(m)||active!==contact)throw Error(uiText('Файл недоступен'));
 const placeholder=node('p',uiText('Загружаем…'));modal(uiText('Вложение'),placeholder);
 const pending=new AbortController(),sessionKey=key;mediaModalPending=pending;
 let verified;
 try{const cached=inlineAttachmentCache.get(mediaSlot(contact,m))||inlineRecordedPlayers.get(mediaSlot(contact,m));verified=cached?{blob:cached.blob,mime:cached.mime}:await fetchVerifiedMedia(contact,m,sessionKey,pending.signal);}
 catch(e){if(!pending.signal.aborted&&placeholder.isConnected)placeholder.textContent=e.message;return;}
 finally{if(mediaModalPending===pending)mediaModalPending=null;}
 if(!placeholder.isConnected||key!==sessionKey||active!==contact||pending.signal.aborted)return;
 if(verified.mime.startsWith('image/'))showPhotoGallery(contact,m,verified,sessionKey);
 else showVerifiedMediaFile(contact,m,verified,sessionKey);
}
function showVerifiedMediaFile(contact,m,{blob,mime},sessionKey,decodeFailed=false){
 const slot=node('div',undefined,'media-full-view');
 modal(uiText('Вложение'),node('p',safeMediaName(m.media.name)+' · '+mediaSize(m.media.size)),node('small',uiText('Без сквозного шифрования')),slot,btn(uiText('Сохранить файл'),()=>{if(slot.isConnected&&key===sessionKey&&active===contact)mediaDownload(blob,m.media.name);},'primary'));
 const preview=!decodeFailed&&mediaPreviewElement(blob,mime);if(preview)addMediaPlaybackControls(slot,preview);else slot.append(node('small',decodeFailed?uiText('Браузер не смог показать фото. Файл можно сохранить.'):uiText('Этот формат доступен для скачивания без встроенного просмотра.')));
}
function galleryActionIcon(share){
 if(typeof createUiGlyph==='function'){const glyph=createUiGlyph(share?'gallery.share':'gallery.save');if(glyph)return typeof profileRecessIcon==='function'?profileRecessIcon(null,glyph):glyph;}
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
 for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:23,height:23,fill:'none',stroke:'currentColor','stroke-width':1.8,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,String(v));
 path.setAttribute('d',share?'M12 16V3m-4 4 4-4 4 4M7 10H5v11h14V10h-2':'M12 3v13m-4-4 4 4 4-4M5 17v4h14v-4');svg.append(path);return typeof profileRecessIcon==='function'?profileRecessIcon(null,svg):svg;
}
function showPhotoGallery(contact,m,{blob,mime},sessionKey){
 const root=node('div',undefined,'photo-gallery-content'),stage=node('button',undefined,'photo-gallery-stage'),image=node('img',undefined,'photo-gallery-image'),action=node('button',undefined,'photo-gallery-action'),note=node('small',uiText('Без сквозного шифрования'),'photo-gallery-note'),feedback=node('small',undefined,'photo-gallery-feedback');
 image.alt=uiText('Фото');image.decoding='async';stage.type=action.type='button';stage.setAttribute('aria-label',uiText('Показать или скрыть управление фото'));stage.setAttribute('aria-pressed','false');feedback.setAttribute('role','status');feedback.hidden=true;
 stage.append(image);root.append(stage,action,note,feedback);
 modal(uiText('Фото'),root);
 const dialog=$('modal'),current=()=>root.isConnected&&dialog.open&&$('modal-title').textContent===uiText('Фото')&&key===sessionKey&&active===contact;
 stage.onclick=()=>{if(current()){const hidden=dialog.classList.toggle('gallery-chrome-hidden');stage.setAttribute('aria-pressed',String(hidden));}};
 let file=null,share=false;
 try{if(typeof File==='function'&&typeof navigator.share==='function'&&typeof navigator.canShare==='function'){file=new File([blob],safeMediaName(m.media.name),{type:mime});share=navigator.canShare({files:[file]})===true;}}catch{}
 const paintAction=()=>{const label=share?uiText('Поделиться фото'):uiText('Сохранить фото');action.title=label;action.setAttribute('aria-label',label);action.replaceChildren(galleryActionIcon(share));};
 paintAction();
 const sharingFailed=e=>{if(!current()||e?.name==='AbortError')return;share=false;paintAction();feedback.textContent=uiText('Не удалось поделиться. Можно сохранить фото.');feedback.hidden=false;};
 action.onclick=()=>{
  if(!current()||action.disabled)return;
  if(!share){mediaDownload(blob,m.media.name);return;}
  // Invoke the system picker synchronously within the user's click. No link, key, or network fetch is shared.
  action.disabled=true;
  try{Promise.resolve(navigator.share({files:[file]})).catch(sharingFailed).finally(()=>{if(current())action.disabled=false;});}
  catch(e){sharingFailed(e);if(current())action.disabled=false;}
 };
 image.addEventListener('error',()=>{if(current())showVerifiedMediaFile(contact,m,{blob,mime},sessionKey,true);},{once:true});
 image.src=mediaObjectUrl(blob);
}

const inlineRecordedPlayers=new Map(),inlineRecordedPending=new Map(),inlineAttachmentCache=new Map(),inlineAttachmentPending=new Map(),inlinePreviewViews=new Map(),inlinePreviewFailures=new Map(),inlinePreviewCarry=new Map();
let inlineMediaEpoch=0,inlinePreviewObserver=null,inlinePreviewOrder=0,inlinePreviewDrainTimer=null,inlinePreviewRetryTimer=null;
const inlineAttachmentCount=6,inlineAttachmentBytes=16*1024*1024,inlineAttachmentConcurrent=2;
function recordedKind(m){if(!m?.media)return null;const mime=String(m.media.mime||''),name=m.media.name||'';if(mime.startsWith('video/')&&/^circle-\d+\.(mp4|webm)$/.test(name))return 'circle';if(mime.startsWith('audio/')&&/^voice-\d+\.(m4a|webm|ogg|audio)$/.test(name))return 'voice';return null;}
function disposeInlineMedia(v,evicted=false){
 v.media?.pause?.();if(v.media){v.media.removeAttribute('src');v.media.removeAttribute('poster');v.media.load?.();}URL.revokeObjectURL(v.url);
 if(evicted&&v.node?.isConnected){const slot=mediaSlot(v.contact,v.m),prior=inlinePreviewViews.get(slot),holder=inlineVisualPlaceholder(v.contact,v.m,true,prior?.target===v.node?prior:null);v.node.replaceWith(holder);if(typeof ordinaryHistoryMediaChanged==='function')ordinaryHistoryMediaChanged(v.contact,prior?.sessionKey||key,holder);scheduleInlinePreviewDrain();}
}
function closeMediaViewIfOpen(){if(typeof closeAttachmentPicker==='function')closeAttachmentPicker();closeInlineMediaDraftView();if($('modal').open&&[uiText('Вложение'),uiText('Отправить вложение'),uiText('Фото')].includes($('modal-title').textContent))closeModal();}
function resetInlinePreviewObserver(preserveViewport=false){
 // Protect the last observed visible nodes through the synchronous polling rebuild.
 // Their next observer callback replaces this provisional visibility; epoch cleanup never carries it.
 inlinePreviewCarry.clear();if(preserveViewport)for(const [slot,v] of inlinePreviewViews)if(v.visible&&inlinePreviewCurrent(v))inlinePreviewCarry.set(slot,{visible:true,manual:v.manual,contact:v.contact,sessionKey:v.sessionKey,epoch:v.epoch});
 inlinePreviewObserver?.disconnect();inlinePreviewObserver=null;inlinePreviewViews.clear();inlinePreviewOrder=0;clearTimeout(inlinePreviewDrainTimer);clearTimeout(inlinePreviewRetryTimer);inlinePreviewDrainTimer=inlinePreviewRetryTimer=null;
}
function clearInlineRecordedPlayers(){
 if(typeof clearInlineGptDraft==='function')clearInlineGptDraft();
 inlineMediaEpoch++;resetInlinePreviewObserver();inlinePreviewFailures.clear();clearMediaDownloads();
 for(const pending of [...inlineRecordedPending.values(),...inlineAttachmentPending.values()])pending.controller.abort();
 for(const v of [...inlineRecordedPlayers.values(),...inlineAttachmentCache.values()])disposeInlineMedia(v);
 inlineRecordedPlayers.clear();inlineRecordedPending.clear();inlineAttachmentCache.clear();inlineAttachmentPending.clear();
}
function recordingTime(seconds){if(!Number.isFinite(seconds)||seconds<0)return '—';const n=Math.floor(seconds);return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');}
// Waveform is measured from decoded local verified audio, never random
// bars. Bound the input, duration, sample count and concurrent decoders.
let voiceWaveDecoders=0;
function voiceWaveBins(buffer,count=40){
 const length=buffer?.length,channels=buffer?.numberOfChannels;if(!Number.isSafeInteger(length)||length<1||length>3_000_000||!Number.isSafeInteger(channels)||channels<1||channels>2)return null;
 const data=Array.from({length:channels},(_,i)=>buffer.getChannelData(i)),values=[];
 for(let i=0;i<count;i++){let sum=0,n=0;const start=Math.floor(i*length/count),end=Math.floor((i+1)*length/count),step=Math.max(1,Math.floor((end-start)/1000));for(let j=start;j<end;j+=step)for(const ch of data){const v=ch[j];if(Number.isFinite(v)){sum+=v*v;n++;}}values.push(n?Math.sqrt(sum/n):0);}
 const peak=Math.max(...values);return values.map(v=>peak?Math.min(1,v/peak):0);
}
async function decodeVoiceWave(blob,duration){
 const AC=typeof window!=='undefined'&&(window.OfflineAudioContext||window.webkitOfflineAudioContext);
 if(!AC||!blob||blob.size<1||blob.size>4*1024*1024||!Number.isFinite(duration)||duration<=0||duration>180||voiceWaveDecoders>=2)return null;
 voiceWaveDecoders++;try{const context=new AC(1,1,16000),buffer=await context.decodeAudioData(await blob.arrayBuffer());return voiceWaveBins(buffer);}catch{return null;}finally{voiceWaveDecoders--;}
}
function inlinePlayerFor(kind,url,blob=null){
 const voice=kind==='voice',wrap=node('div',undefined,voice?'voice-inline-player':'circle-inline'),media=node(voice?'audio':'video',undefined,voice?'voice-inline':'circle-video'),play=node('button',undefined,voice?'voice-inline-play':'circle-play');
 media.src=url;media.preload=voice?'metadata':'auto';media.playsInline=true;media.controls=false;play.type='button';
 const label=()=>uiText(media.paused?(voice?'Воспроизвести голосовое':'Воспроизвести видеокружок'):'Приостановить запись');
 const sync=()=>{play.setAttribute('aria-label',label());play.title=label();play.replaceChildren(recordIcon(media.paused?'play':'pause'));wrap.classList.toggle('recording-playing',!media.paused);};
 let previewSeek=false;
 const toggle=()=>{if(media.paused){if(previewSeek){previewSeek=false;try{media.currentTime=0;}catch{}}Promise.resolve(media.play()).catch(()=>toast(uiText('Нажми Play или сохрани запись')));}else media.pause();};
 play.onclick=toggle;if(!voice)media.onclick=toggle;media.onplay=sync;media.onpause=sync;media.onended=sync;
 if(voice){
  const rail=node('input',undefined,'voice-inline-progress'),stamp=node('small','—','voice-inline-duration'),track=node('div',undefined,'voice-inline-track'),wave=node('div',undefined,'voice-inline-wave'),details=node('div',undefined,'voice-inline-details');wave.hidden=true;wave.setAttribute('aria-hidden','true');rail.type='range';rail.min='0';rail.max='0';rail.step='0.1';rail.value='0';rail.disabled=true;rail.setAttribute('aria-label',uiText('Позиция воспроизведения'));media.hidden=true;
  let decoding=false,bars=[];
  const update=()=>{const d=media.duration,t=Number.isFinite(media.currentTime)?media.currentTime:0;rail.disabled=!(Number.isFinite(d)&&d>0);rail.max=rail.disabled?'0':String(d);if(!rail.disabled)rail.value=String(Math.min(d,t));stamp.textContent=Number.isFinite(d)?(media.paused?recordingTime(d):recordingTime(t)+' / '+recordingTime(d)):'—';if(!rail.disabled)bars.forEach((bar,i)=>bar.classList.toggle('voice-wave-played',i/bars.length<t/d));
   if(!decoding&&!rail.disabled&&blob){decoding=true;void decodeVoiceWave(blob,d).then(values=>{if(!values||wrap.isConnected===false||media.src!==url)return;bars=values.map(value=>{const bar=node('span',undefined,'voice-wave-bar');bar.style.setProperty('--wave-height',Math.round(2+value*26)+'px');return bar;});wave.append(...bars);wave.hidden=false;track.classList.add('voice-wave-ready');update();});}
  };
  media.onloadedmetadata=update;media.ondurationchange=update;media.ontimeupdate=update;rail.oninput=()=>{if(!rail.disabled)media.currentTime=Number(rail.value);};track.append(wave,rail);details.append(track,stamp);wrap.append(media,play,details);
 }else{
  // Local verified bytes only. Decode a paused initial frame, never autoplay.
  const firstFrame=()=>{if(!media.paused||media.poster||media.readyState<2||!media.videoWidth||!media.videoHeight)return;try{const canvas=node('canvas'),side=Math.min(media.videoWidth,media.videoHeight),size=Math.min(256,side);canvas.width=canvas.height=size;const context=canvas.getContext?.('2d');if(!context)return;context.drawImage(media,(media.videoWidth-side)/2,(media.videoHeight-side)/2,side,side,0,0,size,size);const data=canvas.toDataURL('image/jpeg',.78);if(data.startsWith('data:image/jpeg;base64,'))media.poster=data;}catch{}};
  media.onloadedmetadata=()=>{if(media.paused&&Number.isFinite(media.duration)&&media.duration>0&&media.currentTime===0){try{media.currentTime=Math.min(.08,media.duration/2);previewSeek=true;}catch{}}};
  media.onloadeddata=firstFrame;media.onseeked=firstFrame;
  const duration=node('small','', 'circle-inline-duration');duration.hidden=true;media.ondurationchange=()=>{if(Number.isFinite(media.duration)&&media.duration>0){duration.textContent=recordingTime(media.duration);duration.hidden=false;}};wrap.append(media,play,duration);
 }
 media.onerror=()=>{wrap.classList.add('recording-playback-error');play.title=uiText('Нажми Play или сохрани запись');};sync();return {node:wrap,media,url};
}
function recordingSaveAction(fn){const action=node('button',undefined,'recording-save-action');action.type='button';action.setAttribute('aria-label',uiText('Открыть или сохранить запись'));action.title=uiText('Открыть или сохранить запись');const glyph=typeof createUiGlyph==='function'?createUiGlyph('gallery.save',18):null;action.append(glyph||node('span','↓'));action.onclick=async()=>{if(action.disabled)return;action.disabled=true;try{await fn();}catch(e){toast(e.message);}finally{action.disabled=false;}};return action;}
function recordingMessageChrome(item,kind,save){item.classList?.add('recording-message',kind==='circle'?'recording-circle-message':'recording-voice-message');const meta=node('div',undefined,'recording-message-meta');meta.append(node('small',uiText('Без сквозного шифрования'),'media-security-note'),recordingSaveAction(save));item.append(meta);}
function mediaSlot(contact,m){return [contact,m.id,m.media.digest,m.media.size,safeMediaMime(m.media.mime)].join('/');}
function validInlineContext(contact,sessionKey,epoch){return key===sessionKey&&active===contact&&epoch===inlineMediaEpoch;}
async function loadInlineRecorded(contact,m,kind){
 const slot=mediaSlot(contact,m),cached=inlineRecordedPlayers.get(slot);if(cached)return cached;
 if(inlineRecordedPending.has(slot))return inlineRecordedPending.get(slot).promise;
 if(inlineRecordedPending.size>=2)throw Error(uiText('Дождись загрузки другой записи'));
 const sessionKey=key,epoch=inlineMediaEpoch,controller=new AbortController(),job={controller};
 job.promise=(async()=>{const {blob,mime}=await fetchVerifiedMedia(contact,m,sessionKey,controller.signal);if(!validInlineContext(contact,sessionKey,epoch))throw Error(uiText('Чат изменился'));if(!mime.startsWith(kind==='circle'?'video/':'audio/'))throw Error(uiText('Формат записи недоступен. Открой файл для скачивания.'));const url=URL.createObjectURL(blob),player={...inlinePlayerFor(kind,url,blob),size:blob.size,blob,mime,contact,m,kind,sessionKey,epoch};inlineRecordedPlayers.set(slot,player);
 while(inlineRecordedPlayers.size>8||[...inlineRecordedPlayers.values()].reduce((n,v)=>n+v.size,0)>inlineAttachmentBytes){
  const candidates=[...inlineRecordedPlayers.entries()].filter(([id])=>id!==slot);
  const [old,removed]=candidates.find(([,v])=>v.media?.paused!==false)||candidates[0]||[slot,player];
  inlineRecordedPlayers.delete(old);
  if(removed.node?.isConnected&&validInlineContext(removed.contact,removed.sessionKey,removed.epoch))removed.node.replaceWith(recordedPlayTrigger(removed.contact,removed.m,removed.kind));
  disposeInlineMedia(removed);
 }
 return player;})();
 inlineRecordedPending.set(slot,job);try{return await job.promise;}finally{if(inlineRecordedPending.get(slot)===job)inlineRecordedPending.delete(slot);}
}
// An evicted recording returns to the same explicit play action, never an automatic reload.
function recordedPlayTrigger(contact,m,kind){
 const sessionKey=key,epoch=inlineMediaEpoch,slot=mediaSlot(contact,m);
 const play=node('button',undefined,kind==='circle'?'circle-message-trigger':'voice-message-trigger');play.type='button';play.setAttribute('aria-label',kind==='circle'?uiText('Воспроизвести видеокружок'):uiText('Воспроизвести голосовое'));play.append(recordIcon('play'),node('span',kind==='circle'?uiText('Кружок'):uiText('Голосовое')));
 const current=()=>validInlineContext(contact,sessionKey,epoch);
 play.onclick=async()=>{if(play.disabled||!play.isConnected||!current())return;play.disabled=true;try{
  const player=await loadInlineRecorded(contact,m,kind);
  // Two completed downloads can race; never mount a player already evicted/revoked.
  if(!current()||inlineRecordedPlayers.get(slot)!==player)return;
  if(play.isConnected){play.replaceWith(player.node);Promise.resolve(player.media.play()).catch(()=>{if(current()&&inlineRecordedPlayers.get(slot)===player)toast(uiText('Нажми Play или сохрани запись'));});}
  else renderMessages(true);
 }catch(e){if(current())toast(e.message);}finally{play.disabled=false;}};
 return play;
}
function inlineVisualNode(contact,m,blob,mime){
 const kind=recordedKind(m);if(kind&&(kind==='circle'?mime.startsWith('video/'):mime.startsWith('audio/'))){const url=URL.createObjectURL(blob),player=inlinePlayerFor(kind,url,blob);return {...player,size:blob.size,contact,m,blob,mime};}
 const wrap=node('div',undefined,'media-inline-preview'),url=URL.createObjectURL(blob),isImage=mime.startsWith('image/');
 let element;
 if(isImage){element=node('img',undefined,'media-inline-image');element.alt=uiText('Фото');element.loading='lazy';element.decoding='async';const button=node('button',undefined,'media-image-button');button.type='button';button.setAttribute('aria-label',uiText('Открыть фото'));button.onclick=()=>openMediaMessage(contact,m);button.append(element);wrap.append(button);}
 else{element=node('video',undefined,'media-inline-video');element.controls=true;element.playsInline=true;element.preload='metadata';addMediaPlaybackControls(wrap,element);}
 const sessionKey=key,geometryChanged=()=>{if(typeof ordinaryHistoryMediaChanged==='function')ordinaryHistoryMediaChanged(contact,sessionKey,wrap);};
 if(isImage)element.addEventListener('load',()=>{wrap.classList.add('photo-inline-ready');geometryChanged();},{once:true});else element.addEventListener('loadedmetadata',geometryChanged,{once:true});
 element.addEventListener('error',()=>{wrap.classList.remove('photo-inline-ready');wrap.replaceChildren(node('small',uiText('Предпросмотр недоступен. Открой файл для скачивания.')));geometryChanged();},{once:true});
 element.src=url;return {node:wrap,media:element,url,size:blob.size,contact,m,blob,mime};
}
// A browser may delay fetch/body cancellation (e.g. while a tab is suspended).
// Settle the preview slot independently of AbortSignal, with the same bounded
// deadline. Late transport results cannot publish a cache entry or preview.
function fetchInlinePreviewWithinDeadline(contact,m,sessionKey,controller){
 return new Promise((resolve,reject)=>{
  const signal=controller.signal;let settled=false;
  const finish=(fn,value)=>{if(settled)return;settled=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);fn(value);};
  const cancel=()=>finish(reject,mediaTransferError(uiText('Чат или сеанс изменился')));
  const timer=setTimeout(()=>{finish(reject,mediaTransferError(uiText('Время ожидания истекло. Попробуй ещё раз.'),true));controller.abort();},mediaFetchTimeout);
  if(signal.aborted){cancel();return;}signal.addEventListener('abort',cancel,{once:true});
  fetchVerifiedMedia(contact,m,sessionKey,signal).then(value=>finish(resolve,value),error=>finish(reject,error));
 });
}
async function loadInlineAttachment(contact,m){
 const slot=mediaSlot(contact,m),cached=inlineAttachmentCache.get(slot);
 if(cached){inlineAttachmentCache.delete(slot);inlineAttachmentCache.set(slot,cached);return cached;}
 if(inlineAttachmentPending.has(slot))return inlineAttachmentPending.get(slot).promise;
 if(inlineAttachmentPending.size>=inlineAttachmentConcurrent)throw Error(uiText('Дождись загрузки другого превью'));
 const sessionKey=key,epoch=inlineMediaEpoch,controller=new AbortController(),job={controller};
 job.promise=(async()=>{
  const {blob,mime}=await fetchInlinePreviewWithinDeadline(contact,m,sessionKey,controller);
  if(!validInlineContext(contact,sessionKey,epoch))throw Error(uiText('Чат изменился'));
  if(!mime.startsWith('image/')&&!mime.startsWith('video/')&&!(recordedKind(m)==='voice'&&mime.startsWith('audio/')))throw Error(uiText('Предпросмотр недоступен. Файл можно сохранить.'));
  const entry=inlineVisualNode(contact,m,blob,mime);inlineAttachmentCache.set(slot,entry);
  while(inlineAttachmentCache.size>inlineAttachmentCount||[...inlineAttachmentCache.values()].reduce((n,v)=>n+v.size,0)>inlineAttachmentBytes){const wanted=inlinePreviewPlan(),old=[...inlineAttachmentCache.keys()].find(k=>!wanted.has(k))??inlineAttachmentCache.keys().next().value;const removed=inlineAttachmentCache.get(old);inlineAttachmentCache.delete(old);disposeInlineMedia(removed,true);}
  return entry;
 })();
 inlineAttachmentPending.set(slot,job);try{return await job.promise;}finally{if(inlineAttachmentPending.get(slot)===job)inlineAttachmentPending.delete(slot);scheduleInlinePreviewDrain();}
}
// Viewport-scoped scheduling. The plan is rebuilt from current connected views, so
// a pending fetch never owns a detached placeholder or survives an owner/chat epoch.
function inlinePreviewCurrent(v){return v&&v.target.isConnected&&validInlineContext(v.contact,v.sessionKey,v.epoch)&&inlinePreviewViews.get(v.slot)===v;}
function inlinePreviewPlan(){
 const candidates=[...inlinePreviewViews.values()].filter(v=>{const failure=inlinePreviewFailures.get(v.slot);return inlinePreviewCurrent(v)&&v.visible&&!failure?.permanent&&!(failure?.attempts>=2);});
 candidates.sort((a,b)=>Number(b.manual)-Number(a.manual)||(Number(b.m.created)||0)-(Number(a.m.created)||0)||b.order-a.order);
 const wanted=new Set();let bytes=0;
 for(const v of candidates){if(wanted.size>=inlineAttachmentCount)break;if(bytes+v.m.media.size>inlineAttachmentBytes)continue;wanted.add(v.slot);bytes+=v.m.media.size;}
 return wanted;
}
function scheduleInlinePreviewDrain(){
 if(inlinePreviewDrainTimer!==null||!inlinePreviewViews.size)return;
 const epoch=inlineMediaEpoch;inlinePreviewDrainTimer=setTimeout(()=>{inlinePreviewDrainTimer=null;if(epoch===inlineMediaEpoch)drainInlinePreviews();},0);
}
function watchInlinePreview(v,observe=true){
 inlinePreviewViews.set(v.slot,v);
 if(!observe||typeof IntersectionObserver!=='function')return false;
 if(!inlinePreviewObserver){
  const observer=new IntersectionObserver(entries=>{
   if(inlinePreviewObserver!==observer)return;
   for(const e of entries){
    const view=e.target.inlinePreviewView;if(!inlinePreviewCurrent(view)||view.target!==e.target)continue;
    view.visible=!!e.isIntersecting;if(!view.visible)view.manual=false;
   }
   scheduleInlinePreviewDrain();
  },{root:$('messages'),rootMargin:'0px'});
  inlinePreviewObserver=observer;
 }
 v.target.inlinePreviewView=v;inlinePreviewObserver.observe(v.target);return true;
}
function makeInlinePreviewView(target,contact,m,prior=null){
 const slot=mediaSlot(contact,m),carried=inlinePreviewCarry.get(slot);inlinePreviewCarry.delete(slot);
 const last=prior||(carried&&validInlineContext(contact,carried.sessionKey,carried.epoch)?carried:null);
 return {target,contact,m,slot,sessionKey:key,epoch:inlineMediaEpoch,visible:!!last?.visible,manual:!!last?.manual,order:prior?.order??++inlinePreviewOrder,placeholder:false};
}
function paintInlinePreview(v,state,message=''){
 if(!v.placeholder||!inlinePreviewCurrent(v))return;
 if(recordedKind(v.m)){v.feedback.textContent=message||uiText(state==='loading'?'Загружается…':recordedKind(v.m)==='circle'?'Видеокружок':'Голосовое');v.load.hidden=false;v.load.disabled=state==='loading';return;}
 const photo=String(v.m.media.mime).startsWith('image/'),label=photo?uiText('Фото'):uiText('Видео');
 const labels={idle:label+uiText(' · Предпросмотр'),queued:label+uiText(' · Ожидает загрузки'),loading:label+uiText(' · Загружается…'),retry:uiText('Связь прервалась. Повторим загрузку.'),budget:uiText('Лимит видимых превью. Открой файл.'),manual:uiText('Предпросмотр доступен вручную.'),failed:uiText('Предпросмотр недоступен.')};
 v.feedback.textContent=message||labels[state]||labels.idle;
 v.load.hidden=!(state==='manual'||state==='failed'&&!inlinePreviewFailures.get(v.slot)?.permanent);
 v.target.classList?.toggle('photo-inline-pending',photo&&['idle','queued','loading'].includes(state));
}
function mountInlinePreview(slot,entry){
 const v=inlinePreviewViews.get(slot);if(!inlinePreviewCurrent(v)||!v.placeholder||inlineAttachmentCache.get(slot)!==entry)return;
 inlinePreviewObserver?.unobserve(v.target);
 const next=makeInlinePreviewView(entry.node,v.contact,v.m,v);v.target.replaceWith(entry.node);
 watchInlinePreview(next,true);if(v.requestPlay)Promise.resolve(entry.media.play()).catch(()=>toast(uiText('Нажми Play или сохрани запись')));if(typeof ordinaryHistoryMediaChanged==='function')ordinaryHistoryMediaChanged(v.contact,v.sessionKey,entry.node);
}
function drainInlinePreviews(){
 clearTimeout(inlinePreviewRetryTimer);inlinePreviewRetryTimer=null;
 if(typeof document!=='undefined'&&document.hidden)return;
 const wanted=inlinePreviewPlan();let nextRetry=Infinity;
 for(const v of [...inlinePreviewViews.values()]){
  if(!inlinePreviewCurrent(v)||!v.placeholder)continue;
  const failure=inlinePreviewFailures.get(v.slot);
  if(failure?.permanent||failure?.attempts>=2){paintInlinePreview(v,'failed',failure.message);continue;}
  if(!v.visible){paintInlinePreview(v,v.observed?'idle':'manual');continue;}
  if(!wanted.has(v.slot)){paintInlinePreview(v,'budget');continue;}
  const cached=inlineAttachmentCache.get(v.slot);if(cached){mountInlinePreview(v.slot,cached);continue;}
  if(inlineAttachmentPending.has(v.slot)){paintInlinePreview(v,'loading');continue;}
  if(failure&&failure.retryAt>Date.now()){paintInlinePreview(v,'retry');nextRetry=Math.min(nextRetry,failure.retryAt);continue;}
  if(typeof navigator!=='undefined'&&navigator.onLine===false){paintInlinePreview(v,'retry',uiText('Нет связи. Предпросмотр загрузится после восстановления.'));continue;}
  paintInlinePreview(v,'queued');
 }
 // The plan is at most six entries and at most 16 MiB. Two requests are in flight
 // at once; older visible entries never prevent the newest from getting a slot.
 for(const slot of wanted){
  if(inlineAttachmentPending.size>=inlineAttachmentConcurrent)break;
  const v=inlinePreviewViews.get(slot),failure=inlinePreviewFailures.get(slot);
  if(!inlinePreviewCurrent(v)||!v.placeholder||inlineAttachmentCache.has(slot)||inlineAttachmentPending.has(slot)||failure&&(failure.permanent||failure.attempts>=2||failure.retryAt>Date.now())||typeof navigator!=='undefined'&&navigator.onLine===false)continue;
  paintInlinePreview(v,'loading');const epoch=inlineMediaEpoch;
  void loadInlineAttachment(v.contact,v.m).then(entry=>{
   if(epoch!==inlineMediaEpoch)return;inlinePreviewFailures.delete(slot);mountInlinePreview(slot,entry);
  }).catch(e=>{
   if(!validInlineContext(v.contact,v.sessionKey,epoch))return;
   const attempts=(inlinePreviewFailures.get(slot)?.attempts||0)+1,permanent=!e?.retryable;
   inlinePreviewFailures.set(slot,{attempts,permanent,retryAt:Date.now()+2000*attempts,message:e.message});
   while(inlinePreviewFailures.size>256)inlinePreviewFailures.delete(inlinePreviewFailures.keys().next().value);
  }).finally(()=>{if(epoch===inlineMediaEpoch)scheduleInlinePreviewDrain();});
 }
 if(Number.isFinite(nextRetry)&&!(typeof navigator!=='undefined'&&navigator.onLine===false)){const epoch=inlineMediaEpoch;inlinePreviewRetryTimer=setTimeout(()=>{inlinePreviewRetryTimer=null;if(epoch===inlineMediaEpoch)drainInlinePreviews();},Math.max(50,nextRetry-Date.now()));}
}
function retryInlinePreviews(){
 // Only transient network errors are resumed on an actual reconnect event.
 for(const [slot,failure] of inlinePreviewFailures)if(!failure.permanent)inlinePreviewFailures.delete(slot);
 scheduleInlinePreviewDrain();
}
function inlineVisualPlaceholder(contact,m,observe=true,prior=null){
 const kind=recordedKind(m);if(kind){
  const circle=kind==='circle',holder=node('div',undefined,circle?'circle-inline circle-preview-placeholder':'voice-inline-player voice-preview-placeholder'),feedback=node('small',uiText(circle?'Видеокружок':'Голосовое'),'recording-preview-status');feedback.setAttribute('role','status');
  const v=makeInlinePreviewView(holder,contact,m,prior);v.placeholder=true;v.feedback=feedback;
  const load=node('button',undefined,circle?'circle-play':'voice-inline-play');load.type='button';load.setAttribute('aria-label',uiText(circle?'Воспроизвести видеокружок':'Воспроизвести голосовое'));load.append(recordIcon('play'));
  load.onclick=()=>{if(!inlinePreviewCurrent(v)||load.disabled)return;inlinePreviewFailures.delete(v.slot);v.visible=true;v.manual=true;v.requestPlay=true;scheduleInlinePreviewDrain();};
  v.load=load;holder.append(load,feedback);v.observed=watchInlinePreview(v,observe);return holder;
 }
 const holder=node('div',undefined,'media-inline-placeholder'),feedback=node('small',String(m.media.mime).startsWith('image/')?uiText('Фото · Предпросмотр'):uiText('Видео · Предпросмотр'));
 feedback.setAttribute('role','status');
 const v=makeInlinePreviewView(holder,contact,m,prior);v.placeholder=true;v.feedback=feedback;
 const load=btn(uiText('Повторить превью'),()=>{if(!inlinePreviewCurrent(v))return;inlinePreviewFailures.delete(v.slot);v.visible=true;v.manual=true;scheduleInlinePreviewDrain();},'secondary media-inline-load');
 v.load=load;holder.append(feedback,load);v.observed=watchInlinePreview(v,observe);load.hidden=v.observed;
 holder.classList?.toggle('photo-inline-pending',v.observed&&String(m.media.mime).startsWith('image/'));
 if(!v.observed){feedback.textContent=uiText('Предпросмотр доступен вручную.');load.textContent=uiText('Загрузить превью');}
 return holder;
}
function renderMediaBubble(item,contact,m){
 if(!validMediaDescriptor(m)){item.append(node('small',uiText('Файл недоступен')));return;}
 const kind=recordedKind(m),slot=mediaSlot(contact,m),open=btn(uiText('Открыть / сохранить · ')+mediaSize(m.media.size),()=>openMediaMessage(contact,m),'media-open');
 if(kind){const cached=inlineAttachmentCache.get(slot)||inlineRecordedPlayers.get(slot);item.append(cached?cached.node:inlineVisualPlaceholder(contact,m));if(cached)watchInlinePreview(makeInlinePreviewView(cached.node,contact,m),true);recordingMessageChrome(item,kind,()=>openMediaMessage(contact,m));return;}
 const mime=safeMediaMime(m.media.mime);item.append(node('span',mediaTitle(m.media)+': '+safeMediaName(m.media.name),'media-file-label'));
 if(mime.startsWith('image/')||mime.startsWith('video/')){const cached=inlineAttachmentCache.get(slot);if(cached){item.append(cached.node);watchInlinePreview(makeInlinePreviewView(cached.node,contact,m),true);}else item.append(inlineVisualPlaceholder(contact,m));}
 item.append(open,node('small',uiText('Без сквозного шифрования'),'media-security-note'));
}


let recordingMode='audio',inlineRecord=null,recordUpload=null,recordOwnerEpoch=0,draftPlayer=null;
const recordDrafts=new Map(),recordDownloads=new Map();
try{if(localStorage.getItem('svyaz-record-mode')==='video')recordingMode='video';}catch{}
function recordIcon(mode){if(typeof createUiGlyph==='function'){const glyph=createUiGlyph('record.'+mode,19);if(glyph)return typeof profileRecessIcon==='function'?profileRecessIcon(null,glyph):glyph;}const ns='http://www.w3.org/2000/svg',s=document.createElementNS(ns,'svg');for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:19,height:19,fill:'none',stroke:'currentColor','stroke-width':1.9,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))s.setAttribute(k,String(v));const add=(tag,attrs)=>{const el=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));s.append(el);};if(mode==='video'){add('rect',{x:3,y:6,width:13,height:12,rx:2});add('path',{d:'m16 10 5-3v10l-5-3'});}else if(mode==='trash'){add('path',{d:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5'});}else if(mode==='pause'){add('path',{d:'M9 5v14m6-14v14','stroke-width':3});}else if(mode==='send'){add('path',{d:'M12 20V4m-7 7 7-7 7 7'});}else if(mode==='stop'){add('rect',{x:6,y:6,width:12,height:12,rx:3,fill:'currentColor',stroke:'none'});}else if(mode==='play'){add('path',{d:'m9 5 11 7-11 7Z',fill:'currentColor',stroke:'none'});}else{add('rect',{x:9,y:2,width:6,height:12,rx:3});add('path',{d:'M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8'});}return typeof profileRecessIcon==='function'?profileRecessIcon(null,s):s;}
// Long-touch selection can outlive the starting button when it is replaced by
// the recording panel. Outside capture, only discard selection whose two
// endpoints are in the controls. During capture, also clear any native range
// crossing the recording controls, never a selection wholly in messages.
function clearRecordSelection(roots,activeCapture=false){
 const selection=document.getSelection?.();
 if(!selection||selection.isCollapsed||!selection.rangeCount)return;
 const inside=n=>!!n&&roots.some(root=>root?.contains?.(n));
 let intersects=false;
 if(activeCapture)try{
  for(let i=0;i<selection.rangeCount&&!intersects;i++){
   const range=selection.getRangeAt(i);
   intersects=roots.some(root=>root&&range.intersectsNode(root));
  }
 }catch{/* Selection API may be unavailable on a detached control. */}
 if(intersects||inside(selection.anchorNode)&&inside(selection.focusNode))selection.removeAllRanges();
}
function guardRecordSelection(root,activeCapture=()=>false){
 const block=e=>{e.preventDefault();clearRecordSelection([root],activeCapture());};
 root.addEventListener('selectstart',block);
 root.addEventListener('contextmenu',block);
}
// Safari can emit selectionchange after pointerup and the panel repaint.
function suppressLateRecordSelection(){
 if(inlineRecord)clearRecordSelection([$('voice-record'),$('record-status'),$('record-preview')],true);
 if(typeof groupRecordSession!=='undefined'&&groupRecordSession&&groupRecordCurrentRender?.group===groupRecordSession.group){
  clearRecordSelection([groupRecordCurrentRender.button,groupRecordCurrentRender.area],true);
 }
}
// Only the rejection from getUserMedia itself is interpreted as a declined
// permission prompt. A later AbortError (recorder/protection/upload) is not.
async function requestRecordingStream(constraints){
 try{return await navigator.mediaDevices.getUserMedia(constraints);}
 catch(e){
  const silent=e?.name==='NotAllowedError'||e?.name==='AbortError';
  const missing=['NotFoundError','NotReadableError','OverconstrainedError','DevicesNotFoundError','TrackStartError'].includes(e?.name);
  const message=uiText(missing?'Микрофон или камера не найдены либо заняты другим приложением.':'Не удалось открыть микрофон или камеру');
  throw Object.assign(Error(message),{recordPermissionFailure:true,silent});
 }
}
function recordProtectionMessage(e){
 const known=['Сеанс завершён','Это архивное подключение','Открой нужный чат','Защищённый чат: вложения пока нельзя отправлять без сквозного шифрования','Чат или сеанс изменился','На этом устройстве нет локального хранилища ключей','Нет доступа к ключам','Закрой другие вкладки Связи и попробуй снова'].map(uiText);
 return known.includes(e?.message)?e.message:uiText('Не удалось проверить защиту чата. Повтори позже.');
}
function recordStartMessage(e){
 if(e?.recordPermissionFailure)return e.silent?'':e.message;
 if(e?.recordProtectionFailure)return e.message;
 const known=['Камера ещё не готова. Попробуй записать снова.','Круглое видео не поддерживается этим браузером'].map(uiText);
 return known.includes(e?.message)?e.message:uiText('Не удалось открыть микрофон или камеру');
}
function recordUploadMessage(e){
 // Existing API/transfer errors are already localized. A browser DOMException
 // from local file or crypto work is not a permission cancellation.
 return e?.name&&e.name!=='Error'?uiText('Ошибка отправки'):e?.message||uiText('Ошибка отправки');
}
function paintRecordMode(){
 const b=$('voice-record'),voice=recordingMode==='audio';
 b.replaceChildren(recordIcon(recordingMode));b.dataset.recordGlyph=recordingMode;
 b.title=(voice?uiText('Записать голосовое сообщение'):uiText('Записать видеокружок'))+' · '+uiText('Короткое нажатие меняет режим; удержи и отпусти для начала записи. Enter — запись, Shift+Enter — сменить режим.');
 b.setAttribute('aria-label',b.title);b.setAttribute('aria-keyshortcuts','Enter Space Shift+Enter');
}
function toggleRecordMode(){if(inlineRecord||recordUpload)return;recordingMode=recordingMode==='audio'?'video':'audio';try{localStorage.setItem('svyaz-record-mode',recordingMode);}catch{}paintRecordMode();}
function liveRecord(s){return inlineRecord===s&&!s.cancelled&&key===s.key&&active===s.contact&&recordOwnerEpoch===s.epoch;}
function recordNow(){return typeof window.performance?.now==='function'?window.performance.now():Date.now();}
function activeRecordedMs(s){return s.elapsed+(s.runSince===null?0:Math.max(0,recordNow()-s.runSince));}
function formatRecordTime(ms){const safe=Math.max(0,Math.floor(ms)),secs=Math.floor(safe/1000);return Math.floor(secs/60)+':'+String(secs%60).padStart(2,'0')+','+String(Math.floor(safe%1000/10)).padStart(2,'0');}
function recordButtons({remove=true,pause=false,send=false,paused=false}={}){
 const trash=$('record-delete'),p=$('record-pause'),s=$('record-send');trash.disabled=!remove;p.disabled=!pause;s.disabled=!send;
 p.replaceChildren(recordIcon(paused?'play':'pause'));p.setAttribute('aria-label',paused?uiText('Продолжить запись'):uiText('Пауза'));p.title=paused?uiText('Продолжить'):uiText('Пауза');
}
function idleRecordPanel(){
 const form=$('composer');form.classList.remove('recording','record-upload','record-paused');$('record-status').hidden=true;$('record-preview').hidden=true;$('record-preview').replaceChildren();$('record-pause-preview').hidden=true;$('record-pause-preview').replaceChildren();
 $('attach-media').disabled=false;form.querySelector('.send').disabled=false;paintRecordMode();
}
function inlineStatus(text,controls={}){
 clearDraftPlayer();$('record-draft').hidden=true;const form=$('composer');form.classList.add('recording');$('record-status').hidden=false;
 $('record-hint').textContent=text;$('attach-media').disabled=true;form.querySelector('.send').disabled=true;recordButtons(controls);
 clearRecordSelection([$('voice-record'),$('record-status'),$('record-preview')],!!inlineRecord);
}
function resetInlineStatus(){
 if(recordUpload?.contact===active&&recordUpload.key===key&&recordUpload.epoch===recordOwnerEpoch){
  inlineStatus(recordUpload.progress||uiText('Отправляем…'),{remove:false});$('composer').classList.add('record-upload');$('record-wave').hidden=true;$('record-wave-fallback').hidden=true;return;
 }
 idleRecordPanel();renderRecordDraft();
}
function stopTracks(stream){for(const t of stream?.getTracks()||[]){try{t.stop();}catch{}}}
function releasePreview(p){
 if(!p||p.released)return;p.released=true;clearTimeout(p.timer);try{p.media.pause();p.media.removeAttribute('src');p.media.load();}catch{}URL.revokeObjectURL(p.url);
}
function clearDraftPlayer(){releasePreview(draftPlayer);draftPlayer=null;}
function releaseRecordDownload(url){const timer=recordDownloads.get(url);if(timer===undefined)return;clearTimeout(timer);recordDownloads.delete(url);URL.revokeObjectURL(url);}
function clearRecordDownloads(){for(const url of recordDownloads.keys())releaseRecordDownload(url);}
function saveRecordDraft(draft){
 const url=URL.createObjectURL(new Blob([draft.file],{type:'application/octet-stream'})),a=node('a');
 recordDownloads.set(url,setTimeout(()=>releaseRecordDownload(url),10000));
 a.href=url;a.download=draft.file.name;a.rel='noopener noreferrer';document.body.append(a);a.click();a.remove();
}
function clearPausedPreview(s){
 s.previewGeneration++;clearTimeout(s.previewFlush);releasePreview(s.previewPlayer);s.previewPlayer=null;
 if(inlineRecord===s){$('record-pause-preview').replaceChildren();$('record-pause-preview').hidden=true;}
}
function stopRecordClock(s){
 if(s.runSince!==null){s.elapsed=activeRecordedMs(s);s.runSince=null;}
 clearInterval(s.clock);clearTimeout(s.cap);s.clock=null;s.cap=null;
}
function stopWave(s){if(s.waveFrame!==null)cancelAnimationFrame(s.waveFrame);s.waveFrame=null;}
function cleanupInlineSession(s){
 stopRecordClock(s);stopWave(s);clearPausedPreview(s);clearTimeout(s.stopTimeout);
 if(s.frame)cancelAnimationFrame(s.frame);s.frame=null;
 const tracks=new Set([...(s.rawStream?.getTracks()||[]),...(s.stream?.getTracks()||[])]);
 for(const t of tracks)try{t.stop();}catch{}
 s.rawStream=null;s.stream=null;
 try{s.waveSource?.disconnect();s.analyser?.disconnect();}catch{}s.waveSource=null;s.analyser=null;
 if(s.audioContext){try{Promise.resolve(s.audioContext.close()).catch(()=>{});}catch{}s.audioContext=null;}
 if(s.video){try{s.video.pause();s.video.srcObject=null;s.video.remove();}catch{}}
 if(s.canvas){s.canvas.width=1;s.canvas.height=1;}s.video=null;s.canvas=null;
}
function cancelInlineRecording(){
 const s=inlineRecord;
 if(s){s.cancelled=true;s.chunks.length=0;cleanupInlineSession(s);inlineRecord=null;try{if(s.recorder&&s.recorder.state!=='inactive')s.recorder.stop();}catch{}}
 clearDraftPlayer();clearRecordDownloads();resetInlineStatus();
}
function resetRecordingOwnerSession(){
 recordOwnerEpoch++;if(recordUpload)recordUpload.discarded=true;recordUpload=null;recordDrafts.clear();cancelInlineRecording();clearDraftPlayer();
}
function removeRecordContact(contact){
 if(inlineRecord?.contact===contact)cancelInlineRecording();
 if(recordUpload?.contact===contact)recordUpload.discarded=true;recordDrafts.delete(contact);
 if(active===contact){clearDraftPlayer();clearRecordDownloads();$('record-draft').replaceChildren();$('record-draft').hidden=true;}
}
function waveFallback(s){
 if(!liveRecord(s))return;$('record-wave').hidden=true;$('record-wave-fallback').hidden=false;
}
function createWaveContext(s){
 const AC=window.AudioContext||window.webkitAudioContext;
 if(!AC){waveFallback(s);return;}
 try{s.audioContext=new AC();const resumed=s.audioContext.resume?.();if(resumed)resumed.catch(()=>waveFallback(s));}catch{waveFallback(s);}
}
function drawLiveWave(s){
 if(!liveRecord(s)||s.stopping||s.recorder?.state!=='recording'||!s.analyser)return;
 const canvas=$('record-wave'),ctx=canvas.getContext('2d');if(!ctx){waveFallback(s);return;}
 if(s.audioContext?.state!=='running'){waveFallback(s);s.waveFrame=requestAnimationFrame(()=>drawLiveWave(s));return;}
 canvas.hidden=false;$('record-wave-fallback').hidden=true;
 const samples=s.waveSamples;
 s.analyser.getByteTimeDomainData(samples);
 ctx.clearRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#1685d5';
 const bars=26,step=canvas.width/bars,span=Math.max(1,Math.floor(samples.length/bars));
 for(let i=0;i<bars;i++){let sum=0;for(let j=i*span;j<Math.min(samples.length,(i+1)*span);j++){const v=(samples[j]-128)/128;sum+=v*v;}const level=Math.min(1,Math.sqrt(sum/span)*3),h=Math.max(1,Math.round(level*(canvas.height-4)));ctx.fillRect(i*step,(canvas.height-h)/2,Math.max(1,step-2),h);}
 s.waveFrame=requestAnimationFrame(()=>drawLiveWave(s));
}
function connectWave(s){
 if(!s.audioContext)return;
 try{s.waveSource=s.audioContext.createMediaStreamSource(s.rawStream);s.analyser=s.audioContext.createAnalyser();s.analyser.fftSize=1024;s.waveSamples=new Uint8Array(s.analyser.fftSize);s.waveSource.connect(s.analyser);drawLiveWave(s);}catch{waveFallback(s);}
}
function startRecordClock(s){
 s.runSince=recordNow();s.clock=setInterval(()=>{if(liveRecord(s))$('record-timer').textContent=formatRecordTime(activeRecordedMs(s));},200);
 s.cap=setTimeout(()=>{if(liveRecord(s)){s.stopHint=uiText('Достигнут предел времени. Прослушай и отправь запись.');finishInlineRecording(false);}},Math.max(0,s.limit-s.elapsed));
}
function createDraftPlayer(target,blob,mime,valid,fallback){
 const showFallback=()=>{if(typeof fallback==='function')fallback();else target.replaceChildren(node('small',fallback));};
 target.hidden=false;target.replaceChildren(node('small',uiText('Проверяем воспроизведение…')));
 const media=node(mime.startsWith('video/')?'video':'audio',undefined,'record-preview-player');
 if(typeof media.canPlayType!=='function'||!media.canPlayType(mime)){showFallback();return null;}
 let url;try{url=URL.createObjectURL(blob);}catch{showFallback();return null;}
 const handle={media,url,timer:null,released:false};media.controls=true;media.playsInline=true;media.preload='auto';media.hidden=true;
 function unavailable(){if(handle.released)return;releasePreview(handle);if(valid())showFallback();}
 media.addEventListener('canplay',()=>{if(!valid()||handle.released)return;clearTimeout(handle.timer);media.hidden=false;target.replaceChildren(media);},{once:true});
 media.addEventListener('error',unavailable,{once:true});target.append(media);handle.timer=setTimeout(unavailable,2200);media.src=url;
 return handle;
}
function pausedPreviewFallback(s,target,message){
 target.replaceChildren(node('small',message+uiText(' После завершения продолжить эту запись нельзя.')),btn(uiText('Завершить для прослушивания'),()=>{if(liveRecord(s)&&s.recorder.state==='paused')finishInlineRecording(false);},'secondary'));
}
async function previewPausedRecording(s){
 if(!liveRecord(s)||s.recorder.state!=='paused'||s.stopping)return;
 clearPausedPreview(s);const serial=s.previewGeneration,target=$('record-pause-preview');target.hidden=false;target.replaceChildren(node('small',uiText('Готовим предпросмотр…')));
 const chunks=s.chunks.slice(),valid=()=>liveRecord(s)&&s.previewGeneration===serial&&s.recorder.state==='paused'&&!s.stopping;
 if(!chunks.length){pausedPreviewFallback(s,target,uiText('Предпросмотр пока недоступен. Можно продолжить запись.'));return;}
 let mime;try{mime=await recordedMime(s.mode,s.recorder.mimeType,chunks);}catch{mime=null;}
 if(!valid())return;
 if(!mime){pausedPreviewFallback(s,target,uiText('Этот формат пока нельзя прослушать до завершения записи.'));return;}
 s.previewPlayer=createDraftPlayer(target,new Blob(chunks,{type:mime}),mime,valid,()=>pausedPreviewFallback(s,target,uiText('Предпросмотр этого формата до завершения записи недоступен. Можно продолжить или отправить.')));
}
function toggleRecordPause(){
 const s=inlineRecord,r=s?.recorder;if(!s||!liveRecord(s)||s.stopping||!r)return;
 try{
  if(r.state==='recording'){
   r.pause();stopRecordClock(s);stopWave(s);$('record-preview').hidden=true;$('composer').classList.add('record-paused');$('record-timer').textContent=formatRecordTime(s.elapsed);
   inlineStatus(uiText('Пауза: запись остановлена, микрофон остаётся подключён. Продолжи или отправь.'),{pause:true,send:true,paused:true});
   $('record-pause-preview').hidden=false;$('record-pause-preview').replaceChildren(node('small',uiText('Готовим предпросмотр…')));
   // requestData flushes available chunks without ending the recording; some browsers only make the final container playable.
   try{r.requestData?.();}catch{}
   s.previewFlush=setTimeout(()=>void previewPausedRecording(s),500);
  }else if(r.state==='paused'){
   clearPausedPreview(s);r.resume();if(s.mode==='video'&&s.canvas)$('record-preview').hidden=false;$('composer').classList.remove('record-paused');inlineStatus(uiText('Записываем…'),{pause:true,send:true});
   try{s.audioContext?.resume?.()?.catch(()=>waveFallback(s));}catch{waveFallback(s);}
   drawLiveWave(s);startRecordClock(s);
  }
 }catch(e){toast(e.message||uiText('Не удалось поставить запись на паузу. Можно отправить или удалить её.'));}
}
async function squareVideoStream(s){const raw=s.rawStream,video=node('video',undefined,'record-source');s.video=video;video.srcObject=raw;video.muted=true;video.playsInline=true;video.autoplay=true;document.body.append(video);await video.play();if(s.cancelled||inlineRecord!==s)throw Error(uiText('Запись отменена'));if(!video.videoWidth||!video.videoHeight)throw Error(uiText('Камера ещё не готова. Попробуй записать снова.'));const canvas=node('canvas',undefined,'record-video-canvas');s.canvas=canvas;canvas.width=canvas.height=360;const ctx=canvas.getContext('2d');if(!ctx||typeof canvas.captureStream!=='function')throw Error(uiText('Круглое видео не поддерживается этим браузером'));const draw=()=>{if(s.cancelled||inlineRecord!==s)return;const side=Math.min(video.videoWidth,video.videoHeight);if(side>0){ctx.save();ctx.fillStyle='#000';ctx.fillRect(0,0,360,360);ctx.beginPath();ctx.arc(180,180,180,0,Math.PI*2);ctx.clip();ctx.translate(360,0);ctx.scale(-1,1);ctx.drawImage(video,(video.videoWidth-side)/2,(video.videoHeight-side)/2,side,side,0,0,360,360);ctx.restore();}s.frame=requestAnimationFrame(draw);};draw();$('record-preview').replaceChildren(canvas);$('record-preview').hidden=false;const cropped=canvas.captureStream(20);for(const track of raw.getAudioTracks())cropped.addTrack(track);return cropped;}
async function recordedMime(mode,declared,chunks){
 const expected=mode==='video'?'video/':'audio/',raw=new Uint8Array(await new Blob(chunks).arrayBuffer());
 const alternatives=mode==='video'?['video/mp4','video/webm']:['audio/mp4','audio/webm','audio/ogg','audio/wav','audio/mpeg'];
 const candidates=[safeMediaMime(declared),safeMediaMime(chunks[0]?.type),...alternatives];
 for(const mime of new Set(candidates))if(mime.startsWith(expected)&&mediaActualMime(mime,raw)===mime)return mime;
 return null;
}
function renderRecordDraft(){
 clearDraftPlayer();const area=$('record-draft'),draft=recordDrafts.get(active);area.replaceChildren();
 if(inlineRecord){area.hidden=true;return;}
 if(recordUpload?.contact===active&&recordUpload.key===key&&recordUpload.epoch===recordOwnerEpoch){area.hidden=true;inlineStatus(recordUpload.progress,{remove:false});$('composer').classList.add('record-upload');$('record-wave').hidden=true;$('record-wave-fallback').hidden=true;return;}
 if($('composer').classList.contains('recording'))idleRecordPanel();
 area.hidden=!draft||draft.key!==key||draft.epoch!==recordOwnerEpoch;if(area.hidden)return;
 const detail=node('div',undefined,'record-draft-text');detail.append(node('strong',draft.attempted?uiText('Запись не отправлена'):uiText('Запись готова')),node('small',draft.error+' · '+mediaSize(draft.file.size)+uiText(' · хранится до перезагрузки')));
 const preview=node('div',undefined,'record-draft-preview');const controls=node('div',undefined,'record-draft-buttons');
 if(!draft.unsupported)controls.append(btn(draft.attempted?uiText('Повторить'):uiText('Отправить'),()=>sendInlineRecorded(draft.file,draft.contact,draft.key,draft.messageId),'primary'));controls.append(btn(uiText('Сохранить'),()=>saveRecordDraft(draft)),btn(uiText('Удалить'),()=>discardRecordDraft(draft),'danger'));
 area.append(detail,preview,controls);
 if(!draft.unsupported)draftPlayer=createDraftPlayer(preview,draft.file,draft.file.type,()=>recordDrafts.get(active)===draft&&key===draft.key&&recordUpload?.contact!==draft.contact&&!inlineRecord,uiText('Предпросмотр не поддерживается. Можно сохранить файл.'));
}
async function discardRecordDraft(draft){
 if(key!==draft.key||recordOwnerEpoch!==draft.epoch||recordDrafts.get(draft.contact)!==draft)return;
 if(mediaUploadBusy||recordUpload?.contact===draft.contact)throw Error(uiText('Дождись окончания текущей попытки'));
 // Match ordinary attachment cancellation: retain stable local bytes/ID until
 // the explicit server cancellation succeeds; a completed message is not retracted.
 mediaUploadBusy=true;
 try{
  if(draft.attempted){const result=await mediaJson('media-cancel',{contact:draft.contact,id:draft.messageId},draft.key);if(result.complete)toast(uiText('Запись уже сохранена и останется в чате'));}
  if(key!==draft.key||recordOwnerEpoch!==draft.epoch||recordDrafts.get(draft.contact)!==draft)return;
  recordDrafts.delete(draft.contact);clearRecordDownloads();renderRecordDraft();
 }finally{mediaUploadBusy=false;}
}
async function sendInlineRecorded(file,contact,sessionKey,messageId=id()){
 if(key!==sessionKey||active!==contact||inlineRecord)return;if(recordUpload||mediaUploadBusy){toast(uiText('Дождись отправки предыдущего вложения'));return;}
 const upload={contact,key:sessionKey,epoch:recordOwnerEpoch,discarded:false,progress:uiText('Отправляем…')};recordUpload=upload;
 const stored={file,contact,key:sessionKey,epoch:upload.epoch,messageId,attempted:true,error:uiText('Отправляем…')};recordDrafts.set(contact,stored);
 inlineStatus(upload.progress,{remove:false});$('composer').classList.add('record-upload');$('record-wave').hidden=true;$('record-wave-fallback').hidden=true;
 const progress={set textContent(value){upload.progress=value;if(recordUpload===upload&&key===upload.key&&active===contact)$('record-hint').textContent=value;},get textContent(){return upload.progress;}};
 try{await sendMediaFile(file,contact,progress,messageId);if(recordDrafts.get(contact)===stored)recordDrafts.delete(contact);}
 catch(e){if(key===sessionKey&&recordOwnerEpoch===upload.epoch&&!upload.discarded){stored.error=recordUploadMessage(e);recordDrafts.set(contact,stored);toast(stored.error);}}
 finally{if(recordUpload===upload){recordUpload=null;resetInlineStatus();}}
}
function finishInlineRecording(send){
 const s=inlineRecord,r=s?.recorder;if(!s||!liveRecord(s)||s.stopping||!r)return;
 s.action=send?'send':'draft';s.stopping=true;stopRecordClock(s);stopWave(s);clearPausedPreview(s);inlineStatus(uiText('Завершаем запись…'),{remove:true});
 try{if(r.state!=='inactive')r.stop();}catch(e){cancelInlineRecording();toast(e.message||uiText('Не удалось завершить запись'));return;}
 // A browser that never emits stop hasn't supplied a safely finalized container.
 if(liveRecord(s))s.stopTimeout=setTimeout(()=>{if(liveRecord(s)){cancelInlineRecording();toast(uiText('Запись не завершилась. Попробуй снова.'));}},5000);
}
async function finalizeInlineRecording(s){
 if(!liveRecord(s)||s.finalizing)return;s.finalizing=true;cleanupInlineSession(s);
 if(s.overflow){inlineRecord=null;resetInlineStatus();toast(uiText('Запись превышает 4 МБ и не может быть отправлена. Запиши более короткое сообщение.'));return;}
 if(!s.chunks.length||!s.bytes||s.bytes>mediaMax){inlineRecord=null;resetInlineStatus();toast(uiText('Не удалось получить данные записи.'));return;}
 const mime=await recordedMime(s.mode,s.recorder.mimeType,s.chunks);if(!liveRecord(s))return;
 if(!mime){
  const file=new File(s.chunks,(s.mode==='video'?'circle-':'voice-')+s.created+'.bin',{type:'application/octet-stream'});s.chunks.length=0;
  recordDrafts.set(s.contact,{file,contact:s.contact,key:s.key,epoch:s.epoch,messageId:s.messageId,attempted:false,unsupported:true,error:uiText('Неизвестный формат: отправить нельзя, но файл можно сохранить')});
  inlineRecord=null;resetInlineStatus();return;
 }
 const ext=mime==='video/mp4'?'mp4':mime==='video/webm'?'webm':mime==='audio/mp4'?'m4a':mime==='audio/ogg'?'ogg':mime==='audio/webm'?'webm':mime==='audio/wav'?'wav':'audio';
 const file=new File(s.chunks,(s.mode==='video'?'circle-':'voice-')+s.created+'.'+ext,{type:mime});s.chunks.length=0;
 const draft={file,contact:s.contact,key:s.key,epoch:s.epoch,messageId:s.messageId,attempted:false,error:s.stopHint||uiText('Прослушай или отправь')};
 recordDrafts.set(s.contact,draft);inlineRecord=null;resetInlineStatus();if(s.action==='send')void sendInlineRecorded(file,s.contact,s.key,s.messageId);
}
async function beginInlineRecording(){
 if(inlineRecord||recordUpload||mediaUploadBusy||document.hidden)return;
 if(typeof currentCall!=='undefined'&&currentCall){toast(uiText('Звонок уже идёт'));return;}
 if(recordDrafts.has(active)||recordDrafts.size>=4){toast(uiText('Сначала отправь, сохрани или удали предыдущую запись'));return;}
 const c=contacts.find(x=>x.id===active);if(!c?.peer||c.archived){toast(uiText('Открой нужный чат'));return;}if(c.e2ee_secure){toast(uiText('В защищённом чате вложения пока недоступны'));return;}
 if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){toast(uiText('Запись не поддерживается в этом браузере'));return;}
 const s={contact:active,key,epoch:recordOwnerEpoch,mode:recordingMode,created:Date.now(),messageId:id(),cancelled:false,stopping:false,finalizing:false,overflow:false,action:'draft',stopHint:'',rawStream:null,stream:null,recorder:null,clock:null,cap:null,frame:null,video:null,canvas:null,elapsed:0,runSince:null,limit:recordingMode==='video'?30000:120000,chunks:[],bytes:0,audioContext:null,waveFrame:null,previewGeneration:0};
 inlineRecord=s;inlineStatus(s.mode==='audio'?uiText('Подключаем микрофон…'):uiText('Подключаем камеру…'));$('record-timer').textContent='0:00,00';$('record-wave').hidden=false;$('record-wave-fallback').hidden=true;
 // Call getUserMedia synchronously from the trusted release/keyboard gesture; complete local protection checks before starting MediaRecorder.
 createWaveContext(s);
 try{
  const permission=requestRecordingStream(s.mode==='video'?{video:{facingMode:'user',width:{ideal:480},height:{ideal:480},aspectRatio:{ideal:1},frameRate:{ideal:20,max:24}},audio:true}:{audio:true});
  const capture=Promise.resolve(permission).then(raw=>{if(!liveRecord(s)){stopTracks(raw);throw Error(uiText('Запись отменена'));}s.rawStream=raw;return raw;});
  await Promise.all([capture,Promise.resolve().then(()=>checkMediaAllowed(s.contact,s.key)).catch(e=>{throw Object.assign(Error(recordProtectionMessage(e)),{recordProtectionFailure:true});})]);if(!liveRecord(s))return;if(document.hidden){cancelInlineRecording();return;}
  s.stream=s.mode==='video'?await squareVideoStream(s):s.rawStream;if(!liveRecord(s)){cleanupInlineSession(s);return;}
  const types=s.mode==='video'?['video/mp4','video/webm;codecs=vp8,opus','video/webm']:['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus'];const supported=types.find(m=>MediaRecorder.isTypeSupported?.(m)),opts=s.mode==='video'?{videoBitsPerSecond:350000,audioBitsPerSecond:48000}:{audioBitsPerSecond:64000};
  if(supported)opts.mimeType=supported;let recorder;try{recorder=new MediaRecorder(s.stream,opts);}catch{recorder=supported?new MediaRecorder(s.stream,{mimeType:supported}):new MediaRecorder(s.stream);}s.recorder=recorder;
  recorder.ondataavailable=e=>{
   if(!liveRecord(s)||s.overflow)return;
   if(e.data?.size){if(s.bytes+e.data.size>mediaMax){s.overflow=true;s.chunks.length=0;finishInlineRecording(false);return;}s.chunks.push(e.data);s.bytes+=e.data.size;}
   if(s.bytes===mediaMax&&!s.stopping){s.stopHint=uiText('Достигнут предел 4 МБ. Проверь и отправь запись.');finishInlineRecording(false);return;}
   if(recorder.state==='paused'&&!s.stopping)void previewPausedRecording(s);
  };
  recorder.onerror=()=>{if(liveRecord(s)){s.stopHint=uiText('Запись прервана. Проверь файл перед отправкой.');s.action='draft';finishInlineRecording(false);}};
  recorder.onstop=()=>{void finalizeInlineRecording(s).catch(e=>{if(liveRecord(s)){cancelInlineRecording();toast(e.message||uiText('Не удалось завершить запись'));}});};
  for(const track of s.rawStream.getTracks())track.addEventListener?.('ended',()=>{if(liveRecord(s)&&!s.stopping){s.stopHint=uiText('Запись прервана. Проверь файл перед отправкой.');finishInlineRecording(false);}});
  recorder.start(250);inlineStatus(uiText('Записываем…'),{pause:typeof recorder.pause==='function'&&typeof recorder.resume==='function',send:true});startRecordClock(s);connectWave(s);
 }catch(e){if(liveRecord(s)){const message=recordStartMessage(e);cancelInlineRecording();if(message)toast(message);}else cleanupInlineSession(s);}
}
// Perform activation on the trusted pointer release itself: a browser may omit
// click after a long touch. The hold timer is visual only, never recording.
// Native keyboard/assistive click remains supported; duplicate pointer click is ignored.
function wireRecordGesture(button){
 const holdMs=400,moveLimit=12;let press=null,timer=null,lastPointerAt=-Infinity,keyboardIntent=false;
 const clearArm=()=>{clearTimeout(timer);timer=null;delete button.dataset.recordHold;};
 const cancel=()=>{if(press)lastPointerAt=recordNow();clearArm();press=null;keyboardIntent=false;};
 const same=p=>p&&p.contact===active&&p.key===key&&p.epoch===recordOwnerEpoch&&p.mode===recordingMode;
 const idle=()=>!button.disabled&&!document.hidden&&!inlineRecord&&!recordUpload&&!mediaUploadBusy;
 button.addEventListener('pointerdown',e=>{
  if(!e.isTrusted||e.isPrimary===false||e.button!==0||!idle()){cancel();return;}
  cancel();lastPointerAt=recordNow();press={id:e.pointerId,x:e.clientX,y:e.clientY,at:recordNow(),contact:active,key,epoch:recordOwnerEpoch,mode:recordingMode,moved:false};
  const p=press;timer=setTimeout(()=>{timer=null;if(press===p&&!p.moved&&same(p)&&idle())button.dataset.recordHold='armed';},holdMs);
  try{button.setPointerCapture?.(e.pointerId);}catch{}
 });
 button.addEventListener('pointermove',e=>{if(press?.id===e.pointerId&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>moveLimit){press.moved=true;clearArm();}});
 button.addEventListener('pointerup',e=>{
  if(!e.isTrusted||!press||press.id!==e.pointerId)return;
  const p=press;press=null;lastPointerAt=recordNow();clearArm();
  if(p.moved||Math.hypot(e.clientX-p.x,e.clientY-p.y)>moveLimit||!same(p)||!idle())return;
  clearRecordSelection([button,$('record-status'),$('record-preview')]);
  if(recordNow()-p.at>=holdMs)void beginInlineRecording();else toggleRecordMode();
 });
 button.addEventListener('pointercancel',cancel);
 button.addEventListener('lostpointercapture',()=>{if(press)cancel();});
 button.addEventListener('contextmenu',e=>{if(press||recordNow()-lastPointerAt<700)e.preventDefault();});
 button.addEventListener('keydown',e=>{
  if(!e.isTrusted||e.repeat||!['Enter',' '].includes(e.key)||!idle())return;
  if(e.key==='Enter'&&e.shiftKey){e.preventDefault();cancel();toggleRecordMode();}
  else if(!e.shiftKey){cancel();keyboardIntent=true;}
 });
 button.addEventListener('click',e=>{
  if(!e.isTrusted||!idle()){cancel();return;}
  const keyboard=keyboardIntent;keyboardIntent=false;clearArm();
  // Native keyboard or assistive-technology activation remains a direct
  // recording action; Shift+Enter switches the visible format.
  if(e.detail===0&&!e.shiftKey&&!e.pointerType&&(keyboard||recordNow()-lastPointerAt>700))void beginInlineRecording();
 });
 window.addEventListener('blur',cancel);window.addEventListener('pagehide',cancel);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();});
}
for(const control of [$('voice-record'),$('record-status'),$('record-preview')])guardRecordSelection(control,()=>!!inlineRecord);
document.addEventListener('selectionchange',suppressLateRecordSelection);
wireRecordGesture($('voice-record'));
$('record-delete').textContent=uiText('Отмена');$('record-delete').addEventListener('click',cancelInlineRecording);
$('record-pause').addEventListener('click',toggleRecordPause);
$('record-send').replaceChildren(recordIcon('send'));$('record-send').addEventListener('click',()=>finishInlineRecording(true));
document.addEventListener('visibilitychange',()=>{if(document.hidden&&inlineRecord?.recorder)cancelInlineRecording();else if(document.hidden)clearDraftPlayer();else if(!inlineRecord)renderRecordDraft();});
window.addEventListener('online',()=>retryInlinePreviews());
window.addEventListener('pageshow',()=>scheduleInlinePreviewDrain());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)scheduleInlinePreviewDrain();});
window.addEventListener('pagehide',()=>{cancelInlineRecording();clearDraftPlayer();clearInlineRecordedPlayers();});
window.addEventListener('pagehide',()=>{mediaChosenContact=null;closeMediaViewIfOpen();for(const draft of mediaUploadDrafts.values())stopMediaDraftAttempt(draft);});
paintRecordMode();
// Recess existing action geometry once; avoid cloned composer SVGs and provider logos.
for(const id of ['chat-call-audio','chat-call-video','chat-search-toggle','clear-search','chat-search-close']){
 const svg=$(id)?.querySelector('svg');if(typeof profileRecessIcon==='function'&&svg?.getAttribute?.('viewBox')==='0 0 24 24'&&!svg.querySelector('defs')){if(id==='chat-call-audio'||id==='chat-call-video'||id==='chat-search-toggle')svg.replaceWith(profileRecessIcon(id==='chat-call-audio'?'phone':id==='chat-call-video'?'video':'search'));else profileRecessIcon(null,svg);}
}

$('modal').addEventListener('cancel',e=>{e.preventDefault();modalBack();});$('modal').addEventListener('close',()=>{if(!$('modal').open){syncChatPresentation([],true);clearModalHistory();cleanupMediaModal();$('modal-body').replaceChildren();}});
const attachmentDraftArea=node('div',undefined,'media-upload-draft');attachmentDraftArea.id='media-upload-draft';attachmentDraftArea.hidden=true;attachmentDraftArea.setAttribute('role','status');$('composer').append(attachmentDraftArea);
$('attach-media').onclick=()=>{if(mediaUploadDrafts.has(active)){toast(uiText('Сначала отправь или удали предыдущий черновик'));return;}if(!active||contacts.find(c=>c.id===active)?.e2ee_secure){toast(uiText('В защищённом чате вложения пока недоступны'));return;}if(mediaUploadBusy||busy||inlineRecord){toast(uiText('Дождись текущей попытки'));return;}const contact=active,sessionKey=key;openAttachmentPicker($('attach-media'),$('media-file'),{current:()=>active===contact&&key===sessionKey&&!mediaUploadBusy&&!mediaUploadDrafts.has(contact),onPick:()=>{mediaChosenContact={contact,sessionKey};}});};
$('media-file').onchange=()=>{const file=$('media-file').files?.[0],choice=mediaChosenContact;$('media-file').value='';mediaChosenContact=null;if(file&&choice&&choice.sessionKey===key&&choice.contact===active)showMediaPreview(file,choice.contact).catch(e=>toast(e.message));};
// Standard Unicode emoji stay plain text. U+FFFC is an object replacement
// character, never an actual sticker image. Only explicitly pasted files can
// be offered as attachments: do not load HTML/data/remote URLs from clipboard.
const composerObjectHint='Стикер не передался как изображение. Вставь скопированную картинку или сохрани её и прикрепи через скрепку. Удали значок-заглушку из текста.';
const composerHasObject=value=>typeof value==='string'&&value.includes('\uFFFC');
const clipboardImageFormats=Object.freeze({'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif','image/heic':'heic','image/heif':'heif'});
function clipboardImageType(file,hint=''){
 const normalize=x=>String(x||'').toLowerCase().split(';')[0].trim().replace(/^image\/jpg$/,'image/jpeg');
 const declared=normalize(file?.type),offered=normalize(hint);
 if(Object.hasOwn(clipboardImageFormats,declared))return declared;
 if(declared&&declared!=='application/octet-stream')return null;
 if(Object.hasOwn(clipboardImageFormats,offered))return offered;
 const ext=String(file?.name||'').toLowerCase().match(/\.([a-z]+)$/)?.[1];
 return Object.keys(clipboardImageFormats).find(m=>clipboardImageFormats[m]===ext||m==='image/jpeg'&&ext==='jpeg')||null;
}
function pastedImageCandidate(transfer){
 let unsupported=false;
 const candidates=[];
 const add=(file,hint='')=>{
  const type=clipboardImageType(file,hint);
  if(!file||typeof file.slice!=='function'||!Number.isSafeInteger(file.size)||file.size<=0||!type){if(type||String(file?.type||hint).toLowerCase().startsWith('image/'))unsupported=true;return;}
  candidates.push({file,type});
 };
 for(const file of Array.from(transfer?.files||[]))add(file);
 if(!candidates.length){for(const item of Array.from(transfer?.items||[])){if(item?.kind!=='file')continue;let file;try{file=item.getAsFile();}catch{}add(file,item.type);}}
 return {candidates,unsupported};
}
function handleComposerImagePaste(event){
 const transfer=event.clipboardData;if(!transfer||event.defaultPrevented)return;
 let text='';try{text=transfer.getData('text/plain')||'';}catch{}
 const {candidates,unsupported}=pastedImageCandidate(transfer);
 if(candidates.length){
  event.preventDefault();
  if(candidates.length!==1){toast(uiText('Можно вставить одну картинку за раз.'));return;}
  const {file:original,type}=candidates[0],contact=active,c=contacts.find(x=>x.id===contact);
  if(!key||!c?.peer||c.archived||$('composer').hidden||inlineRecord||recordUpload?.contact===contact){toast(uiText('Открой обычный чат и заверши запись перед вставкой фото.'));return;}
  if(c.e2ee_secure){toast(uiText('В защищённом чате вложения пока недоступны'));return;}
  if(original.size>photoSourceMax){toast(uiText('Картинка слишком большая. Выбери файл до 4 МБ.'));return;}
  // Some platforms omit the MIME/name on the File while reporting image type
  // on the DataTransferItem. Supply a bounded, canonical type; actual bytes
  // are checked by the preview path before retaining a draft.
  const file=original.type===type&&original.name?original:new File([original],original.name||('Изображение.'+clipboardImageFormats[type]),{type,lastModified:original.lastModified});
  if(text.replace(/\uFFFC/g,'').trim()&&text.trim()!==original.name)toast(uiText('Картинка открывается отдельно. Текст из буфера вставь отдельно, черновик сохранён.'));
  void showMediaPreview(file,contact,{pastedImageType:type}).catch(e=>toast(e.message));return;
 }
 const types=Array.from(transfer.types||[]),advertisedImage=types.some(t=>/^(?:files|image\/)|adaptive.?glyph/i.test(t));
 let richImage=false;
 if(!text.trim()&&types.includes('text/html')){try{richImage=/<(?:img|picture)\b|apple-adaptive-glyph/i.test(String(transfer.getData('text/html')||'').slice(0,4096));}catch{}}
 if((unsupported||advertisedImage||richImage)&&(!text.trim()||composerHasObject(text))){event.preventDefault();toast(uiText('Браузер не передал картинку в поддерживаемом формате. Прикрепи JPG, PNG или WebP через скрепку.'));return;}
 if(composerHasObject(text)&&!text.replace(/\uFFFC/g,'').trim()){event.preventDefault();toast(uiText(composerObjectHint));}
 // In all ordinary text cases, leave native paste, ZWJ, modifiers, and caret untouched.
}
let composerObjectNotified=false;
$('message').addEventListener('paste',handleComposerImagePaste);
$('message').addEventListener('input',()=>{
 const hasObject=composerHasObject($('message').value);
 if(hasObject&&!composerObjectNotified)toast(uiText(composerObjectHint));
 composerObjectNotified=hasObject;
});

// Inline @GPT: explicit mention, current chat only, selected photos opt-in.
const gptInlineArea=node('div',undefined,'gpt-inline-area'),gptInlineNotice=node('small','', 'gpt-inline-notice'),gptInlineButtons=node('div',undefined,'gpt-inline-buttons'),gptInlinePhotos=node('div',undefined,'gpt-inline-photos'),gptInlineStatus=node('small','', 'gpt-inline-status');
gptInlineArea.hidden=true;gptInlineStatus.hidden=true;gptInlineStatus.setAttribute('role','status');gptInlineArea.append(gptInlineNotice,gptInlineButtons,gptInlinePhotos);$('composer').before(gptInlineArea,gptInlineStatus);
let gptInlineDraft=null,gptInlineTimer=null,gptInlineRun=null,gptStatusContact=null,gptStatusSession=null;
const inlineGptMaxPhotos=3,inlineGptMaxBytes=4*1024*1024;
function latestPhotoPrompt(prompt){return /последн[а-яё]*\s+(?:фото|сним[а-яё]*|картин[а-яё]*)|(?:фото|сним[а-яё]*|картин[а-яё]*)\s+последн[а-яё]*|\b(?:last|latest|most recent)\s+(?:photo|image|picture)\b/iu.test(prompt);}
function gptPhotoAllowed(m){return validMediaDescriptor(m)&&/^[a-f0-9]{32}$/.test(m.id)&&['image/png','image/jpeg'].includes(m.media.mime)&&m.media.size<=inlineGptMaxBytes;}
function inlineDraftCurrent(d){return d===gptInlineDraft&&d.sessionKey===key&&d.contact===active&&d.tag===currentChatTag(active)&&providerFor($('message').value.trim())===d.provider;}
function revokeInlineGptPhotos(d){d?.controller?.abort();for(const item of d?.items||[])URL.revokeObjectURL(item.url);if(d){d.items=[];d.loading=false;}}
function clearInlineGptDraft(){clearTimeout(gptInlineTimer);gptInlineTimer=null;revokeInlineGptPhotos(gptInlineDraft);gptInlineDraft=null;gptInlinePhotos.replaceChildren();gptInlineArea.hidden=true;}
function clearInlineGptSession(){clearInlineGptDraft();gptInlineRun?.controller.abort();gptInlineStatus.textContent='';gptInlineStatus.hidden=true;gptStatusContact=gptStatusSession=null;}
function currentInlineGptDraft(){
 if(gptInlineDraft&&!inlineDraftCurrent(gptInlineDraft))clearInlineGptDraft();
 if(!gptInlineDraft&&active&&providerFor($('message').value.trim())&&currentChatTag(active)!==null)gptInlineDraft={provider:providerFor($('message').value.trim()),contact:active,sessionKey:key,tag:currentChatTag(active),items:[],loading:false,controller:null,autoTried:false,manual:false,error:''};
 return gptInlineDraft;
}
function setInlineGptStatus(contact,session,text){gptStatusContact=contact;gptStatusSession=session;gptInlineStatus.textContent=text;gptInlineStatus.hidden=active!==contact||key!==session||!text;}
function renderInlineGptTools(auto=true){
 const hasAgent=!!providerFor($('message').value.trim())&&!!contacts.find(c=>c.id===active&&c.peer&&!c.archived);
 if(!hasAgent){clearInlineGptDraft();gptInlineArea.hidden=true;}
 else{
  const d=currentInlineGptDraft();if(!d)return;
  gptInlineArea.hidden=false;const isGpt=d.provider==='gpt',service=agentInfo[d.provider].service||agentInfo[d.provider].name;for(const button of gptPhotoButtons)button.hidden=!isGpt;const protectedChat=!!contacts.find(c=>c.id===d.contact)?.e2ee_secure;
  const n=d.items.length,x=d.items.reduce((sum,item)=>sum+item.m.media.size,0);
  gptInlineNotice.textContent=n?uiText('Отправить GPT: ')+n+uiText(' фото · ')+mediaSize(x)+uiText('. OpenAI получит только их и вопрос; фото могут содержать метаданные. Расходуется API. Ответ появится в этом чате.'):protectedChat?service+uiText(' получит только твой вопрос, без истории защищённого чата. Расходуется API. Ответ появится в этом чате.'):service+uiText(' получит вопрос и до 12 текстовых сообщений этого чата, без других чатов. Расходуется API. Ответ появится в этом чате.');
  gptInlinePhotos.replaceChildren();if(d.loading)gptInlinePhotos.append(node('small',uiText('Подготавливаем фото…')));
  for(const item of d.items){const card=node('div',undefined,'gpt-inline-thumb'),remove=btn('×',()=>{if(!inlineDraftCurrent(d))return;d.manual=true;URL.revokeObjectURL(item.url);d.items=d.items.filter(x=>x!==item);renderInlineGptTools(false);},'secondary');remove.setAttribute('aria-label',uiText('Убрать фото ')+safeMediaName(item.m.media.name));remove.title=uiText('Убрать фото ')+safeMediaName(item.m.media.name);if(typeof deepActionGlyph==='function')deepActionGlyph(remove,'close');card.append(item.image,remove);gptInlinePhotos.append(card);}
  if(d.error)gptInlinePhotos.append(node('small',d.error,'gpt-inline-error'));
  if(isGpt&&auto&&!d.loading&&!d.items.length&&!d.autoTried&&!d.manual&&!protectedChat&&latestPhotoPrompt(gptPrompt($('message').value))){clearTimeout(gptInlineTimer);gptInlineTimer=setTimeout(()=>{if(inlineDraftCurrent(d)&&latestPhotoPrompt(gptPrompt($('message').value))&&!d.autoTried&&!d.manual)void chooseInlineGptLatest(d,true);},350);}
 }
 gptInlineStatus.hidden=gptStatusContact!==active||gptStatusSession!==key||!gptInlineStatus.textContent;
}
async function getInlineGptPhotoList(d){
 if(!inlineDraftCurrent(d)||d.provider!=='gpt')throw Error(uiText('Фото доступны только GPT'));
 if(await e2eeRequiresProtection(d.contact))throw Error(uiText('Фото защищённого чата нельзя передать в OpenAI'));
 if(!inlineDraftCurrent(d))throw Error(uiText('Чат или сеанс изменился'));
 const found=await api('gpt-photos?contact='+encodeURIComponent(d.contact));
 if(!inlineDraftCurrent(d))throw Error(uiText('Чат или сеанс изменился'));
 if(!Array.isArray(found.photos)||found.maxPhotos!==inlineGptMaxPhotos||found.maxBytes!==inlineGptMaxBytes)throw Error(uiText('Обнови сервер для анализа фото'));
 return {photos:found.photos.filter(gptPhotoAllowed),more:!!found.more};
}
async function setInlineGptPhotos(d,photos){
 if(!inlineDraftCurrent(d))return;
 if(photos.length>inlineGptMaxPhotos||photos.reduce((sum,m)=>sum+m.media.size,0)>inlineGptMaxBytes){d.error=uiText('Выбери не более трёх фото суммарно до 4 МБ');renderInlineGptTools(false);return;}
 if(photos.some(m=>!gptPhotoAllowed(m))||new Set(photos.map(m=>m.id)).size!==photos.length)throw Error(uiText('Некорректные фото'));
 revokeInlineGptPhotos(d);const controller=new AbortController();d.controller=controller;d.loading=true;d.error='';renderInlineGptTools(false);
 const current=()=>inlineDraftCurrent(d)&&d.controller===controller&&!controller.signal.aborted;
 try{
  for(const m of photos){
   if(!current())return;const verified=await fetchVerifiedMedia(d.contact,m,d.sessionKey,controller.signal);if(!current())return;
   if(verified.mime!==m.media.mime)throw Error(uiText('Формат фото не совпадает'));
   const url=URL.createObjectURL(verified.blob),img=node('img');img.alt=uiText('Выбранное фото: ')+safeMediaName(m.media.name);
   try{
    const loaded=new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error(uiText('Браузер не смог показать фото')));});loaded.catch(()=>{});img.src=url;let timer;
    try{await Promise.race([typeof img.decode==='function'?img.decode():loaded,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(uiText('Не удалось показать фото вовремя'))),8000);})]);}finally{clearTimeout(timer);}
    if(!current()){URL.revokeObjectURL(url);return;}d.items.push({m,url,image:img});
   }catch(e){URL.revokeObjectURL(url);throw e;}
  }
 }catch(e){if(current()){revokeInlineGptPhotos(d);d.error=e.message||uiText('Не удалось загрузить фото');}}
 finally{if(inlineDraftCurrent(d)&&d.controller===controller){d.loading=false;renderInlineGptTools(false);}}
}
async function chooseInlineGptLatest(d=currentInlineGptDraft(),automatic=false){
 if(!d||!inlineDraftCurrent(d)||d.loading)return;
 d.autoTried=true;if(!automatic)d.manual=true;revokeInlineGptPhotos(d);d.loading=true;d.error='';renderInlineGptTools(false);
 try{
  const found=await getInlineGptPhotoList(d);if(!inlineDraftCurrent(d))return;d.loading=false;
  if(!found.photos.length){d.error=uiText('В этом чате нет доступных PNG/JPEG для анализа');renderInlineGptTools(false);return;}
  await setInlineGptPhotos(d,[found.photos[0]]);
 }catch(e){if(inlineDraftCurrent(d)){d.loading=false;d.error=e.message;renderInlineGptTools(false);}}
}
async function chooseInlineGptPhotos(){
 const d=currentInlineGptDraft();if(!d||d.loading)return;d.manual=true;d.autoTried=true;d.loading=true;renderInlineGptTools(false);
 try{
  const found=await getInlineGptPhotoList(d);if(!inlineDraftCurrent(d))return;
  if(!found.photos.length){d.error=uiText('В этом чате нет доступных PNG/JPEG для анализа');return;}
  const list=node('div'),selected=new Set(d.items.map(x=>x.m.id)),count=node('small','');
  const summary=()=>{const list=found.photos.filter(m=>selected.has(m.id)),size=list.reduce((sum,m)=>sum+m.media.size,0);count.textContent=list.length+uiText(' фото · ')+(size?mediaSize(size):uiText('0 КБ'))+uiText(' из 4 МБ');return {list,size};};
  for(const m of found.photos){const input=node('input');input.type='checkbox';input.checked=selected.has(m.id);const label=node('label',undefined,'gpt-photo-option');label.append(input,node('span',safeMediaName(m.media.name)+' · '+mediaSize(m.media.size)+' · '+new Date(m.created).toLocaleString(uiLocale())));input.onchange=()=>{if(input.checked)selected.add(m.id);else selected.delete(m.id);const x=summary();if(x.list.length>inlineGptMaxPhotos||x.size>inlineGptMaxBytes){selected.delete(m.id);input.checked=false;summary();toast(uiText('Не более трёх фото, всего до 4 МБ'));}};list.append(label);}
  modal(uiText('Выбрать фото для GPT'),node('small',uiText('Последние ')+found.photos.length+uiText(' доступных PNG/JPEG этого чата')+(found.more?uiText(' (есть более старые)'):'')+uiText('. Выбранное будет показано перед отправкой.')),list,count,btn(uiText('Готово'),async()=>{const x=summary();if(!inlineDraftCurrent(d))return;closeModal();await setInlineGptPhotos(d,x.list);},'primary'),btn(uiText('Отмена'),()=>modalBack()));summary();
 }catch(e){if(inlineDraftCurrent(d))d.error=e.message;}
 finally{if(inlineDraftCurrent(d)){d.loading=false;renderInlineGptTools(false);}}
}
async function requestInlineGpt(path,body,session,signal){
 if(key!==session||signal.aborted)throw Error(uiText('Запрос отменён'));
 const res=await fetch('/api/'+path,{method:'POST',headers:{Authorization:'Bearer '+session,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',redirect:'error',signal});
 const reply=await res.json();if(!res.ok)throw Error(uiAgentError(reply)||uiText('Ошибка ИИ'));
 if(typeof reply.answer!=='string'||!reply.answer.trim())throw Error(uiText('ИИ не вернул ответ'));return reply.answer;
}
async function sendInlineGpt(text,contact){
 if(busy||gptInlineRun)return;
 const d=currentInlineGptDraft(),provider=providerFor(text),name=agentInfo[provider].name,clean=hideGptSecrets(gptPrompt(text)),prompt=key?clean.split(key).join('[ключ скрыт]'):clean;
 if(!prompt.trim()||prompt.length>3000){toast(uiText('Напиши вопрос ')+name+uiText(' до 3000 символов'));return;}
 if(!d||!inlineDraftCurrent(d)){toast(uiText('Открой нужный чат'));return;}
 if(d.loading){toast(uiText('Подожди, фото загружается'));return;}
 if(provider!=='gpt'&&latestPhotoPrompt(prompt)){toast(uiText('Для анализа фото другим ИИ открой его личный чат и прикрепи файл. Фото из обычной переписки здесь не отправляются.'));return;}
 if(provider==='gpt'&&latestPhotoPrompt(prompt)&&!d.items.length){if(!d.autoTried&&!d.manual)void chooseInlineGptLatest(d,true);toast(d.error||uiText('Нужно выбрать и увидеть фото перед отправкой'));return;}
 if(d.error){toast(d.error+uiText('; исправь выбор или нажми «Без фото»'));return;}
 const session=key,controller=new AbortController(),run={contact,session,controller};gptInlineRun=run;busy=true;
 const originalTag=d.tag,originalPeer=contacts.find(c=>c.id===contact)?.peer;const current=()=>gptInlineRun===run&&key===session&&!controller.signal.aborted&&currentChatTag(contact)===originalTag&&!!contacts.find(c=>c.id===contact&&c.peer===originalPeer&&!c.archived);
 const imgs=d.items.map(x=>({id:x.m.id,digest:x.m.media.digest,size:x.m.media.size,mime:x.m.media.mime})),questionId=id(),requestId=id(),answerId=id();
 const selectedStillMatches=()=>d.items.length===imgs.length&&d.items.every((x,i)=>x.m.id===imgs[i].id&&x.m.media.digest===imgs[i].digest&&x.m.media.size===imgs[i].size&&x.m.media.mime===imgs[i].mime);
 let savedQuestion=false,answer=null,wireAnswer=null,gptTimer=null;
 try{
  setInlineGptStatus(contact,session,uiText('Проверяем ')+name+'…');const config=await api(provider==='gpt'?'gpt-config':'agent-config?provider='+encodeURIComponent(provider));
  if(!current()||!inlineDraftCurrent(d)||!selectedStillMatches())throw Error(uiText('Чат, сеанс или выбор фото изменился'));
  if(!config.configured)throw Error(uiText('Настрой личный API-ключ ')+name+uiText(' в профиле'));
  if(config.inlineAvailable!==true||imgs.length&&config.visionAvailable!==true)throw Error(uiText('Обнови сервер или настрой модель ')+name);
  const noHistory=await e2eeRequiresProtection(contact);if(imgs.length&&noHistory)throw Error(uiText('Фото защищённого чата нельзя передать в OpenAI'));
  if(!current()||!inlineDraftCurrent(d)||!selectedStillMatches())throw Error(uiText('Чат, сеанс или выбор фото изменился'));
  const safeQuestion='@'+name+' '+prompt,wireQuestion=await prepareE2eeText(contact,questionId,safeQuestion);if(!current()||!inlineDraftCurrent(d)||!selectedStillMatches())throw Error(uiText('Чат, сеанс или выбор фото изменился'));
  await api('send',{contact,id:questionId,text:wireQuestion});savedQuestion=true;
  if(imgs.length&&active===contact&&!selectedStillMatches())throw Error(uiText('Выбор фото изменился — запрос не передан в OpenAI'));
  if(active===contact&&$('message').value.trim()===text){setComposerText('');clearInlineGptDraft();renderInlineGptTools(false);}
  if(!current())throw Error(uiText('Чат или сеанс изменился'));
  setInlineGptStatus(contact,session,name+uiText(' отвечает…'));void refresh().then(()=>{if(active===contact)scrollLatest();});
  const payload={contact,id:requestId,prompt};
  gptTimer=setTimeout(()=>controller.abort(),65000);answer=await requestInlineGpt(imgs.length?'gpt-vision':provider==='gpt'?'gpt-inline':'agent-inline',imgs.length?{...payload,images:imgs,visionConsent:true}:{...payload,questionId,inlineConsent:true,noHistory,...(provider==='gpt'?{}:{provider})},session,controller.signal);
  if(!current())throw Error(uiText('Чат или сеанс изменился'));
  wireAnswer=await prepareE2eeText(contact,answerId,agentLabel(provider,me,hideGptSecrets(answer.trim())));
  if(!current())throw Error(uiText('Чат или сеанс изменился'));
  const sent=await api('send',{contact,id:answerId,text:wireAnswer});setInlineGptStatus(contact,session,sent.delivered?'':uiText('Ответ ')+name+uiText(' сохранён, доставка в очереди'));await refresh();if(active===contact)scrollLatest();
 }catch(e){
  if(key===session)setInlineGptStatus(contact,session,(savedQuestion?name+': ':uiText('Вопрос не отправлен: '))+(e.message||uiText('Ошибка'))+(savedQuestion?uiText(' Не повторяем автоматически.'):''));
  if(answer&&active===contact&&current()){const retry=btn(uiText('Повторить отправку готового ответа'),async()=>{if(key!==session||active!==contact||currentChatTag(contact)!==originalTag||busy)return;busy=true;try{if(!wireAnswer)wireAnswer=await prepareE2eeText(contact,answerId,agentLabel(provider,me,hideGptSecrets(answer.trim())));if(key!==session||active!==contact||currentChatTag(contact)!==originalTag)return;await api('send',{contact,id:answerId,text:wireAnswer});setInlineGptStatus(contact,session,'');await refresh();scrollLatest();}catch(e){toast(e.message);}finally{busy=false;}},'secondary');gptInlineStatus.append(retry);}
 }finally{clearTimeout(gptTimer);if(gptInlineRun===run)gptInlineRun=null;busy=false;renderInlineGptTools(false);}
}
const gptPhotoButtons=[btn(uiText('Последнее фото PNG/JPEG'),()=>chooseInlineGptLatest()),btn(uiText('Выбрать фото'),chooseInlineGptPhotos),btn(uiText('Без фото'),()=>{const d=currentInlineGptDraft();if(d){revokeInlineGptPhotos(d);d.error='';d.manual=true;d.autoTried=true;renderInlineGptTools(false);}})];const gptPrivateButton=btn(uiText('Лично с историей'),()=>{const text=$('message').value.trim();if(composerHasObject(text)){toast(uiText(composerObjectHint));return;}void showGptRequest(text,active);});gptInlineButtons.append(...gptPhotoButtons,gptPrivateButton);
function refreshInlineGptLabels(){const labels=['Последнее фото PNG/JPEG','Выбрать фото','Без фото'];gptPhotoButtons.forEach((button,i)=>button.textContent=uiText(labels[i]));gptPrivateButton.textContent=uiText('Лично с историей');}
$('message').addEventListener('input',()=>renderInlineGptTools());
window.addEventListener('pagehide',()=>{clearInlineGptDraft();gptInlineRun?.controller.abort();});
$('composer').onsubmit=async e=>{e.preventDefault();const text=$('message').value.trim(),c=active;if(!busy&&c&&!inlineRecord&&recordUpload?.contact!==c&&typeof submitInlineMediaDraft==='function'&&submitInlineMediaDraft())return;if(!text||busy||!c||inlineRecord||recordUpload?.contact===c)return;if(composerHasObject(text)){toast(uiText(composerObjectHint));return;}if(!ordinaryCurrent(ordinaryIdentity)||ordinaryIdentity.contact!==c)return;if(!e.mediaCaption&&gptMention.test(text)){try{await sendInlineGpt(text,c);}catch(e){toast(e.message);}return;}const operation=ordinaryBeginSend(c,text);if(!operation)return;try{if(!operation.wire)operation.wire=await prepareE2eeText(c,operation.id,text);if(!ordinaryCurrent(operation.identity)||currentChatTag(c)!==operation.tag)throw Error(uiText('Контакт или ключи изменились.'));operation.attempted=true;const d=await api('send',{contact:c,id:operation.id,text:operation.wire});operation.accepted=true;if(!ordinaryCurrent(operation.identity))return;if(!d.delivered)toast(uiText('Сохранено, отправим повторно'));await refresh();if(ordinaryCurrent(operation.identity)&&active===c)scrollLatest();}catch(e){if(ordinaryCurrent(operation.identity)&&!operation.accepted){const ambiguous=operation.hadAmbiguousRetry||operation.attempted&&(!e.status||e.status>=500||e.status===408);ordinaryRestoreFailed(operation,ambiguous);toast(ambiguous?uiText('Отправка не подтверждена. Проверь переписку перед повтором.'):e.message);}}finally{if(ordinarySending===operation){ordinarySending=null;busy=false;if(ordinaryCurrent(operation.identity)&&ordinarySame(ordinaryIdentity,operation.identity)&&active===c&&ordinaryFocusAllowed())$('message').focus();}}};
$('message').onkeydown=e=>composerEnter(e,composerComposing,()=>{if(!busy&&!$('composer').hidden)$('composer').requestSubmit();});
installComposerSendFocus($('composer').querySelector?.('.send'),$('message'),()=>composerComposing);
$('messages').addEventListener('scroll',scheduleVisibleRead,{passive:true});
$('messages').addEventListener('scroll',ordinaryHistoryOnScroll,{passive:true});
$('messages').addEventListener('wheel',e=>{if(e.deltaY<0)ordinaryHistoryPause();},{passive:true});
$('messages').addEventListener('keydown',e=>{if(['ArrowUp','PageUp','Home'].includes(e.key))ordinaryHistoryPause();});
let ordinaryHistoryTouchY=null;
$('messages').addEventListener('touchstart',e=>{ordinaryHistoryTouchY=e.touches.length===1?e.touches[0].clientY:null;},{passive:true});
$('messages').addEventListener('touchmove',e=>{if(ordinaryHistoryTouchY!==null&&e.touches.length===1&&e.touches[0].clientY-ordinaryHistoryTouchY>8)ordinaryHistoryPause();},{passive:true});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)scheduleVisibleRead();});setInterval(pollUpdate,300000);document.addEventListener('visibilitychange',()=>void pollUpdate());setInterval(async()=>{if(key&&me&&!syncTransition&&!document.hidden)try{await api('retry',{});await refresh(false);}catch{}},12000);document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(syncTimer);syncTimer=0;syncDue=0;}else{syncActivity=Date.now();syncIdle=0;void refresh(true);}});document.addEventListener('pointerdown',noteSyncActivity,{passive:true});document.addEventListener('keydown',noteSyncActivity);window.addEventListener('online',()=>void refresh(true));
function workerOrigin(value){try{const v=value.trim();const u=new URL(v.includes('://')?v:'https://'+v);if(u.protocol!=='https:'||!u.hostname.endsWith('.workers.dev')||u.hostname.split('.').length<4||u.port||u.username||u.password||u.pathname!=='/'||u.search||u.hash)return null;return u.origin;}catch{return null;}}
function validInvite(link){try{const u=new URL(link);return workerOrigin(u.origin)&&u.pathname==='/'&&!u.search&&/^#invite=[a-f0-9]{32}\.[a-f0-9]{64}$/.test(u.hash)?u.href:null;}catch{return null;}}
// Invitation landing is intentionally short. The deploy details appear only for first-time users.
function showInvitation(link){
 show('none');
 const section=node('section',undefined,'invite-onboarding'),panel=node('div',undefined,'invite-onboard-panel');
 section.append(panel);document.body.append(section);
 const copyStatus=node('p',undefined,'onboard-feedback');copyStatus.setAttribute('role','status');
 const manualLink=node('input');manualLink.value=link;manualLink.readOnly=true;manualLink.hidden=true;manualLink.setAttribute('aria-label',uiText('Ссылка приглашения для ручного копирования'));
 async function copyInvite(){
  try{await navigator.clipboard.writeText(link);copyStatus.textContent=uiText('Приглашение скопировано.');manualLink.hidden=true;return true;}
  catch{copyStatus.textContent=uiText('Скопируй ссылку из поля ниже.');manualLink.hidden=false;manualLink.select();return false;}
 }
 function choice(title,subtitle,icon,color,action){
  const b=btn('',action,'onboard-choice'),tile=node('span',undefined,'settings-icon settings-icon-'+color);tile.append(settingsIcon(icon,22));
  const desc=node('span',undefined,'onboard-choice-label');desc.append(node('strong',title),node('small',subtitle));const arrow=node('span',undefined,'settings-chevron');arrow.append(settingsIcon('chevron',18));b.append(tile,desc,arrow);return b;
 }
 function step(n,title,description,...extra){
  const block=node('div',undefined,'onboard-step'),number=node('span',String(n),'onboard-number'),body=node('div',undefined,'onboard-step-content');body.append(node('h3',title),node('p',description),...extra);block.append(number,body);return block;
 }
 function stage(title,subtitle,children,back=null){
  const head=node('div',undefined,'onboard-hero'),brand=brandCloudElement('logo invite-cloud');head.append(brand,node('h1',title),node('p',subtitle));
  const top=node('div',undefined,'onboard-top');if(back){const b=btn('',back,'onboard-back');b.setAttribute('aria-label',uiText('Назад'));b.title=uiText('Назад');if(typeof deepActionGlyph==='function')deepActionGlyph(b,'back');else b.append(settingsIcon('chevron',18));top.append(b);}else top.append(node('span',uiText('Связь'),'onboard-wordmark'));
  const content=node('div',undefined,'onboard-content');content.append(...children);
  panel.replaceChildren(top,head,content);section.scrollTop=0;window.scrollTo(0,0);
 }
 function landing(){
  const choices=node('div',undefined,'onboard-options');
  choices.append(choice(uiText('Я здесь впервые'),uiText('Создам свой личный сервер'),'profile','sky',firstTime),choice(uiText('У меня уже есть сервер'),uiText('Подключусь к собеседнику'),'link','green',()=>existing(landing)));
  stage(uiText('Привет!'),uiText('Тебя пригласили в «Связь». Здесь у каждого свой сервер и своя переписка.'),[choices,node('small',uiText('Выбери подходящий вариант. Приглашение одноразовое.'),'onboard-caption'),btn(uiText('Скопировать приглашение'),copyInvite,'onboard-text-action'),copyStatus,manualLink]);
 }
 function firstTime(){
  const guide=node('details',undefined,'onboard-guide');guide.append(node('summary',uiText('Как настроить сервер')),node('p',uiText('Войди в Cloudflare, подключи GitHub и выбери новое имя проекта. Оставь создание базы D1. Задай личный ключ OWNER_KEY длиной от 24 символов. Нажми Deploy. Сохрани ключ только у себя.')));
  const deploy=btn(uiText('Создать сервер'),()=>{const copied=copyInvite();window.open(deployUrl,'_blank','noopener,noreferrer');void copied.then(ok=>{if(ok)copyStatus.textContent=uiText('Приглашение скопировано. Вернись после создания сервера.');});},'primary onboard-primary');
  const fallback=node('a',uiText('Открыть Cloudflare вручную'),'onboard-text-action');fallback.href=deployUrl;fallback.target='_blank';fallback.rel='noopener noreferrer';
  const steps=node('div',undefined,'onboard-steps');
  steps.append(step(1,uiText('Создай свой сервер'),uiText('Нужны аккаунты Cloudflare и GitHub. Сервер будет твоим.'),deploy,guide,fallback),step(2,uiText('Открой свой сервер'),uiText('После Deploy открой новый адрес и войди с личным ключом. Укажи имя.')),step(3,uiText('Подключись'),uiText('Вернись сюда и нажми кнопку ниже. Или вставь скопированное приглашение в своём приложении.')));
  stage(uiText('Давай начнём'),uiText('Три шага, чтобы открыть свой мессенджер и подключиться к другу.'),[steps,btn(uiText('Сервер уже создан — подключиться'),()=>existing(firstTime),'primary onboard-primary'),btn(uiText('Скопировать приглашение'),copyInvite,'onboard-text-action'),copyStatus,manualLink],landing);
 }
 function existing(back=landing){
  const steps=node('div',undefined,'onboard-steps');
  steps.append(step(1,uiText('Скопируй приглашение'),uiText('Ссылка понадобится на твоём сервере.'),btn(uiText('Скопировать приглашение'),copyInvite,'primary onboard-primary'),copyStatus,manualLink),step(2,uiText('Открой «Связь»'),uiText('Открой приложение на своём телефоне. Контакты → Добавить контакт.')),step(3,uiText('Подключись'),uiText('Вставь ссылку и нажми «Подключить». Чат откроется автоматически.')));
  const extra=node('details',undefined,'onboard-address'),field=node('input'),feedback=node('p',undefined,'onboard-feedback');field.type='url';field.inputMode='url';field.placeholder=uiText('https://твой-сервер.workers.dev');field.autocomplete='off';field.setAttribute('aria-label',uiText('Адрес твоего сервера'));feedback.setAttribute('role','status');
  const open=btn(uiText('Открыть свой сервер'),()=>{const origin=workerOrigin(field.value);if(!origin){feedback.textContent=uiText('Введи адрес своего сервера, заканчивающийся на workers.dev.');return;}
   if(origin===location.origin){feedback.textContent=uiText('Это сервер отправителя. Нужен твой собственный адрес.');return;}
   location.assign(origin+'/#join='+encodeURIComponent(link));
  },'primary onboard-primary');
  extra.append(node('summary',uiText('Знаю адрес своего сервера')),node('small',uiText('Можно сразу открыть сервер с этим приглашением.')),field,open,feedback);
  stage(uiText('Ты почти на связи'),uiText('Уже есть свой сервер? Подключение займёт всего несколько действий.'),[steps,extra],back);
 }
 landing();
}
async function acceptPending(){const link=sessionStorage.getItem(pendingKey);if(!link||!validInvite(link))return;try{const d=await api('connect',{link});sessionStorage.removeItem(pendingKey);await refresh();const c=contacts.find(c=>c.id===d.id);if(c)select(c);toast(d.alreadyConnected?uiText('Этот контакт уже подключён — открыт прежний чат'):uiText('Контакт подключён'));}catch(e){modal(uiText('Подключение к контакту'),node('p',e.message),btn(uiText('Повторить'),async()=>{await acceptPending();if(!sessionStorage.getItem(pendingKey))closeModal();},'primary'),btn(uiText('Отменить приглашение'),()=>{sessionStorage.removeItem(pendingKey);closeModal();}));}}
function showAbout(){modal(uiText('Как работает «Связь»'),node('p',uiText('«Связь» — децентрализованный мессенджер. У каждого участника свой сервер, переписка хранится на серверах собеседников, без общей базы данных.')),node('p',uiText('Вход по личной ссылке или секретному ключу. Контакты добавляются по приглашению, без номера телефона.')),node('p',uiText('@gpt, @grok, @claude, @gemini и @deepseek отвечают в текущем чате только при явном вызове. Выбранный ИИ получает вопрос и ограниченный текст этого чата; в защищённом чате — только вопрос. Режим личной проверки со всей доступной историей включается отдельно. Запросы могут расходовать API.')),node('p',uiText('Профиль открывается по логотипу. Имя и фото обновляются у подключённых контактов на совместимой версии; данные профиля не зашифрованы сквозным шифрованием.')),node('small',uiText('Обычные сообщения и вложения передаются по HTTPS и хранятся на серверах открыто. Для новых текстов можно включить экспериментальное сквозное шифрование: оба собеседника сверяют код ключей. Замочек у сообщения означает успешную расшифровку проверенным ключом. В защищённых чатах вложения пока отключены.')),btn(uiText('Понятно'),()=>modalBack(),'primary'));}
const loginAboutButton=btn(uiText('Как это работает'),showAbout,'older');$('login-form').after(loginAboutButton);
const loginInviteButton=btn(uiText('У меня есть приглашение'),()=>invitationEntry(true),'secondary');$('login-form').after(loginInviteButton);
// Optional group chat interface. No control is shown unless the owner's server explicitly
// enables the group routes and the authenticated listing works; personal chats are separate.
// Group AI is an owner-local extension, never a federated member or automatic participant.
// Local group capture uses the same tap/hold semantics, but never personal-chat storage.
var groupRecordSession=null,groupRecordGestureCleanup=null,groupRecordCurrentRender=null;

// Group message actions never mutate the federated log or send automatically.
function groupActionQuote(author,text){let snippet='',n=0;const enc=new TextEncoder();for(const c of text){const size=enc.encode(c).length;if(n+size>420)break;snippet+=c;n+=size;}return '> '+author+': '+snippet.replace(/\n/g,'\n> ')+(snippet!==text?'…':'')+'\n\n';}
function groupMessageActionGesture(bubble,open,close,current,now=()=>Date.now()){
 let press=null,timer=null;
 function cancel(){clearTimeout(timer);press=null;delete bubble.dataset.actionHold;delete bubble.dataset.messageActionPress;if(typeof window!=='undefined')window.removeEventListener?.('blur',cancel);if(typeof document!=='undefined')document.removeEventListener?.('visibilitychange',cancel);}
 const control=e=>!!e.target?.closest?.('button,a,audio,video,input,textarea,select,[role="menu"]');
 bubble.tabIndex=0;bubble.setAttribute('aria-haspopup','menu');bubble.title=uiText('Удержать для действий с сообщением');
 bubble.addEventListener?.('pointerdown',e=>{if(!e.isTrusted||e.isPrimary===false||e.button!==0||control(e)||!current()){cancel();return;}cancel();if(['touch','pen'].includes(e.pointerType))bubble.dataset.messageActionPress='1';press={id:e.pointerId,x:e.clientX,y:e.clientY,at:now()};const p=press;timer=setTimeout(()=>{if(press===p&&!p.moved&&current())bubble.dataset.actionHold='armed';},450);if(typeof window!=='undefined')window.addEventListener?.('blur',cancel,{once:true});if(typeof document!=='undefined')document.addEventListener?.('visibilitychange',cancel,{once:true});});
 bubble.addEventListener?.('pointermove',e=>{if(press?.id===e.pointerId&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>12){press.moved=true;clearTimeout(timer);delete bubble.dataset.actionHold;delete bubble.dataset.messageActionPress;}});
 bubble.addEventListener?.('pointerup',e=>{if(!e.isTrusted||press?.id!==e.pointerId)return;const p=press;cancel();if(!p.moved&&Math.hypot(e.clientX-p.x,e.clientY-p.y)<=12&&now()-p.at>=450&&current()&&!control(e))open();});
 bubble.addEventListener?.('pointercancel',cancel);bubble.addEventListener?.('pointerleave',cancel);bubble.addEventListener?.('contextmenu',e=>{if(e.isTrusted&&current()&&!control(e)){e.preventDefault();cancel();open();}});
 bubble.addEventListener?.('keydown',e=>{if(!e.isTrusted||!current()||control(e))return;if(e.key==='Escape'){close();return;}if(e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey||e.key==='Enter'||e.key===' '){e.preventDefault();open();}});
}
const groupRecordDrafts=new Map(),groupRecordBusy=new Map();
const groupRecordMax=2097152,groupVoiceMax=1048576;
const groupRecordLabels={'[Голосовое сообщение]':'audio','[Видеокружок]':'video'};
function groupRecordCancel(){
 const s=groupRecordSession;if(!s)return;groupRecordSession=null;s.cancelled=true;
 clearTimeout(s.timer);clearTimeout(s.stopTimer);clearInterval(s.clock);
 try{if(s.recorder&&s.recorder.state!=='inactive')s.recorder.stop();}catch{}
 for(const stream of new Set([s.raw,s.stream]))for(const track of stream?.getTracks?.()||[])track.stop();
 if(s.frame)cancelAnimationFrame(s.frame);s.video?.remove?.();s.render?.();
}
function groupRecordB64(bytes){let text='';for(let i=0;i<bytes.length;i+=16384)text+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(text);}
function groupRecordMime(m){return ['audio/mp4','audio/webm','audio/ogg','video/mp4','video/webm'].includes(m);}
function groupRecordGesture(button,{current,idle,mode,toggle,start,now=()=>Date.now()}){
 let press=null,timer=null,suppress=-Infinity;
 function cancel(){if(press)suppress=now();clearTimeout(timer);press=null;delete button.dataset.recordHold;}
 button.addEventListener('pointerdown',e=>{if(!e.isTrusted||e.isPrimary===false||e.button!==0||!idle()){cancel();return;}cancel();press={id:e.pointerId,x:e.clientX,y:e.clientY,at:now(),mode:mode()};const p=press;timer=setTimeout(()=>{if(press===p&&!p.moved&&current()&&idle())button.dataset.recordHold='armed';},400);try{button.setPointerCapture?.(e.pointerId);}catch{}});
 button.addEventListener('pointermove',e=>{if(press?.id===e.pointerId&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>12){press.moved=true;clearTimeout(timer);delete button.dataset.recordHold;}});
 // Trusted pointer release starts capture without relying on a later click.
 button.addEventListener('pointerup',e=>{if(!e.isTrusted||press?.id!==e.pointerId)return;const p=press;cancel();suppress=now();if(p.moved||Math.hypot(e.clientX-p.x,e.clientY-p.y)>12||p.mode!==mode()||!idle()||!current())return;clearRecordSelection([button]);if(now()-p.at>=400)void start();else toggle();});
 button.addEventListener('pointercancel',cancel);button.addEventListener('lostpointercapture',cancel);
 button.addEventListener('contextmenu',e=>{if(press)e.preventDefault();});
 button.addEventListener('keydown',e=>{if(e.isTrusted&&!e.repeat&&e.key==='Enter'&&e.shiftKey&&idle()&&current()){e.preventDefault();suppress=now();toggle();}});
 button.addEventListener('click',e=>{if(e.isTrusted&&current()&&idle()&&e.detail===0&&!e.pointerType&&!e.shiftKey&&now()-suppress>700)void start();});
 const gone=()=>{cancel();groupRecordCancel();},hidden=()=>{if(document.hidden)gone();};window.addEventListener?.('blur',cancel);window.addEventListener?.('pagehide',gone);document.addEventListener?.('visibilitychange',hidden);return ()=>{cancel();window.removeEventListener?.('blur',cancel);window.removeEventListener?.('pagehide',gone);document.removeEventListener?.('visibilitychange',hidden);};
}
async function groupRecordingVideo(s,live){
 const video=node('video',undefined,'record-source');s.video=video;video.srcObject=s.raw;video.muted=true;video.playsInline=true;video.autoplay=true;document.body.append(video);await video.play();
 const deadline=Date.now()+2500;while(live()&&(!video.videoWidth||!video.videoHeight)&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,50));
 if(!live()||!video.videoWidth||!video.videoHeight)throw Error(uiText('Камера ещё не готова. Попробуй записать снова.'));
 const canvas=node('canvas',undefined,'group-record-circle');canvas.width=canvas.height=360;const ctx=canvas.getContext('2d');if(!ctx||typeof canvas.captureStream!=='function')throw Error(uiText('Круглое видео не поддерживается этим браузером'));
 const draw=()=>{if(!live())return;const side=Math.min(video.videoWidth,video.videoHeight);if(side){ctx.save();ctx.fillStyle='#000';ctx.fillRect(0,0,360,360);ctx.beginPath();ctx.arc(180,180,180,0,Math.PI*2);ctx.clip();ctx.translate(360,0);ctx.scale(-1,1);ctx.drawImage(video,(video.videoWidth-side)/2,(video.videoHeight-side)/2,side,side,0,0,360,360);ctx.restore();}s.frame=requestAnimationFrame(draw);};
 draw();s.preview=canvas;const stream=canvas.captureStream(20);for(const track of s.raw.getAudioTracks())stream.addTrack(track);return stream;
}
function installGroupRecording(group,epoch,screen,area,button,member,onSent){
 let mode='audio',finalizing=false,previewUrl=null;if(groupRecordDrafts.get(group)?.member!==member)groupRecordDrafts.delete(group);
 const current=()=>groupsMvpCurrent(epoch,screen)&&groupsMvpOpen()&&button.isConnected!==false&&!document.hidden;
 const busy=()=>finalizing||groupRecordBusy.has(group);
 const validDraft=()=>{const d=groupRecordDrafts.get(group);return d?.epoch===epoch&&d.member===member?d:null;};
 const releasePreview=()=>{if(previewUrl){URL.revokeObjectURL(previewUrl);mediaModalUrls.delete(previewUrl);previewUrl=null;}};
 const paintMode=()=>{button.replaceChildren(recordIcon(mode));button.dataset.recordGlyph=mode;button.title=(mode==='audio'?uiText('Записать голосовое сообщение'):uiText('Записать видеокружок'))+' · '+uiText('Короткое нажатие меняет режим; удержи и отпусти для начала записи. Enter — запись, Shift+Enter — сменить режим.');button.setAttribute('aria-label',button.title);};
 const render=()=>{
  if(!current())return;const s=groupRecordSession?.group===group?groupRecordSession:null,draft=validDraft();clearRecordSelection([button,area],!!s);releasePreview();area.replaceChildren();area.hidden=!s&&!draft;button.disabled=!!s||!!draft||busy();
  if(s){const line=node('div',undefined,'group-record-live-line'),dot=node('span',undefined,'record-dot'),timer=node('span',s.started?formatRecordTime(recordNow()-s.started):'0:00,00','group-record-timer');dot.setAttribute('aria-hidden','true');s.timerNode=timer;line.append(dot,timer);area.append(line,node('small',s.recorder?uiText('Записываем…'):uiText('Подключаем микрофон или камеру…'),'group-record-hint'));if(s.preview)area.append(s.preview);if(s.recorder&&!s.stopping)area.append(btn(uiText('Завершить для прослушивания'),()=>finish(s),'primary group-record-finish'));area.append(btn(uiText('Отмена'),()=>groupRecordCancel(),'group-record-cancel'));return;}
  if(!draft)return;area.append(node('small',uiText('Запись хранится на сервере группы без сквозного шифрования'),'group-record-hint'));const media=node(draft.mode==='video'?'video':'audio',undefined,'group-record-player');media.controls=true;media.playsInline=true;media.preload='metadata';previewUrl=URL.createObjectURL(draft.blob);mediaModalUrls.add(previewUrl);media.src=previewUrl;
  const controls=node('div',undefined,'group-record-actions'),send=btn(uiText(draft.attempted?'Повторить':'Отправить'),()=>upload(draft),'primary'),remove=btn(uiText('Удалить'),()=>{if(!busy()&&validDraft()===draft){groupRecordDrafts.delete(group);render();}},'secondary');send.disabled=remove.disabled=busy();controls.append(send,remove);area.append(node('small',draft.error||uiText('Прослушай или отправь')),media,controls);
 };
 async function upload(draft){
  if(!current()||busy()||validDraft()!==draft)return;const attempt={epoch,id:draft.id};groupRecordBusy.set(group,attempt);draft.attempted=true;draft.error=uiText('Отправляем…');render();
  try{const bytes=new Uint8Array(await draft.blob.arrayBuffer());if(!current()||validDraft()!==draft)return;const digest=await mediaDigest(bytes);if(!current())return;const result=await api('group-media/send',{group,id:draft.id,mime:draft.blob.type,digest,data:groupRecordB64(bytes),consent:true},45000);if(!Number.isSafeInteger(result?.seq)||result.seq<1)throw Error(uiText('Отправка не подтверждена'));if(validDraft()===draft)groupRecordDrafts.delete(group);if(current()){if(groupRecordBusy.get(group)===attempt)groupRecordBusy.delete(group);await onSent();}}
  catch(e){if(validDraft()===draft){draft.error=recordUploadMessage(e);if(current())toast(draft.error);}}
  finally{if(groupRecordBusy.get(group)===attempt)groupRecordBusy.delete(group);if(current())render();else if(groupRecordCurrentRender?.group===group&&groupRecordCurrentRender.epoch===epoch)groupRecordCurrentRender.fn();}
 }
 function finish(s){if(groupRecordSession!==s||s.stopping||!s.recorder)return;s.stopping=true;clearTimeout(s.timer);clearInterval(s.clock);try{s.recorder.stop();}catch{groupRecordCancel();return;}s.stopTimer=setTimeout(()=>{if(groupRecordSession===s){groupRecordCancel();toast(uiText('Запись не завершилась. Попробуй снова.'));}},5000);render();}
 async function start(){
  if(!current()||busy()||validDraft()||groupRecordSession||typeof inlineRecord!=='undefined'&&inlineRecord||typeof recordUpload!=='undefined'&&recordUpload||typeof currentCall!=='undefined'&&currentCall)return;
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){toast(uiText('Запись не поддерживается в этом браузере'));return;}
  const s={group,epoch,member,id:id(),mode,chunks:[],bytes:0,cancelled:false,stopping:false,render};groupRecordSession=s;const live=()=>groupRecordSession===s&&!s.cancelled&&current();render();
  try{
   const raw=await requestRecordingStream(s.mode==='video'?{video:{facingMode:'user',width:{ideal:480},height:{ideal:480},aspectRatio:{ideal:1},frameRate:{ideal:20,max:24}},audio:true}:{audio:true});
   if(!live()){for(const t of raw.getTracks())t.stop();return;}s.raw=raw;s.stream=s.mode==='video'?await groupRecordingVideo(s,live):raw;if(!live()){for(const t of s.stream.getTracks())t.stop();return;}
   const types=s.mode==='video'?['video/mp4','video/webm;codecs=vp8,opus','video/webm']:['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus'];
   const preferred=types.find(t=>MediaRecorder.isTypeSupported?.(t)),opts=s.mode==='video'?{videoBitsPerSecond:300000,audioBitsPerSecond:48000}:{audioBitsPerSecond:64000};if(preferred)opts.mimeType=preferred;
   let recorder;try{recorder=new MediaRecorder(s.stream,opts);}catch{recorder=new MediaRecorder(s.stream,preferred?{mimeType:preferred}:undefined);}s.recorder=recorder;
   recorder.ondataavailable=e=>{if(!live()||!e.data?.size)return;s.bytes+=e.data.size;if(s.bytes>(s.mode==='video'?groupRecordMax:groupVoiceMax)){s.overflow=true;finish(s);}else s.chunks.push(e.data);};
   recorder.onerror=()=>{if(live()){groupRecordCancel();toast(uiText('Запись прервана. Попробуй снова.'));}};
   recorder.onstop=async()=>{
    if(!live())return;const chunks=s.chunks.slice(),declared=recorder.mimeType,over=s.overflow;finalizing=true;groupRecordCancel();
    try{if(!current())return;if(over||!chunks.length){toast(uiText('Запись слишком большая или пуста. Запиши более короткое сообщение.'));return;}const mime=await recordedMime(s.mode,declared,chunks);if(!current())return;if(!groupRecordMime(mime)){toast(uiText('Формат записи не поддерживается'));return;}if(groupRecordDrafts.size>=4&&!groupRecordDrafts.has(group)){toast(uiText('Сначала отправь, сохрани или удали предыдущую запись'));return;}groupRecordDrafts.set(group,{epoch,member,id:s.id,mode:s.mode,blob:new Blob(chunks,{type:mime})});}
    catch(e){if(current())toast(e.message||uiText('Формат записи не поддерживается'));}finally{finalizing=false;render();}
   };
   for(const track of raw.getTracks())track.addEventListener?.('ended',()=>{if(live()&&!s.stopping)finish(s);});
   recorder.start(250);s.started=recordNow();s.timer=setTimeout(()=>finish(s),s.mode==='video'?30000:120000);s.clock=setInterval(()=>{if(!live())groupRecordCancel();else if(s.timerNode&&s.started!==undefined)s.timerNode.textContent=formatRecordTime(recordNow()-s.started);},250);render();
  }catch(e){if(groupRecordSession===s){const message=recordStartMessage(e);groupRecordCancel();if(current()&&message)toast(message);}else for(const t of s.raw?.getTracks?.()||[])t.stop();}
 }
 guardRecordSelection(button,()=>groupRecordSession?.group===group);guardRecordSelection(area,()=>groupRecordSession?.group===group);paintMode();let armed=false;return ()=>{if(!armed){armed=true;groupRecordCurrentRender={group,epoch,fn:render,button,area};groupRecordGestureCleanup=groupRecordGesture(button,{current,idle:()=>!button.disabled&&!busy()&&!validDraft()&&!groupRecordSession,mode:()=>mode,toggle:()=>{mode=mode==='audio'?'video':'audio';paintMode();},start,now:()=>recordNow()});}render();};
}
function groupMediaPageIdentity(page,start,publishedAi){return JSON.stringify([start,page.clearSeq,page.cursor,page.more,page.members,page.events.map(({unread,...e})=>e),[...publishedAi]]);}
function groupRecordingPreviewQueue(root,current){
 let observer=null,active=0,closed=false,bytes=0,count=0;const visible=new Set();
 const drain=()=>{if(closed||!current()||typeof document!=='undefined'&&document.hidden)return;while(active<2&&visible.size){const target=visible.values().next().value;visible.delete(target);if(target.isConnected===false)continue;observer?.unobserve(target);const size=Number(target.previewBytes)||0;if(count>=6||bytes+size>16*1024*1024)continue;count++;bytes+=size;active++;Promise.resolve(target.groupPreview()).finally(()=>{active--;drain();});}};
 if(typeof IntersectionObserver==='function')observer=new IntersectionObserver(entries=>{for(const {target,isIntersecting} of entries){if(isIntersecting)visible.add(target);else visible.delete(target);}drain();},{root,rootMargin:'0px'});
 return {observe:target=>observer?.observe(target),close(){closed=true;visible.clear();observer?.disconnect();}};
}
function renderGroupRecording(group,event,bubble,epoch,screen,players,previews=null){
 const mode=groupRecordLabels[event.body.text],descriptor=event.body.recording;if(!mode||descriptor?.v!==1||!groupRecordMime(descriptor.mime)||!descriptor.mime.startsWith(mode+'/')||!Number.isSafeInteger(descriptor.size)||descriptor.size<1||descriptor.size>(mode==='video'?groupRecordMax:groupVoiceMax)||!/^[a-f0-9]{64}$/.test(descriptor.digest||''))return false;
 const kind=mode==='video'?'circle':'voice',play=node('button',undefined,kind==='circle'?'circle-message-trigger':'voice-message-trigger');play.type='button';play.setAttribute('aria-label',uiText(kind==='circle'?'Воспроизвести видеокружок':'Воспроизвести голосовое'));play.append(recordIcon('play'),node('span',uiText(kind==='circle'?'Кружок':'Голосовое')));
 let pending=null,blob=null,player=null;
 const current=()=>groupsMvpCurrent(epoch,screen)&&groupsMvpOpen()&&bubble.isConnected!==false;
 const load=()=>{if(blob)return Promise.resolve(blob);if(pending)return pending;pending=(async()=>{const data=await api('group-media/get',{group,seq:event.seq},35000);if(!current())throw Error(uiText('Чат изменился'));if(data.seq!==event.seq||data.mime!==descriptor.mime||data.digest!==descriptor.digest||typeof data.data!=='string'||data.data.length>Math.ceil(groupRecordMax/3)*4)throw Error(uiText('Запись повреждена'));const raw=atob(data.data),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));if(bytes.length!==descriptor.size||await mediaDigest(bytes)!==data.digest||mediaActualMime(data.mime,bytes)!==data.mime)throw Error(uiText('Запись повреждена'));if(!current())throw Error(uiText('Чат изменился'));return blob=new Blob([bytes],{type:data.mime});})();return pending.finally(()=>{pending=null;});};
 const show=async explicit=>{if(play.disabled||!current())return;play.disabled=true;try{const data=await load();if(!current()||play.isConnected===false)return;if(!player){const url=URL.createObjectURL(data);mediaModalUrls.add(url);players.add(url);player=inlinePlayerFor(kind,url,data);play.replaceWith(player.node);}if(explicit)Promise.resolve(player.media.play()).catch(()=>toast(uiText('Нажми Play или сохрани запись')));}catch(e){if(explicit&&current())toast(e.message||uiText('Запись недоступна'));}finally{play.disabled=false;}};
 play.onclick=()=>show(true);play.groupPreview=()=>show(false);bubble.append(play);recordingMessageChrome(bubble,kind,async()=>{if(!current())return;try{const data=await load();if(current())mediaDownload(data,kind==='circle'?'circle.'+(descriptor.mime.includes('webm')?'webm':'mp4'):'voice.'+(descriptor.mime.includes('webm')?'webm':descriptor.mime.includes('ogg')?'ogg':'m4a'));}catch(e){if(current())toast(e.message||uiText('Запись недоступна'));}});
 play.previewBytes=descriptor.size;previews?.observe(play);return true;
}
const groupAiProviders=['gpt','grok','claude','gemini','deepseek'];
const groupAiWarning='Обратись к ИИ по имени с запятой, двоеточием или через @имя. ИИ получает только текст вопроса, без истории, файлов и других чатов. API может списать средства. Ответ увидишь только ты, пока не опубликуешь его в группе.';
const groupAiSoloWarning='В личной группе с одним ИИ обычная отправка адресована ему. API может списать средства. Вопрос и ответ сохраняются в истории группы. ИИ получает только текст вопроса, без истории, файлов и других чатов.';
function groupAiConsentWarning(agents){return uiText(groupAiWarning)+(agents?.soloDirect===true?' '+uiText('Если ты единственный человек в группе и включён один ИИ, обычная отправка пойдёт ему. Вопрос и ответ сохранятся в истории группы.'): '');}
const groupAiTurns=new Map();
const groupAiAutoAttempts=new Set();
const groupAiKnown=new Set();
function groupAiName(p){return typeof agentInfo!=='undefined'&&Object.hasOwn(agentInfo,p)?agentInfo[p].name:({gpt:'GPT',grok:'Grok',claude:'Claude',gemini:'Gemini',deepseek:'DeepSeek'}[p]||'ИИ');}
function groupAiAvatar(p){return typeof aiAvatar==='function'?aiAvatar(p):node('span',groupAiName(p).slice(0,2).toUpperCase(),'avatar');}
function groupAiOwner(data){return data?.hosted===true&&!data.group?.archived&&Array.isArray(data.members)&&data.members.some(m=>m.id===data.member&&m.role==='admin');}
function groupAiAgents(data){
 if(data?.version!==1||data.localHostOnly!==true||data.history!==false||!Array.isArray(data.agents))return null;
 const seen=new Set(),agents=data.agents.filter(a=>a&&groupAiProviders.includes(a.provider)&&!seen.has(a.provider)&&seen.add(a.provider)&&a.configured===true&&typeof a.model==='string'&&a.model.length>0&&a.model.length<160).map(a=>({provider:a.provider,model:a.model,enabled:a.enabled===true}));agents.soloDirect=data.soloDirect===true;return agents;
}
async function groupAiCall(op,body,epoch,screen){
 if(!groupsMvpCurrent(epoch,screen)||!groupsMvpEntry)throw Error(uiText('Сеанс изменился'));
 groupsMvpBusy++;
 try{const result=await api('group-ai/'+op,body,['ask','shared-ask'].includes(op)?65000:15000);if(!groupsMvpCurrent(epoch,screen)||!groupsMvpEntry)throw Error(uiText('Сеанс изменился'));return result;}
 finally{if(epoch===groupsMvpEpoch)groupsMvpBusy=Math.max(0,groupsMvpBusy-1);}
}
async function groupAiRead(op,body,epoch,screen){try{return groupAiAgents(await groupAiCall(op,body,epoch,screen));}catch{return null;}}
// A local deterministic address parser, never an AI classifier. Only a leading
// @provider or a recognized name followed by comma/colon is an explicit call.
const groupAiAliases={gpt:'gpt',chatgpt:'gpt','гпт':'gpt',grok:'grok','грок':'grok',claude:'claude','клод':'claude',gemini:'gemini','джемини':'gemini',deepseek:'deepseek','дипсик':'deepseek'};
function groupAiAddress(text){
 const raw=String(text||'').trimStart();
 const mention=raw.match(/^@(gpt|grok|claude|gemini|deepseek)(?:[ \t]+|$)(.*)$/is);
 if(mention)return {provider:mention[1].toLowerCase(),prompt:mention[2].trim(),named:false};
 const named=raw.match(/^([\p{L}]+)[,:][ \t]*(.*)$/su);
 if(!named)return null;
 const alias=named[1].toLocaleLowerCase('ru-RU');
 return Object.hasOwn(groupAiAliases,alias)?{provider:groupAiAliases[alias],prompt:named[2].trim(),named:true}:null;
}
function groupAiMention(text){const address=groupAiAddress(text);return address?.prompt?address.provider:null;}
function groupAiCommand(text){return !!groupAiAddress(text);}
function groupAiNameConflict(data,provider){return (data?.members||[]).some(m=>m.id!==data.member&&groupAiAliases[String(m.name||'').trim().toLocaleLowerCase('ru-RU')]===provider);}

function groupAiSoloTarget(data,agents){
 if(!groupAiOwner(data)||data.members.length!==1||data.members[0].id!==data.member||!Array.isArray(agents)||agents.soloDirect!==true)return null;
 const enabled=agents.filter(a=>a.enabled);
 return enabled.length===1?{provider:enabled[0].provider,model:enabled[0].model}:null;
}
function groupAiSameTarget(a,b){return !a&&!b||!!a&&!!b&&a.provider===b.provider&&a.model===b.model;}
// Shared policy is authenticated, owner-local, and optional. A missing/old
// endpoint is not permission; never promote legacy @ commands.
const groupAiDigest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function groupAiSharedPolicy(p){
 if(p?.version!==1||typeof p.enabled!=='boolean'||!Number.isSafeInteger(p.revision)||p.revision<0||!groupAiDigest(p.currentAudienceDigest)||!groupAiDigest(p.rosterDigest)||typeof p.needsConsent!=='boolean'||typeof p.ready!=='boolean'||p.ready&&(!p.enabled||p.needsConsent||p.audienceDigest!==p.currentAudienceDigest)||p.enabled&&(!groupAiProviders.includes(p.defaultProvider)||!groupAiDigest(p.audienceDigest))||!p.enabled&&p.defaultProvider!==null)return null;
 return {enabled:p.enabled,revision:p.revision,defaultProvider:p.defaultProvider,currentAudienceDigest:p.currentAudienceDigest,rosterDigest:p.rosterDigest,needsConsent:p.needsConsent,ready:p.ready};
}
async function groupAiProbeShared(group,epoch,screen){
 try{const policy=groupAiSharedPolicy(await groupAiCall('shared-policy',{group},epoch,screen));return {policy,state:policy?'available':'unknown'};}
 catch(e){return {policy:null,state:e.status===404?'absent':'unknown'};}
}
async function groupAiReadShared(group,epoch,screen){return (await groupAiProbeShared(group,epoch,screen)).policy;}
const groupAiSharedEqual=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const groupAiSharedWarning='ИИ отвечает в переписке: обычный вопрос владельца со знаком ? передаётся выбранному ИИ; обращение по имени с запятой или двоеточием — этому ИИ. Вопрос виден группе, ответ может появиться в группе сразу. API может списать средства. ИИ получает только этот вопрос, без истории, файлов и чужих сообщений. @имя остаётся личным запросом.';
const groupAiSharedStale='Настройка ИИ или состав группы изменились. Очисти черновик или явно выбери отправку людям.';
const groupAiSharedAmbiguous='Неясный адресат. Укажи имя одного ИИ или отправь людям.';
function groupAiHumanNames(data){return (data?.members||[]).filter(m=>m.id!==data.member).map(m=>String(m.name||'').trim().toLocaleLowerCase('ru-RU')).flatMap(n=>[n,n.split(/\s+/u)[0]]).filter(Boolean);}
function groupAiWord(text,name){const low=text.toLocaleLowerCase('ru-RU');for(let from=0,i;(i=low.indexOf(name,from))>=0;from=i+name.length){if(!/[\p{L}\p{N}]/u.test(low[i-1]||'')&&!/[\p{L}\p{N}]/u.test(low[i+name.length]||''))return true;}return false;}
function groupAiSharedRoute(data,agents,policy,text){
 if(!policy?.enabled||groupAiSoloTarget(data,agents))return null;
 const clean=String(text||'').trim(),address=groupAiAddress(clean);
 if(!clean||clean.startsWith('@'))return null;
 const named=address?.named,question=/[?？]$/u.test(clean);
 if(!named&&!question)return null;
 if(!policy.ready)return {blocked:true};
 const leading=clean.match(/^([\p{L}]+)(?:[\s,:]|$)/u)?.[1]?.toLocaleLowerCase('ru-RU'),people=groupAiHumanNames(data);
 if(named){
  if(!address.prompt||people.some(n=>groupAiAliases[n]===address.provider)||/^[\p{L}]+[,:]/u.test(address.prompt)&&groupAiAddress(address.prompt)||Object.keys(groupAiAliases).some(n=>groupAiAliases[n]!==address.provider&&groupAiWord(address.prompt,n)))return {blocked:true};
 } else if(/^[\p{L}\p{N}_.-]+[,:]/u.test(clean)||leading&&Object.hasOwn(groupAiAliases,leading)||people.some(n=>groupAiWord(clean,n))||Object.keys(groupAiAliases).some(n=>groupAiWord(clean,n)))return {blocked:true};
 const provider=named?address.provider:policy.defaultProvider,agent=agents?.find(a=>a.enabled&&a.provider===provider);
 return agent?{provider,model:agent.model,route:named?'named':'default'}:{blocked:true};
}


function groupAiResultValid(turn,request){return turn&&turn.id===request.id&&turn.provider===request.provider&&turn.model===request.model&&['answered','pending','error'].includes(turn.status)&&(turn.status!=='answered'||typeof turn.answer==='string'&&turn.answer.trim()&&turn.answer.length<=1800);}
async function groupAiRecover(group,epoch,screen){
 const prior=groupAiTurns.get(group);
 if(['pending','publishing','dismissing'].includes(prior?.status))return true;
 try{
  const data=await groupAiCall('latest',{group},epoch,screen);
  if(data?.group!==group||!Object.hasOwn(data,'turn'))throw Error('invalid recovery');
  if(groupAiTurns.get(group)!==prior)return true;
  const t=data.turn;
  if(prior?.status==='unknown'&&t&&t.id!==prior.id)return true;
  if(t===null){
   // An ambiguous ask can have failed before its durable claim; keep its local
   // warning until explicitly closed. Other missing results were closed, published,
   // revoked, or no longer belong to the active roster revision.
   if(prior?.status!=='unknown')groupAiTurns.delete(group);
   return true;
  }
  if(!/^[a-f0-9]{32}$/.test(t.id||'')||!groupAiProviders.includes(t.provider)||typeof t.model!=='string'||!t.model||t.model.length>160||!Number.isFinite(t.created)||t.created<=0||!groupAiResultValid(t,t))throw Error('invalid recovery');
  const restored={id:t.id,provider:t.provider,model:t.model,status:t.status==='pending'?'unknown':t.status,solo:t.solo===true,shared:t.shared===true,...(t.status==='answered'?{answer:t.answer}:{})};
  if(!prior||prior.id!==restored.id||prior.provider!==restored.provider||prior.model!==restored.model||prior.status!==restored.status||prior.answer!==restored.answer||prior.solo!==restored.solo||prior.shared!==restored.shared)groupAiTurns.set(group,restored);
  return true;
 }catch(e){if([403,404].includes(e.status)&&groupsMvpCurrent(epoch,screen)){groupAiTurns.delete(group);return false;}return true;}
}

const groupsMvpWarning='Без сквозного шифрования: сервер создателя видит открытые тексты. Удаление участника не удаляет его прошлые копии.';
let groupsMvpEpoch=0,groupsMvpScreen=0,groupsMvpKey='',groupsMvpEntry=false,groupsMvpRows=[],groupsMvpDraft=null,groupsMvpInvite=null,groupsMvpTimer=0,groupsMvpBusy=0,groupsMvpBackGroup=null,homeGroupCatalogSeq=0;
const groupsMvpCurrent=(epoch,screen)=>epoch===groupsMvpEpoch&&!!key&&key===groupsMvpKey&&me&&screen===groupsMvpScreen;
function resetGroupsMvp(){groupRecordCancel();groupRecordDrafts.clear();groupRecordBusy.clear();if(groupsMvpOpen()||['Написать сообщение','Выбор участников','Группа','Новая группа','Приглашения в группу'].some(t=>$('modal-title').textContent===uiText(t)))closeModal();groupsComposeDraft=null;groupsComposeOutstanding.clear();groupsMvpBackGroup=null;clearTimeout(groupsMvpTimer);groupsMvpTimer=0;groupsMvpBusy=0;groupsMvpEpoch++;groupsMvpScreen++;homeGroupCatalogSeq++;groupsMvpKey=key;groupsMvpEntry=false;groupsMvpRows=[];if(typeof homeGroupUnreadSupported!=='undefined')homeGroupUnreadSupported=false;groupsMvpDraft=null;groupAiTurns.clear();groupAiKnown.clear();groupAiAutoAttempts.clear();}
function groupsMvpDialog(title,...children){clearTimeout(groupsMvpTimer);groupsMvpTimer=0;clearModalHistory();cleanupMediaModal();renderModalScreen(title,children);}
function groupStatusLabel(status){
 const labels={active:'Активно',joining:'Вступление',leaving:'Выход',rejected:'Отклонено',revoked:'Отозвано',unsupported:'Не поддерживается',queued:'В очереди',failed:'Ошибка',sent:'Отправлено',invited:'Приглашён',archived:'Архив',expired:'Истекло',host:'На твоём сервере',left:'Участник вышел',refused:'Отказано','refused-locally':'Отказано локально','local-unconfirmed':'Локально не подтверждено','rejoin-waiting':'Ожидается повторное вступление',ready:'Готово',synced:'Синхронизировано',waiting:'Ожидает'};
 return uiText(Object.hasOwn(labels,status)?labels[status]:'Неизвестный статус');
}
function groupsMvpOpen(){return $('modal').open&&($('modal-title').textContent.startsWith(uiText('Группы'))||!!groupsMvpBackGroup&&$('modal-title').textContent===uiText('Приглашения в группу'));}
async function groupsMvpCall(op,body,epoch,screen){
 if(!groupsMvpCurrent(epoch,screen))throw Error(uiText('Сеанс изменился'));
 groupsMvpBusy++;
 try{const data=await api('groups/'+op,body);
  if(!groupsMvpCurrent(epoch,screen))throw Error(uiText('Сеанс изменился'));
  return data;
 }finally{if(epoch===groupsMvpEpoch)groupsMvpBusy=Math.max(0,groupsMvpBusy-1);}
}
function groupsMvpAvatar(input){
 const file=input.files[0];if(!file)return Promise.resolve(null);
 if(file.size>8192||!['image/png','image/jpeg'].includes(file.type))return Promise.reject(Error(uiText('Аватар JPEG/PNG до 8 КиБ, до 512 × 512')));
 return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error(uiText('Не удалось открыть аватар')));r.readAsDataURL(file);});
}
function groupsMvpTitleField(value=''){const x=node('input');x.placeholder=uiText('Название группы');x.value=value;x.maxLength=120;x.setAttribute('aria-label',uiText('Название группы'));return x;}
function groupsMvpAvatarField(){const x=node('input');x.type='file';x.accept='image/png,image/jpeg';x.setAttribute('aria-label',uiText('Аватар группы (до 8 КиБ)'));return x;}
function groupsMvpConsent(text){const box=node('label'),check=node('input');check.type='checkbox';box.append(check,node('span',text));return {box,check};}
function groupsMvpInviteShape(g,recipient,host=null){
 if(!g||typeof g!=='object'||Array.isArray(g)||Object.keys(g).sort().join(',')!=='contact,expires,group,host,member,nonce,recipient,title,v'||g.v!==3||!/^[0-9a-f]{32}$/.test(g.contact)||g.recipient!==recipient||workerOrigin(recipient)!==recipient||workerOrigin(g.host)!==g.host||g.host===recipient||(host&&g.host!==host)||!/^[0-9a-f]{32}$/.test(g.group)||!/^[0-9a-f]{32}$/.test(g.member)||!/^[0-9a-f]{64}$/.test(g.nonce)||typeof g.title!=='string'||!g.title.trim()||g.title.length>120||!Number.isSafeInteger(g.expires))return null;
 const {v,contact,host:origin,group,member,nonce,expires,title}=g;return {v,contact,host:origin,group,member,nonce,recipient,expires,title};
}
function groupsMvpDecode(raw){
 try{if(typeof raw!=='string'||raw.length>2000)return null;return groupsMvpInviteShape(JSON.parse(raw),location.origin);}
 catch{return null;}
}
function updateHomeGroups(data,serial=++homeGroupCatalogSeq){
 if(serial!==homeGroupCatalogSeq||!Array.isArray(data.hosted)||!Array.isArray(data.memberships))return false;
 groupsMvpRows=[...data.hosted,...data.memberships].filter(g=>g&&typeof g.id==='string'&&/^[a-f0-9]{32}$/.test(g.id)&&typeof g.title==='string'&&g.title.trim());
 homeGroupUnreadSupported=data.unreadSupported===true&&groupsMvpRows.every(g=>homeValidUnread(g.unread));groupsMvpEntry=true;aiDialogFilterBar();contactRenderSig='';renderContacts();return true;
}
function homeGroupCards(q){const term=String(q||'').toLocaleLowerCase(uiLocale());return groupsMvpEntry?groupsMvpRows.filter(g=>(!homeUnreadOnly('groups')||g.unread>0)&&g.title.toLocaleLowerCase(uiLocale()).includes(term)):[];}
function appendHomeGroupCards(list,groups,q){
 if(!groupsMvpEntry)return;
 for(const g of groups){
  const row=node('div',undefined,'contact group-chat-row'),b=btn('',()=>groupsMvpView(g.id),'contact-main'),avatar=node('span',g.title.slice(0,1).toUpperCase(),'avatar'),desc=node('span',undefined,'desc');
  if(typeof g.avatar==='string'&&g.avatar.length<=11500&&/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(g.avatar)){const img=node('img',undefined,'avatar-photo');img.src=g.avatar;img.alt='';delete avatar.dataset.uiInitial;avatar.replaceChildren(img);}
  desc.append(node('strong',g.title),node('small',g.archived?uiText('Архив'):g.status?groupStatusLabel(g.status):uiText('Группа')));
  row.dataset.homeChatSelection='group:'+g.id;b.append(avatar,desc);if(homeGroupUnreadSupported&&g.unread>0)b.append(homeUnreadBadge(g.unread));row.append(b);list.append(row);
 }
 if(!groups.length)list.append(node('p',uiText(!q&&homeUnreadOnly('groups')?'Нет непрочитанных чатов':q?'Группы не найдены':'Пока нет групп'),'pending'));

}
async function refreshHomeGroups(background=false){
 if(!groupsMvpEntry||homeSection!=='chats'||!background&&aiDialogFilter!=='groups'||groupsMvpBusy)return;
 const epoch=groupsMvpEpoch,screen=groupsMvpScreen,serial=++homeGroupCatalogSeq;
 try{const data=await groupsMvpCall('list',{},epoch,screen);if(groupsMvpCurrent(epoch,screen))updateHomeGroups(data,serial);}
 catch(e){if(groupsMvpCurrent(epoch,screen)&&serial===homeGroupCatalogSeq&&[404,405].includes(e.status)){groupsMvpEntry=false;groupsMvpRows=[];homeGroupUnreadSupported=false;aiDialogFilterBar();contactRenderSig='';renderContacts();}}
}
async function probeGroupsMvp(){
 const epoch=groupsMvpEpoch,screen=groupsMvpScreen,serial=++homeGroupCatalogSeq;
 try{const data=await groupsMvpCall('list',{},epoch,screen);if(!updateHomeGroups(data,serial)&&!(groupsMvpCurrent(epoch,screen)&&groupsMvpEntry))return;
  if(groupsMvpInvite){const invite=groupsMvpInvite;groupsMvpInvite=null;groupsMvpJoin(invite);}
 }catch{if(groupsMvpInvite&&groupsMvpCurrent(epoch,screen)&&serial===homeGroupCatalogSeq){groupsMvpInvite=null;toast(uiText('Групповые чаты пока недоступны на твоём сервере.'));}}
}
async function groupsMvpList(){
 groupsMvpBackGroup=null;
 const epoch=groupsMvpEpoch,screen=++groupsMvpScreen,serial=++homeGroupCatalogSeq,data=await groupsMvpCall('list',{},epoch,screen);
 updateHomeGroups(data,serial);const rows=[...data.hosted,...data.memberships];
 const list=rows.length?rows.map(g=>btn(g.title+(g.archived?uiText(' · архив'):g.status&&g.status!=='active'?' · '+groupStatusLabel(g.status):''),()=>groupsMvpView(g.id),'secondary')):[node('small',uiText('Пока нет групп'))];
 groupsMvpDialog(uiText('Группы'),node('p',uiText(groupsMvpWarning)),btn(uiText('Создать группу'),()=>groupsMvpCreate(),'primary'),btn(uiText('Вступить по приглашению'),()=>groupsMvpJoin()),...list);
}
function groupsMvpCreate(){
 const requestId=id();
 const epoch=groupsMvpEpoch,screen=++groupsMvpScreen,title=groupsMvpTitleField(),avatar=groupsMvpAvatarField(),consent=groupsMvpConsent(uiText('Понимаю, что группа не защищена сквозным шифрованием.'));
 groupsMvpDialog(uiText('Группы · создать'),node('p',uiText(groupsMvpWarning)),title,node('small',uiText('Аватар JPEG/PNG до 8 КиБ, до 512 × 512 (необязательно)')),avatar,consent.box,
  btn(uiText('Создать'),async()=>{if(!consent.check.checked)throw Error(uiText('Подтверди предупреждение'));if(!title.value.trim())throw Error(uiText('Укажи название'));const data=await groupsMvpCall('create',{title:title.value.trim(),avatar:await groupsMvpAvatar(avatar),consent:true,requestId},epoch,screen);if(groupsMvpOpen())await groupsMvpView(data.group.id);},'primary'),
  btn(uiText('Список групп'),groupsMvpList));
}
function groupsMvpJoin(invite=null,fromSettings=false){
 groupsMvpBackGroup=null;
 const epoch=groupsMvpEpoch,screen=++groupsMvpScreen,field=node('textarea'),consent=groupsMvpConsent(uiText('Согласен вступить в группу без сквозного шифрования.')),rejoin=groupsMvpConsent(uiText('При повторе согласен заменить точно отклонённую попытку; при новом участии старая история меняется только после успеха.'));
 field.setAttribute('aria-label',uiText('Вставить ссылку-приглашение'));field.placeholder=uiText('Ссылка-приглашение в группу');field.maxLength=3000;
 function readInvite(){
  if(invite)return invite;
  try{const u=new URL(field.value.trim());if(u.origin===location.origin){const raw=new URLSearchParams(u.hash.slice(1)).get('groupJoin');return groupsMvpDecode(raw);}}catch{}
  return groupsMvpDecode(field.value.trim());
 }
 async function decide(accept){const i=readInvite();if(!i||i.expires<=Date.now())throw Error(uiText('Приглашение недействительно или уже истекло'));if(accept&&!consent.check.checked)throw Error(uiText('Подтверди предупреждение'));
  const data=await groupsMvpCall(accept?'accept':'refuse',{invite:i,consent:accept,...(accept?{rejoinConfirm:rejoin.check.checked}:{})},epoch,screen);if(data.status==='rejoin-waiting'){toast(data.warning||uiText('Операция не подтверждена. Старая история сохранена. Повтори эту же ссылку.'));return;}if(data.code==='group_unjoined_denied'){toast(uiText('Приглашение отклонено. Вставь правильное и подтверди замену отклонённой попытки.'));groupsMvpJoin(null,fromSettings);return;}invite=null;field.value='';if(groupsMvpOpen()){toast(uiText('Статус: ')+data.status);if(accept&&['active','queued','waiting'].includes(data.status))await groupsMvpView(i.group);else await groupsMvpList();}
 }
 const title=uiText('Группы · приглашение'),children=[node('p',uiText(groupsMvpWarning)),invite?node('h3',invite.title):field,consent.box,rejoin.box,btn(uiText('Вступить'),()=>decide(true),'primary'),btn(uiText('Отказаться'),()=>decide(false),'danger'),btn(uiText('Список групп'),groupsMvpList)];
 // Only the explicit Settings entry is a nested screen. Keep its Back stack on
 // the initial warning and a definitively rejected retry; normal group navigation
 // (including external invite links, accepted/refused joins and the group list)
 // still clears history and never suspends an invite field or a group token.
 const insideSettings=fromSettings&&$('modal').open&&($('modal-title').textContent===uiText('Настройки')||($('modal-title').textContent===title&&modalHistory.at(-1)?.title===uiText('Настройки')));
 if(insideSettings){clearTimeout(groupsMvpTimer);groupsMvpTimer=0;modal(title,...children);}
 else groupsMvpDialog(title,...children);
}
function groupChatAvatar(state){
 const avatar=node('span',state.title.slice(0,1).toUpperCase(),'avatar');
 if(typeof state.avatar==='string'&&state.avatar.length<=11500&&/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(state.avatar)){const image=node('img',undefined,'avatar-photo');image.src=state.avatar;image.alt='';delete avatar.dataset.uiInitial;avatar.replaceChildren(image);}
 return avatar;
}
async function groupsMvpProfile(group){
 const epoch=groupsMvpEpoch,screen=++groupsMvpScreen,data=await groupsMvpCall('state',{group,after:0},epoch,screen);
 const state=data.group,admin=data.members.some(m=>m.id===data.member&&m.role==='admin'),joined=data.hosted||data.status==='active',canSend=joined&&!state.archived;
 const children=[groupChatAvatar(state),node('h3',state.title),node('small',(data.hosted?uiText('На твоём сервере'):uiText('На сервере создателя'))+(state.archived?uiText(' · архив'):!joined?' · '+groupStatusLabel(data.status):'')),node('p',uiText(groupsMvpWarning))];
 const members=node('details');members.append(node('summary',uiText('Участники · ')+data.members.length),...data.members.map(m=>node('p',m.name+(m.role==='admin'?uiText(' · администратор'):''))));children.push(members);
 const refresh=async()=>{if(!data.hosted)await groupsMvpCall('sync',{group},epoch,screen);if(groupsMvpOpen())await groupsMvpView(group);};
 children.push(btn(uiText('Обновить сообщения'),refresh));
 async function event(kind,body={},target=null,clientId=id()){const result=await groupsMvpCall('event',{group,clientId,kind,body,target},epoch,screen);toast(uiText('Статус: ')+(result.status?groupStatusLabel(result.status):uiText('сохранено')));return result;}
 const unfinished=groupsComposeOutstanding.get(group);
 if(data.hosted&&admin&&canSend&&unfinished&&groupsComposeCurrent(unfinished))children.push(btn(uiText('Повторить незавершённое'),()=>groupsComposeIssueFromProfile(unfinished)));
 if(admin&&canSend){
  if(groupAiOwner(data)){
   const agents=await groupAiRead('list',{group},epoch,screen);
   if(!groupsMvpCurrent(epoch,screen))return;
   if(!agents)groupAiTurns.delete(group);else groupAiKnown.add(group);
   if(agents?.length){
    const roster=node('section',undefined,'group-ai-roster');roster.append(node('strong',uiText('ИИ на твоём сервере')),node('small',uiText(groupAiSoloTarget(data,agents)?groupAiSoloWarning:groupAiWarning)));
    for(const a of agents){
     const row=node('div',undefined,'group-ai-choice'),label=node('span',groupAiName(a.provider)+' · '+uiText('ИИ')),toggle=btn(uiText(a.enabled?'Отключить':'Добавить'),async()=>{
      if(!groupsMvpCurrent(epoch,screen)||!groupsMvpOpen()||toggle.disabled)return;
      if(!confirm(a.enabled?uiText('Отключить ИИ в этой группе?'):groupAiConsentWarning(agents)))return;
      toggle.disabled=true;
      try{const result=await groupAiCall('set',{group,provider:a.provider,enabled:!a.enabled,consent:true},epoch,screen);
       if(result.provider!==a.provider||result.enabled!==!a.enabled)throw Error(uiText('Настройка ИИ не подтверждена'));
       if(groupsMvpCurrent(epoch,screen)&&groupsMvpOpen())await groupsMvpProfile(group);
      }catch(e){if(groupsMvpCurrent(epoch,screen)&&groupsMvpOpen())toast(uiText('Настройка ИИ не подтверждена'));}finally{toggle.disabled=false;}
     },'secondary');row.append(groupAiAvatar(a.provider),label,toggle);roster.append(row);
    }
    children.push(roster);
    const shared=await groupAiReadShared(group,epoch,screen);
    if(!groupsMvpCurrent(epoch,screen))return;
    if(shared){
     const enabled=agents.filter(a=>a.enabled),box=node('section',undefined,'group-ai-roster'),select=node('select');
     box.append(node('strong',uiText('ИИ отвечает в переписке')),node('small',uiText(groupAiSharedWarning)));
     box.append(node('small',uiText('Участники · ')+data.members.map(m=>m.name).join(', ')));
     select.setAttribute('aria-label',uiText('ИИ для общих вопросов'));for(const a of enabled){const o=node('option',groupAiName(a.provider));o.value=a.provider;select.append(o);}
     select.value=enabled.some(a=>a.provider===shared.defaultProvider)?shared.defaultProvider:enabled[0]?.provider||'';
     box.append(node('small',uiText(shared.ready?'Включено':shared.enabled?'Требуется повторное согласие':'Выключено')),select);
     const save=btn(uiText(shared.enabled?'Подтвердить настройку ИИ':'Включить ответы ИИ'),async()=>{
      if(!select.value||save.disabled||!groupsMvpCurrent(epoch,screen))return;
      const selected=select.value;if(!enabled.some(a=>a.provider===selected))return;
      if(!confirm(uiText(groupAiSharedWarning)+'\n'+uiText('ИИ для общих вопросов')+': '+groupAiName(selected)+'\n'+uiText('Участники · ')+data.members.map(m=>m.name).join(', ')))return;
      save.disabled=true;
      try{
       const fresh=await groupsMvpCall('state',{group,after:0},epoch,screen),policy=await groupAiReadShared(group,epoch,screen);
       if(!groupsMvpCurrent(epoch,screen)||!groupAiOwner(fresh)||JSON.stringify(fresh.members)!==JSON.stringify(data.members)||!groupAiSharedEqual(shared,policy))throw Error(uiText(groupAiSharedStale));
       const result=groupAiSharedPolicy(await groupAiCall('shared-set',{group,enabled:true,defaultProvider:selected,expectedRevision:shared.revision,audienceDigest:shared.currentAudienceDigest,consent:true},epoch,screen));
       if(!result?.ready||result.defaultProvider!==selected)throw Error(uiText('Настройка ИИ не подтверждена'));
      }catch{if(groupsMvpCurrent(epoch,screen))toast(uiText('Настройка ИИ не подтверждена'));}
      finally{save.disabled=false;if(groupsMvpCurrent(epoch,screen)&&groupsMvpOpen())await groupsMvpProfile(group);}
     },'secondary');save.disabled=!enabled.length;box.append(save);
     if(shared.enabled)box.append(btn(uiText('Выключить ответы ИИ'),async()=>{
      if(!confirm(uiText('Выключить ответы ИИ'))||!groupsMvpCurrent(epoch,screen))return;
      try{const result=groupAiSharedPolicy(await groupAiCall('shared-set',{group,enabled:false,defaultProvider:null,expectedRevision:shared.revision,consent:true},epoch,screen));if(!result||result.enabled)throw Error();}
      catch{if(groupsMvpCurrent(epoch,screen))toast(uiText('Настройка ИИ не подтверждена'));}
      finally{if(groupsMvpCurrent(epoch,screen)&&groupsMvpOpen())await groupsMvpProfile(group);}
     },'secondary'));
     children.push(box);
    }
   }
  }
  if(data.hosted){children.push(btn(uiText('Пригласить участника'),()=>groupsMvpInviteScreen(group)));if(data.invitations?.length)children.push(btn(uiText('Приглашения · ')+data.invitations.length,()=>groupsMvpPendingInvites(group)));}
  children.push(btn(uiText('Название и аватар'),()=>groupsMvpEdit(group,state)));
  const target=node('select');target.setAttribute('aria-label',uiText('Участник для управления'));const empty=node('option',uiText('Выбери участника'));empty.value='';target.append(empty,...data.members.filter(m=>m.id!==data.member).map(m=>{const o=node('option',m.name);o.value=m.id;return o;}));
  children.push(target,btn(uiText('Передать роль администратора'),async()=>{if(!target.value||!confirm(uiText('Передать роль администратора этому участнику?')))return;await event('transfer',{},target.value);if(groupsMvpOpen())await groupsMvpView(group);}),btn(uiText('Удалить участника'),async()=>{if(!target.value||!confirm(uiText('Отозвать доступ? Уже полученные копии останутся.')))return;await event('kick',{},target.value);if(groupsMvpOpen())await groupsMvpView(group);},'danger'));
 }
 if(!data.hosted&&!admin&&joined)children.push(btn(uiText('Выйти из группы'),async()=>{if(!confirm(uiText('Выйти из группы?')))return;await event('leave');if(groupsMvpOpen()){groupsMvpBackGroup=null;await groupsMvpList();}},'danger'));
 if(data.hosted&&!state.archived)children.push(btn(uiText('Архивировать'),async()=>{if(!confirm(uiText('Архивировать эту группу?')))return;await event('archive');if(groupsMvpOpen())await groupsMvpView(group);},'danger'));
 if(data.rejoinExpired)children.push(btn(uiText('Восстановить истёкшую попытку'),async()=>{if(!confirm(uiText('Проверить прежнее вступление? При подтверждённом новом участии старая локальная история будет заменена, как уже согласовано; иначе она сохранится.')))return;const answer=await groupsMvpCall('recover-rejoin',{group,confirm:true},epoch,screen);toast(answer.warning||'Участие восстановлено');if(groupsMvpOpen())await groupsMvpView(group);}));
 if(data.status==='unsupported')children.push(btn(uiText('Повторить после обновления хоста'),async()=>{await groupsMvpCall('resume',{group,confirm:true},epoch,screen);if(groupsMvpOpen())await groupsMvpView(group);}));
 children.push(btn(uiText('Очистить у себя'),async()=>{if(!confirm(uiText('Очистить только своё представление? Другие копии останутся.')))return;await groupsMvpCall('clear',{group,confirm:true},epoch,screen);if(groupsMvpOpen())await groupsMvpView(group);},'danger'),btn(uiText('Открыть чат'),()=>groupsMvpView(group)));

 groupsMvpBackGroup=group;groupsMvpDialog(uiText('Группы · профиль'),...children);
}
async function groupsMvpView(group,after=null){
 const epoch=groupsMvpEpoch,screen=++groupsMvpScreen;
 const request=arg=>groupsMvpCall('state',{group,after:arg},epoch,screen);
 const latest=after===null;
 async function readPage(start){let page=await request(start??0),offset=start??0;if(start===null&&page.more){offset=Math.max(page.clearSeq,page.cursor-20);page=await request(offset);}return {page,offset};}
 let snapshot=await readPage(after),data=snapshot.page;
 const state=data.group,joined=data.hosted||data.status==='active',canSend=joined&&!state.archived;
 let groupRecordAvailable=false,groupRecordRender=null;const groupRecordPlayers=new Set();let groupRecordPreviews=null;if(data.mediaSupported===true&&joined){try{groupRecordAvailable=(await api('group-media/capability',{group},15000))?.version===1;}catch{}}if(!groupsMvpCurrent(epoch,screen))return;
 let aiAgents=groupAiOwner(data)?await groupAiRead('list',{group},epoch,screen):null;
 if(!groupsMvpCurrent(epoch,screen))return;
 if(!aiAgents)groupAiTurns.delete(group);else{groupAiKnown.add(group);if(!await groupAiRecover(group,epoch,screen))aiAgents=null;}
 let sharedProbe=aiAgents?await groupAiProbeShared(group,epoch,screen):{policy:null,state:'absent'},sharedPolicy=sharedProbe.policy,sharedCheckedAt=Date.now();
 if(!groupsMvpCurrent(epoch,screen))return;
 groupsMvpBackGroup=null;
 const body=node('section',undefined,'group-chat-screen'),header=btn('',()=>groupsMvpProfile(group),'group-chat-profile');
 header.setAttribute('aria-label',uiText('Настройки группы'));const description=node('span',undefined,'group-chat-description');
 const titleLine=node('span',undefined,'group-chat-titleline');titleLine.append(node('strong',state.title));description.append(titleLine,node('small',uiText('Участники · ')+data.members.length+' · '+uiText('Без сквозного шифрования')));header.append(groupChatAvatar(state),description,node('span','⋯','group-chat-more'));body.groupHeader=header;body.dataset.groupChatId=group;
 let publishedAi=new Map();
 async function readAiTranscript(page){
  if(!aiAgents||!groupAiOwner(page))return new Map();
  const ids=page.events.filter(e=>e.kind==='message'&&e.actor===page.member&&/^[a-f0-9]{32}$/.test(e.clientId||'')&&/^\[ИИ (GPT|Grok|Claude|Gemini|DeepSeek) от владельца\] /.test(e.body?.text||'')).map(e=>e.clientId).slice(0,20);
  if(!ids.length)return new Map();
  try{const result=await groupAiCall('transcript',{group,ids},epoch,screen);if(result?.group!==group||!Array.isArray(result.published))return new Map();return new Map(result.published.filter(x=>ids.includes(x.id)&&groupAiProviders.includes(x.provider)).map(x=>[x.id,x.provider]));}catch{return new Map();}
 }
 publishedAi=await readAiTranscript(data);if(!groupsMvpCurrent(epoch,screen))return;
 const priorShared=groupAiTurns.get(group);if(priorShared?.shared&&priorShared.status==='unknown'&&publishedAi.get(priorShared.id)===priorShared.provider)groupAiTurns.delete(group);
 const eventBox=node('div',undefined,'group-chat-history'),paging=node('div',undefined,'group-chat-pages'),events=node('div',undefined,'group-chat-events'),pendingStatus=node('small',undefined,'group-chat-pending');
 eventBox.setAttribute('role','log');eventBox.append(paging,events);pendingStatus.setAttribute('role','status');
 const groupReadSeen=new Set(),paintedGroupBubbles=new Map();let paintedGroupIdentity=null,groupReadBusy=false,groupReadQueued=false,groupReadBlocked=false,groupReadRetryAt=0;
 function scheduleGroupRead(){
  if(groupReadQueued||groupReadBlocked||data.unreadSupported!==true||data.group?.archived||!data.hosted&&data.status!=='active')return;
  groupReadQueued=true;homeScheduleVisibleRead(async()=>{
   groupReadQueued=false;
   if(!groupsMvpCurrent(epoch,screen)||!groupsMvpOpen()||groupReadBusy||groupReadBlocked||Date.now()<groupReadRetryAt||document.hidden)return;
   const seqs=[...new Set(homeVisibleUnreadRows(eventBox,'data-home-unread-seq').map(e=>Number(e.dataset.homeUnreadSeq)).filter(seq=>Number.isSafeInteger(seq)&&seq>0&&!groupReadSeen.has(seq)))].slice(0,20);
   if(!seqs.length)return;
   groupReadBusy=true;
   try{const result=await groupsMvpCall('read',{group,member:data.member,seqs},epoch,screen);if(!groupsMvpCurrent(epoch,screen)||!homeValidUnread(result?.unread))return;for(const seq of seqs)groupReadSeen.add(seq);homeApplyGroupUnread(group,result.unread);}
   catch(e){if([401,403,404,409].includes(e.status))groupReadBlocked=true;else groupReadRetryAt=Date.now()+30000;}
   finally{groupReadBusy=false;}
  });
 }
 eventBox.addEventListener?.('scroll',scheduleGroupRead,{passive:true});
 let groupActionPanel=null;
 eventBox.addEventListener?.('pointerdown',e=>{if(groupActionPanel&&!groupActionPanel.contains?.(e.target))closeGroupActions();},{passive:true});
 function closeGroupActions(){if(groupActionPanel){groupActionPanel.remove();groupActionPanel=null;}}
 function actionSource(e){return groupsMvpCurrent(epoch,screen)&&data.events.some(x=>x.seq===e.seq&&x.actor===e.actor&&x.clientId===e.clientId&&!x.hidden&&JSON.stringify(x.body)===JSON.stringify(e.body));}
 function actionDraft(text){
  if(!canSend||!message||message.value.trim()||sendChecking){toast(uiText('Сначала отправь или очисти текущий черновик'));return;}
  closeGroupActions();groupActionDraft=true;draftPinned=true;draftTarget=null;draftPolicy=null;draftHuman=true;message.value=text;message.oninput();message.focus();return true;
 }
 function openGroupActions(e,row,bubble,author,text,outgoing,verified){
  if(!actionSource(e)||!groupsMvpOpen())return;closeGroupActions();const panel=node('div',undefined,'group-message-actions message-actions-list');panel.setAttribute('role','menu');panel.setAttribute('aria-label',uiText('Действия с сообщением'));groupActionPanel=panel;
  const act=(name,fn,cls='')=>{const item=node('button',uiText(name),cls);item.type='button';item.setAttribute('role','menuitem');item.onclick=async()=>{if(!actionSource(e))return;try{await fn();}catch(error){toast(error.message||uiText('Ошибка сервера'));}};panel.append(item);};
  const recording=!!e.body.recording;
  if(canSend)act('Ответить',()=>actionDraft(groupActionQuote(author,text)));
  if(!recording&&typeof openMessageForwardText==='function')act('Переслать',()=>{closeGroupActions();return openMessageForwardText(uiText('Переслано от ')+author+':\n'+text,()=>actionSource(e));});
  if(!recording)act('Копировать',async()=>{closeGroupActions();await copy(text);});
  if(canSend&&outgoing&&!verified&&!recording)act('Отправить исправление',()=>{if(actionDraft(uiText('Исправление к сообщению №')+e.seq+':\n'+text))toast(uiText('Первоначальное сообщение останется в переписке'));});
  if(canSend&&data.hiddenSupported===true)act('Удалить у себя',async()=>{if(!confirm(uiText('Удалить сообщение только из твоего чата? Копия останется на сервере группы и у других участников.')))return;const result=await groupsMvpCall('hide',{group,member:data.member,seq:e.seq,confirm:true},epoch,screen);if(result?.hidden!==true)throw Error(uiText('Не удалось скрыть сообщение'));if(homeValidUnread(result.unread))homeApplyGroupUnread(group,result.unread);if(groupsMvpCurrent(epoch,screen)&&groupsMvpOpen()){closeGroupActions();await groupsMvpView(group,latest?null:snapshot.offset);}},'danger');
  if(!panel.childNodes.length){groupActionPanel=null;return;}panel.addEventListener?.('keydown',event=>{if(event.key==='Escape'){closeGroupActions();bubble.focus?.();}});row.append(panel);panel.firstElementChild?.focus?.();
 }
 function paintPage(page,start){
  const identity=groupMediaPageIdentity(page,start,publishedAi);
  if(groupRecordAvailable&&identity===paintedGroupIdentity){
   for(const e of page.events){const b=paintedGroupBubbles.get(e.seq);if(b){if(e.unread===true)b.dataset.homeUnreadSeq=String(e.seq);else delete b.dataset.homeUnreadSeq;}}
   pendingStatus.textContent=page.pending?.length?uiText('Очередь: ')+page.pending.map(e=>e.kind==='message'?(e.status==='failed'?uiText('Ошибка отправки'):uiText('Ожидает доставки')):groupStatusLabel(e.status)).join(' · '):'';pendingStatus.hidden=!pendingStatus.textContent;return;
  }
  paintedGroupIdentity=identity;paintedGroupBubbles.clear();closeGroupActions();
  const near=eventBox.scrollHeight-eventBox.scrollTop-eventBox.clientHeight<120;
  groupRecordPreviews?.close();groupRecordPreviews=groupRecordingPreviewQueue(eventBox,()=>groupsMvpCurrent(epoch,screen)&&groupsMvpOpen());for(const url of groupRecordPlayers){URL.revokeObjectURL(url);mediaModalUrls.delete(url);}groupRecordPlayers.clear();paging.replaceChildren();events.replaceChildren();let day='';
  for(const e of page.events){
   if(e.kind!=='message'||e.hidden===true)continue;
   const ai=publishedAi.get(e.clientId),prefix=ai?'[ИИ '+groupAiName(ai)+' от владельца] ':'',verified=!!ai&&e.body.text.startsWith(prefix);
   const outgoing=e.actor===page.member&&!verified,author=verified?groupAiName(ai)+' · '+uiText('ИИ от владельца'):(page.members.find(m=>m.id===e.actor)?.name||uiText('Участник')),stamp=new Date(e.created);
   const label=stamp.toLocaleDateString(uiLocale(),{day:'numeric',month:'long',year:'numeric'});if(label!==day){day=label;events.append(node('div',day,'day'));}
   const row=node('div',undefined,'group-message-row '+(outgoing?'out':verified?'in ai-in':'in')),bubble=node('div',undefined,'group-message-bubble');
   if(verified){const avatar=groupAiAvatar(ai);avatar.setAttribute('aria-hidden','true');row.append(avatar);}
   paintedGroupBubbles.set(e.seq,bubble);if(e.unread===true&&Number.isSafeInteger(e.seq)&&e.seq>0)bubble.dataset.homeUnreadSeq=String(e.seq);
   if(!outgoing)bubble.append(node('small',author,'group-message-author'));
   if(!groupRecordAvailable||verified||!renderGroupRecording(group,e,bubble,epoch,screen,groupRecordPlayers,groupRecordPreviews))bubble.append(node('p',verified?e.body.text.slice(prefix.length):e.body.text,'group-message-text'));bubble.append(node('small',stamp.toLocaleTimeString(uiLocale(),{hour:'2-digit',minute:'2-digit'}),'group-message-time'));row.append(bubble);
   if(outgoing){const avatar=node('span',undefined,'avatar group-message-avatar');avatar.setAttribute('aria-hidden','true');const name=me||page.members.find(m=>m.id===page.member)?.name||'?';paintAvatar(avatar,name.slice(0,1).toUpperCase(),null,typeof ownAvatarVersion==='number'?ownAvatarVersion:0,typeof ownAvatarPresent!=='undefined'&&ownAvatarPresent);row.append(avatar);}
   groupMessageActionGesture(bubble,()=>openGroupActions(e,row,bubble,author,verified?e.body.text.slice(prefix.length):e.body.text,outgoing,verified),closeGroupActions,()=>actionSource(e)&&groupsMvpOpen());
   events.append(row);
  }
  if(!events.childNodes.length)events.append(node('small',uiText('Сообщений на этой странице нет'),'pending'));
  const first=page.events[0]?.seq??page.cursor+1,last=page.events.at(-1)?.seq??start,step=20;
  if(first>page.clearSeq+1&&start>page.clearSeq)paging.append(btn(uiText('Предыдущие'),()=>groupsMvpView(group,Math.max(page.clearSeq,start-step)),'older'));
  if(page.more)paging.append(btn(uiText('Следующие'),()=>groupsMvpView(group,last),'older'),btn(uiText('Последние'),()=>groupsMvpView(group),'older'));
  pendingStatus.textContent=page.pending?.length?uiText('Очередь: ')+page.pending.map(e=>e.kind==='message'?(e.status==='failed'?uiText('Ошибка отправки'):uiText('Ожидает доставки')):groupStatusLabel(e.status)).join(' · '):'';
  pendingStatus.hidden=!pendingStatus.textContent;
  if(near)eventBox.scrollTop=eventBox.scrollHeight;
 }
 paintPage(data,snapshot.offset);body.append(header,eventBox,pendingStatus);
 const aiArea=node('div',undefined,'group-ai-local');
 const aiRecipient=node('small',undefined,'group-ai-recipient');aiRecipient.hidden=true;aiRecipient.setAttribute('role','status');titleLine.append(aiRecipient);
 let message=null,draftPinned=false,draftTarget=null,draftPolicy=null,draftHuman=false,groupActionDraft=false,humanChoice=null,sendChecking=false,groupSend=null;
 const lengthNote=node('small',undefined,'group-chat-length');lengthNote.id='group-text-byte-limit';lengthNote.hidden=true;lengthNote.setAttribute('role','status');
 const directStatus=node('small',undefined,'group-ai-direct-status');directStatus.setAttribute('role','status');directStatus.hidden=true;
 const directChanged='Получатель изменился. Очисти черновик или укажи @имя ИИ.';
 function directTarget(){return groupAiSoloTarget(data,aiAgents);}
 function sharedRoute(text){
  // A transient failure is not evidence the capability is disabled. Keep
  // existing solo/@ workflows, but require deliberate People selection if a
  // possible shared question has no verified routing policy.
  const clean=String(text||'').trim();
  if(sharedProbe.state==='unknown'&&aiAgents&&!groupAiSoloTarget(data,aiAgents)&&!clean.startsWith('@')&&(groupAiAddress(clean)?.named||/[?？]$/u.test(clean)))return {blocked:true,unavailable:true};
  return groupAiSharedRoute(data,aiAgents,sharedPolicy,text);
 }
 function rememberSharedProbe(probe){sharedProbe=probe;sharedPolicy=probe.policy;sharedCheckedAt=Date.now();}
 function sharedPollDue(){
  if(sharedProbe.state==='absent')return false;
  const active=sharedProbe.state==='available'&&(!!sharedRoute(message?.value)||!!groupAiTurns.get(group)?.shared);
  return Date.now()-sharedCheckedAt>=(active?10000:60000);
 }

 function sharedDraftChanged(text){
  if(!draftPinned||String(text||'').trimStart().startsWith('@')||draftHuman)return false;
  const current=sharedRoute(text),prior=groupAiSharedRoute(data,aiAgents,draftPolicy,text);
  return !!(current||prior||draftPolicy?.enabled&&(groupAiAddress(text)?.named||/[?？]$/u.test(text.trim())))&&!groupAiSharedEqual(draftPolicy,sharedPolicy);
 }

 // The server limits UTF-8 bytes, not JavaScript characters; keep the entire
 // draft, including paste, and validate the intended routing before any send.
 function syncGroupLength(){
  if(!message||!groupSend)return true;
  const text=message.value,route=draftHuman?null:sharedRoute(text);
  let payload=text,max=2000;
  if(!draftHuman&&!route&&!sharedDraftChanged(text)){
   const address=groupAiAddress(text),target=directTarget(),pinned=draftPinned?draftTarget:target;
   if(address||pinned||target){
    const provider=address?.provider||(pinned||target)?.provider,prompt=address?.prompt??text,solo=!address||!!target&&target.provider===provider;
    if(solo)payload=prompt;
    else{payload='@'+provider+' '+prompt;max=3000;}
   }
  }
  const used=new TextEncoder().encode(payload).length,invalid=used>max;
  lengthNote.hidden=!invalid;lengthNote.textContent=invalid?uiText('Сообщение слишком длинное. Сократи текст.')+' '+used+' / '+max+' '+uiText('байт'):'';
  message.setAttribute('aria-invalid',String(invalid));groupSend.setAttribute('aria-disabled',String(invalid));return !invalid;
 }
 function syncDirectTarget(){
  if(!message)return;
  const target=directTarget(),address=groupAiAddress(message.value),explicit=!!address,addressed=address?.provider,soloMode=!draftHuman&&!!target&&(!explicit||addressed===target.provider),stale=!draftHuman&&!explicit&&draftPinned&&!groupAiSameTarget(draftTarget,target);
  const explicitAgent=explicit&&aiAgents?.find(a=>a.enabled&&a.provider===addressed)&&!(address.named&&groupAiNameConflict(data,addressed));
  const route=sharedRoute(message.value),sharedStale=sharedDraftChanged(message.value),sharedBlocked=!!route?.blocked&&!draftHuman,sharedChosen=route&&!route.blocked&&!sharedStale&&!draftHuman;
  const recipient=!stale&&!sharedStale&&!sharedBlocked&&!draftHuman&&(sharedChosen?route.provider:soloMode&&(!explicit||explicitAgent)?target.provider:explicitAgent?addressed:null);
  message.placeholder=stale?uiText(directChanged):soloMode?uiText('Сообщение для ')+groupAiName(target.provider):uiText('Сообщение…');
  message.setAttribute('aria-label',soloMode&&!stale?uiText('Сообщение для ')+groupAiName(target.provider):uiText('Сообщение в группу'));
  directStatus.hidden=!stale;directStatus.textContent=stale?uiText(directChanged):'';
  aiRecipient.hidden=!recipient&&!draftHuman;aiRecipient.textContent=draftHuman?uiText('Людям'):recipient?groupAiName(recipient)+uiText(sharedChosen?' · API · группе':soloMode?' · API':' · API · только тебе'):'';
  if(sharedStale||sharedBlocked){directStatus.hidden=false;directStatus.textContent=uiText(sharedStale||route?.unavailable?groupAiSharedStale:groupAiSharedAmbiguous);}
  if(sharedChosen){message.placeholder=uiText('Сообщение для ')+groupAiName(route.provider);message.setAttribute('aria-label',uiText('Сообщение для ')+groupAiName(route.provider));}
  if(humanChoice){humanChoice.hidden=groupActionDraft||!(route||sharedStale||draftHuman);humanChoice.textContent=uiText(draftHuman?'ИИ':'Людям');humanChoice.setAttribute('aria-label',uiText(draftHuman?'Вернуть выбор ИИ':'Отправить людям'));}
  syncGroupLength();
 }
 async function freshAiTarget(provider,model,solo,named=false){
  try{
   const current=await request(0);if(!aiCurrent()||current?.group?.id!==group||!groupAiOwner(current)||named&&groupAiNameConflict(current,provider))return false;
   const agents=await groupAiRead('list',{group},epoch,screen);if(!aiCurrent()||!agents)return false;
   const chosen=agents.find(a=>a.provider===provider&&a.enabled&&a.model===model);
   return chosen&&(!solo||groupAiSameTarget(groupAiSoloTarget(current,agents),{provider,model}))?current:null;
  }catch{return false;}
 }

 function aiCurrent(){return groupsMvpCurrent(epoch,screen)&&groupsMvpEntry&&groupsMvpOpen()&&groupAiOwner(data);}
 async function autoPublishSolo(turn){
  const attempt=group+':'+turn.id;if(!aiCurrent()||!aiAgents?.soloDirect||groupAiTurns.get(group)!==turn||!turn.solo||turn.status!=='answered'||groupAiAutoAttempts.has(attempt))return;
  groupAiAutoAttempts.add(attempt);turn.status='publishing';paintAi();
  let result=null;
  try{
   for(let n=0;n<2;n++){
    const current=await freshAiTarget(turn.provider,turn.model,true);
    if(!current||!aiCurrent()||groupAiTurns.get(group)!==turn){turn.status='answered';return;}
    try{result=await groupAiCall('publish',{group,provider:turn.provider,id:turn.id,consent:true,expectedSeq:current.cursor,solo:true},epoch,screen);break;}
    catch(e){if(e.status===409&&n===0)continue;throw e;}
   }
   if(result?.published!==true)throw Error('unconfirmed');
   if(groupsMvpEpoch===epoch&&groupAiTurns.get(group)===turn)groupAiTurns.delete(group);
   if(aiCurrent())await groupsMvpView(group);
  }catch(e){
   if(groupsMvpEpoch===epoch&&groupAiTurns.get(group)===turn){turn.status=e.status===409?'answered':'publishUnknown';
    if(aiCurrent()){await groupAiRecover(group,epoch,screen);if(aiCurrent()&&!groupAiTurns.has(group))await groupsMvpView(group);}
   }
  }finally{if(aiCurrent())paintAi();}
 }

 function paintAi(){
  syncDirectTarget();aiArea.replaceChildren();const turn=groupAiTurns.get(group);aiArea.hidden=!aiAgents||!turn;if(aiArea.hidden)return;
  const result=node('div',undefined,'group-ai-local-result');result.append(node('small',groupAiName(turn.provider)+' · '+uiText(turn.shared?'Ответ ИИ · только тебе, вопрос может быть в группе':'ИИ · только тебе')));
  if(typeof turn.answer==='string')result.append(node('p',turn.answer,'group-message-text'));
  const text={pending:'ИИ отвечает…',unknown:'Запрос не подтверждён. Возможно, он был оплачен. Автоповтора нет.',error:'Ответ не получен. Запрос мог быть оплачен.',publishing:'Публикуем…',publishUnknown:'Публикация не подтверждена. Проверь историю группы. Автоповтора нет.',dismissing:'Закрываем…',dismissUnknown:'Закрытие не подтверждено. Проверь результат после обновления.'}[turn.status];
  if(text)result.append(node('small',uiText(text)));
  if(turn.status==='answered'&&(!turn.solo||!aiAgents?.soloDirect||groupAiAutoAttempts.has(group+':'+turn.id))){
   const publish=btn(uiText('Опубликовать в группе'),async()=>{
    if(!aiCurrent()||groupAiTurns.get(group)!==turn||turn.status!=='answered')return;
    turn.status='publishing';paintAi();
    try{
     const result=await groupAiCall('publish',{group,provider:turn.provider,id:turn.id,consent:true,expectedSeq:data.cursor},epoch,screen);
     if(result.published!==true)throw Error('unconfirmed');
     if(groupsMvpEpoch===epoch&&groupAiTurns.get(group)===turn)groupAiTurns.delete(group);
     if(aiCurrent())await groupsMvpView(group);
    }catch(e){if(groupsMvpEpoch===epoch&&groupAiTurns.get(group)===turn){if([403,404].includes(e.status)){aiAgents=null;groupAiTurns.delete(group);}else turn.status='publishUnknown';if(aiCurrent())paintAi();}}
   },'secondary');result.append(publish);
  }
  if(!['pending','publishing','dismissing'].includes(turn.status)&&(!turn.solo||!aiAgents?.soloDirect||turn.status!=='answered'||groupAiAutoAttempts.has(group+':'+turn.id)))result.append(btn(uiText('Закрыть результат'),async()=>{
   if(!aiCurrent()||groupAiTurns.get(group)!==turn||['pending','publishing','dismissing'].includes(turn.status))return;
   if(turn.status==='unknown'&&!confirm(uiText('Закрыть неподтверждённый запрос? Ответ может ещё прийти, а API — списать средства. Повтора не будет.')))return;
   turn.status='dismissing';paintAi();
   try{
    const response=await groupAiCall('dismiss',{group,provider:turn.provider,id:turn.id,confirm:true},epoch,screen);
    if(response.dismissed!==true&&response.published!==true&&response.missing!==true)throw Error('unconfirmed');
    if(groupsMvpEpoch===epoch&&groupAiTurns.get(group)===turn)groupAiTurns.delete(group);
    if(response.missing===true&&aiCurrent())toast(uiText('Запрос пока не найден. Если ответ появится, он восстановится.'));
   }catch(e){if(groupsMvpEpoch===epoch&&groupAiTurns.get(group)===turn){if([403,404].includes(e.status)){aiAgents=null;groupAiTurns.delete(group);}else turn.status='dismissUnknown';}}
   finally{if(aiCurrent())paintAi();}
  },'secondary'));
  aiArea.append(result);
 }
 async function askAi(provider,text,solo=false,named=false,sourceText=text){
  if(!aiCurrent()||!aiAgents)return false;
  const agent=aiAgents.find(a=>a.provider===provider&&a.enabled);
  if(!agent){toast(uiText('Сначала подключи ИИ в настройках этой группы'));return true;}
  if(groupAiTurns.has(group)){toast(uiText('Сначала закрой или опубликуй прежний результат ИИ'));return true;}
  if(new TextEncoder().encode(text).length>3000||text.includes('\uFFFC')||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)){toast(uiText('Вопрос ИИ должен быть обычным текстом до 3000 байт'));return true;}
  if(solo&&new TextEncoder().encode(text.slice(('@'+provider+' ').length)).length>2000){toast(uiText('Вопрос ИИ в этом чате должен быть до 2000 байт'));return true;}
  const originalTarget=draftPinned?draftTarget:directTarget();
  const turn={id:id(),provider,model:agent.model,status:'pending',solo};groupAiTurns.set(group,turn);
  if(groupsMvpDraft?.group===group)groupsMvpDraft=null;message.value='';message.oninput();paintAi();
  try{
   const result=await groupAiCall('ask',{group,provider,id:turn.id,model:turn.model,text,consent:true,...(solo?{solo:true}:{}),...(named?{named:true}:{})},epoch,screen);
   if(result?.turn===null){if(groupsMvpEpoch===epoch&&groupAiTurns.get(group)===turn)groupAiTurns.delete(group);return true;}
   if(!groupAiResultValid(result.turn,turn))throw Error('unconfirmed');
   if(groupsMvpEpoch===epoch&&groupAiTurns.get(group)===turn){turn.status=result.turn.status==='pending'?'unknown':result.turn.status;if(turn.status==='answered')turn.answer=result.turn.answer;turn.solo=result.turn.solo===true;}
   if(aiCurrent()&&turn.status==='answered'&&turn.solo)await autoPublishSolo(turn);
  }catch(e){
   if(groupsMvpEpoch===epoch&&groupAiTurns.get(group)===turn){
    if([400,403,404,409,429].includes(e.status)){
     groupAiTurns.delete(group);
     if(aiCurrent()&&!message.value.trim()){
      draftPinned=true;draftTarget=originalTarget;message.value=sourceText;
      groupsMvpDraft={group,text:sourceText,id:id(),aiDirect:originalTarget};
      message.oninput();toast(e.message||uiText(directChanged));
     }
     if([403,404].includes(e.status))aiAgents=null;
     else if(e.status===429&&aiCurrent())await groupAiRecover(group,epoch,screen);
    }else turn.status='unknown';
   }
  }
  finally{if(aiCurrent())paintAi();}
  return true;
 }
 async function askShared(route,text,policy){
  if(!aiCurrent()||!aiAgents||groupAiTurns.has(group)){toast(uiText('Сначала закрой или опубликуй прежний результат ИИ'));return;}
  if(new TextEncoder().encode(text.trim()).length>2000||text.includes('\uFFFC')||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)){toast(uiText('Вопрос ИИ в этом чате должен быть до 2000 байт'));return;}
  const originalDraft=groupsMvpDraft,originalPolicy=draftPolicy,originalTarget=draftTarget,turn={id:id(),provider:route.provider,model:route.model,status:'pending',shared:true};groupAiTurns.set(group,turn);
  groupsMvpDraft=null;message.value='';message.oninput();paintAi();
  try{
   const result=await groupAiCall('shared-ask',{group,provider:route.provider,id:turn.id,model:route.model,text,route:route.route,policyRevision:policy.revision,audienceDigest:policy.currentAudienceDigest,rosterDigest:policy.rosterDigest,consent:true},epoch,screen);
   if(result?.turn===null&&result.published===true&&Number.isSafeInteger(result.seq)){
    if(groupsMvpEpoch===epoch&&groupAiTurns.get(group)===turn)groupAiTurns.delete(group);
    if(aiCurrent())await groupsMvpView(group);return;
   }
   if(!groupAiResultValid(result?.turn,turn))throw Error('unconfirmed');
   if(groupsMvpEpoch===epoch&&groupAiTurns.get(group)===turn){turn.status=result.turn.status==='pending'?'unknown':result.turn.status;if(turn.status==='answered')turn.answer=result.turn.answer;}
  }catch(e){
   if(groupsMvpEpoch===epoch&&groupAiTurns.get(group)===turn){
    if([400,401,403,404,409,429,503].includes(e.status)){
     groupAiTurns.delete(group);
     if(aiCurrent()&&!message.value.trim()){draftPinned=true;draftPolicy=originalPolicy;draftTarget=originalTarget;message.value=text;groupsMvpDraft=originalDraft||{group,text,id:id(),aiDirect:originalTarget,aiShared:originalPolicy};message.oninput();toast(e.message||uiText(groupAiSharedStale));}
     if([404,503].includes(e.status))rememberSharedProbe({policy:null,state:e.status===404?'absent':'unknown'});
     if(e.status===429&&aiCurrent())await groupAiRecover(group,epoch,screen);
    }else turn.status='unknown';
   }
  }finally{if(aiCurrent())paintAi();}
 }
 body.append(aiArea,directStatus);
 if(!canSend)body.append(node('small',state.archived?uiText('Архив · только для чтения'):groupStatusLabel(data.status),'group-chat-pending'));
 if(canSend){
  message=node('textarea',undefined,'group-chat-field');message.rows=1;message.setAttribute('aria-label',uiText('Сообщение в группу'));message.placeholder=uiText('Сообщение…');message.setAttribute('aria-describedby','group-text-byte-limit');message.value=groupsMvpDraft?.group===group?groupsMvpDraft.text:'';if(message.value.trim()){draftPinned=true;draftTarget=groupsMvpDraft.aiDirect||null;draftPolicy=groupsMvpDraft.aiShared||null;groupActionDraft=groupsMvpDraft.humanOnly===true;draftHuman=groupActionDraft||groupsMvpDraft.aiHuman===true;}
  const compose=node('form',undefined,'group-chat-compose');
  const send=btn(uiText('Отправить'),async()=>{
   const text=message.value;if(!text.trim()||sendChecking||!groupsMvpCurrent(epoch,screen)||!groupsMvpOpen())return;
   if(!syncGroupLength()){toast(lengthNote.textContent);return;}
   const route=sharedRoute(text),sharedStale=sharedDraftChanged(text);
   if(!draftHuman&&(route||sharedStale)){
    if(sharedStale||route.blocked){toast(uiText(sharedStale||route.unavailable?groupAiSharedStale:groupAiSharedAmbiguous));return;}
    const policy=sharedPolicy;sendChecking=true;send.disabled=true;
    try{
     const current=await request(0),agents=await groupAiRead('list',{group},epoch,screen),probe=await groupAiProbeShared(group,epoch,screen),fresh=probe.policy;
     if(!aiCurrent())return;
     rememberSharedProbe(probe);syncDirectTarget();
     const selected=groupAiSharedRoute(current,agents,fresh,text);
     if(!aiCurrent()||message.value!==text||!groupAiOwner(current)||!groupAiSharedEqual(policy,fresh)||JSON.stringify(selected)!==JSON.stringify(route)){directStatus.hidden=false;directStatus.textContent=uiText(groupAiSharedStale);toast(uiText(groupAiSharedStale));return;}
     await askShared(route,text,policy);
    }catch{if(aiCurrent())toast(uiText(groupAiSharedStale));}
    finally{sendChecking=false;send.disabled=false;}
    return;
   }
   const address=draftHuman?null:groupAiAddress(text),mention=!!address,provider=mention?groupAiMention(text):null,target=draftHuman?null:directTarget(),pinned=draftHuman?null:draftPinned?draftTarget:target;
   if(address?.named&&groupAiNameConflict(data,address.provider)){toast(uiText('Имя совпадает с участником. Для ИИ явно укажи @имя.'));return;}
   if(mention||pinned||target){
    if(mention&&!provider){toast(uiText('Напиши вопрос после @имени ИИ'));return;}
    if(!mention&&!groupAiSameTarget(pinned,target)){toast(uiText(directChanged));return;}
    const agent=mention?aiAgents?.find(a=>a.provider===provider&&a.enabled):pinned;
    const solo=!mention||!!target&&target.provider===agent?.provider;
    if(!agent){toast(uiText('ИИ в этой группе недоступен'));return;}
    sendChecking=true;send.disabled=true;
    try{
     if(!await freshAiTarget(agent.provider,agent.model,solo,address?.named===true)||!aiCurrent()||message.value!==text){if(groupsMvpCurrent(epoch,screen)&&groupsMvpOpen()){directStatus.hidden=false;directStatus.textContent=uiText(directChanged);toast(uiText(directChanged));}return;}
     await askAi(agent.provider,'@'+agent.provider+' '+(mention?groupAiAddress(text).prompt:text),solo,address?.named===true,text);
    }finally{sendChecking=false;send.disabled=false;}
    return;
   }
   if(!groupsMvpDraft||groupsMvpDraft.group!==group||groupsMvpDraft.text!==text)groupsMvpDraft={group,text,id:id(),aiDirect:null,...(groupActionDraft?{humanOnly:true,aiHuman:true}:{})};
   const sent=groupsMvpDraft;await groupsMvpCall('event',{group,clientId:sent.id,kind:'message',body:{text},target:null},epoch,screen);if(groupsMvpDraft===sent)groupsMvpDraft=null;if(groupsMvpOpen())await groupsMvpView(group);
  },'group-chat-send');
  send.setAttribute('aria-label',uiText('Отправить'));send.textContent='↑';send.title=uiText('Отправить');aiChatUseIcon(send,'#composer .send svg');compose.onsubmit=e=>{e.preventDefault();if(!send.disabled)void send.onclick();};
  let groupComposing=false;
  message.addEventListener?.('compositionstart',()=>{groupComposing=true;});
  message.addEventListener?.('compositionend',()=>{groupComposing=false;});
  message.addEventListener?.('blur',()=>{groupComposing=false;});
  message.onkeydown=e=>composerEnter(e,groupComposing,()=>{if(!send.disabled&&!sendChecking)compose.requestSubmit();});
  installComposerSendFocus(send,message,()=>groupComposing);

  const resize=()=>{if(message.style){message.style.height='auto';message.style.height=Math.min(120,Math.max(46,message.scrollHeight||46))+'px';}};
  message.oninput=()=>{
   if(!groupActionDraft&&message.value.trimStart().startsWith('@'))draftHuman=false;
   if(!message.value.trim()){groupsMvpDraft=null;draftPinned=false;draftTarget=null;draftPolicy=null;draftHuman=false;groupActionDraft=false;}
   else{if(!draftPinned){draftPinned=true;draftTarget=groupAiCommand(message.value)?null:directTarget();draftPolicy=sharedPolicy;}if(!groupsMvpDraft||groupsMvpDraft.group!==group||groupsMvpDraft.text!==message.value)groupsMvpDraft={group,text:message.value,id:id(),aiDirect:draftTarget,aiShared:draftPolicy,aiHuman:draftHuman,...(groupActionDraft?{humanOnly:true}:{})};}
   resize();syncDirectTarget();
  };
  humanChoice=btn(uiText('Людям'),()=>{if(groupActionDraft||sendChecking||!message.value.trim()||!aiCurrent())return;draftHuman=!draftHuman;groupsMvpDraft={group,text:message.value,id:id(),aiDirect:draftTarget,aiShared:draftPolicy,aiHuman:draftHuman,...(groupActionDraft?{humanOnly:true}:{})};syncDirectTarget();},'group-ai-human-choice');humanChoice.hidden=true;humanChoice.type='button';
  groupSend=send;body.append(lengthNote);compose.append(message,humanChoice,send);body.append(compose);syncGroupLength();
  if(groupRecordAvailable){const area=node('div',undefined,'group-record-area'),record=node('button',undefined,'group-record-button');record.type='button';area.hidden=true;compose.append(record);body.append(area);compose.classList.add('group-record-enabled');groupRecordRender=installGroupRecording(group,epoch,screen,area,record,data.member,async()=>{if(!data.hosted)await groupsMvpCall('sync',{group},epoch,screen);if(groupsMvpCurrent(epoch,screen)&&groupsMvpOpen())await groupsMvpView(group);});}
 }
 groupsMvpDialog(uiText('Группы · чат'),body);if(groupRecordRender)groupRecordRender();paintAi();
 const recovered=groupAiTurns.get(group);if(recovered?.solo&&recovered.status==='answered')await autoPublishSolo(recovered);
 if(!groupsMvpCurrent(epoch,screen))return;
 if(latest)eventBox.scrollTop=eventBox.scrollHeight;scheduleGroupRead();
 const metadata=d=>JSON.stringify([d.group,d.status,d.role,d.members,d.member,d.invitations,d.rejoinExpired]);
 // Complement shared-policy cadence: quiet roster/latest discovery every 60s;
 // preserve 10s polling for an active private result or targeted draft.
 let aiIdleTicks=0;const aiIdleInterval=6;
 function schedule(){if(groupsMvpCurrent(epoch,screen)&&groupsMvpOpen())groupsMvpTimer=setTimeout(poll,10000);}
 async function poll(){
  groupsMvpTimer=0;if(!groupsMvpCurrent(epoch,screen)||!groupsMvpOpen())return;
  if(document.hidden||groupsMvpBusy){if(document.hidden)aiIdleTicks=aiIdleInterval-1;schedule();return;}
  try{
   if(!data.hosted&&['active','joining','leaving'].includes(data.status))await groupsMvpCall('poll',{group},epoch,screen);
   if(groupsMvpBusy||!groupsMvpOpen())return;
   const next=await readPage(latest?null:snapshot.offset);
   if(groupsMvpBusy||!groupsMvpOpen())return;
   if(metadata(next.page)!==metadata(data)){
    if(message?.value.trim()&&(!groupsMvpDraft||groupsMvpDraft.group!==group||groupsMvpDraft.text!==message.value))groupsMvpDraft={group,text:message.value,id:id(),aiDirect:draftPinned?draftTarget:directTarget(),aiShared:draftPolicy,aiHuman:draftHuman,...(groupActionDraft?{humanOnly:true}:{})};
    await groupsMvpView(group,latest?null:snapshot.offset);return;
   }
   if(JSON.stringify(next)!==JSON.stringify(snapshot)){snapshot=next;data=next.page;publishedAi=await readAiTranscript(data);if(!groupsMvpCurrent(epoch,screen)||!groupsMvpOpen())return;paintPage(data,snapshot.offset);const uncertain=groupAiTurns.get(group);if(uncertain?.shared&&uncertain.status==='unknown'&&publishedAi.get(uncertain.id)===uncertain.provider){groupAiTurns.delete(group);paintAi();}}
   scheduleGroupRead();
   const aiActive=!!groupAiTurns.get(group)||!!message?.value.trim()&&!!(groupAiAddress(message.value)||directTarget()||sharedRoute(message.value));
   if(groupAiOwner(data)&&aiAgents!==null&&(aiActive||sharedPollDue()||++aiIdleTicks>=aiIdleInterval)){
    aiIdleTicks=0;
    const fresh=await groupAiRead('list',{group},epoch,screen);if(!groupsMvpCurrent(epoch,screen)||!groupsMvpOpen())return;
    const previousPolicy=sharedPolicy,previousProbeState=sharedProbe.state;
    if(!fresh)rememberSharedProbe({policy:null,state:'unknown'});
    else if(sharedPollDue()){const probe=await groupAiProbeShared(group,epoch,screen);if(!groupsMvpCurrent(epoch,screen)||!groupsMvpOpen())return;rememberSharedProbe(probe);}
    if(fresh?.soloDirect!==aiAgents?.soloDirect||JSON.stringify(fresh)!==JSON.stringify(aiAgents)||!groupAiSharedEqual(previousPolicy,sharedPolicy)||previousProbeState!==sharedProbe.state){aiAgents=fresh;if(!fresh)groupAiTurns.delete(group);paintAi();}
    const prior=groupAiTurns.get(group);
    if(aiAgents&&(!prior||['unknown','publishUnknown','dismissUnknown','answered','error'].includes(prior.status))){
     if(!await groupAiRecover(group,epoch,screen))aiAgents=null;
     if(!groupsMvpCurrent(epoch,screen)||!groupsMvpOpen())return;
     if(groupAiTurns.get(group)!==prior||aiAgents===null)paintAi();
     const restored=groupAiTurns.get(group);if(restored?.solo&&restored.status==='answered')await autoPublishSolo(restored);
    }
   }

  }catch{/* next visible poll or explicit refresh; no synthetic success */}
  finally{schedule();}
 }
 schedule();
}
function groupsMvpEdit(group,state){const epoch=groupsMvpEpoch,screen=++groupsMvpScreen,title=groupsMvpTitleField(state.title),avatar=groupsMvpAvatarField();
 groupsMvpDialog(uiText('Группы · настройки'),title,avatar,btn(uiText('Сохранить'),async()=>{await groupsMvpCall('event',{group,clientId:id(),kind:'update',body:{title:title.value.trim(),avatar:await groupsMvpAvatar(avatar)||state.avatar}},epoch,screen);if(groupsMvpOpen())await groupsMvpView(group);},'primary'),btn(uiText('Открыть чат'),()=>groupsMvpView(group)));}
function groupsMvpInviteLabel(c){const name=c.name||uiText('Контакт');return contacts.some(x=>x.peer&&x.peer!==c.peer&&!x.archived&&(x.name||uiText('Контакт'))===name)?name+' · '+new URL(c.peer).hostname:name;}
function groupsMvpShowInvite(group,selected,data){
 const invite=selected&&groupsMvpInviteShape(data.invite,selected.peer,location.origin);if(!invite||invite.contact!==selected.id||invite.group!==group)throw Error(uiText('Некорректное приглашение или адрес получателя'));
 const link=invite.recipient+'/#groupJoin='+encodeURIComponent(JSON.stringify(invite));groupsMvpDialog(uiText('Группы · ссылка'),node('p',uiText('Скопируй ссылку и отправь её только этому контакту.')),node('strong',groupsMvpInviteLabel(selected)),...linkBox(link),btn(uiText('Открыть чат'),()=>groupsMvpView(group)));
}
async function groupsMvpInviteScreen(group){
 const epoch=groupsMvpEpoch,screen=++groupsMvpScreen,title=uiText('Группы · пригласить');
 groupsMvpDialog(title,node('p',uiText('Загружаем список…')));
 const current=()=>groupsMvpCurrent(epoch,screen)&&groupsMvpOpen()&&$('modal-title').textContent===title;
 const read=async()=>{
  const d=await groupsMvpCall('state',{group,after:0,invitePicker:true},epoch,screen);
  if(!d.hosted||d.group?.id!==group||d.group.archived||!d.members?.some(m=>m.id===d.member&&m.role==='admin')||!Array.isArray(d.inviteContacts)||!Array.isArray(d.invitations))throw Error(uiText('Приглашение недействительно или недоступно'));
  return d;
 };
 let data;
 try{data=await read();}catch(e){if(current())groupsMvpDialog(title,node('p',e.message),btn(uiText('Повторить'),()=>groupsMvpInviteScreen(group),'primary'),btn(uiText('Открыть чат'),()=>groupsMvpView(group)));return;}
 if(!current())return;
 const selected=new Map(),attempts=new Map(),blocked=new Map(data.inviteContacts.map(c=>[c.contact,c.status]));
 const list=node('div',undefined,'new-compose-list group-invite-list'),count=node('small',undefined,'sheet-note');
 count.setAttribute('aria-live','polite');
 let busy=false,capacity=Math.max(0,25-data.members.length-data.invitations.length),search,refresh;
 const pending=btn(uiText('Группы · приглашения'),()=>groupsMvpPendingInvites(group));
 pending.hidden=!data.invitations.length;
 // A linked private chat and membership of this group are independent.
 // A pending invitation reserves its peer origin until accepted, revoked or
 // expired. Recover only the invitation's exact contact pair, not a newer
 // duplicate connection that happens to have the same peer.
 const pendingNote=node('p',uiText('Личная переписка работает отдельно от группы. Пока участник не примет приглашение, можно показать прежнюю ссылку или отозвать её.'),'sheet-note');
 pendingNote.hidden=!data.invitations.length;
 function pendingActions(c){
  const actions=node('div',undefined,'group-invite-actions'),matching=data.invitations.filter(i=>i.contact===c.id),reveal=matching.length===1&&matching[0].recoverable?matching[0]:null;
  if(reveal)actions.append(btn(uiText('Показать ссылку'),async()=>{
   if(!current()||busy)return;
   busy=true;update();
   try{
    const fresh=await read();
    if(!current())return;
    const live=groupsComposeContacts().find(x=>x.id===c.id&&x.peer===c.peer);
    if(!live||!fresh.invitations.some(i=>i.member===reveal.member&&i.contact===c.id&&i.recoverable))throw Error(uiText('Приглашение недействительно или недоступно'));
    const result=await groupsMvpCall('recover-invite',{group,member:reveal.member},epoch,screen);
    if(current())groupsMvpShowInvite(group,live,result);
   }finally{busy=false;if(current())update();}
  },'secondary'));
  if(matching.length===1)actions.append(btn(uiText('Отозвать приглашение'),async()=>{
   if(!current()||busy||!confirm(uiText('Старая ссылка перестанет действовать. Отозвать?')))return;
   busy=true;update();
   try{
    const fresh=await read();
    if(!current())return;
    if(!fresh.invitations.some(i=>i.member===matching[0].member&&i.contact===c.id))throw Error(uiText('Приглашение недействительно или недоступно'));
    await groupsMvpCall('revoke-invite',{group,member:matching[0].member,confirm:true},epoch,screen);
    if(current())await groupsMvpInviteScreen(group);
   }finally{busy=false;if(current())update();}
  },'secondary'));
  // A reservation for this peer may use another contact id (including an
  // archived pair). Never recover its link through the selected newer card.
  if(matching.length!==1)actions.append(btn(uiText('Группы · приглашения'),()=>{if(current()&&!busy)return groupsMvpPendingInvites(group);},'secondary'));
  return actions;
 }

 const create=btn(uiText('Создать приглашение'),async()=>{
  if(!current()||busy||!selected.size)return;
  busy=true;update();const initial=[...selected.values()],success=[];
  let failure=null;
  try{
   const fresh=await read();
   if(!current())return;
   const state=new Map(fresh.inviteContacts.map(c=>[c.contact,c.status]));
   capacity=Math.max(0,25-fresh.members.length-fresh.invitations.length+initial.filter(c=>state.get(c.id)==='invited'&&attempts.get(c.id)?.attempted).length);
   for(const c of initial){
    if(!current())return;
    const live=groupsComposeContacts().find(x=>x.id===c.id&&x.peer===c.peer),status=state.get(c.id),attempt=attempts.get(c.id);
    if(!live||status==='active'||status==='invited'&&!attempt?.attempted){
     selected.delete(c.id);if(status)blocked.set(c.id,status);
     failure=Error(uiText('Контакт больше недоступен для приглашения'));continue;
    }
    attempt.attempted=true;
    try{
     const result=await groupsMvpCall('invite',{group,contact:c.id,requestId:attempt.requestId},epoch,screen);
     if(!current())return;
     const invite=groupsMvpInviteShape(result.invite,c.peer,location.origin);
     if(!invite||invite.contact!==c.id||invite.group!==group)throw Error(uiText('Некорректное приглашение или адрес получателя'));
     selected.delete(c.id);blocked.set(c.id,'invited');capacity=Math.max(0,capacity-1);success.push({contact:c,result});pending.hidden=false;pendingNote.hidden=false;
    }catch(e){failure=e;}
   }
   if(!current())return;
   if(success.length===1&&initial.length===1){groupsMvpShowInvite(group,success[0].contact,success[0].result);return;}
   if(!selected.size&&success.length&&!failure){await groupsMvpPendingInvites(group);return;}
   // Failed/ambiguous requests stay selected with the SAME request ID. Only
   // another deliberate click can retry; a successful receipt is never repeated.
   if(failure)throw failure;
  }finally{busy=false;if(current()){search.oninput();update();}}
 },'primary');
 function update(){
  count.textContent=uiText('Приглашения: ')+selected.size;
  create.textContent=uiText(selected.size>1?'Создать приглашения':'Создать приглашение');
  create.disabled=busy||!selected.size;
  if(search)search.disabled=busy;
  if(refresh)refresh.disabled=busy||!!selected.size;
 }
 search=groupsComposeSearch(list,q=>{
  const rows=groupsComposeContacts(),counts=new Map();
  for(const c of rows){const name=c.name||uiText('Контакт');counts.set(name,(counts.get(name)||0)+1);}
  for(const c of rows.filter(c=>groupsComposeMatches(c,q))){
   const label=node('label',undefined,'new-compose-choice'),check=node('input'),status=blocked.get(c.id),description=node('span',undefined,'new-compose-name group-invite-name');
   const duplicate=counts.get(c.name||uiText('Контакт'))>1;
   description.append(node('span',c.name||uiText('Контакт')));
   if(duplicate)description.append(node('small',new URL(c.peer).hostname,'group-invite-detail'));
   if(status)description.append(node('small',uiText(status==='active'?'Уже в группе':'Приглашение ожидает принятия'),'group-invite-detail'));
   check.type='checkbox';check.checked=selected.has(c.id);check.disabled=busy||!!status;
   check.setAttribute('aria-label',(c.name||uiText('Контакт'))+(duplicate?' · '+new URL(c.peer).hostname:'')+(status?' · '+uiText(status==='active'?'Уже в группе':'Приглашение ожидает принятия'):''));
   check.onchange=()=>{
    if(!current()||busy||status){check.checked=selected.has(c.id);return;}
    if(check.checked){
     if(selected.size>=capacity){check.checked=false;toast(uiText('Максимум 24 приглашённых и ты'));return;}
     if(!attempts.has(c.id)||attempts.get(c.id).peer!==c.peer)attempts.set(c.id,{peer:c.peer,requestId:id(),attempted:false});
     selected.set(c.id,{id:c.id,peer:c.peer,name:c.name});
    }else selected.delete(c.id);
    update();
   };
   label.append(groupsComposeAvatar(c),description,check);
   if(status==='invited'){const item=node('div',undefined,'group-invite-pending-row');item.append(label,pendingActions(c));list.append(item);}else list.append(label);
  }
 });
 search.className='group-invite-search';
 refresh=btn(uiText('Обновить список'),()=>{if(current()&&!busy&&!selected.size)return groupsMvpInviteScreen(group);},'secondary');
 update();
 groupsMvpDialog(title,node('p',uiText('Приглашения одноразовые и действуют сутки. Отправь каждую ссылку только выбранному контакту.')),search,pendingNote,list,count,create,pending,refresh,btn(uiText('Открыть чат'),()=>groupsMvpView(group)));
}
async function groupsMvpPendingInvites(group){
 const epoch=groupsMvpEpoch,screen=++groupsMvpScreen,data=await groupsMvpCall('state',{group,after:0},epoch,screen);
 const children=[node('p',uiText('Ещё не принятые приглашения. После отзыва можно создать новую ссылку.'))];
 for(const invite of data.invitations||[]){
  const exact=contacts.find(c=>c.id===invite.contact),contact=exact?.peer&&!exact.archived&&workerOrigin(exact.peer)===exact.peer&&exact.peer!==location.origin?exact:null,items=[node('p',contact?groupsMvpInviteLabel(contact):(exact?.name||uiText('Контакт')))];
  if(!contact)items.push(node('small',uiText('Старое или недоступное подключение. Отзови приглашение, чтобы создать новое.'),'sheet-note'));
  if(contact&&invite.recoverable)items.push(btn(uiText('Показать ссылку'),async()=>{const result=await groupsMvpCall('recover-invite',{group,member:invite.member},epoch,screen);if(groupsMvpOpen())groupsMvpShowInvite(group,contact,result);}));
  items.push(btn(uiText('Отозвать приглашение'),async()=>{if(!confirm(uiText('Старая ссылка перестанет действовать. Отозвать?')))return;await groupsMvpCall('revoke-invite',{group,member:invite.member,confirm:true},epoch,screen);if(groupsMvpOpen())await groupsMvpPendingInvites(group);},'danger'));
  children.push(sheetCard(...items));
 }
 groupsMvpDialog(uiText('Группы · приглашения'),...children,btn(uiText('Пригласить участника'),()=>groupsMvpInviteScreen(group)),btn(uiText('Открыть чат'),()=>groupsMvpView(group)));
}

// New-message picker uses only connected human contacts. No automatic sends.
let groupsComposeDraft=null;const groupsComposeOutstanding=new Map();
function groupsComposeContacts(){
 const linked=contacts.filter(c=>c.peer&&!c.archived&&workerOrigin(c.peer)===c.peer&&c.peer!==location.origin);
 return uniqueContactCards(linked,'',()=>true).sort((a,b)=>(a.name||'').localeCompare(b.name||'',uiLocale())||a.id.localeCompare(b.id));
}
function groupsComposeCurrent(d){return (groupsComposeDraft===d||groupsComposeOutstanding.get(d.group)===d)&&d.epoch===groupsMvpEpoch&&key===d.session&&!!key&&!!me&&groupsMvpEntry;}
function groupsComposeAvatar(c){const a=node('span',undefined,'avatar');paintAvatar(a,(c.name||'?').slice(0,1).toUpperCase(),c.id,c.profile_version,!!c.avatar_present);return a;}
function groupsComposeSearch(list,draw){
 const field=node('input');field.type='search';field.placeholder=uiText('Поиск контактов');field.setAttribute('aria-label',field.placeholder);field.maxLength=120;
 field.oninput=()=>{list.replaceChildren();draw(field.value);if(!list.childNodes.length)list.append(node('small',uiText(field.value.trim()?'Ничего не найдено':'Нет подключённых контактов'),'sheet-note'));};field.oninput();return field;
}
function groupsComposeMatches(c,q){return (c.name||uiText('Контакт')).toLocaleLowerCase(uiLocale()).includes(q.trim().toLocaleLowerCase(uiLocale()));}
function openNewCompose(){
 if(groupsMvpEntry){if(groupsComposeDraft?.submitted&&groupsComposeCurrent(groupsComposeDraft))return groupsComposeResult(groupsComposeDraft);return groupsComposePick();}
 const list=node('div',undefined,'new-compose-list'),search=groupsComposeSearch(list,q=>{
  for(const c of groupsComposeContacts().filter(c=>groupsComposeMatches(c,q))){
   const row=btn('',()=>{const current=groupsComposeContacts().find(x=>x.id===c.id&&x.peer===c.peer);if(!current)throw Error(uiText('Контакт больше не подключён'));closeModal();select(current);},'new-compose-contact');
   row.append(groupsComposeAvatar(c),node('span',c.name||uiText('Контакт'),'new-compose-name'));list.append(row);
  }
 });
 modal(uiText('Написать сообщение'),search,list);
}
function groupsComposePick(){
 if(!groupsMvpEntry)throw Error(uiText('Групповые чаты пока недоступны на твоём сервере.'));
 const d={epoch:groupsMvpEpoch,session:key,selected:new Map(),aiSelected:new Set(),aiCandidates:[],aiEnabled:new Set(),requestId:id(),group:null,submitted:false,busy:false,links:new Map()};
 groupsComposeDraft=d;
 const list=node('div',undefined,'new-compose-list'),count=node('p',undefined,'new-compose-count'),next=btn(uiText('Далее'),()=>{if(d.selected.size||d.aiSelected.size)groupsComposeDetails(d);},'new-compose-next');
 count.setAttribute('aria-live','polite');
 const update=()=>{count.textContent=d.selected.size+' / 24'+(d.aiSelected.size?' · '+uiText('ИИ')+' '+d.aiSelected.size:'');next.disabled=!d.selected.size&&!d.aiSelected.size;if(next.isConnected)syncGroupPickerHeader([count,next]);};
 const search=groupsComposeSearch(list,q=>{
  const matches=d.aiCandidates.filter(a=>groupAiName(a.provider).toLocaleLowerCase(uiLocale()).includes(q.trim().toLocaleLowerCase(uiLocale())));
  if(matches.length)list.append(node('div',uiText('ИИ на твоём сервере'),'new-compose-section'));
  for(const a of matches){
   const label=node('label',undefined,'new-compose-choice'),check=node('input');check.type='checkbox';check.checked=d.aiSelected.has(a.provider);check.setAttribute('aria-label',groupAiName(a.provider)+' · '+uiText('ИИ'));
   check.onchange=()=>{if(d.submitted||!groupsComposeCurrent(d)){check.checked=d.aiSelected.has(a.provider);return;}if(check.checked)d.aiSelected.add(a.provider);else d.aiSelected.delete(a.provider);update();};
   label.append(check,groupAiAvatar(a.provider),node('span',groupAiName(a.provider)+' · '+uiText('ИИ'),'new-compose-name'));list.append(label);
  }
  let letter='';
  for(const c of groupsComposeContacts().filter(c=>groupsComposeMatches(c,q))){
   const first=(c.name||'').trim().charAt(0).toLocaleUpperCase(uiLocale()),section=/^\p{L}$/u.test(first)?first:'#';
   if(section!==letter){letter=section;list.append(node('div',section,'new-compose-section'));}
   const label=node('label',undefined,'new-compose-choice'),check=node('input');
   check.type='checkbox';check.checked=d.selected.has(c.id);check.setAttribute('aria-label',c.name||uiText('Контакт'));
   check.onchange=()=>{
    if(d.submitted||!groupsComposeCurrent(d)){check.checked=d.selected.has(c.id);return;}
    if(check.checked){if(d.selected.size>=24){check.checked=false;toast(uiText('Максимум 24 приглашённых и ты'));return;}d.selected.set(c.id,{id:c.id,peer:c.peer,name:c.name,requestId:id()});}
    else d.selected.delete(c.id);update();
   };
   label.append(check,groupsComposeAvatar(c),node('span',c.name||uiText('Контакт'),'new-compose-name'));list.append(label);
  }
 });
 update();modal(uiText('Группа'),count,search,list,next);
 const capScreen=groupsMvpScreen;
 void groupAiRead('capabilities',{},d.epoch,capScreen).then(agents=>{if(!agents?.length||!groupsComposeCurrent(d)||!groupsMvpCurrent(d.epoch,capScreen)||d.submitted||!$('modal').open||$('modal-title').textContent!==uiText('Группа'))return;d.aiCandidates=agents;search.oninput();update();});

}
function groupsComposeDetails(d){
 if(!groupsComposeCurrent(d)||d.submitted)throw Error(uiText('Сеанс изменился'));
 const title=groupsMvpTitleField(d.title||''),picker=node('input'),preview=node('div','+','avatar new-compose-avatar'),consent=groupsMvpConsent(uiText('Понимаю, что группа не защищена сквозным шифрованием.'));
 const aiConsent=d.aiSelected.size?groupsMvpConsent(groupAiConsentWarning(d.aiCandidates)):null;
 picker.type='file';picker.accept='image/*';picker.hidden=true;let loading=false;
 const choose=btn(uiText('Выбрать фото'),()=>picker.click()),remove=btn(uiText('Убрать фото'),()=>{d.avatar=null;avatarImage(preview,null,'+');});
 avatarImage(preview,d.avatar||null,'+');
 const create=btn(uiText('Создать группу и пригласить'),async()=>{
  if(!groupsComposeCurrent(d)||d.submitted||loading)throw Error(uiText('Сеанс изменился'));
  if(!title.value.trim())throw Error(uiText('Укажи название'));if(!consent.check.checked)throw Error(uiText('Подтверди предупреждение'));if(aiConsent&&!aiConsent.check.checked)throw Error(uiText('Подтверди предупреждение ИИ'));
  d.title=title.value.trim();d.avatar=d.avatar||null;d.submitted=true;
  groupsComposeResult(d);await groupsComposeIssue(d);
 },'primary');
 title.oninput=()=>{d.title=title.value;};
 picker.onchange=async()=>{const file=picker.files?.[0];if(!file)return;loading=true;choose.disabled=true;remove.disabled=true;create.disabled=true;
  try{const data=await compressAvatar(file,10943);if(groupsComposeCurrent(d)&&!d.submitted){d.avatar=data;avatarImage(preview,data,'+');}}catch(e){toast(e.message);}
  finally{loading=false;choose.disabled=false;remove.disabled=false;create.disabled=false;picker.value='';}
 };
 modal(uiText('Новая группа'),preview,picker,choose,remove,title,node('small',uiText('Приглашения: ')+d.selected.size,'sheet-note'),node('p',uiText(groupsMvpWarning)),consent.box,...(aiConsent?[aiConsent.box]:[]),create);
}
function groupsComposeResult(d){
 if(!groupsComposeCurrent(d)||!d.submitted)throw Error(uiText('Сеанс изменился'));
 const children=[node('p',uiText('Отправь каждую ссылку только выбранному контакту. Участники появятся после принятия. Старым версиям может потребоваться обновление.')),node('strong',d.title)];
 if(d.busy)children.push(node('p',uiText('Готовим приглашения…')));
 else{
  if(!d.group)children.push(node('p',uiText('Создание не подтверждено. Повтори ту же операцию.')));
  for(const c of d.selected.values()){
   const items=[node('strong',c.name||uiText('Контакт'))],link=d.links.get(c.id);
   if(link)items.push(node('small',uiText('Ссылка в настройках группы')));else items.push(node('small',uiText('Ссылка ещё не подтверждена')));
   children.push(sheetCard(...items));
  }
  for(const provider of d.aiSelected)children.push(node('small',groupAiName(provider)+' · '+uiText(d.aiEnabled.has(provider)?'ИИ подключён':'Подключение ИИ не подтверждено')));
  if(!d.group||groupsComposeIncomplete(d))children.push(btn(uiText('Повторить незавершённое'),()=>groupsComposeIssue(d),'primary'));
  if(d.group)children.push(btn(uiText('Открыть чат'),()=>groupsComposeOpenChat(d),'primary'));
 }
 clearModalHistory();cleanupMediaModal();renderModalScreen(uiText('Приглашения в группу'),children);
}
function groupsComposeIncomplete(d){return d.links.size<d.selected.size||d.aiEnabled.size<d.aiSelected.size;}
async function groupsComposeOpenChat(d){
 if(!groupsComposeCurrent(d)||!d.group)throw Error(uiText('Сеанс изменился'));
 if(groupsComposeIncomplete(d))groupsComposeOutstanding.set(d.group,d);else groupsComposeOutstanding.delete(d.group);
 if(groupsComposeDraft===d)groupsComposeDraft=null;
 await groupsMvpView(d.group);
}
async function groupsComposeIssueFromProfile(d){groupsComposeResult(d);return groupsComposeIssue(d);}
function groupsComposeVisible(d){return groupsComposeCurrent(d)&&$('modal').open&&$('modal-title').textContent===uiText('Приглашения в группу');}
async function groupsComposeIssue(d){
 if(!groupsComposeVisible(d)||d.busy)return;
 d.busy=true;groupsComposeResult(d);
 const epoch=groupsMvpEpoch,screen=++groupsMvpScreen;
 try{
  if(!d.group){
   const result=await groupsMvpCall('create',{title:d.title,avatar:d.avatar,consent:true,requestId:d.requestId},epoch,screen);
   if(!/^[0-9a-f]{32}$/.test(result.group?.id))throw Error(uiText('Создание не подтверждено. Повтори ту же операцию.'));
   d.group=result.group.id;
  }
  for(const c of d.selected.values()){
   if(!groupsComposeVisible(d)||!groupsMvpCurrent(epoch,screen))break;
   if(d.links.has(c.id))continue;
   if(!groupsComposeContacts().some(x=>x.id===c.id&&x.peer===c.peer))continue;
   try{
    const result=await groupsMvpCall('invite',{group:d.group,contact:c.id,requestId:c.requestId},epoch,screen);
    const invite=groupsMvpInviteShape(result.invite,c.peer,location.origin);
    if(!invite||invite.contact!==c.id||invite.group!==d.group)throw Error(uiText('Некорректное приглашение или адрес получателя'));
    d.links.set(c.id,true);
   }catch{/* retry only after explicit action, with the same request ID */}
  }
  for(const provider of d.aiSelected){
   if(!groupsComposeVisible(d)||!groupsMvpCurrent(epoch,screen))break;
   if(d.aiEnabled.has(provider))continue;
   try{const answer=await groupAiCall('set',{group:d.group,provider,enabled:true,consent:true},epoch,screen);if(answer.provider===provider&&answer.enabled===true)d.aiEnabled.add(provider);}
   catch{/* no automatic retry, human invitations continue independently */}
  }
 }catch{/* creation remains ambiguous until the same request ID succeeds */}
 finally{d.busy=false;if(groupsComposeVisible(d)){if(d.group)await groupsComposeOpenChat(d);else groupsComposeResult(d);}else if(groupsComposeCurrent(d)&&d.group){if(groupsComposeIncomplete(d))groupsComposeOutstanding.set(d.group,d);else groupsComposeOutstanding.delete(d.group);if(groupsComposeDraft===d)groupsComposeDraft=null;}}
}

function readGroupsMvpFragment(fragment){
 if(!fragment.has('groupJoin'))return false;
 groupsMvpInvite=[...fragment.keys()].length===1?groupsMvpDecode(fragment.get('groupJoin')):null;
 for(const k of [...fragment.keys()])fragment.delete(k);
 history.replaceState(null,'',location.pathname);
 if(!groupsMvpInvite){if(key&&me)toast(uiText('Некорректное приглашение в группу.'));else $('login-error').textContent=uiText('Некорректное приглашение в группу.');return true;}
 if(groupsMvpEntry&&key&&key===groupsMvpKey&&me){const invite=groupsMvpInvite;groupsMvpInvite=null;groupsMvpJoin(invite);}
 else if(key&&me){void probeGroupsMvp();}
 else $('login-error').textContent=uiText('После входа можно принять приглашение в группу.');
 return true;
}
window.addEventListener('hashchange',()=>readGroupsMvpFragment(new URLSearchParams(location.hash.slice(1))));
// Open only a verified local contact; no names, message bodies or keys in push URLs.
let pendingPushRoute=null;
function validPushChat(value){return typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);}
function queuePushRoute(contact){pendingPushRoute={contact:validPushChat(contact)?contact:null};void openPendingPushRoute();}
function readPushFragment(fragment){
 if(!fragment.has('pushChat')&&!fragment.has('pushInbox'))return false;
 // Do not mix this navigation route with invitation or authentication fragments.
 if([...fragment.keys()].length!==1)return false;
 const contact=fragment.get('pushChat');history.replaceState(null,'',location.pathname+location.search);
 queuePushRoute(contact);return true;
}
async function openPendingPushRoute(){
 const route=pendingPushRoute;
 if(!route||!key||!me||syncTransition||$('app').hidden)return;
 const session=key,epoch=syncSession;
 const current=()=>route===pendingPushRoute&&session===key&&epoch===syncSession&&!syncTransition;
 const find=()=>contacts.find(c=>c.id===route.contact&&c.peer&&!c.archived);
 let contact=route.contact?find():null;
 if(route.contact&&!contact){try{await refresh(true);}catch{}if(!current())return;contact=find();}
 if(!current())return;
 pendingPushRoute=null;
 if($('modal').open)closeModal();
 setHomeSection('chats');setHomeChatCategory('personal');
 if(contact){select(contact,true);return;}
 // Legacy/invalid/missing routes go to the list, not an unrelated chat.
 ordinarySelect(null);$('back').click();active=null;messages=[];more=false;
 $('composer').hidden=true;updateChatCallActions(null);$('chat-search-toggle').hidden=true;
 $('e2ee-toggle').hidden=true;$('chat-menu').hidden=true;$('peer-name').textContent=uiText('Переписка');
 renderContacts();renderMessages(true);
}
if(navigator.serviceWorker)navigator.serviceWorker.addEventListener('message',event=>{
 if(event.source!==navigator.serviceWorker.controller||event.data?.type!=='svyaz-push-open')return;
 queuePushRoute(event.data.contact);
});
window.addEventListener('hashchange',()=>readPushFragment(new URLSearchParams(location.hash.slice(1))));

const fragment=new URLSearchParams(location.hash.slice(1));if(!readPushFragment(fragment))readGroupsMvpFragment(fragment);if(fragment.has('invite')){const link=validInvite(location.origin+'/#invite='+fragment.get('invite'));if(link)showInvitation(link);else{$('login-error').textContent=uiText('Некорректное приглашение');show('login');}}
else{if(fragment.has('join')){const link=validInvite(fragment.get('join'));if(link&&new URL(link).origin!==location.origin){sessionStorage.setItem(pendingKey,link);$('login-error').textContent=uiText('После входа контакт будет подключён автоматически.');}else{$('login-error').textContent=uiText('Некорректное приглашение.');}history.replaceState(null,'',location.pathname);}if(fragment.has('key')){const k=fragment.get('key');history.replaceState(null,'',location.pathname);login(k);}else{const stored=localStorage.getItem('svyaz-key');if(stored)login(stored);}}
