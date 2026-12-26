import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const helper=fileURLToPath(new URL('./stage-update.sh',import.meta.url));
function command(cwd,file,...args){return execFileSync(file,args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();}
function git(dir,...args){return command(dir,'git',...args);}
function write(dir,name,value){const f=path.join(dir,name);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,value);}
function commit(dir,message){git(dir,'add','-A');git(dir,'-c','user.name=Fixture','-c','user.email=fixture@example.test','commit','-qm',message);return git(dir,'rev-parse','HEAD');}
function stage(dir,wanted,base,source,tree=''){return spawnSync('bash',[helper,wanted,base,source,tree],{cwd:dir,encoding:'utf8'});}
function good(result){assert.equal(result.status,0,result.stderr);assert.match(result.stdout.trim(),/^[0-9a-f]{40}$/);return result.stdout.trim();}
function bad(result,pattern){assert.notEqual(result.status,0,result.stdout);assert.match(result.stderr,pattern);}
function fixture(t){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'svyaz-update-fixture-'));
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
 const source=path.join(tmp,'source');fs.mkdirSync(source);git(source,'init','-q');
 write(source,'src/worker.js','export default {};\n');write(source,'public/app.js','export const synthetic=1;\n');write(source,'public/release.json','{"version":"1.9.193"}\n');
 write(source,'test/base.test.js','// fixture test\n');write(source,'migrations/0001.sql','CREATE TABLE fixture(id INTEGER);\n');
 write(source,'package.json','{"name":"fixture","type":"module"}\n');
 write(source,'.github/workflows/update.yml','owner-approved workflow fixture\n');
 write(source,'wrangler.jsonc','{"name":"synthetic-owner","database_id":"fixture-db"}\n');
 write(source,'owner-note.txt','owner file\n');write(source,'public/local-only.txt','retained local file\n');
 const base=commit(source,'owner base');
 write(source,'public/app.js','export const synthetic=2;\n');write(source,'public/release.json','{"version":"2.0.0"}\n');
 write(source,'migrations/0002.sql','ALTER TABLE fixture ADD COLUMN note TEXT;\n');
 write(source,'src/module.js','export const value=3;\n');write(source,'public/extra.svg','<svg/>\n');write(source,'test/nested/new.test.js','// nested test\n');
 write(source,'tools/fixture.mjs','// optional\n');write(source,'wrangler.jsonc','{"name":"upstream-do-not-copy"}\n');
 write(source,'.github/workflows/update.yml','upstream-do-not-copy\n');write(source,'owner-note.txt','upstream-do-not-copy\n');
 fs.unlinkSync(path.join(source,'public/local-only.txt'));
 const next=commit(source,'upstream selected release');
 function checkout(name,owner=base){
   const dir=path.join(tmp,name);git(tmp,'clone','-q','--no-hardlinks','--no-checkout',source,dir);git(dir,'fetch','-q',source,owner);git(dir,'checkout','--detach','-q',owner);return dir;
 }
 return {tmp,source,base,next,checkout};
}
test('resolve/test/publish independently reproduce exact staged tree; owner files/migrations preserved',t=>{
 const f=fixture(t),resolve=f.checkout('resolve'),testDir=f.checkout('test'),publish=f.checkout('publish');
 const tree=good(stage(resolve,'2.0.0',f.base,f.next));
 assert.equal(good(stage(testDir,'2.0.0',f.base,f.next,tree)),tree);
 assert.equal(good(stage(publish,'2.0.0',f.base,f.next,tree)),tree);
 for(const file of ['wrangler.jsonc','.github/workflows/update.yml','owner-note.txt','public/local-only.txt','migrations/0001.sql'])assert.equal(git(publish,'show',':'+file),git(publish,'show',f.base+':'+file));
 for(const file of ['src/worker.js','src/module.js','public/app.js','public/release.json','public/extra.svg','test/nested/new.test.js','tools/fixture.mjs','migrations/0002.sql'])assert.equal(git(publish,'show',':'+file),git(publish,'show',f.next+':'+file));
 // A downloaded test can change staged files in the read-only runner. The
 // old guard would pass, but the independently reconstructed publish tree
 // remains exactly the resolved base+source; no test artifacts used.
 write(testDir,'public/app.js','export const different=9;\n');git(testDir,'add','public/app.js');
 assert.equal(git(testDir,'diff','--quiet'),'');
 assert.notEqual(git(testDir,'write-tree'),tree);
 assert.equal(git(publish,'write-tree'),tree);
 const published=git(publish,'-c','user.name=Fixture','-c','user.email=fixture@example.test','commit-tree',tree,'-p',f.base,'-m','offline fixture only');
 assert.equal(git(publish,'rev-parse',published+'^{tree}'),tree);
 assert.equal(git(publish,'rev-parse',published+'^'),f.base);
 assert.equal(git(publish,'rev-parse','HEAD'),f.base); // no push/checked-out commit
});
test('fail closed on version, expected tree, owner base drift, dirty local, and downgrade',t=>{
 const f=fixture(t);
 bad(stage(f.checkout('wrong-version'),'2.0.1',f.base,f.next),/Version changed/);
 bad(stage(f.checkout('wrong-tree'),'2.0.0',f.base,f.next,'1'.repeat(40)),/Staged tree differs/);
 bad(stage(f.checkout('wrong-base'),'2.0.0',f.next,f.next),/Owner base changed/);
 const dirty=f.checkout('dirty');write(dirty,'owner-note.txt','changed local');bad(stage(dirty,'2.0.0',f.base,f.next),/checkout must be clean/);
 const newer=f.checkout('newer',f.next);bad(stage(newer,'1.9.193',f.next,f.base),/Downgrade refused/);
 const same=f.checkout('same',f.base);assert.equal(good(stage(same,'1.9.193',f.base,f.base)),git(same,'rev-parse',f.base+'^{tree}'));
});
test('reject changed/deleted migration, symlink source/local, bad path, missing required directory',t=>{
 const f=fixture(t),s=f.source;
 write(s,'migrations/0001.sql','different migration\n');let rev=commit(s,'modified migration');
 bad(stage(f.checkout('modified'),'2.0.0',f.base,rev),/Existing migration differs/);
 git(s,'checkout','--detach','-q',f.next);fs.unlinkSync(path.join(s,'migrations/0001.sql'));rev=commit(s,'removed migration');
 bad(stage(f.checkout('removed'),'2.0.0',f.base,rev),/Existing migration differs/);
 git(s,'checkout','--detach','-q',f.next);fs.symlinkSync('../owner-note.txt',path.join(s,'public/link'));rev=commit(s,'symlink source');
 bad(stage(f.checkout('link-source'),'2.0.0',f.base,rev),/Unsupported upstream tree entry/);
 git(s,'checkout','--detach','-q',f.base);fs.symlinkSync('../owner-note.txt',path.join(s,'public/link'));const local=commit(s,'owner local link');
 bad(stage(f.checkout('link-local',local),'2.0.0',local,f.next),/Unsupported local filesystem entry/);
 git(s,'checkout','--detach','-q',f.next);write(s,'public/odd name.js','fixture');rev=commit(s,'unexpected name');
 bad(stage(f.checkout('odd-name'),'2.0.0',f.base,rev),/Unsupported upstream path/);
 git(s,'checkout','--detach','-q',f.next);fs.rmSync(path.join(s,'test'),{recursive:true});rev=commit(s,'missing tests');
 bad(stage(f.checkout('missing-dir'),'2.0.0',f.base,rev),/Required release directory missing/);
});
test('workflow separates resolve and tests from write credentials and rebuilds only resolve outputs',()=>{
 const text=fs.readFileSync(new URL('../workflows/update.yml',import.meta.url),'utf8');
 const resolve=text.slice(text.indexOf('  resolve:'),text.indexOf('\n  test:'));
 const runTests=text.slice(text.indexOf('\n  test:'),text.indexOf('\n  publish:'));
 const publish=text.slice(text.indexOf('\n  publish:'));
 assert.match(text,/^permissions: \{\}$/m);
 assert.match(resolve,/contents: read/);assert.doesNotMatch(resolve,/contents: write|npm test/);
 assert.match(runTests,/contents: read/);assert.match(runTests,/run: npm test/);assert.doesNotMatch(runTests,/contents: write|^    outputs:/m);
 assert.match(publish,/needs: \[resolve, test\]/);assert.match(publish,/contents: write/);
 assert.doesNotMatch(publish,/needs\.test\.outputs|upload-artifact|download-artifact|npm (?:test|ci|install)|node --check/);
 assert.match(publish,/needs\.resolve\.outputs\.tree/);assert.match(publish,/commit-tree "\$EXPECTED_TREE" -p "\$OWNER_BASE"/);
 assert.match(publish,/git push origin "\$commit:refs\/heads\/\$OWNER_BRANCH"/);
 assert.match(publish,/remote" = "\$OWNER_BASE"/);
 assert.match(resolve,/git fetch --depth=1 --no-tags https:\/\/github\.com\/platezhi\/personal-messenger\.git main/);
 assert.match(resolve,/upstream" = "\$EXPECTED_COMMIT"/);
});
