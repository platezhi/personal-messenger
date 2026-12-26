import * as sdk from 'matrix-js-sdk';
const $=id=>document.getElementById(id);
const hide=(...ids)=>ids.forEach(id=>{if($(id))$(id).hidden=true;});
const el=(tag,text,cls)=>{const v=document.createElement(tag);if(text!==undefined)v.textContent=text;if(cls)v.className=cls;return v;};
let c=null,selected=null,last='',ready=false;
const error=msg=>$('login-error').textContent=msg;
const notice=msg=>{$('toast').textContent=msg;$('toast').hidden=false;setTimeout(()=>{$('toast').hidden=true},3000);};
function button(text,action,cls='secondary'){const b=el('button',text,cls);b.type='button';b.onclick=action;return b;}
function modal(title,...children){$('modal-title').textContent=title;$('modal-body').replaceChildren(...children);$('modal').showModal();}
$('close').onclick=()=>$('modal').close();
function select(room){selected=room.roomId;$('app').classList.add('chat-open','desktop-chat-open');last='';render();}
function render(){
 if(!ready)return;
 const rooms=c.getRooms().filter(r=>['join','invite'].includes(r.getMyMembership()));
 const room=selected&&c.getRoom(selected);
 const events=room?.getLiveTimeline().getEvents().filter(e=>['m.room.message','m.room.encrypted'].includes(e.getType())||e.getWireType()==='m.room.encrypted')||[];
 const msgKey=JSON.stringify([rooms.map(r=>[r.roomId,r.name,r.getMyMembership()]),selected,events.map(e=>[e.getId(),e.status,e.getContent()?.body,e.isDecryptionFailure()])]);if(msgKey===last)return;last=msgKey;
 const rows=rooms.map(r=>{const b=button('',()=>select(r),'contact'+(r.roomId===selected?' selected':''));b.append(el('span',(r.name||'М').slice(0,1),'avatar'),el('span',r.name+(r.getMyMembership()==='invite'?' · приглашение':''),'contact-name'));return b;});
 $('contacts').replaceChildren(...rows);
 if(!room){$('peer-name').textContent='Переписка';$('peer-status').textContent='Выберите контакт';$('composer').hidden=true;return;}
 $('peer-name').textContent=room.name;$('peer-avatar').textContent=(room.name||'?').slice(0,1);$('peer-status').textContent='Matrix · лабораторная группа';
 $('composer').hidden=room.getMyMembership()!=='join';
 if(room.getMyMembership()==='invite'){$('messages').replaceChildren(button('Принять приглашение',async()=>{try{await c.joinRoom(room.roomId);last='';render()}catch(e){notice(e.message)}}));return;}
 const list=events.map(e=>{const out=e.getSender()===c.getUserId(),dir=out?'out':'in';const row=el('div',undefined,'message-row '+dir);const avatar=el('span',(e.getSender()||'?').slice(1,2).toUpperCase(),'avatar message-avatar');const text=e.isDecryptionFailure()||e.getType()==='m.room.encrypted'?'Ожидание расшифровки':e.getContent().body;const bubble=el('div',typeof text==='string'?text:'[вложение]', 'bubble '+dir);const stamp=el('small',new Date(e.getTs()).toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'})+(e.getWireType()==='m.room.encrypted'&&!e.isDecryptionFailure()&&e.getType()!=='m.room.encrypted'?' · 🔒 шифр':''));
 bubble.append(stamp);row.append(avatar,bubble);return row;});
 $('messages').replaceChildren(...list);$('messages').scrollTop=$('messages').scrollHeight;
}
$('login-form').onsubmit=async e=>{e.preventDefault();try{
 const baseUrl=location.origin;const login=await fetch('/_matrix/client/v3/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'m.login.password',identifier:{type:'m.id.user',user:$('matrix-user').value},password:$('key').value,initial_device_display_name:'Svyaz laboratory browser'})});if(!login.ok)throw Error('Не удалось войти');const data=await login.json();$('key').value='';
 c=sdk.createClient({baseUrl,accessToken:data.access_token,userId:data.user_id,deviceId:data.device_id});await c.initRustCrypto({useIndexedDB:true,cryptoDatabasePrefix:'svyaz-matrix-lab-'+data.device_id,storageKey:crypto.getRandomValues(new Uint8Array(32))});await c.startClient({initialSyncLimit:50});
 c.on('sync',state=>{if(state==='PREPARED'||state==='SYNCING'){ready=true;$('login').hidden=true;$('app').hidden=false;$('sidebar').classList.add('home-tabs-visible');$('home-chat-tabs').hidden=false;$('me').textContent=data.user_id.split(':')[0].slice(1);render();}});
 setInterval(render,350);
 }catch(e){error(e.message);}};
$('new-compose').onclick=()=>{const user=el('input');user.id='matrix-peer';user.placeholder='@пользователь:сервер';const title=el('input');title.id='matrix-room-name';title.value='Тестовая группа';modal('Новая защищённая группа',title,user,button('Создать и пригласить',async()=>{try{const result=await c.createRoom({name:title.value,preset:'private_chat',invite:[user.value],initial_state:[{type:'m.room.encryption',state_key:'',content:{algorithm:'m.megolm.v1.aes-sha2'}}]});selected=result.room_id;$('app').classList.add('chat-open','desktop-chat-open');$('modal').close();last='';render();}catch(e){notice(e.message)}} ,'primary'));};
$('composer').onsubmit=async e=>{e.preventDefault();if(!selected||!$('message').value.trim())return;const text=$('message').value;try{await c.sendTextMessage(selected,text);$('message').value='';render();}catch(err){notice(err.message)}};
$('back').onclick=()=>{$('app').classList.remove('chat-open','desktop-chat-open');selected=null;last='';render()};
hide('notification-button','update-button','settings','chat-call-actions','chat-menu','e2ee-toggle','attach-media','voice-record','nav-calls','nav-contacts','home-chat-filters','home-contact-filters','invite','connect');
$('server-status').title='Лаборатория Matrix';$('status').textContent='Лаборатория';
