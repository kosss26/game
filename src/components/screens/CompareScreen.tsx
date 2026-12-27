"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {compareEnding} from "@/lib/actions/comparisons";
import {useApp} from "@/lib/telegram/TelegramProvider";
import {ErrorState,FullscreenLoader} from "@/components/ui/States";
export function CompareScreen({code}:{code:string}){
 const {ready,token,authError,retryAuth}=useApp();
 const [value,setValue]=useState<Awaited<ReturnType<typeof compareEnding>>|undefined>(undefined);
 useEffect(()=>{if(ready&&token)compareEnding(token,code).then(setValue).catch(()=>setValue(null))},[ready,token,code]);
 if(authError)return <ErrorState title="Не удалось войти" action={retryAuth}/>;
 if(value===undefined)return <FullscreenLoader/>;
 if(!value)return <ErrorState title="Приглашение недоступно" text="Ссылка действует 30 дней." href="/" actionLabel="К историям"/>;
 return <main className="library-shell"><div className="library-content"><span className="library-brand">☾ ПОЛНОЧЬ</span><h1 className="font-display text-3xl">{value.title}</h1>
 <section className="card mt-5 p-5 space-y-3"><h2 className="text-xl">{value.ready?"Ваши решения":"Сравните свои решения с другом"}</h2>
 {value.ready?<p>Вы приняли одинаковые решения в {value.same} из {value.total} общих ситуаций. Мы не раскрываем отдельные ответы и концовки.</p>:<p>Пройдите историю до конца и вернитесь к этой ссылке. Никаких спойлеров.</p>}
 <Link className="btn-primary w-full" href={`/story/${value.storyId}`}>Открыть историю</Link><Link className="btn-secondary w-full" href="/">Все истории</Link></section></div></main>;
}
