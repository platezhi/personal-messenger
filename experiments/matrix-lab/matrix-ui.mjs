import {CryptoEvent} from 'matrix-js-sdk/lib/crypto-api/index.js';
import {requireVerifiedRoom,sendVerifiedText,verifiedEvent} from './strict-policy.mjs';
import {openLabSession,savedDevice} from './session-recovery.mjs';
import {makeAttachmentUI} from './attachment-ui.mjs';
import {logger} from 'matrix-js-sdk/lib/logger.js';
logger.setLevel('error');
import {requestDeviceSas,acceptDeviceSas,beginDeviceSas} from './strict-sas.mjs';
const $ = id => document.getElementById(id);
const names={webalice:'Алиса',webbob:'Боб',webclara:'Клара'};
const nodes={'127.0.0.1:18448':'A','127.0.0.1:18449':'B','127.0.0.1:18450':'C','127.0.0.1:18648':'A','127.0.0.1:18649':'B','127.0.0.1:18650':'C','127.0.0.1:18948':'A','127.0.0.1:18949':'B'};
const labPorts={'18108':'18448','18109':'18449','18110':'18450','18308':'18648','18309':'18649','18310':'18650','18518':'18948','18519':'18949'};
const localName=id=>names[(id||'').split(':')[0].replace(/^@/,'')]||'Участник';
const nodeOf=id=>nodes[(id||'').slice((id||'').indexOf(':')+1)]||'?';
const labIds=new Set(Object.entries({webalice:['18448','18648','18948'],webbob:['18449','18649','18949'],webclara:['18450','18650']}).flatMap(([name,ports])=>ports.map(p=>'@'+name+':127.0.0.1:'+p)));
const expectedUser=()=>{const user=$('matrix-user').value.trim(),port=labPorts[location.port],id='@'+user+':127.0.0.1:'+port;return location.hostname==='127.0.0.1'&&allowed(id)?id:null;};
const allowed=id=>labIds.has(id);
const hide=(...ids)=>ids.forEach(id=>{if($(id))$(id).hidden=true;});
const el=(tag,text,cls)=>{const v=document.createElement(tag);if(text!==undefined)v.textContent=text;if(cls)v.className=cls;return v;};
let c=null, selected=null, last='', ready=false, sending=false, search='', sync='CONNECTING',session=null,activeVerification=null,recoveryPending=false,renderTimer=0,loginBusy=false,loginEpoch=0;
const error=msg=>$('login-error').textContent=msg;
const notice=msg=>{$('toast').textContent=msg;$('toast').hidden=false;setTimeout(()=>{$('toast').hidden=true},4400);};
function button(text,action,cls='secondary'){const b=el('button',text,cls);b.type='button';b.onclick=action;return b;}
function modal(title,...children){$('modal-title').textContent=title;$('modal-body').replaceChildren(...children);if(!$('modal').open)$('modal').showModal();}
$('close').onclick=()=>{if(recoveryPending)return;if(activeVerification){activeVerification.request.cancel().catch(()=>{});activeVerification=null;} $('modal').close();};
function select(room){attachments?.reset();selected=room.roomId;$('app').classList.add('chat-open');last='';render();}
function syncStatus(state){sync=state;const online=state==='PREPARED'||state==='SYNCING';$('dot').className='dot '+(online?'ok':state==='ERROR'?'offline':'connecting');$('server-status').title=online?'Связь со своим узлом установлена':state==='ERROR'?'Свой узел недоступен':'Подключение к своему узлу';$('server-status').setAttribute('aria-label',$('server-status').title);}
function render(){
 if(!ready)return;
 const rooms=c.getRooms().filter(r=>['join','invite'].includes(r.getMyMembership())).filter(r=>!search||r.name.toLowerCase().includes(search));
 const room=selected&&c.getRoom(selected);
 const events=room?.getLiveTimeline().getEvents().filter(e=>['m.room.message','m.room.encrypted'].includes(e.getType())||e.getWireType()==='m.room.encrypted')||[];
 const msgKey=JSON.stringify([rooms.map(r=>[r.roomId,r.name,r.getMyMembership(),r.getJoinedMembers().length]),selected,search,sync,events.map(e=>[e.getId(),e.status,e.getContent()?.body,e.isDecryptionFailure()])]);if(msgKey===last)return;last=msgKey;attachments?.clearCards();
 const rows=rooms.map(r=>{const b=button('',()=>select(r),'contact'+(r.roomId===selected?' selected':''));const desc=el('span',undefined,'desc');desc.append(el('strong',r.name),el('small',r.getMyMembership()==='invite'?'Новое приглашение':r.getJoinedMembers().length+' участника · Matrix'));b.append(el('span',(r.name||'М').slice(0,1),'avatar'),desc);b.setAttribute('aria-label',r.name+(r.getMyMembership()==='invite'?' · приглашение':''));return b;});
 $('contacts').replaceChildren(...rows);
 if(!rows.length){$('contacts').append(el('div',search?'Ничего не найдено':'Нажмите «+», чтобы создать группу.','lab-list-empty'));}
 if(!room){$('peer-name').textContent='Переписка';$('peer-status').textContent='Выберите контакт';$('composer').hidden=true;return;}
 $('peer-name').textContent=room.name;$('peer-avatar').textContent=(room.name||'?').slice(0,1);
 $('peer-status').textContent='Matrix · '+room.getJoinedMembers().length+' участника';
 $('chat-security').textContent='Проверяем доверие устройств…';
 const currentRoom=room.roomId;requireVerifiedRoom(c,currentRoom).then(()=>{if(selected===currentRoom)$('chat-security').textContent='Matrix · личности проверены · только подписанные устройства';}).catch(()=>{if(selected===currentRoom)$('chat-security').textContent='Отправка заблокирована до проверки всех участников.';});
 $('composer').hidden=room.getMyMembership()!=='join';
 if(room.getMyMembership()==='invite'){const panel=el('div',undefined,'lab-invite');panel.append(el('h3','Приглашение в группу'),el('p','Вы подключены к своему серверу. Принятие приглашения не переносит вашу учётную запись на другой сервер.'),button('Принять приглашение',async()=>{try{await c.joinRoom(room.roomId);last='';render()}catch(e){notice('Не удалось принять приглашение.')}} ,'primary'));$('messages').replaceChildren(panel);return;}
 const list=events.map(e=>{
  const out=e.getSender()===c.getUserId(),dir=out?'out':'in';const row=el('div',undefined,'message-row '+dir);
  const sender=localName(e.getSender()),avatar=el('span',sender.slice(0,1),'avatar message-avatar');
  const decoded=e.getWireType()==='m.room.encrypted'&&!e.isDecryptionFailure()&&e.getType()!=='m.room.encrypted';
  const content=e.isDecryptionFailure()||e.getType()==='m.room.encrypted'?'Ожидание расшифровки':e.getContent().body;
  const bubble=el('div',undefined,'bubble '+dir);
  if(!out)bubble.append(el('strong',sender+' · узел '+nodeOf(e.getSender()),'lab-sender'));
  const fileCard=attachmentEnabled&&decoded?attachments.card(e,{client:c,roomId:room.roomId,ready}):null;
  if(fileCard)bubble.append(fileCard);else bubble.append(el('span',typeof content==='string'?content:'[неподдерживаемое содержимое]','lab-body'));
  const stamp=el('small',new Date(e.getTs()).toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'})+(decoded?' · шифротекст, проверяем':'')+(e.status==='sending'?' · отправляется':e.status==='not_sent'?' · не отправлено':''));bubble.append(stamp);if(decoded)verifiedEvent(c,e).then(ok=>{if(stamp.isConnected)stamp.textContent=new Date(e.getTs()).toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'})+(ok?(fileCard?' · 🔒 сообщение проверено':' · 🔒 проверено'):' · шифротекст, доверие не подтверждено');}).catch(()=>{if(stamp.isConnected)stamp.textContent='Шифротекст, доверие не подтверждено';});
  row.append(avatar,bubble);return row;
 });
 if(!list.length)list.push(el('div','Напишите первое сообщение в группе.','lab-list-empty'));
 $('messages').replaceChildren(...list);$('messages').scrollTop=$('messages').scrollHeight;
}
// Explicit local session choices. Existing device access always asks for
// the account password and a separate passphrase; neither is saved.
const sessionMode=el('select');sessionMode.id='matrix-session-mode';sessionMode.setAttribute('aria-label','Способ входа');
for(const [value,label] of [['first','Первый вход'],['unlock','Разблокировать это устройство'],['recover','Восстановить на новом устройстве']]){const o=el('option',label);o.value=value;sessionMode.append(o);}
const localSecret=el('input');localSecret.type='password';localSecret.id='matrix-store-passphrase';localSecret.autocomplete='off';localSecret.required=true;localSecret.minLength=12;localSecret.maxLength=200;localSecret.placeholder='Отдельная фраза, минимум 12 символов';
const localLabel=el('label','Ключ локального хранилища');localLabel.htmlFor=localSecret.id;
const recoveryField=el('input');recoveryField.type='password';recoveryField.id='matrix-recovery-key';recoveryField.autocomplete='off';recoveryField.placeholder='Сохранённый ключ восстановления Matrix';recoveryField.maxLength=160;
const recoveryLabel=el('label','Ключ восстановления');recoveryLabel.htmlFor=recoveryField.id;
const modeLabel=el('label','Способ входа');modeLabel.htmlFor=sessionMode.id;
const loginForm=$('login-form'),submit=loginForm.querySelector('button');
loginForm.insertBefore(modeLabel,submit);loginForm.insertBefore(sessionMode,submit);loginForm.insertBefore(localLabel,submit);loginForm.insertBefore(localSecret,submit);loginForm.insertBefore(recoveryLabel,submit);loginForm.insertBefore(recoveryField,submit);
const help=el('small','','lab-note');loginForm.insertBefore(help,submit);
function modeChanged(){const recovering=sessionMode.value==='recover';recoveryField.hidden=recoveryLabel.hidden=!recovering;recoveryField.required=recovering;if(!recovering)recoveryField.value='';help.textContent=sessionMode.value==='unlock'?'Введите пароль Matrix и ранее выбранную фразу локального хранилища.':recovering?'Введите сохранённый ключ Matrix, пароль аккаунта и новую фразу для этого устройства.':'Выберите отдельную фразу локального хранилища. После входа сохраните ключ восстановления.';}
function defaultMode(){let existing=false;try{const id=expectedUser();existing=!!id&&!!savedDevice(id);}catch{sessionMode.value='recover';modeChanged();return;}sessionMode.value=existing?'unlock':'first';modeChanged();}
sessionMode.onchange=modeChanged;$('matrix-user').oninput=defaultMode;defaultMode();
const loginErrors={StorePassphraseRequired:'Введите отдельную фразу хранилища от 12 символов, не равную паролю Matrix.',SavedDeviceInvalid:'Сохранённая запись устройства повреждена. Используйте восстановление.',SavedDeviceMissing:'На этом устройстве нет сохранённого сеанса. Используйте восстановление.',DeviceAlreadySaved:'Устройство уже сохранено. Выберите разблокировку.',StoreUnlockFailed:'Неверная фраза локального хранилища. Вход заблокирован.',StoreIdentityMismatch:'Локальный ключ или личность изменились. Вход заблокирован; используйте восстановление.',LoginFailed:'Не удалось войти в Matrix. Проверьте пароль.',LoginRateLimited:'Слишком много попыток входа. Подождите и попробуйте снова вручную.',RecoveryRequired:'У аккаунта уже есть ключи. Выберите восстановление, не создавайте новую личность.',RecoveryKeyInvalid:'Неверный ключ восстановления. Вход заблокирован.',RecoveryUnavailable:'Восстановление недоступно: сохранённые ключи или резервная копия не подтверждены.',NoRecoveryIdentity:'У аккаунта нет существующей личности для восстановления.',IdentityResetForbidden:'Смена личности заблокирована. Старые ключи не заменены.',DeviceNotVerified:'Устройство не подтверждено. Вход заблокирован.',DeviceInUse:'Этот аккаунт уже открыт в другой вкладке. Заблокируйте её сначала.',StoreLockUnavailable:'Без безопасной блокировки локального хранилища вход недоступен.',SavedDeviceRevoked:'Устройство отозвано или его ключ не подтверждён сервером. Вход заблокирован.',DeviceRecordUnavailable:'Нельзя подтвердить сохранённое устройство на сервере. Вход заблокирован.',SyncUnavailable:'Тестовый сервер недоступен.'};
function activateSession(){
 if(!session||recoveryPending)return;
 c=session.client;c.on(CryptoEvent.VerificationRequestReceived,request=>{const room=selected&&c?.getRoom(selected);if(!ready||activeVerification||!room||!allowed(request.otherUserId)||!room.getJoinedMembers().some(m=>m.userId===request.otherUserId)||!request.otherDeviceId)return;showIncoming(request)});
 ready=true;$('login').hidden=true;$('app').hidden=false;$('sidebar').classList.add('home-tabs-visible');$('me').textContent=localName(c.getUserId())+' · узел '+nodeOf(c.getUserId());render();clearInterval(renderTimer);renderTimer=setInterval(render,350);
}
function showRecoveryEnrollment(){
 recoveryPending=true;
 const field=el('textarea');field.id='matrix-generated-recovery';field.readOnly=true;field.hidden=true;field.rows=3;field.setAttribute('aria-label','Сохраните ключ восстановления Matrix');
 const saved=button('Я сохранил ключ',()=>{field.value='';session.acknowledgeRecovery();recoveryPending=false;$('modal').close();$('modal-body').replaceChildren();activateSession();},'primary');saved.disabled=true;
 const reveal=button('Показать ключ',()=>{if(!recoveryPending)return;field.value=session.revealRecovery()||'';if(!field.value)return;field.hidden=false;reveal.disabled=true;saved.disabled=false;});
 modal('Сохраните ключ восстановления',el('p','Ключ позволит восстановить устройство и доступную зашифрованную историю. Храните его отдельно от этого браузера. Не отправляйте его другим людям. Не закрывайте это окно, пока не сохраните ключ.'),reveal,field,saved);
}
$('modal').addEventListener('cancel',e=>{if(recoveryPending)e.preventDefault();});
function lockSession(){
 attachments?.reset();
 if(activeVerification){activeVerification.request.cancel().catch(()=>{});activeVerification=null;}
 recoveryPending=false;const stopped=session?.close();session=null;c=null;ready=false;sending=false;selected=null;search='';last='';clearInterval(renderTimer);renderTimer=0;
 $('modal').close();$('modal-body').replaceChildren();$('messages').replaceChildren();$('contacts').replaceChildren();$('message').value='';$('composer').hidden=true;$('app').classList.remove('chat-open');$('app').hidden=true;$('login').hidden=false;$('key').value='';localSecret.value='';recoveryField.value='';error(stopped===false?'Не удалось закрыть криптохранилище. Закройте эту вкладку перед новым входом.':'');defaultMode();
}
window.addEventListener('pagehide',()=>{loginEpoch++;if(session)lockSession();});
loginForm.onsubmit=async e=>{e.preventDefault();if(session||loginBusy)return;loginBusy=true;const epoch=++loginEpoch;submit.disabled=true;error('');
 try{
  const id=expectedUser();if(!id)throw Error('BadFixtureUser');
  const password=$('key').value,phrase=localSecret.value,key=recoveryField.value,mode=sessionMode.value;
  $('key').value='';localSecret.value='';recoveryField.value='';
  const opened=await openLabSession({baseUrl:location.origin,userId:id,password,storePassphrase:phrase,mode,recoveryKey:key,onSync:syncStatus});
  if(epoch!==loginEpoch){opened.close();return;}session=opened;
  if(session.recoveryNeeded)showRecoveryEnrollment();else activateSession();
 }catch(e){session?.close();session=null;c=null;error(loginErrors[e?.labCode]||'Не удалось завершить вход. Не подтверждайте сброс ключей; используйте восстановление.');}
 finally{loginBusy=false;submit.disabled=false;}
};
$('new-compose').onclick=()=>{
 const title=el('input');title.id='matrix-room-name';title.value='Матрица';title.setAttribute('aria-label','Название группы');
 const user=el('textarea');user.id='matrix-peer';user.placeholder='@пользователь:сервер';user.setAttribute('aria-label','Matrix ID участников');user.rows=4;
 const instructions=el('p','Укажите Matrix ID участников, по одному на строку. Только три тестовых сервера.','lab-note');
 modal('Новая группа',el('label','Название'),title,el('label','Участники'),user,instructions,button('Создать и пригласить',async e=>{
  const invite=[...new Set(user.value.trim().split(/\s+/).filter(Boolean))];if(!title.value.trim()||invite.length<1||invite.length>2||invite.some(id=>!allowed(id)||id===c.getUserId())){notice('Проверьте тестовые Matrix ID участников.');return}
  const action=e.currentTarget;action.disabled=true;try{const result=await c.createRoom({name:title.value.trim(),preset:'private_chat',invite,power_level_content_override:{invite:100},initial_state:[{type:'m.room.encryption',state_key:'',content:{algorithm:'m.megolm.v1.aes-sha2'}},{type:'m.room.history_visibility',state_key:'',content:{history_visibility:'joined'}}]});selected=result.room_id;$('app').classList.add('chat-open');$('modal').close();last='';render();}catch(err){notice('Не удалось создать группу.');action.disabled=false;}
 },'primary'));
};
$('composer').onsubmit=async e=>{e.preventDefault();if(sending||!selected||!$('message').value.trim())return;const text=$('message').value, target=selected, send=$('composer').querySelector('.send');sending=true;send.disabled=true;try{await sendVerifiedText(c,target,text);if(selected===target&&$('message').value===text)$('message').value='';render();}catch(err){notice('Отправка остановлена: нужны проверенные участники и доступный сервер. Текст сохранён.')}finally{sending=false;send.disabled=false;}};
$('back').onclick=()=>{attachments?.reset();$('app').classList.remove('chat-open');selected=null;last='';render()};
$('home-search').onsubmit=e=>e.preventDefault();
$('home-search-input').oninput=e=>{search=e.target.value.toLowerCase().trim();$('clear-search').hidden=!search;render()};
$('clear-search').onclick=()=>{$('home-search-input').value='';search='';$('clear-search').hidden=true;render()};
$('profile-button').onclick=()=>modal('Тестовый профиль',el('h3',localName(c.getUserId())),el('p','Отдельный узел '+nodeOf(c.getUserId())),el('p',c.getUserId(),'lab-note'),el('p','Вымышленный аккаунт. Токен и ключи не сохраняются открытым текстом. Для повторного входа нужны пароль Matrix и фраза локального хранилища.','lab-note'),button('Заблокировать сеанс',lockSession,'primary'));
function showSas(request,initiator){
 const state={request,handle:null};activeVerification=state;modal('Проверка устройства',el('p','Сравните код на обоих устройствах. Не подтверждайте, пока не увидите одинаковые числа.'),el('p','Устанавливаем проверку…'));
 beginDeviceSas(c,request,initiator).then(handle=>{
  if(activeVerification!==state){handle.cancel();return;}
  state.handle=handle;const nums=el('strong',handle.sas.decimal.join('  '),'lab-sas-code');nums.id='verification-code';
  modal('Проверка устройства',el('p',localName(request.otherUserId)+' · узел '+nodeOf(request.otherUserId)),el('p','Проверьте совпадение чисел на обоих устройствах.'),nums,
   button('Числа совпадают',async ev=>{const btn=ev.currentTarget;btn.disabled=true;try{await handle.confirm();await handle.complete();if(activeVerification===state){activeVerification=null;modal('Проверка завершена',el('p','Личность подтверждена.'),button('Готово',()=>{$('modal').close();last='';render();},'primary'));last='';render();}}catch{notice('Не удалось завершить проверку.');if(activeVerification===state){activeVerification=null;$('modal').close();}}},
    'primary'),
   button('Числа отличаются',()=>{handle.mismatch();activeVerification=null;$('modal').close();notice('Проверка отменена.');}));
 }).catch(()=>{if(activeVerification===state){activeVerification=null;$('modal').close();notice('Проверку не удалось завершить.');}});
}
function showIncoming(request){
 if(activeVerification)return;activeVerification={request};
 modal('Запрос на проверку',el('p',localName(request.otherUserId)+' просит сверить устройство '+request.otherDeviceId+'.'),button('Принять проверку',async ev=>{const btn=ev.currentTarget;btn.disabled=true;try{await acceptDeviceSas(request);showSas(request,false)}catch{activeVerification=null;notice('Запрос недоступен.');$('modal').close();}},'primary'),button('Отклонить',()=>{request.cancel().catch(()=>{});activeVerification=null;$('modal').close();}));
}
async function startPeerVerification(id){
 const ds=(await c.getCrypto().getUserDeviceInfo([id],true)).get(id);
 const rows=[el('p','Выберите конкретное устройство '+localName(id)+'.')];
 for(const deviceId of ds?.keys()||[]){rows.push(button('Проверить '+deviceId,async ev=>{const b=ev.currentTarget;b.disabled=true;try{const request=await requestDeviceSas(c,id,deviceId);showSas(request,true);}catch{notice('Не удалось запросить проверку.');b.disabled=false;}}))}
 modal('Устройства участника',...rows);
}
$('peer-profile').onclick=async()=>{const r=selected&&c.getRoom(selected);if(!r||activeVerification)return;const rows=[];
 for(const m of r.getMembers().filter(m=>['join','invite'].includes(m.membership))){
  const own=m.userId===c.getUserId(),status=await c.getCrypto().getUserVerificationStatus(m.userId),trusted=own||status.isCrossSigningVerified()&&!status.needsUserApproval;
  const row=el('div',undefined,'lab-member');row.append(el('strong',localName(m.userId)+' · узел '+nodeOf(m.userId)),el('small',m.membership==='invite'?'Ожидает принятия':trusted?'Личность подтверждена':'Личность не проверена'));
  if(!own&&m.membership==='join'&&!trusted)row.append(button('Проверить '+localName(m.userId),()=>startPeerVerification(m.userId).catch(()=>notice('Не удалось получить список устройств.'))));
  rows.push(row);
 }
 modal('Участники группы',...rows);
};
$('server-status').onclick=()=>notice($('server-status').title);
const attachmentEnabled=['18518','18519'].includes(location.port)&&location.hostname==='127.0.0.1';
const attachments=attachmentEnabled?makeAttachmentUI({context:()=>({client:c,roomId:selected,ready}),modal,notice,dialog:$('modal'),refresh:()=>{last='';render()}}):null;
hide('notification-button','update-button','settings','chat-call-actions','chat-menu','e2ee-toggle','attach-media','voice-record','nav-calls','nav-contacts','nav-chats','home-chat-filters','home-contact-filters','home-tab-toolbar','invite','connect');
if(attachmentEnabled){$('attach-media').hidden=false;$('attach-media').setAttribute('aria-label','Зашифрованная отправка через сервер');$('attach-media').onclick=()=>attachments.open();}
document.querySelector('.bottom-nav').hidden=true;
const banner=el('div','Matrix · локальное демо · только тестовые данные','lab-banner');$('sidebar').insertBefore(banner,$('contacts'));
const security=el('div','','lab-security');security.id='chat-security';$('chat').insertBefore(security,$('messages'));
