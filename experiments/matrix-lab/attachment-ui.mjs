// Matrix 2.0 laboratory-only attachment UI. No direct transport, no production data.
import attachmentCrypto from 'matrix-encrypt-attachment';
import {requireVerifiedRoom,verifiedEvent} from './strict-policy.mjs';
const {encryptAttachment,decryptAttachment}=attachmentCrypto;
const MAX=2*1024*1024, MAX_PIXELS=4*1024*1024;
const JPEG='image/jpeg',BIN='application/octet-stream';
const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const btn=(text,fn,cls='secondary')=>{const n=make('button',text,cls);n.type='button';n.onclick=fn;return n};
const filename=s=>typeof s==='string'&&/^synthetic-[a-zA-Z0-9_-]{1,60}\.(?:jpe?g|bin)$/.test(s);
const mimeFor=name=>/\.jpe?g$/.test(name)?JPEG:BIN;
function dimensions(bytes){
 const b=new Uint8Array(bytes);
 if(b.length<12||b[0]!==255||b[1]!==216||b.at(-2)!==255||b.at(-1)!==217)throw Error('InvalidJpeg');
 let i=2;while(i+4<b.length){if(b[i++]!==255)break;while(b[i]===255)i++;const m=b[i++];if(m===218||m===217)break;
 const len=(b[i]<<8)|b[i+1];if(len<2||i+len>b.length)break;
 if([192,193,194].includes(m)&&len>=8){const h=(b[i+3]<<8)|b[i+4],w=(b[i+5]<<8)|b[i+6];if(w>0&&h>0&&w<=4096&&h<=4096&&w*h<=MAX_PIXELS)return{w,h};break}i+=len
 }throw Error('InvalidJpeg')
}
function descriptor(content){
 const {file,info,body,msgtype}=content||{};
 if(!filename(body)||!file||content.url||info?.thumbnail_url||info?.thumbnail_file||!Number.isSafeInteger(info?.size)||info.size<1||info.size>MAX)throw Error('InvalidDescriptor');
 const mime=mimeFor(body);
 if(info.mimetype!==mime||msgtype!==(mime===JPEG?'m.image':'m.file'))throw Error('InvalidDescriptor');
 const match=/^mxc:\/\/(127\.0\.0\.1:189(?:48|49))\/([A-Za-z0-9_-]{8,128})$/.exec(file.url);
 if(!match||file.v!=='v2'||file.key?.kty!=='oct'||file.key?.alg!=='A256CTR'||!/^[-_A-Za-z0-9]{43}$/.test(file.key?.k||'')||!/^[-_+\/A-Za-z0-9]{22}$/.test(file.iv||'')||!/^[-_+\/A-Za-z0-9]{43}$/.test(file.hashes?.sha256||''))throw Error('InvalidDescriptor');
 if(mime===JPEG&&(!Number.isSafeInteger(info.w)||!Number.isSafeInteger(info.h)||info.w<1||info.h<1||info.w>4096||info.h>4096||info.w*info.h>MAX_PIXELS))throw Error('InvalidDescriptor');
 return {name:body,mime,size:info.size,url:'/_matrix/client/v1/media/download/'+encodeURIComponent(match[1])+'/'+encodeURIComponent(match[2]),file,info}
}
async function readBounded(response,size){
 if(!response.ok||response.headers.get('content-type')?.split(';')[0]!==BIN||!response.body)throw Error('DownloadFailed');
 const declared=response.headers.get('content-length');if(declared!==null&&Number(declared)!==size)throw Error('InvalidSize');
 const reader=response.body.getReader(),bytes=new Uint8Array(size);let off=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;if(off+value.length>size)throw Error('InvalidSize');bytes.set(value,off);off+=value.length}}
 finally{await reader.cancel().catch(()=>{})}
 if(off!==size)throw Error('InvalidSize');return bytes.buffer
}
export function makeAttachmentUI({context,modal,notice,dialog,refresh}){
 let draft=null;const cards=new Set();
 const same=ctx=>{const now=context();return !!ctx?.client&&now?.client===ctx.client&&now.roomId===ctx.roomId&&now.ready};
 function cancelDraft({detach=false}={}){
  const d=draft;if(!d)return;
  // During the final send the event may already be accepted; do not claim cancellation.
  if(d.phase==='sending'){if(detach)draft=null;return}
  draft=null;d.abort.abort();d.file=null;
  if(!detach&&d.marker.isConnected){d.status.textContent='Остановлено. Подтверждённого сообщения нет. Если загрузка началась, на сервере может остаться только шифротекст.';d.send.disabled=true;d.cancel.disabled=true;d.picker.disabled=true}
 }
 function clearCards(){for(const x of cards){x.abort.abort();for(const url of x.urls)URL.revokeObjectURL(url);x.urls.clear()}cards.clear()}
 function reset(){cancelDraft({detach:true});clearCards()}
 const valid=d=>draft===d&&same(d.ctx)&&d.marker.isConnected&&dialog.open&&!d.abort.signal.aborted;
 function open(){
  cancelDraft({detach:true});const ctx=context();if(!ctx?.ready||!ctx.roomId)return;
  const marker=make('section',undefined,'lab-file-dialog');
  const note=make('p','Зашифрованная отправка через сервер. Сервер хранит шифротекст, не исходный файл. Только созданные для лаборатории JPEG/BIN до 2 МиБ. Не выбирайте личные файлы.','lab-note');
  const picker=make('input');picker.type='file';picker.accept='.jpg,.jpeg,.bin';picker.id='matrix-attachment-file';picker.setAttribute('aria-label','Выберите синтетический файл');
  const status=make('p','Выберите файл. До отдельного подтверждения загрузки не будет.','lab-note');status.id='matrix-attachment-status';status.setAttribute('role','status');
  const send=btn('Отправить зашифрованно',()=>void submit(d),'primary');send.id='matrix-attachment-confirm';send.disabled=true;
  const cancel=btn('Отменить',()=>cancelDraft());cancel.id='matrix-attachment-cancel';
  const d={ctx,marker,picker,status,send,cancel,abort:new AbortController(),phase:'choosing',file:null};draft=d;
  picker.onchange=()=>{
   if(!valid(d)||d.phase!=='choosing')return;
   const f=picker.files?.[0];d.file=null;send.disabled=true;
   if(!f){status.textContent='Выберите файл.';return}
   if(f.size<1||f.size>MAX){status.textContent='Файл должен быть не больше 2 МиБ.';picker.value='';return}
   if(!filename(f.name)||(f.type&&f.type!==mimeFor(f.name))){status.textContent='Только синтетические JPEG/BIN с именем synthetic-…';picker.value='';return}
   d.file=f;status.textContent=f.name+' · '+f.size+' байт. Подтвердите зашифрованную отправку через сервер.';send.disabled=false
  };
  marker.append(note,picker,status,send,cancel);modal('Зашифрованная отправка через сервер',marker);
 }
 async function submit(d){
  if(!valid(d)||d.phase!=='choosing'||!d.file)return;
  const f=d.file;d.picker.disabled=true;d.send.disabled=true;d.phase='checking';d.status.textContent='Проверяем доверие получателя…';
  try{
   await requireVerifiedRoom(d.ctx.client,d.ctx.roomId);if(!valid(d))return;
   const bytes=await f.arrayBuffer();if(!valid(d))return;
   const mime=mimeFor(f.name);const info={mimetype:mime,size:bytes.byteLength,...(mime===JPEG?dimensions(bytes):{})};
   const encrypted=await encryptAttachment(bytes);if(!valid(d))return;
   await requireVerifiedRoom(d.ctx.client,d.ctx.roomId);if(!valid(d))return;
   d.phase='upload';d.status.textContent='Загрузка шифротекста на сервер…';
   const {content_uri:url}=await d.ctx.client.uploadContent(new Blob([encrypted.data],{type:BIN}),{includeFilename:false,type:BIN,abortController:d.abort,progressHandler:p=>{if(valid(d)&&p.total)d.status.textContent='Загрузка шифротекста: '+Math.floor(p.loaded/p.total*100)+'%'}});
   if(!valid(d))return;
   const content={msgtype:mime===JPEG?'m.image':'m.file',body:f.name,info,file:{...encrypted.info,url}};descriptor(content);
   await requireVerifiedRoom(d.ctx.client,d.ctx.roomId);if(!valid(d))return;
   d.phase='sending';d.cancel.disabled=true;d.status.textContent='Серверу отправляется зашифрованное сообщение. Отмена уже недоступна.';
   await d.ctx.client.sendMessage(d.ctx.roomId,content);
   if(valid(d)){d.phase='accepted';d.status.textContent='Сервер принял зашифрованное сообщение. Получение файла не подтверждено.';d.file=null;d.picker.value='';d.cancel.disabled=true;refresh()}
  }catch(err){
   if(!valid(d))return;
   const prior=d.phase;d.phase='failed';d.file=null;d.picker.value='';d.cancel.disabled=true;
   d.status.textContent=err?.message==='UnverifiedIdentity'||err?.message==='UnverifiedOwnDevice'||err?.message==='MemberUnavailable'?'Отправка заблокирована: получатель не проверен.':prior==='sending'?'Не удалось подтвердить отправку. Не повторяйте автоматически.':'Не удалось завершить отправку. Файл не подтверждён; на сервере может остаться шифротекст.';
  }
 }
 // Close events occur after native modal transitions. Ignore unrelated dialogs.
 dialog.addEventListener('close',()=>{if(draft&&!draft.marker.isConnected||draft&&!dialog.open)cancelDraft({detach:true})});
 function card(event,ctx){
  const content=event.getContent();if(!['m.image','m.file'].includes(content?.msgtype))return null;
  const wrap=make('section',undefined,'lab-attachment-card');
  const label=make('p',filename(content.body)?content.body:'Неподдерживаемое вложение','lab-file-name');
  const status=make('p','Проверяем защищённое вложение…','lab-note');status.setAttribute('role','status');
  wrap.append(label,status);
  const x={abort:new AbortController(),urls:new Set()};cards.add(x);
  const alive=()=>cards.has(x)&&!x.abort.signal.aborted&&same(ctx)&&wrap.isConnected;
  let d;try{d=descriptor(content)}catch{status.textContent='Вложение не поддерживается или превышает лимит. Не открыто.';return wrap}
  const openButton=btn('Открыть зашифрованный файл',async()=>{
   if(!alive())return;openButton.disabled=true;status.textContent='Получаем только шифротекст…';
   try{
    if(!await verifiedEvent(ctx.client,event)||!alive())throw Error('UnverifiedEvent');
    const res=await fetch(d.url,{headers:{Authorization:'Bearer '+ctx.client.getAccessToken()},signal:x.abort.signal,redirect:'error',cache:'no-store',credentials:'omit'});
    const cipher=await readBounded(res,d.size);if(!alive())return;
    const clear=await decryptAttachment(cipher,d.file);if(!alive())return;
    if(clear.byteLength!==d.size)throw Error('InvalidSize');
    if(d.mime===JPEG){const dim=dimensions(clear);if(dim.w!==d.info.w||dim.h!==d.info.h)throw Error('InvalidJpeg')}
    if(!await verifiedEvent(ctx.client,event)||!alive())throw Error('UnverifiedEvent');
    const blob=new Blob([clear],{type:d.mime});
    const url=URL.createObjectURL(blob);x.urls.add(url);
    if(d.mime===JPEG){const img=make('img');img.alt='Проверенное зашифрованное изображение';img.src=url;await img.decode();if(!alive())return;wrap.append(img)}
    const save=btn('Сохранить файл',()=>{if(!alive())return;const a=make('a');a.href=url;a.download=d.name;a.rel='noopener';a.click()},'primary');
    save.className+=' lab-save-attachment';
    wrap.append(save);status.textContent='Файл расшифрован, целостность проверена. Сохранение создаёт незашифрованную копию на устройстве.';openButton.remove()
   }catch{if(alive()){status.textContent='Не удалось проверить или расшифровать файл. Сохранение заблокировано.';openButton.disabled=false;for(const url of x.urls)URL.revokeObjectURL(url);x.urls.clear()}}
  },'secondary');
  openButton.hidden=true;wrap.append(openButton);
  verifiedEvent(ctx.client,event).then(ok=>{if(!alive())return;status.textContent=ok?'Зашифрованное вложение через сервер · '+d.size+' байт. Откройте по своему выбору.':'Доверие не подтверждено. Открытие заблокировано.';openButton.hidden=!ok}).catch(()=>{if(alive())status.textContent='Доверие не подтверждено. Открытие заблокировано.'});
  return wrap
 }
 return {open,card,clearCards,reset,cancelDraft}
}
