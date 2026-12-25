import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const src=readFileSync(new URL('../src/worker.js',import.meta.url),'utf8');
const body=src.slice(src.indexOf('function redactAgentText('),src.indexOf('async function callConfiguredAgent('));
const context=vm.createContext({});vm.runInContext(body+';globalThis.redact=redactAgentText;',context);
test('redacts raw, encoded and nested encoded group invite fragments in AI input and output',()=>{
 const nonce='synthetic-group-nonce-not-for-provider';
 for(const prefix of ['#groupJoin=','#GROUPJOIN=','%23groupJoin%3D','%2523GROUPJOIN%253d','%23groupJoin=','#groupJoin%3D']){
  const input='question https://synthetic.invalid/'+prefix+nonce+' end';
  const result=context.redact(input,'','');assert.ok(!result.includes(nonce));assert.ok(result.includes('секретная ссылка скрыта'));assert.ok(result.endsWith(' end'));
 }
 for(const prefix of ['#key=','#invite=','#join=','%23key%3D'])assert.ok(!context.redact(prefix+nonce,'','').includes(nonce));
 assert.equal(context.redact('plain groupJoin explanation','',''),'plain groupJoin explanation');
});
