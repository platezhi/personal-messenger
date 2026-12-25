// Optional local Office artifact builder. No DOM, network, storage or upload.
// Only the owner UI may opt in after an explicit request: the JSON cannot opt in.
export const officeArtifactLimits=Object.freeze({jsonBytes:256*1024,outputBytes:2*1024*1024,paragraphs:256,rows:256,columns:32,cells:4096,textUnits:4096,titleUnits:120});
const LIMIT=officeArtifactLimits;
const utf8=new TextEncoder();
const XML='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const REL_PACKAGE='http://schemas.openxmlformats.org/package/2006/relationships';
const REL_OFFICE='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const TYPES='http://schemas.openxmlformats.org/package/2006/content-types';
const WORD='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const SHEET='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const MIME=Object.freeze({docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
const FILE_NAMES=Object.freeze({docx:'Документ.docx',xlsx:'Таблица.xlsx'});

function invalid(){throw Error('Некорректные или слишком большие данные документа.');}
function exactKeys(x,keys){
 if(!x||typeof x!=='object'||Array.isArray(x))return false;
 const actual=Object.keys(x);
 return actual.length===keys.length&&keys.every(key=>Object.hasOwn(x,key));
}
// XML 1.0 prohibits non-whitespace C0 controls, lone UTF-16 surrogates,
// U+FFFE/U+FFFF. Reject unsupported text rather than silently corrupting it.
function validXmlText(text,max){
 if(typeof text!=='string'||text.length>max)return false;
 for(const char of text){
  const cp=char.codePointAt(0);
  if(!(cp===9||cp===10||cp===13||cp>=0x20&&cp<=0xD7FF||cp>=0xE000&&cp<=0xFFFD||cp>=0x10000&&cp<=0x10FFFF))return false;
 }
 return true;
}
function xml(text){return text.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[char]));}
function xlsxText(text){
 // Excel interprets literal strings resembling _xNNNN_ as escaped code units.
 // Escape the leading underscore first, then encode CR so XML normalization
 // doesn't change cell text; no string can become a formula.
 return xml(text.replace(/_(?=x[0-9a-f]{4}_)/gi,'_x005F_').replace(/\r/g,'_x000D_'));
}
function acceptableCell(cell){
 // Excel numeric cells have about 15 significant decimal digits. Require
 // numbers with <=15 significant digits, and safe exponent/magnitude;
 // high precision identifiers/date strings should be encoded as strings.
 if(typeof cell==='number'){
  if(!Number.isFinite(cell)||Math.abs(cell)>1e15)return false;
  if(cell!==0&&Math.abs(cell)<1e-15)return false;
  return Number(cell.toPrecision(15))===cell;
 }
 return cell===null||typeof cell==='boolean'||validXmlText(cell,LIMIT.textUnits);
}

export function parseOfficeArtifact(raw,expectedType){
 if(typeof raw!=='string'||raw.length>LIMIT.jsonBytes||utf8.encode(raw).length>LIMIT.jsonBytes)invalid();
 let data;
 try{data=JSON.parse(raw);}catch{invalid();}
 if(data?.v!==1||(expectedType!==undefined&&data.type!==expectedType))invalid();
 if(data.type==='docx'){
  if(!exactKeys(data,['v','type','title','paragraphs'])||!validXmlText(data.title,LIMIT.titleUnits)||!Array.isArray(data.paragraphs)||data.paragraphs.length>LIMIT.paragraphs||(!data.title.trim()&&!data.paragraphs.some(p=>typeof p==='string'&&p.trim()))||!data.paragraphs.every(p=>validXmlText(p,LIMIT.textUnits)))invalid();
  return data;
 }
 if(data.type==='xlsx'){
  if(!exactKeys(data,['v','type','sheet','rows'])||!validXmlText(data.sheet,31)||!data.sheet.trim()||/[:\\/\?\*\[\]\x00-\x1F]|^'|'$/.test(data.sheet)||data.sheet.toLowerCase()==='history'||!Array.isArray(data.rows)||data.rows.length<1||data.rows.length>LIMIT.rows)invalid();
  const cols=Array.isArray(data.rows[0])?data.rows[0].length:0;
  if(cols<1||cols>LIMIT.columns||data.rows.length*cols>LIMIT.cells||!data.rows.every(r=>Array.isArray(r)&&r.length===cols&&r.every(acceptableCell)))invalid();
  return data;
 }
 invalid();
}
function xmlFile(body){return XML+body;}
function contentTypes(overrides){return xmlFile('<Types xmlns="'+TYPES+'"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+overrides.map(([part,type])=>'<Override PartName="/'+part+'" ContentType="'+type+'"/>').join('')+'</Types>');}
function rootRels(target){return xmlFile('<Relationships xmlns="'+REL_PACKAGE+'"><Relationship Id="rId1" Type="'+REL_OFFICE+'/officeDocument" Target="'+target+'"/></Relationships>');}

function wordParagraph(text,title=false){
 // Preserve newlines and tabs as proper Word runs rather than raw text XML.
 const runProps=title?'<w:rPr><w:b/><w:sz w:val="32"/></w:rPr>':'';
 const segments=text.replace(/\r\n?/g,'\n').split(/([\n\t])/u);
 const runs=segments.map(part=>part==='\n'?'<w:br/>':part==='\t'?'<w:tab/>':'<w:t xml:space="preserve">'+xml(part)+'</w:t>').join('');
 return '<w:p><w:pPr><w:spacing w:after="'+(title?'240':'120')+'"/></w:pPr><w:r>'+runProps+runs+'</w:r></w:p>';
}
function wordFiles(data){
 const paragraphs=(data.title?wordParagraph(data.title,true):'')+data.paragraphs.map(p=>wordParagraph(p)).join('');
 return [
  ['[Content_Types].xml',contentTypes([['word/document.xml','application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml']])],
  ['_rels/.rels',rootRels('word/document.xml')],
  ['word/document.xml',xmlFile('<w:document xmlns:w="'+WORD+'"><w:body>'+paragraphs+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>')]
 ];
}
function colName(index){let letters='';for(let n=index+1;n;n=Math.floor((n-1)/26))letters=String.fromCharCode(65+(n-1)%26)+letters;return letters;}
function sheetCell(value,r){
 if(value===null)return '<c r="'+r+'"/>';
 if(typeof value==='string')return '<c r="'+r+'" t="inlineStr" s="1"><is><t xml:space="preserve">'+xlsxText(value)+'</t></is></c>';
 if(typeof value==='boolean')return '<c r="'+r+'" t="b"><v>'+(value?'1':'0')+'</v></c>';
 return '<c r="'+r+'" t="n"><v>'+String(value)+'</v></c>';
}
function sheetFiles(data){
 const dimension='A1:'+colName(data.rows[0].length-1)+data.rows.length;
 // Basic bounded column widths/wrap make files usable directly on opening.
 const widths=Array.from({length:data.rows[0].length},(_,i)=>{
  const longest=Math.max(0,...data.rows.map(row=>Math.max(0,...String(row[i]??'').split(/\r\n?|\n/).map(line=>Array.from(line).length))));
  return Math.max(10,Math.min(48,longest+3));
 });
 const columns='<cols>'+widths.map((width,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+width+'" customWidth="1"/>').join('')+'</cols>';
 const rows=data.rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((value,j)=>sheetCell(value,colName(j)+(i+1))).join('')+'</row>').join('');
 const styles=xmlFile('<styleSheet xmlns="'+SHEET+'"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
 return [
  ['[Content_Types].xml',contentTypes([['xl/workbook.xml','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml'],['xl/worksheets/sheet1.xml','application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml'],['xl/styles.xml','application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml']])],
  ['_rels/.rels',rootRels('xl/workbook.xml')],
  ['xl/workbook.xml',xmlFile('<workbook xmlns="'+SHEET+'" xmlns:r="'+REL_OFFICE+'"><sheets><sheet name="'+xlsxText(data.sheet)+'" sheetId="1" r:id="rId1"/></sheets></workbook>')],
  ['xl/_rels/workbook.xml.rels',xmlFile('<Relationships xmlns="'+REL_PACKAGE+'"><Relationship Id="rId1" Type="'+REL_OFFICE+'/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="'+REL_OFFICE+'/styles" Target="styles.xml"/></Relationships>')],
  ['xl/styles.xml',styles],
  ['xl/worksheets/sheet1.xml',xmlFile('<worksheet xmlns="'+SHEET+'"><dimension ref="'+dimension+'"/>'+columns+'<sheetData>'+rows+'</sheetData></worksheet>')]
 ];
}

// Deterministic, ZIP STORED (no compression or dependency), ASCII fixed part
// names, CRC32, no extra fields, no user-controlled ZIP paths or timestamps.
// All sizes are bounded well below ZIP32/normal media limits.
const crcTable=Uint32Array.from({length:256},(_,i)=>{let crc=i;for(let j=0;j<8;j++)crc=(crc&1)?(0xEDB88320^(crc>>>1)):(crc>>>1);return crc>>>0;});
function crc32(bytes){let crc=0xFFFFFFFF;for(const b of bytes)crc=crcTable[(crc^b)&255]^(crc>>>8);return (crc^0xFFFFFFFF)>>>0;}
function zipStored(parts){
 let size=22,localSize=0,centralSize=0;
 const entries=parts.map(([name,content])=>{
  const n=utf8.encode(name),data=utf8.encode(content),crc=crc32(data),offset=localSize;
  localSize+=30+n.length+data.length;centralSize+=46+n.length;size=22+localSize+centralSize;
  if(size>LIMIT.outputBytes)invalid();
  return {n,data,crc,offset};
 });
 const bytes=new Uint8Array(size),v=new DataView(bytes.buffer);
 const u16=(i,n)=>v.setUint16(i,n,true),u32=(i,n)=>v.setUint32(i,n,true);
 let p=0;
 for(const e of entries){
  u32(p,0x04034B50);u16(p+4,20);u16(p+12,33);u32(p+14,e.crc);
  u32(p+18,e.data.length);u32(p+22,e.data.length);u16(p+26,e.n.length);
  bytes.set(e.n,p+30);bytes.set(e.data,p+30+e.n.length);p+=30+e.n.length+e.data.length;
 }
 for(const e of entries){
  u32(p,0x02014B50);u16(p+4,20);u16(p+6,20);u16(p+14,33);u32(p+16,e.crc);
  u32(p+20,e.data.length);u32(p+24,e.data.length);u16(p+28,e.n.length);u32(p+42,e.offset);
  bytes.set(e.n,p+46);p+=46+e.n.length;
 }
 u32(p,0x06054B50);u16(p+8,entries.length);u16(p+10,entries.length);u32(p+12,centralSize);u32(p+16,localSize);
 return bytes;
}

// This flag is a caller contract, not an authorization boundary. Only the
// owner-controlled UI should invoke after explicit review, never directly from
// model output, history, incoming/federated content or generated tool calls.
export function buildOfficeArtifact(raw,{ownerRequested=false}={}){
 if(ownerRequested!==true)throw Error('Подтверди создание файла.');
 const data=parseOfficeArtifact(raw),bytes=zipStored(data.type==='docx'?wordFiles(data):sheetFiles(data));
 const summary=data.type==='docx'?{type:'docx',paragraphs:data.paragraphs.length}:{type:'xlsx',rows:data.rows.length,columns:data.rows[0].length};
 return {name:FILE_NAMES[data.type],mime:MIME[data.type],bytes,summary};
}
