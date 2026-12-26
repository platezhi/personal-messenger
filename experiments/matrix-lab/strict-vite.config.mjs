import {defineConfig} from 'vite';
import path from 'node:path';
import fs from 'node:fs';
const serverPort=Number(process.env.MATRIX_CLIENT_PORT);
if(![18208,18209].includes(serverPort))throw Error('Only isolated fixture ports allowed');
const ui=Number(process.env.UI_PORT);
if(![18308,18309].includes(ui))throw Error('Only isolated fixture UI ports allowed');
const root=path.resolve('strict-browser');
// This fixture uses the existing pinned public SDK installation. Allow only
// the exact harness files and the real dependency tree, not the surrounding
// directory with synthetic account credentials.
export default defineConfig({root,cacheDir:'.vite-strict-'+serverPort,server:{host:'127.0.0.1',port:ui,strictPort:true,fs:{strict:true,allow:[root,path.resolve('strict-policy.mjs'),fs.realpathSync('node_modules')],deny:['**/.env*','**/*.{crt,pem,key}','**/.git/**','**/password','**/strict-password','**/homeserver.yaml','**/*.db*','**/signing.key']},proxy:{'/_matrix':{target:'http://127.0.0.1:'+serverPort,changeOrigin:true}}},optimizeDeps:{exclude:['@matrix-org/matrix-sdk-crypto-wasm']}});
