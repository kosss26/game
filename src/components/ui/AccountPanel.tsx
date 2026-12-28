"use client";
import {useEffect,useState} from "react";
import {useApp} from "@/lib/telegram/TelegramProvider";
import {getAccountInfo,requestEmailCode,verifyEmailCode,logoutEverywhere,type AccountInfo} from "@/lib/actions/account";
export function AccountPanel(){
 const {token,session,replaceSession,isTelegram,confirm}=useApp();
 const [info,setInfo]=useState<AccountInfo|null>(null);
 const [email,setEmail]=useState("");
 const [challenge,setChallenge]=useState("");
 const [code,setCode]=useState("");
 const [error,setError]=useState("");
 const [busy,setBusy]=useState(false);
 const [merge,setMerge]=useState(false);
 const [consent,setConsent]=useState(false);
 useEffect(()=>{getAccountInfo(token).then(setInfo).catch(()=>setError("Не удалось загрузить аккаунт."))},[token]);
 async function send(){if(!consent){setError("Отметьте согласие на обработку персональных данных.");return;}setBusy(true);setError("");setMerge(false);try{const r=await requestEmailCode(token,email);if(r.ok){setChallenge(r.challenge);setCode("")}else setError(r.error)}catch{setError("Не удалось отправить код.")}finally{setBusy(false)}}
 async function verify(allowMerge=false){setBusy(true);setError("");try{const r=await verifyEmailCode(token,challenge,code,allowMerge);if(r.ok){setChallenge("");setMerge(false);replaceSession(r.session);setInfo(await getAccountInfo(r.session.token))}else{setError(r.error);setMerge(!!r.confirmMerge)}}catch{setError("Не удалось проверить код.")}finally{setBusy(false)}}
 return <section className="library-reading" aria-labelledby="account-heading"><h2 id="account-heading" className="library-section-title">Аккаунт и прогресс</h2><div className="library-panel p-4 space-y-3">
 <strong className="text-fg">{session?.user.is_guest?"Сохранить прогресс":"Единый аккаунт"}</strong>
 <p className="text-sm text-muted">{info?.email?"Продолжайте на другом устройстве, войдя с этой почтой.":"Начните на сайте, продолжите в Telegram или на другом устройстве. После привязки почты покупки и прогресс останутся с вами."}</p>
 {info?.hasTelegram&&<p className="text-sm text-ok">✓ Telegram подключён</p>}
 {info?.email?<p className="text-sm text-fg break-all">✓ {info.email}</p>:info?.mailAvailable?<form className="space-y-3" onSubmit={e=>{e.preventDefault();void(challenge?verify(false):send())}}>
 {!challenge?<><label className="block text-sm" htmlFor="account-email">Электронная почта</label><input id="account-email" className="w-full rounded-xl border border-white/15 bg-ink px-3 py-3 text-fg" type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} disabled={busy}/><label className="account-consent" htmlFor="account-consent"><input id="account-consent" type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} disabled={busy}/><span>Я даю <a href="/consent" target="_blank" rel="noopener noreferrer">согласие на обработку персональных данных</a> и ознакомлен(а) с <a href="/privacy" target="_blank" rel="noopener noreferrer">политикой конфиденциальности</a>.</span></label><button type="submit" className="btn-primary w-full" disabled={busy||!email||!consent}>Получить код</button></>:<><p className="text-sm text-muted">Код отправлен на {email}. Действует 10 минут.</p><label htmlFor="account-code" className="block text-sm">Код из письма</label><input id="account-code" className="w-full rounded-xl border border-white/15 bg-ink px-3 py-3 text-fg tracking-widest" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={e=>{setCode(e.target.value.replace(/\D/g,""));setMerge(false)}}/><button type="submit" className="btn-primary w-full" disabled={busy||code.length!==6}>Подтвердить</button><button type="button" className="btn-secondary w-full" disabled={busy} onClick={()=>{setChallenge("");setMerge(false);setError("");}}>Изменить почту / новый код</button>{merge&&<button type="button" className="btn-primary w-full" disabled={busy} onClick={()=>verify(true)}>Объединить аккаунты</button>}</>}
 </form>:info?<p className="text-sm text-muted">Подключение входа по почте готовится.</p>:null}
 {error&&<p role="alert" className="text-sm text-danger">{error}</p>}
 {!isTelegram&&!session?.user.is_guest&&<button className="btn-secondary w-full" disabled={busy} onClick={async()=>{if(!await confirm("Выйти из аккаунта на всех устройствах? Прогресс сохранится."))return;setBusy(true);try{const r=await logoutEverywhere(token);if(r.ok)replaceSession(null);else setError("Не удалось завершить сеанс.")}finally{setBusy(false)}}}>Выйти на всех устройствах</button>}
 </div></section>;
}
