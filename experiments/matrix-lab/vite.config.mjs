import { defineConfig } from 'vite';
const serverPort=Number(process.env.MATRIX_CLIENT_PORT||18008);
export default defineConfig({root:process.env.UI_ROOT||'ui',cacheDir:'.vite-'+serverPort,server:{host:'127.0.0.1',port:Number(process.env.UI_PORT||18108),strictPort:true,proxy:{'/_matrix':{target:'http://127.0.0.1:'+serverPort,changeOrigin:true}}},optimizeDeps:{exclude:['@matrix-org/matrix-sdk-crypto-wasm']}});
