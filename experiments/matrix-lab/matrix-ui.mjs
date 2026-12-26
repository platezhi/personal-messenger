import * as sdk from 'matrix-js-sdk';
import {CryptoEvent} from 'matrix-js-sdk/lib/crypto-api/index.js';
import {enableStrictCrypto,requireVerifiedRoom,sendVerifiedText,verifiedEvent} from './strict-policy.mjs';
import {requestDeviceSas,acceptDeviceSas,beginDeviceSas} from './strict-sas.mjs';
const $ = id => document.getElementById(id);
const names={webalice:'Алиса',webbob:'Боб',webclara:'Клара'};
const nodes={'127.0.0.1:18448':'A','127.0.0.1:18449':'B','127.0.0.1:18450':'C'};
const localName=id=>names[(id||'').split(':')[0].replace(/^@/,'')]||'Участник';
const nodeOf=id=>nodes[(id||'').slice((id||'').indexOf(':')+1)]||'?';
const labIds=new Set(['@webalice:127.0.0.1:18448','@webbob:127.0.0.1:18449','@webclara:127.0.0.1:18450']);
const allowed=id=>labIds.has(id);
const hide=(...ids)=>ids.forEach(id=>{if($(id))$(id).hidden=true;});
const el=(tag,text,cls)=>{const v=document.createElement(tag);if(text!==undefined)v.textContent=text;if(cls)v.className=cls;return v;};
let c=null, selected=null, last='', ready=false, sending=false, search='', sync='CONNECTING',recovery=null,activeVerification=null;
const error=msg=>$('login-error').textContent=msg;
const notice=msg=>{$('toast').textContent=msg;$('toast').hidden=false;setTimeout(()=>{$('toast').hidden=true},4400);};
function button(text,action,cls='secondary'){const b=el('button',text,cls);b.type='button';b.onclick=action;return b;}
function modal(title,...children){$('modal-title').textContent=title;$('modal-body').replaceChildren(...children);if(!$('modal').open)$('modal').showModal();}
$('close').onclick=()=>{if(activeVerification){activeVerification.request.cancel().catch(()=>{});activeVerification=null;} $('modal').close();};
function select(room){selected=room.roomId;$('app').classList.add('chat-open');last='';render();}
function syncStatus(state){sync=state;const online=state==='PREPARED'||state==='SYNCING';$('dot').className='dot '+(online?'ok':state==='ERROR'?'offline':'connecting');$('server-status').title=online?'Связь со своим узлом установлена':state==='ERROR'?'Свой узел недоступен':'Подключение к своему узлу';$('server-status').setAttribute('aria-label',$('server-status').title);}
function render(){
 if(!ready)return;
 const rooms=c.getRooms().filter(r=>['join','invite'].includes(r.getMyMembership())).filter(r=>!search||r.name.toLowerCase().includes(search));
 const room=selected&&c.getRoom(selected);
 const events=room?.getLiveTimeline().getEvents().filter(e=>['m.room.message','m.room.encrypted'].includes(e.getType())||e.getWireType()==='m.room.encrypted')||[];
 const msgKey=JSON.stringify([rooms.map(r=>[r.roomId,r.name,r.getMyMembership(),r.getJoinedMembers().length]),selected,search,sync,events.map(e=>[e.getId(),e.status,e.getContent()?.body,e.isDecryptionFailure()])]);if(msgKey===last)return;last=msgKey;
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
  bubble.append(el('span',typeof content==='string'?content:'[неподдерживаемое содержимое]','lab-body'));
  const stamp=el('small',new Date(e.getTs()).toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'})+(decoded?' · шифротекст, проверяем':'')+(e.status==='sending'?' · отправляется':e.status==='not_sent'?' · не отправлено':''));bubble.append(stamp);if(decoded)verifiedEvent(c,e).then(ok=>{if(stamp.isConnected)stamp.textContent=new Date(e.getTs()).toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'})+(ok?' · 🔒 проверено':' · шифротекст, доверие не подтверждено');}).catch(()=>{if(stamp.isConnected)stamp.textContent='Шифротекст, доверие не подтверждено';});
  row.append(avatar,bubble);return row;
 });
 if(!list.length)list.push(el('div','Напишите первое сообщение в группе.','lab-list-empty'));
 $('messages').replaceChildren(...list);$('messages').scrollTop=$('messages').scrollHeight;
}
$('login-form').onsubmit=async e=>{e.preventDefault();if(c)return;const submit=$('login-form').querySelector('button');submit.disabled=true;error('');try{
 const user=$('matrix-user').value.trim();if(!Object.hasOwn(names,user))throw Error('Доступны только тестовые аккаунты');
 const baseUrl=location.origin,password=$('key').value;const login=await fetch('/_matrix/client/v3/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'m.login.password',identifier:{type:'m.id.user',user},password,initial_device_display_name:'Svyaz laboratory browser'})});if(!login.ok)throw Error('Не удалось войти');const data=await login.json();$('key').value='';if(!allowed(data.user_id))throw Error('Неизвестный лабораторный аккаунт');
 c=sdk.createClient({baseUrl,accessToken:data.access_token,userId:data.user_id,deviceId:data.device_id,verificationMethods:['m.sas.v1'],cryptoCallbacks:{getSecretStorageKey:async({keys})=>recovery?[Object.keys(keys)[0],recovery]:null}});
 await c.initRustCrypto({useIndexedDB:true,cryptoDatabasePrefix:'svyaz-matrix-lab-'+data.device_id,storageKey:crypto.getRandomValues(new Uint8Array(32))});
 enableStrictCrypto(c);let bootstrapped=false;
 c.on(CryptoEvent.VerificationRequestReceived,request=>{const room=selected&&c.getRoom(selected);if(!ready||activeVerification||!room||!allowed(request.otherUserId)||!room.getJoinedMembers().some(m=>m.userId===request.otherUserId)||!request.otherDeviceId)return;showIncoming(request)});
 c.on('sync',state=>{syncStatus(state);if(bootstrapped&&(state==='PREPARED'||state==='SYNCING')){ready=true;$('login').hidden=true;$('app').hidden=false;$('sidebar').classList.add('home-tabs-visible');$('me').textContent=localName(data.user_id)+' · узел '+nodeOf(data.user_id);render();}});
 await c.startClient({initialSyncLimit:50});
 for(let i=0;i<300&&!['PREPARED','SYNCING'].includes(c.getSyncState());i++)await new Promise(r=>setTimeout(r,150));
 if(!['PREPARED','SYNCING'].includes(c.getSyncState()))throw Error('Тестовый сервер недоступен');
 const api=c.getCrypto();if(await api.userHasCrossSigningKeys(data.user_id,true)||await api.isCrossSigningReady())throw Error('Используйте новый лабораторный аккаунт: восстановление в интерфейсе пока не реализовано.');
 const generated=await api.createRecoveryKeyFromPassphrase();recovery=generated.privateKey;
 await api.bootstrapSecretStorage({createSecretStorageKey:async()=>generated,setupNewKeyBackup:true});
 await api.bootstrapCrossSigning({authUploadDeviceSigningKeys:async make=>{try{return await make(null);}catch(e){if(e.httpStatus!==401||!e.data?.session)throw e;return make({type:'m.login.password',identifier:{type:'m.id.user',user:data.user_id},password,session:e.data.session});}}});
 await api.bootstrapSecretStorage({createSecretStorageKey:async()=>generated});
 if(!await api.isCrossSigningReady())throw Error('Не удалось подготовить подпись устройства');
 bootstrapped=true;ready=true;$('login').hidden=true;$('app').hidden=false;$('sidebar').classList.add('home-tabs-visible');$('me').textContent=localName(data.user_id)+' · узел '+nodeOf(data.user_id);render();setInterval(render,350);
 }catch(e){c?.stopClient();c=null;error(e.message);submit.disabled=false;}};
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
$('back').onclick=()=>{$('app').classList.remove('chat-open');selected=null;last='';render()};
$('home-search').onsubmit=e=>e.preventDefault();
$('home-search-input').oninput=e=>{search=e.target.value.toLowerCase().trim();$('clear-search').hidden=!search;render()};
$('clear-search').onclick=()=>{$('home-search-input').value='';search='';$('clear-search').hidden=true;render()};
$('profile-button').onclick=()=>modal('Тестовый профиль',el('h3',localName(c.getUserId())),el('p','Отдельный узел '+nodeOf(c.getUserId())),el('p',c.getUserId(),'lab-note'),el('p','Вымышленный аккаунт. Этот эксперимент не использует реальные данные. Восстановление и повторный вход проверяются отдельной лабораторией; здесь используется временный сеанс.','lab-note'));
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
hide('notification-button','update-button','settings','chat-call-actions','chat-menu','e2ee-toggle','attach-media','voice-record','nav-calls','nav-contacts','nav-chats','home-chat-filters','home-contact-filters','home-tab-toolbar','invite','connect');
document.querySelector('.bottom-nav').hidden=true;
const banner=el('div','Matrix · локальное демо · только тестовые данные','lab-banner');$('sidebar').insertBefore(banner,$('contacts'));
const security=el('div','','lab-security');security.id='chat-security';$('chat').insertBefore(security,$('messages'));
