// Only bounded, inert raster output from the explicit private GPT image route.
export const IMAGE_SIZE=816,IMAGE_MAX=768*1024,IMAGE_ENVELOPE_MAX=4*Math.ceil(IMAGE_MAX/3)+16384;
const asText=(bytes,at,n)=>String.fromCharCode(...bytes.subarray(at,at+n));
const invalid=()=>{throw Error('invalid image');};
async function readBounded(response,limit){
 if(!response.body)invalid();
 const reader=response.body.getReader();let total=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>limit)invalid();chunks.push(value);}}
 catch(e){try{await reader.cancel();}catch{}throw e;}
 finally{reader.releaseLock();}
 const bytes=new Uint8Array(total);let pos=0;for(const c of chunks){bytes.set(c,pos);pos+=c.byteLength;}return bytes;
}
const failureText='Изображение не получено. Запрос мог быть оплачен. Автоповтора нет.';
const knownFailures=new Set([
 'OpenAI не принял параметры изображения. Автоповтора нет.','OpenAI не принял API-ключ. Автоповтора нет.',
 'OpenAI сообщил об оплате. Автоповтора нет.','У проекта OpenAI нет доступа к генерации. Автоповтора нет.',
 'Модель изображения недоступна проекту. Автоповтора нет.','OpenAI ограничил запросы. Автоповтора нет.',
 'OpenAI не вернул изображение. Автоповтора нет.','Дневной лимит изображений исчерпан. Автоповтора нет.',
 'Настройки или текст изменились. Запроси цену заново.','Настройки изменились. Запрос не отправлен.',
 'Ответ изображения недопустим. Запрос мог быть оплачен.',failureText
]);
export async function readImageFailure(response){
 try{const bytes=await readBounded(response,4096),d=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));return knownFailures.has(d?.error)?d.error:failureText;}
 catch{return failureText;}
}
export async function readImageEnvelope(response){
 if(!response.ok||response.headers.get('content-type')!=='application/octet-stream'||!response.body)invalid();
 const bytes=await readBounded(response,IMAGE_ENVELOPE_MAX);
 const d=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 if(!d||!Array.isArray(d.data)||d.data.length!==1||!d.data[0]||d.data[0].url!=null||typeof d.data[0].b64_json!=='string')invalid();
 const b64=d.data[0].b64_json;
 if(!b64.length||b64.length>4*Math.ceil(IMAGE_MAX/3)||b64.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(b64))invalid();
 const raw=atob(b64);
 if(raw.length>IMAGE_MAX||btoa(raw)!==b64)invalid();
 const image=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)image[i]=raw.charCodeAt(i);
 validateWebp(image);return image;
}
export function validateWebp(a){
 if(!(a instanceof Uint8Array)||a.byteLength<25||a.byteLength>IMAGE_MAX||asText(a,0,4)!=='RIFF'||asText(a,8,4)!=='WEBP')invalid();
 const d=new DataView(a.buffer,a.byteOffset,a.byteLength),u24=at=>a[at]|a[at+1]<<8|a[at+2]<<16;
 if(d.getUint32(4,true)!==a.length-8)invalid();
 let pos=12,count=0,bitstream=false,extended=false,icc=false,c2pa=false,flags=0;
 const check=(w,h)=>{if(w!==IMAGE_SIZE||h!==IMAGE_SIZE)invalid();};
 while(pos+8<=a.length){
  if(++count>8)invalid();const type=asText(a,pos,4),n=d.getUint32(pos+4,true),start=pos+8,end=start+n,next=end+(n&1);
  if(!n||next>a.length||(n&1)&&a[end]!==0)invalid();
  if(type==='VP8X'){
   if(count!==1||n!==10||extended||bitstream)invalid();
   flags=a[start];if(flags&~0x20||a[start+1]||a[start+2]||a[start+3])invalid();
   check(u24(start+4)+1,u24(start+7)+1);extended=true;
  }else if(type==='VP8 '){
   if(bitstream||n<10||(a[start]&1)!==0||a[start+3]!==0x9d||a[start+4]!==1||a[start+5]!==0x2a)invalid();
   check(d.getUint16(start+6,true)&0x3fff,d.getUint16(start+8,true)&0x3fff);bitstream=true;
  }else if(type==='VP8L'){
   if(bitstream||n<5||a[start]!==0x2f)invalid();
   const f=d.getUint32(start+1,true);if(f>>>28)invalid();check((f&0x3fff)+1,((f>>>14)&0x3fff)+1);bitstream=true;
  }else if(type==='ICCP'){
   if(!extended||icc||bitstream||!(flags&0x20)||n>65536)invalid();icc=true;
  }else if(type==='C2PA'){
   if(c2pa||n>262144)invalid();c2pa=true;
  }else invalid(); // includes ANIM/ANMF, ALPH, SVG, arbitrary or active metadata.
  pos=next;
 }
 if(pos!==a.length||!bitstream||!!(flags&0x20)!==icc)invalid();
 return true;
}
// Existing private preview holds only a raster canvas and the original download blob.
// A detached native decode must succeed before exposing pixels. No SVG/HTML insertion.
export async function prepareImagePreview(bytes,{signal}={}){
 validateWebp(bytes);
 const blob=new Blob([bytes],{type:'image/webp'}),url=URL.createObjectURL(blob);
 const image=new Image();let timer;
 try{
  if(typeof image.decode!=='function'||signal?.aborted)invalid();
  image.src=url;
  await Promise.race([image.decode(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('decode timeout')),8000);})]);
  if(signal?.aborted||image.naturalWidth!==IMAGE_SIZE||image.naturalHeight!==IMAGE_SIZE)invalid();
  const canvas=document.createElement('canvas');canvas.width=IMAGE_SIZE;canvas.height=IMAGE_SIZE;
  const context=canvas.getContext('2d');if(!context)invalid();
  context.drawImage(image,0,0);context.getImageData(0,0,1,1);
  return {canvas,blob};
 }finally{clearTimeout(timer);URL.revokeObjectURL(url);}
}
