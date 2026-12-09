const CACHE='aqr-shell-v2';
const SHELL=['./','./index.html','./manifest.webmanifest','./icon.svg'];
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('aqr-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  const req=event.request;
  const scope=new URL(self.registration.scope), url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==scope.origin)return;
  const page=url.pathname===scope.pathname||url.pathname===new URL('index.html',scope).pathname;
  if(req.mode==='navigate'&&page){
    event.respondWith(fetch(req).then(async res=>{
      if(res.ok){const c=await caches.open(CACHE);await c.put('./index.html',res.clone());}
      return res;
    }).catch(()=>caches.open(CACHE).then(c=>c.match('./index.html'))));
  }else if(SHELL.slice(2).some(p=>url.href===new URL(p,scope).href)){
    event.respondWith(fetch(req).catch(()=>caches.open(CACHE).then(c=>c.match(req))));
  }
});
