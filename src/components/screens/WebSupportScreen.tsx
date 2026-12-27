"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {useApp} from "@/lib/telegram/TelegramProvider";
import {submitWebSupport,listOwnSupport} from "@/lib/actions/web-support";
export function WebSupportScreen(){
 const {token,ready,authError}=useApp();
 const [kind,setKind]=useState<"support"|"payment"|"privacy">("support");
 const [message,setMessage]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(false),[id,setId]=useState("");
 const [tickets,setTickets]=useState<Awaited<ReturnType<typeof listOwnSupport>>>([]);
 useEffect(()=>{if(ready&&token)listOwnSupport(token).then(setTickets).catch(()=>undefined)},[ready,token,id]);
 return <main className="library-shell"><div className="library-content">
 <Link href="/profile" className="library-secondary">← Профиль</Link><h1 className="font-display text-3xl mt-4">Поддержка «Полночи»</h1>
 {id?<section className="card p-5 mt-4"><h2>Обращение принято</h2><p className="text-sm break-all">Номер: {id}</p><p className="text-muted text-sm">Ответ появится ниже, в списке обращений.</p><button className="btn-secondary mt-3 w-full" onClick={()=>{setId("");setMessage("")}}>Новое обращение</button></section>:
 <form className="card p-5 mt-4 space-y-3" onSubmit={async e=>{
  e.preventDefault();setBusy(true);setError(false);
  try{const r=await submitWebSupport(token,kind,message);if(r.ok&&r.id)setId(r.id);else setError(true)}
  catch{setError(true)}finally{setBusy(false)}
 }}>
 <label className="block text-sm" htmlFor="support-kind">Тема</label>
 <select className="bg-ink w-full p-3 rounded-xl" id="support-kind" value={kind} onChange={e=>setKind(e.target.value as typeof kind)}><option value="support">Вопрос об игре</option><option value="payment">Покупка / возврат</option><option value="privacy">Данные / запрос удаления аккаунта</option></select>
 <label className="block text-sm" htmlFor="support-message">Сообщение</label>
 <textarea className="bg-ink border border-white/15 w-full p-3 rounded-xl" id="support-message" minLength={5} maxLength={2000} required rows={6} value={message} onChange={e=>setMessage(e.target.value)} placeholder="Опишите ситуацию. Не указывайте пароли или платёжные данные."/>
 <button className="btn-primary w-full" disabled={busy||!ready||authError||message.trim().length<5}>Отправить обращение</button>{error&&<p role="alert" className="text-danger text-sm">Не удалось сохранить обращение. Попробуйте позже.</p>}
 </form>}
 <section className="space-y-3 mt-5"><h2 className="font-display text-xl">Мои обращения</h2>{!tickets.length?<p className="text-muted">Обращений пока нет.</p>:tickets.map(t=><article className="card p-4" key={t.id}><small>{t.status==="resolved"?"Ответ получен":"Открыто"} · {new Date(t.created_at).toLocaleDateString("ru-RU")}</small><p className="whitespace-pre-wrap">{t.message}</p>{t.reply&&<p className="mt-3 text-accent whitespace-pre-wrap">Поддержка: {t.reply}</p>}</article>)}</section>
 </div></main>;
}
