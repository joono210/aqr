import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
for (const [, attrs, source] of scripts) {
  if (!attrs.includes('application/octet-stream')) new vm.Script(source);
}
const ctx = vm.createContext({ Uint8Array, Uint32Array, TextEncoder, TextDecoder, Blob, Response, CompressionStream, DecompressionStream });
const source = scripts.find(x => x[1].includes('lib-aqr'))[2];
vm.runInContext(source, ctx);
const A = ctx.AQR;
assert.equal(A.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
async function roundtrip(n, k, compress, lossy) {
  const input = Uint8Array.from({length:n}, (_,i)=>compress?i%7:(i*31+(i>>>3))%256);
  const e = await A.createEncoder(input, '테스트.bin', {blockSize:k, compress});
  const d = A.createDecoder();
  for (let i=0;i<e.N;i++) {
    const seed=e.N-1-i;
    if (!lossy || seed%4!==0) d.push(e.frame(seed));
  }
  for(let i=e.N;!d.stats()?.done && i<e.N*4+100;i++) d.push(e.frame(i));
  assert.equal(d.stats().done,true);
  const result=await d.result();
  assert.equal(result.name,'테스트.bin');
  assert.deepEqual(result.bytes,input);
}
for (const n of [0,1,300,9600,100000]) {
  await roundtrip(n,300,false,true);
  await roundtrip(n,800,true,true);
}
await roundtrip(100000,1400,false,false);
const e = await A.createEncoder(new Uint8Array(2048), 'a', {blockSize:300,compress:false});
const other = await A.createEncoder(new Uint8Array(2048), 'b', {blockSize:300,compress:false});
const d=A.createDecoder();
assert.equal(d.push(e.frame(0)),'new-session');
assert.equal(d.push(e.frame(0)),'duplicate');
assert.equal(d.push(other.frame(0)),'foreign');
assert.equal(d.stats().known,1);
const damaged=e.frame(1); damaged[20]^=1;
assert.equal(d.push(damaged),'ignored');
assert.equal(d.push(e.frame(1).subarray(0,40)),'ignored');
await assert.rejects(A.createEncoder(new Uint8Array(A.MAX_FILE+1),'large',{blockSize:1400}));
await assert.rejects(A.createEncoder(new Uint8Array(1024),'bad',{blockSize:301}));
await assert.rejects(A.createEncoder(new Uint8Array(3*1024*1024),'blocks',{blockSize:300,compress:false}));
d.reset();
assert.equal(d.push(other.frame(0)),'new-session');
console.log('AQR protocol and script checks passed');
