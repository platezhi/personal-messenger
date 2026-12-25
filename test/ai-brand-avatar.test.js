import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const avatarSource=app.slice(app.indexOf('function aiAvatar('),app.indexOf('async function showAgentList('));
const infoSource=app.slice(app.indexOf('const agentInfo='),app.indexOf('const gptMention='));
const createAvatar=new Function('node',infoSource+avatarSource+';return aiAvatar')((tag,text,clazz)=>({
 tag,text,clazz,attributes:{},setAttribute(k,v){this.attributes[k]=v;}
}));

test('five AI provider avatars use ordinary text, with accessible full names and equal styling',()=>{
 for(const [provider,initials,name] of [['gpt','GPT','GPT'],['grok','GR','Grok'],['claude','CL','Claude'],['gemini','GE','Gemini'],['deepseek','DS','DeepSeek']]){
  const a=createAvatar(provider);
  assert.equal(a.tag,'span');assert.equal(a.text,initials);
  assert.equal(a.clazz,'message-avatar ai-avatar');
  assert.deepEqual(a.attributes,{role:'img','aria-label':name});assert.equal(a.title,name);
 }
 assert.doesNotMatch(avatarSource,/createElementNS|<svg|https?:|fetch\(|\.src\s*=|innerHTML/);
 assert.doesNotMatch(css,/\.ai-avatar\.ai-(gpt|grok|claude|gemini|deepseek)|--ai-eye/);
 assert.match(css,/\.ai-avatar\{background:#e5e7eb;color:#293241/);
 assert.match(css,/:root\[data-theme="dark"\] \.ai-avatar\{background:#354052;color:#f5f7fa/);
});

test('unknown or hostile provider does not create an arbitrary class or request and falls back to AI',()=>{
 for(const bad of [null,undefined,'constructor','__proto__','gpt other','<svg onload=x>']){
  const a=createAvatar(bad);assert.equal(a.text,'AI');assert.equal(a.title,'AI');
  assert.equal(a.clazz,'message-avatar ai-avatar');assert.equal(a.attributes['aria-label'],'AI');
 }
});
