"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {useApp} from "@/lib/telegram/TelegramProvider";
import {getWebOrderStatus} from "@/lib/actions/player";
export function PaymentReturn({id}:{id:number}){
 const {ready,token}=useApp();const [order,setOrder]=useState<Awaited<ReturnType<typeof getWebOrderStatus>>>(null);const [checked,setChecked]=useState(false);
 useEffect(()=>{if(!ready||!token)return;let active=true;const load=()=>getWebOrderStatus(token,id).then(r=>{if(active){setOrder(r);setChecked(true)}}).catch(()=>{if(active)setChecked(true)});void load();const timer=setInterval(load,5000);return()=>{active=false;clearInterval(timer)}},[ready,token,id]);
 return <main className="library-shell"><div className="library-content"><section className="card p-5 space-y-3"><span className="library-brand">☾ ПОЛНОЧЬ</span><h1 className="font-display text-2xl">{order?.status==="granted"?"Доступ открыт":order?.status==="review"?"Платёж на проверке":checked&&!order?"Заказ не найден":"Проверяем оплату"}</h1><p className="text-muted">{order?.status==="granted"?"Покупка сохранена в вашем аккаунте.":order?.status==="review"?"Не оплачивайте повторно. Обратитесь в поддержку.":checked&&!order?"Войдите с той же почтой, с которой оформляли заказ.":"Доступ откроется после серверного подтверждения платежа. Не оплачивайте повторно."}</p>{order?.story_id&&<Link className="btn-primary w-full" href={order.archive_story_ids?.length?"/":`/story/${order.story_id}`}>{order.archive_story_ids?.length?"К историям":"К истории"}</Link>}<Link className="btn-secondary w-full" href="/support">Поддержка</Link><Link className="btn-secondary w-full" href="/profile">В аккаунт</Link></section></div></main>;
}
