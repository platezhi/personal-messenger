// Build the actual import graph for local Workerd checks. Miniflare's V4→V5
// converter requires an explicit module manifest; use esbuild only for graph
// discovery, never substitute the generated bundle for the source under test.
import {resolve,join,isAbsolute,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildSync} from 'esbuild';

export function workerModuleOptions(root) {
 const modulesRoot=resolve(root instanceof URL?fileURLToPath(root):root);
 const main='src/worker.js';
 const result=buildSync({absWorkingDir:modulesRoot,entryPoints:[main],bundle:true,write:false,format:'esm',platform:'browser',metafile:true,logLevel:'silent'});
 const paths=Object.keys(result.metafile.inputs);
 if(!paths.includes(main))throw Error('Worker entrypoint missing from graph');
 for(const path of paths){
  const rel=relative(modulesRoot,resolve(modulesRoot,path));
  if(isAbsolute(rel)||rel.startsWith('..')||!rel.endsWith('.js')||rel.split(/[\\/]/).includes('node_modules'))throw Error('Unsupported Worker dependency: '+path);
 }
 return {modulesRoot,modules:[main,...paths.filter(path=>path!==main).sort()].map(path=>({type:'ESModule',path:join(modulesRoot,path)}))};
}
