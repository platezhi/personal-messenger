// Private GPT image generation. Explicit one-shot quote; no text/inline/group hooks.
export const imageGenerationEnabled=env=>env.SVYAZ_AI_DIALOGS==='1'&&env.SVYAZ_AI_IMAGE_GENERATION==='1';
export const IMAGE_MODEL='gpt-image-2.6-flare',IMAGE_SIZE=816,IMAGE_MAX=768*1024,IMAGE_ENVELOPE_MAX=4*Math.ceil(IMAGE_MAX/3)+16384;
const encoder=new TextEncoder(),idValid=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
const hex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('');
const exact=(x,keys)=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const promptValid=p=>typeof p==='string'&&!!p.trim()&&encoder.encode(p).length<=6000&&!p.includes('\uFFFC')&&!p.includes('SVYAZ_E2EE1:');
const day=()=>{const now=Date.now();return now-now%86400000;};
const sigKey=owner=>crypto.subtle.importKey('raw',encoder.encode(owner),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const stamp=(id,expires,prompt,c)=>encoder.encode(JSON.stringify(['svyaz-image-v1',IMAGE_MODEL,IMAGE_SIZE,id,expires,prompt,c.key_salt,c.key_iv,c.key_cipher]));
const changed=r=>r?.meta?.changes??r?.changes??0;
const configMatches=(a,b)=>['key_salt','key_iv','key_cipher'].every(k=>a[k]===b[k]);
export const imageRequest=(prompt,safetyIdentifier)=>({model:IMAGE_MODEL,prompt,n:1,size:IMAGE_SIZE+'x'+IMAGE_SIZE,quality:'low',complexity:'low',background:'opaque',output_format:'webp',output_compression:50,moderation:'auto',safety_identifier:safetyIdentifier});
export function boundedImageStream(body,limit=IMAGE_ENVELOPE_MAX){
 if(!body)throw Error('missing body');
 let total=0;
 return body.pipeThrough(new TransformStream({transform(chunk,controller){total+=chunk.byteLength;if(total>limit)throw Error('image too large');controller.enqueue(chunk);}}));
}
export async function privateImageOwner(r,env,url,d){
 const {json,err,first,run,payload,config,openKey,validKey,redact,baseHeaders}=d;
 if(!imageGenerationEnabled(env))return err('Не найдено',404);
 if(r.method!=='POST')return err('Метод не поддерживается',405);
 const op=url.pathname.slice('/api/ai-image/'.length),db=env.DB,owner=env.OWNER_KEY;
 if(!['quote','generate'].includes(op))return err('Не найдено',404);
 let b;try{b=await payload(r,12000);}catch{return err('Некорректный запрос',400);}
 if(!promptValid(b.prompt))return err('Введи описание изображения',400);
 if(op==='quote'&&!exact(b,['prompt'])||op==='generate'&&(!exact(b,['prompt','id','expires','signature','consent'])||b.consent!==true||!idValid(b.id)||!Number.isSafeInteger(b.expires)||b.expires<Date.now()||b.expires>Date.now()+180000||typeof b.signature!=='string'||!/^[a-f0-9]{64}$/.test(b.signature)))return err('Подтверди отдельную генерацию изображения',400);
 let prior;try{prior=await first(db,'SELECT id FROM ai_image_jobs WHERE day=?',day());}catch{return err('Генерация изображений пока недоступна',503);}
 if(prior)return err('Дневной лимит изображений исчерпан. Автоповтора нет.',429);
 const c=await config(db);
 if(!c.key_cipher)return err('Добавь API-ключ GPT в настройках',409);
 let secret;try{secret=await openKey(owner,c);if(!validKey(secret))throw Error('key');}catch{return err('Ключ недоступен',409);}
 const prompt=redact(b.prompt.trim(),owner,secret);
 if(op==='quote'){
  const id=hex(crypto.getRandomValues(new Uint8Array(16))),expires=Date.now()+180000;
  return json({id,expires,signature:hex(await crypto.subtle.sign('HMAC',await sigKey(owner),stamp(id,expires,prompt,c))),model:IMAGE_MODEL,size:IMAGE_SIZE,quality:'low',format:'webp',dailyLimit:1,priceVariable:true,textInputPerMillionUsd:5,imageOutputPerMillionUsd:30});
 }
 const signature=Uint8Array.from(b.signature.match(/../g),s=>parseInt(s,16));
 if(!await crypto.subtle.verify('HMAC',await sigKey(owner),signature,stamp(b.id,b.expires,prompt,c)))return err('Настройки или текст изменились. Запроси цену заново.',409);
 if(r.signal?.aborted)return err('Запрос отменён',409);
 // Atomic unique day and durable request id. No retry even after ambiguous network failure.
 const now=Date.now(),reserved=await run(db,"INSERT OR IGNORE INTO ai_image_jobs(id,day,created,state) SELECT ?,?,?,'reserved' WHERE (SELECT count(*) FROM ai_image_jobs)<2000",b.id,now-now%86400000,now);
 if(!changed(reserved))return err('Дневной лимит изображений исчерпан. Автоповтора нет.',429);
 const state=async s=>run(db,'UPDATE ai_image_jobs SET state=? WHERE id=?',s,b.id);
 if(r.signal?.aborted||!configMatches(c,await config(db))){await state('error');return err('Настройки изменились. Запрос не отправлен.',409);}
 let response;
 try{
  await state('submitted');
  const timeout=AbortSignal.timeout(120000),signal=typeof AbortSignal.any==='function'?AbortSignal.any([timeout,r.signal]):timeout;
  const safety=hex(await crypto.subtle.sign('HMAC',await sigKey(owner),encoder.encode('svyaz-image-safety-identifier-v1')));
  response=await fetch('https://api.openai.com/v1/images/generations',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify(imageRequest(prompt,safety)),signal});
 }catch{await state('error');return err('Изображение не получено. Запрос мог быть оплачен. Автоповтора нет.',502);}
 if(!response.ok){
  await response.body?.cancel().catch(()=>{});await state('error');
  const message={400:'OpenAI не принял параметры изображения.',401:'OpenAI не принял API-ключ.',402:'OpenAI сообщил об оплате.',403:'У проекта OpenAI нет доступа к генерации.',404:'Модель изображения недоступна проекту.',429:'OpenAI ограничил запросы.'}[response.status]||'OpenAI не вернул изображение.';
  return err(message+' Автоповтора нет.',502);
 }
 const length=response.headers.get('content-length');
 if(!(response.headers.get('content-type')||'').toLowerCase().startsWith('application/json')||length!==null&&(!/^\d+$/.test(length)||Number(length)>IMAGE_ENVELOPE_MAX)||!response.body){await response.body?.cancel().catch(()=>{});await state('error');return err('Ответ изображения недопустим. Запрос мог быть оплачен.',502);}
 // No server-side base64 or image decode, no storage. Owner-only inert envelope, bounded;
 // client must fully validate and decode before display. "response" does not mean image is valid.
 await state('response');
 return new Response(boundedImageStream(response.body),{headers:{...baseHeaders,'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="image-response.bin"','Cache-Control':'no-store'}});
}
