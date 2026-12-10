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

const zip = A.zipFiles([{name:'한글.txt',bytes:new Uint8Array([1,2,3])},{name:'한글.txt',bytes:new Uint8Array([4,5])}]);
const zv = new DataView(zip.buffer);
assert.equal(zv.getUint32(0,true),0x04034b50);
assert.equal(zv.getUint32(zip.length-22,true),0x06054b50);
assert.equal(zv.getUint16(zip.length-12,true),2);
const names=[], sizes=[];
let at=0;
for(let i=0;i<2;i++){
  assert.equal(zv.getUint32(at,true),0x04034b50);
  const size=zv.getUint32(at+18,true), len=zv.getUint16(at+26,true);
  names.push(new TextDecoder().decode(zip.subarray(at+30,at+30+len)));
  const bytes=zip.subarray(at+30+len,at+30+len+size);
  assert.equal(zv.getUint32(at+14,true),A.crc32(bytes));
  sizes.push(size);
  at+=30+len+size;
}
assert.deepEqual(names,['한글.txt','2_한글.txt']);
assert.deepEqual(sizes,[3,2]);
assert.equal(zv.getUint32(at,true),0x02014b50);
assert.throws(()=>A.zipFiles([{name:'large',bytes:new Uint8Array(A.MAX_FILE)}]));
const workerSuffix=html.match(/var source=document\.getElementById\('lib-qrgen'\)\.textContent\+\s*('(?:[^'\\]|\\.)*');/);
assert.ok(workerSuffix,'worker source found');
const qrSource=scripts.find(x=>x[1].includes('lib-qrgen'))[2];
const workerSource=qrSource+vm.runInNewContext(workerSuffix[1]);
let response;
const workerContext=vm.createContext({Uint8Array, self:{postMessage:(x)=>{response=x;}}});
vm.runInContext(workerSource,workerContext);
const sample=e.frame(0);
workerContext.self.onmessage({data:{version:20,idx:2,frames:[sample.buffer]}});
assert.equal(response.idx,2);
const matrix=new Uint8Array(response.matrices[0]);
assert.equal(matrix.length,97*97);
assert.ok(matrix.some(x=>x===1));
console.log('ZIP and QR worker checks passed');

new vm.Script(readFileSync(new URL('../sw.js',import.meta.url),'utf8'));
const manifest=JSON.parse(readFileSync(new URL('../manifest.webmanifest',import.meta.url),'utf8'));
assert.equal(manifest.scope,'./');
assert.equal(manifest.start_url,'./');
console.log('PWA checks passed');

for(const file of ['sender.html','sender-optical-test.html']){
  const sender=readFileSync(new URL('../'+file,import.meta.url),'utf8');
  const ss=[...sender.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
  for(const [,attrs,code] of ss) if(!attrs.includes('application/octet-stream')) new vm.Script(code);
  for(const id of ['lib-aqr','lib-qrgen']) assert.equal(ss.find(x=>x[1].includes(id))[2],scripts.find(x=>x[1].includes(id))[2]);
  assert.ok(!sender.includes('id="tab-recv"'));
  assert.ok(!sender.includes('getUserMedia'));
  assert.ok(!sender.includes('serviceWorker.register'));
  assert.ok(!/<script[^>]+\bsrc=/.test(sender));
  assert.ok(!/<link[^>]+rel="manifest"/.test(sender));
  const app=ss.find(x=>x[1]==='')[2], original=scripts.find(x=>x[1]==='')[2];
  const senderFunctions=code=>code.slice(code.indexOf('  var S = { generation:'),code.indexOf('  // ---------------- 자가 검증'));
  assert.equal(senderFunctions(app),senderFunctions(original));
  assert.ok(!sender.includes("$('#engine').textContent"));
  console.log(file+' syntax, offline and sender compatibility checks passed');
}
