"use client";
import {useEffect,useState} from "react";
import {useApp} from "@/lib/telegram/TelegramProvider";
import {getPlatformNotices,saveWebPush,setPlatformNotice} from "@/lib/actions/platform-notices";
type InstallPrompt=Event & {prompt:()=>Promise<void>;userChoice:Promise<{outcome:string}>};
function vapidBytes(value:string){const s=atob(value.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(value.length/4)*4,"="));return Uint8Array.from(s,c=>c.charCodeAt(0));}
let rememberedInstall:InstallPrompt|null=null;
export function RegisterWebApp(){
 const {ready,isTelegram}=useApp();
 useEffect(()=>{const capture=(e:Event)=>{e.preventDefault();rememberedInstall=e as InstallPrompt;window.dispatchEvent(new Event("polnoch:install-prompt"))};window.addEventListener("beforeinstallprompt",capture);return()=>window.removeEventListener("beforeinstallprompt",capture)},[]);
 useEffect(()=>{if(ready&&!isTelegram&&!navigator.userAgent.includes("PolnochAndroid/")&&"serviceWorker" in navigator&&window.isSecureContext)navigator.serviceWorker.register("/sw.js",{scope:"/"}).then(reg=>reg.update().catch(()=>undefined)).catch(()=>undefined)},[ready,isTelegram]);
 useEffect(()=>{
  if(!("serviceWorker" in navigator)||!("caches" in window))return;
  const PATH_RE=/^\/play\/[0-9a-f-]{36}\/\d+$/;
  const NAV_CACHE="polnoch-nav-v1",NAV_KEY="/__polnoch_pending_nav";
  let busy=false;
  const clearPending=async()=>{try{if(await caches.has(NAV_CACHE)){const c=await caches.open(NAV_CACHE);await c.delete(NAV_KEY)}}catch{}};
  const consumePendingNav=async()=>{
   if(busy)return;busy=true;
   try{
    if(!(await caches.has(NAV_CACHE)))return;
    const cache=await caches.open(NAV_CACHE);
    const hit=await cache.match(NAV_KEY);
    if(!hit)return;
    let data:{path?:unknown;ts?:unknown}|null=null;
    try{data=await hit.json()}catch{}
    await cache.delete(NAV_KEY);
    const path=data?.path,ts=data?.ts;
    if(typeof path==="string"&&PATH_RE.test(path)&&typeof ts==="number"&&Date.now()-ts<60_000&&window.location.pathname!==path)window.location.assign(path);
   }catch{}finally{busy=false}
  };
  const onMessage=(event:MessageEvent)=>{
   const data=event.data as {type?:unknown;path?:unknown}|null;
   if(!data||data.type!=="POLNOCH_NAVIGATE")return;
   const path=data.path;
   if(typeof path!=="string"||!PATH_RE.test(path))return;
   void clearPending();
   if(window.location.pathname!==path)window.location.assign(path);
  };
  const onVisible=()=>{if(document.visibilityState==="visible")void consumePendingNav()};
  const onFocus=()=>{void consumePendingNav();navigator.serviceWorker.getRegistration().then(reg=>reg?.update().catch(()=>undefined)).catch(()=>undefined)};
  const onShow=()=>{void consumePendingNav()};
  navigator.serviceWorker.addEventListener("message",onMessage);
  document.addEventListener("visibilitychange",onVisible);
  window.addEventListener("pageshow",onShow);
  window.addEventListener("focus",onFocus);
  void consumePendingNav();
  return()=>{
   navigator.serviceWorker.removeEventListener("message",onMessage);
   document.removeEventListener("visibilitychange",onVisible);
   window.removeEventListener("pageshow",onShow);
   window.removeEventListener("focus",onFocus);
  };
 },[]);
 return null;
}
export function PlatformPanel(){
 const {token,isTelegram,session}=useApp();
 const [details,setDetails]=useState<Awaited<ReturnType<typeof getPlatformNotices>>>(null);
 const [install,setInstall]=useState<InstallPrompt|null>(null);
 const [standalone,setStandalone]=useState(false);
 const [ios,setIos]=useState(false);
 const [canPush,setCanPush]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const refresh=()=>getPlatformNotices(token).then(setDetails).catch(()=>undefined);
 useEffect(()=>{void refresh()},[token]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{
  setStandalone(matchMedia("(display-mode: standalone)").matches||!!(navigator as Navigator&{standalone?:boolean}).standalone);
  setIos(/iPad|iPhone|iPod/.test(navigator.userAgent));
  setCanPush(window.isSecureContext&&"serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window&&!navigator.userAgent.includes("PolnochAndroid/"));
  const handler=()=>setInstall(rememberedInstall);handler();
  window.addEventListener("polnoch:install-prompt",handler);
  return()=>window.removeEventListener("polnoch:install-prompt",handler)
 },[]);
 async function push(){
  setError("");setBusy(true);
  try{
   if(details?.pushEnabled){const r=await setPlatformNotice(token,"web_push_enabled",false,new Date().getTimezoneOffset());if(!r.ok)throw Error();await refresh();return;}
   if(!details?.vapid||!("serviceWorker" in navigator)||!("PushManager" in window)||!("Notification" in window))throw Error();
   if(await Notification.requestPermission()!=="granted"){setError("Разрешение на уведомления не получено.");return;}
   const reg=await navigator.serviceWorker.ready;
   const sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:vapidBytes(details.vapid)});
   if(!(await saveWebPush(token,sub.toJSON(),new Date().getTimezoneOffset())).ok)throw Error();
   await refresh();
  }catch{setError("Уведомления не подключились. Проверьте настройки браузера.")}finally{setBusy(false)}
 }
 return <section className="library-reading"><h2 className="library-section-title">На ваших устройствах</h2><div className="library-panel p-4 space-y-3">
 {!isTelegram&&!standalone&&typeof navigator!=="undefined"&&!navigator.userAgent.includes("PolnochAndroid/")&&<><strong>Установить «Полночь»</strong><p className="text-sm text-muted">{ios?"В Safari нажмите «Поделиться» → «На экран Домой».":"Добавьте игру на главный экран через меню браузера."} Играть можно как в приложении.</p>{install&&<button className="btn-primary w-full" onClick={async()=>{await install.prompt();await install.userChoice;rememberedInstall=null;setInstall(null)}}>Установить приложение</button>}</>}
 {!isTelegram&&standalone&&<p className="text-ok text-sm">✓ Игра открыта как приложение</p>}
 {isTelegram&&<p className="text-sm text-muted">Привяжите почту выше, чтобы открыть истории в обычном браузере с тем же прогрессом.</p>}
 {details?.pushAvailable&&!isTelegram&&(canPush||details.pushEnabled)&&<><p className="text-sm text-muted">Напомним, когда откроется новая глава. Ночью с 22:00 до 09:00 не беспокоим.</p>{session?.user.is_guest&&<p className="text-sm text-muted">Почта не нужна. Напоминания будут приходить на это устройство.</p>}<button className="btn-secondary w-full" disabled={busy} onClick={push}>{details.pushEnabled?"Отключить браузерные напоминания":"Включить браузерные напоминания"}</button></>}
 {!isTelegram&&details?.pushAvailable&&!canPush&&!details.pushEnabled&&<p className="text-sm text-muted">{ios&&!standalone?"Для напоминаний на iPhone сначала добавьте игру на экран Домой и откройте с иконки.":"Этот браузер пока не поддерживает напоминания."}</p>}
 {!session?.user.is_guest&&details?.emailAvailable&&<button className="btn-secondary w-full" disabled={busy} onClick={async()=>{setBusy(true);try{const r=await setPlatformNotice(token,"email_notifications_enabled",!details.emailEnabled,new Date().getTimezoneOffset());if(!r.ok)throw Error();await refresh()}catch{setError("Не удалось сохранить настройку.")}finally{setBusy(false)}}}>{details.emailEnabled?"Отключить напоминания по почте":"Напоминать по почте"}</button>}
 {error&&<p role="alert" className="text-sm text-danger">{error}</p>}
 </div></section>;
}
