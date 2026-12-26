import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import worker from '../src/worker.js';
import {qrCodeModule} from '../src/vendor/qr-browser.js';
import {channelsOwner} from '../src/personal-channels.js';

test('extracted QR module preserves exact legacy response bytes and headers', async ()=>{
 const response=await worker.fetch(new Request('https://synthetic.workers.dev/qr-lib.js'),{},{});
 assert.equal(response.status,200);
 assert.equal(response.headers.get('Content-Type'),'application/javascript; charset=utf-8');
 assert.equal(response.headers.get('Cache-Control'),'no-store');
 const text=await response.text();
 assert.equal(text,qrCodeModule);
 assert.equal(createHash('sha256').update(text).digest('hex'),'41ec07ef62e8cc0e1de77e5bb0a86923c65a6dc910993135b0152524eac1cd62');
 assert.match(text,/Copyright \(c\) 2009 Kazuhiko Arase/);
});
test('standalone personal channel module is explicitly exported and defaults off without storage',async()=>{
 const err=(message,status)=>Response.json({error:message},{status});
 const response=await channelsOwner(new Request('https://synthetic.workers.dev/api/channels/list'),{},new URL('https://synthetic.workers.dev/api/channels/list'),{err});
 assert.equal(response.status,404);
 assert.match((await response.json()).error,/недоступны/);
});
