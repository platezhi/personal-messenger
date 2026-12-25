import test from 'node:test';
import assert from 'node:assert/strict';
import {crc32} from 'node:zlib';
import {buildOfficeArtifact,officeArtifactLimits as lim} from '../public/office-artifacts.js';

const build=data=>buildOfficeArtifact(JSON.stringify(data),{ownerRequested:true});
const doc=(value='Привет')=>({v:1,type:'docx',title:'Документ',paragraphs:[value]});
const book=(value='Привет')=>({v:1,type:'xlsx',sheet:'Таблица',rows:[[value]]});
const invalid=value=>assert.throws(()=>build(value),/Некорректные или слишком большие данные/);

// Read the deterministic ZIP independently of generator, checking local and
// central records, names, CRCs, lengths, offsets and EOCD.
function inspectZip(artifact){
 const b=Buffer.from(artifact.bytes);
 assert.ok(b.length<=lim.outputBytes);
 const eocd=b.length-22;
 assert.equal(b.readUInt32LE(eocd),0x06054B50);
 assert.equal(b.readUInt16LE(eocd+4),0);assert.equal(b.readUInt16LE(eocd+6),0);
 assert.equal(b.readUInt16LE(eocd+20),0);
 const count=b.readUInt16LE(eocd+10),centralStart=b.readUInt32LE(eocd+16);
 assert.equal(count,b.readUInt16LE(eocd+8));assert.equal(centralStart+b.readUInt32LE(eocd+12),eocd);
 const files={};let p=0;
 while(p<centralStart){
  assert.equal(b.readUInt32LE(p),0x04034B50);
  assert.equal(b.readUInt16LE(p+6),0);assert.equal(b.readUInt16LE(p+8),0);
  const crc=b.readUInt32LE(p+14),size=b.readUInt32LE(p+18),n=b.readUInt16LE(p+26),extra=b.readUInt16LE(p+28);
  assert.equal(size,b.readUInt32LE(p+22));assert.equal(extra,0);
  const name=b.toString('utf8',p+30,p+30+n),data=b.subarray(p+30+n,p+30+n+size);
  assert.equal(crc32(data),crc);assert.equal(data.length,size);assert.ok(!Object.hasOwn(files,name));
  files[name]={offset:p,crc,size,text:data.toString('utf8')};p+=30+n+size;
 }
 assert.equal(p,centralStart);
 assert.equal(Object.keys(files).length,count);
 const names=[];
 for(let i=0;i<count;i++){
  assert.equal(b.readUInt32LE(p),0x02014B50);
  assert.equal(b.readUInt16LE(p+8),0);assert.equal(b.readUInt16LE(p+10),0);
  const n=b.readUInt16LE(p+28),extra=b.readUInt16LE(p+30),comment=b.readUInt16LE(p+32);
  assert.equal(extra,0);assert.equal(comment,0);
  const name=b.toString('utf8',p+46,p+46+n),entry=files[name];
  assert.ok(entry);assert.equal(b.readUInt32LE(p+16),entry.crc);
  assert.equal(b.readUInt32LE(p+20),entry.size);assert.equal(b.readUInt32LE(p+24),entry.size);
  assert.equal(b.readUInt32LE(p+42),entry.offset);names.push(name);p+=46+n;
 }
 assert.equal(p,eocd);
 assert.deepEqual(names,Object.keys(files));
 return Object.fromEntries(Object.entries(files).map(([n,e])=>[n,e.text]));
}

test('Office builder requires explicit caller permission; invalid shapes never create files',()=>{
 assert.throws(()=>buildOfficeArtifact(JSON.stringify(doc())),/Подтверди/);
 assert.throws(()=>buildOfficeArtifact(JSON.stringify({...doc(),ownerRequested:true})),/Подтверди/);
 assert.throws(()=>buildOfficeArtifact(JSON.stringify(doc()),{ownerRequested:1}),/Подтверди/);
 for(const raw of ['','null','true','[]','{','{}','{"v":1,"type":"html"}','{"v":2,"type":"docx"}','{"v":1,"type":"docx","title":1,"paragraphs":[]}'])assert.throws(()=>buildOfficeArtifact(raw,{ownerRequested:true}),/Некорректные/);
 invalid({...doc(),filename:'../../bad.docx'});invalid({...doc(),code:'fetch("https://example.test")'});invalid({...book(),formula:true});
 invalid({v:1,type:'docx',title:'',paragraphs:[' ']});invalid({v:1,type:'xlsx',sheet:'bad',rows:[]});
 assert.throws(()=>buildOfficeArtifact(doc(),{ownerRequested:true}),/Некорректные/);
});

test('DOCX has fixed safe OPC parts, escaped text, Unicode and Word text breaks',()=>{
 const input={v:1,type:'docx',title:'Отчёт & <итог>',paragraphs:['  строка\tс табом\r\nдругая 👨‍👩‍👧‍👦  ','</w:t><w:object>&"\'']};
 const a=build(input);
 assert.equal(a.name,'Документ.docx');assert.equal(a.mime,'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
 assert.deepEqual(a.summary,{type:'docx',paragraphs:2});
 assert.deepEqual(a.bytes,build(input).bytes);
 const files=inspectZip(a);
 assert.deepEqual(Object.keys(files),['[Content_Types].xml','_rels/.rels','word/document.xml']);
 assert.match(files['[Content_Types].xml'],/PartName="\/word\/document.xml"/);
 assert.match(files['_rels/.rels'],/Target="word\/document.xml"/);
 assert.match(files['word/document.xml'],/Отчёт &amp; &lt;итог&gt;/);
 assert.match(files['word/document.xml'],/xml:space="preserve">  строка<\/w:t><w:tab\/>/);
 assert.match(files['word/document.xml'],/<w:br\/>/);
 assert.match(files['word/document.xml'],/👨‍👩‍👧‍👦  /);
 assert.match(files['word/document.xml'],/&lt;\/w:t&gt;&lt;w:object&gt;&amp;&quot;&apos;/);
 assert.doesNotMatch(files['word/document.xml'],/<w:object/);
 assert.doesNotMatch(files['_rels/.rels'],/TargetMode="External"/);
});

test('XLSX writes strings as inlineStr even for injection prefixes, numbers and booleans as typed cells',()=>{
 const content={v:1,type:'xlsx',sheet:'Сводка & итог',rows:[['=HYPERLINK("https://example.test")','+1+2','-1+2','@SUM(1)','\t=1','</t><f>exec</f>',12.5,true,null,'000123','_x0041_','A\r\nБ',-3.125,'  emoji 🏳️‍🌈  ']]};
 const a=build(content);
 assert.equal(a.name,'Таблица.xlsx');assert.equal(a.mime,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
 assert.deepEqual(a.summary,{type:'xlsx',rows:1,columns:14});
 const files=inspectZip(a);
 assert.deepEqual(Object.keys(files),['[Content_Types].xml','_rels/.rels','xl/workbook.xml','xl/_rels/workbook.xml.rels','xl/styles.xml','xl/worksheets/sheet1.xml']);
 assert.match(files['xl/workbook.xml'],/name="Сводка &amp; итог"/);assert.match(files['xl/workbook.xml'],/r:id="rId1"/);
 const sheet=files['xl/worksheets/sheet1.xml'];
 assert.match(sheet,/ref="A1:N1"/); assert.match(sheet,/<cols><col/); assert.match(files['xl/styles.xml'],/wrapText="1"/);
 for(const cell of ['A1','B1','C1','D1','E1','F1','J1','K1','L1','N1'])assert.match(sheet,new RegExp('r="'+cell+'" t="inlineStr"'));
 assert.match(sheet,/<c r="G1" t="n"><v>12.5<\/v><\/c>/);
 assert.match(sheet,/<c r="H1" t="b"><v>1<\/v><\/c>/);
 assert.match(sheet,/<c r="I1"\/>/);
 assert.match(sheet,/>000123<\/t>/);assert.match(sheet,/>_x005F_x0041_<\/t>/);assert.match(sheet,/>A_x000D_\nБ<\/t>/);
 assert.match(sheet,/&lt;\/t&gt;&lt;f&gt;exec&lt;\/f&gt;/);
 assert.doesNotMatch(sheet,/<f[\s>]|<hyperlink|<externalLink/);
 for(const f of Object.values(files))assert.doesNotMatch(f,/TargetMode="External"/);
});

test('XLSX uses correct columns beyond Z and enforces rectangular bounded primitive cells',()=>{
 const valid={v:1,type:'xlsx',sheet:'Sheet',rows:Array.from({length:2},()=>Array.from({length:32},(_,i)=>i))};
 const files=inspectZip(build(valid));
 assert.match(files['xl/worksheets/sheet1.xml'],/ref="A1:AF2"/);
 assert.match(files['xl/worksheets/sheet1.xml'],/r="AA1"/);
 for(const value of [[],{}, {formula:'=1'}, {type:'formula',value:'1'}, Infinity, 1234567890123456, 0.1234567890123456,1e-20,NaN]){
  if(value===Infinity||Number.isNaN(value))continue; // JSON.stringify maps these to null. Raw exponent is tested below.
  invalid(book(value));
 }
 assert.throws(()=>buildOfficeArtifact('{"v":1,"type":"xlsx","sheet":"S","rows":[[1e400]]}',{ownerRequested:true}),/Некорректные/);
 invalid({...valid,rows:[[1,2],[3]]});invalid({...valid,rows:[Array(33).fill(1)]});
 invalid({...valid,rows:Array.from({length:257},()=>[1])});
 invalid({...valid,rows:Array.from({length:129},()=>Array(32).fill(1))});
 for(const sheet of ['',' ','bad/sheet','bad:sheet','bad?sheet','bad*sheet','[bad]','bad\\sheet','\'bad','bad\'','bad\nname','History','x'.repeat(32)])invalid({...book(),sheet});
});

test('Bounded JSON/text/XML validation rejects unexpected payload and unsafe XML characters',()=>{
 invalid(doc('a'.repeat(lim.textUnits+1)));invalid({...doc(),title:'a'.repeat(lim.titleUnits+1)});
 invalid({...doc(),paragraphs:Array(lim.paragraphs+1).fill('a')});
 invalid(book('a'.repeat(lim.textUnits+1)));
 for(const c of ['\u0000','\u0001','\u000B','\u000C','\u001F','\uFFFE','\uFFFF','\uD800','\uDC00']){
  invalid(doc(c));invalid(book(c));
 }
 invalid({...doc(),paragraphs:Array(70).fill('a'.repeat(lim.textUnits))});
 const near={v:1,type:'docx',title:'Bounded',paragraphs:Array(60).fill('&'.repeat(4096))};
 const a=build(near);assert.ok(a.bytes.length<lim.outputBytes);
 assert.throws(()=>buildOfficeArtifact(' '.repeat(lim.jsonBytes+1),{ownerRequested:true}),/Некорректные/);
 assert.throws(()=>buildOfficeArtifact(JSON.stringify({...doc(),paragraphs:Array(23).fill('€'.repeat(4096))}),{ownerRequested:true}),/Некорректные/);
});
