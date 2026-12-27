/* Cache only public static files and a generic offline screen. Never cache account data or payment URLs. */
const CACHE="polnoch-public-v1";
self.addEventListener("install",event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(["/offline.html","/icons/polnoch-192.png","/icons/polnoch-512.png"])).then(()=>self.skipWaiting())));
self.addEventListener("activate",event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith("polnoch-public-")&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",event=>{
 const req=event.request,u=new URL(req.url);
 if(req.method!=="GET"||u.origin!==self.location.origin)return;
 if(req.mode==="navigate"){
  event.respondWith(fetch(req).catch(()=>caches.match("/offline.html")));return;
 }
 if(u.pathname.startsWith("/_next/static/")||/^\/(?:fonts|icons)\//.test(u.pathname)){
  event.respondWith(caches.match(req).then(hit=>hit||fetch(req).then(res=>{if(res.ok&&res.type==="basic"){const copy=res.clone();caches.open(CACHE).then(c=>c.put(req,copy));}return res;})));
 }
});
self.addEventListener("push",event=>event.waitUntil((async()=>{
 let data={};try{data=event.data?.json()||{}}catch{}
 const path=typeof data.url==="string"&&/^\/play\/[0-9a-f-]{36}\/\d+$/.test(data.url)?data.url:"/";
 await self.registration.showNotification("Полночь",{body:typeof data.body==="string"?data.body.slice(0,160):"Новая глава доступна",icon:"/icons/polnoch-192.png",tag:"polnoch"+path,data:{path}});
})()));
self.addEventListener("notificationclick",event=>{event.notification.close();const path=event.notification.data?.path||"/";event.waitUntil(clients.openWindow(new URL(path,self.location.origin).href));});
