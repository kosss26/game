"use client";

import Link from "next/link";
import { SELLER_LINE } from "@/lib/legal/nav";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getProfile, setChapterNotifications, type ProfileStory, type ProfileView } from "@/lib/actions/player";
import { useInviteFriend } from "@/lib/telegram/useInviteFriend";
import { useApp, useBackButton, type Speed } from "@/lib/telegram/TelegramProvider";
import { PlatformPanel } from "@/components/ui/PlatformPanel";
import { AccountPanel } from "@/components/ui/AccountPanel";
import { ReadingControls } from "@/components/chat/ReadingControls";
import { CoverArt } from "@/components/ui/CoverArt";
import { Icon, type IconName } from "@/components/ui/Icon";
import { ErrorState, FullscreenLoader } from "@/components/ui/States";
import { LibraryAvatar, LibraryNav } from "@/components/ui/LibraryChrome";
import { plural } from "@/lib/utils/plural";

const SPEEDS: Array<{ id: Speed; title: string; hint: string }> = [
  { id: "normal", title: "Обычная", hint: "Сообщения приходят как в живом чате" },
  { id: "fast", title: "Быстрая", hint: "Переписка идёт вдвое быстрее" },
  { id: "instant", title: "Без пауз", hint: "Сообщения появляются без ожидания" },
];

export function ProfileScreen() {
  const router = useRouter();
  const { ready, token, session, speed, setSpeed, timers, setTimers, haptic, authError, retryAuth } = useApp();
  const invitation = useInviteFriend();
  const [view, setView] = useState<ProfileView | null>(null);
  const [failed, setFailed] = useState(false);
  const [noticeBusy, setNoticeBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [allStories, setAllStories] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);
  const detailsId = useId();
  const accountRef = useRef<HTMLDetailsElement>(null);
  const load = () => {
    setFailed(false);
    getProfile(token).then(setView).catch(() => setFailed(true));
  };
  useEffect(() => {
    if (ready) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, token]);
  useBackButton(() => router.push("/"));

  if (authError) return <main className="library-shell"><ErrorState title="Не удалось войти" action={retryAuth} /><LibraryNav active="profile" /></main>;
  if (!ready || (!view && !failed)) return <FullscreenLoader />;
  if (failed || !view) return <main className="library-shell"><ErrorState title="Нет соединения" action={load} /><LibraryNav active="profile" /></main>;

  const name = view.name || (!view.isGuest ? session?.user.first_name : null) || "Гость";
  const started = (s: ProfileStory) => s.completedDays > 0 || s.status === "in_progress" || s.endings.some(e=>e.unlocked);
  const discovered = (s: ProfileStory) => s.endings.filter(e=>e.unlocked).length;
  // Started stories and discovered finals come first; for untouched collections
  // lead with the approachable starter and shorter stories from the approved design.
  const starterRank = (s: ProfileStory) => (({forest:0,winter:1,perseids:2} as Record<string,number>)[s.cover_style || ""] ?? 3);
  const stories = [...view.stories].sort((a,b)=>Number(started(b))-Number(started(a)) || discovered(b)-discovered(a) || starterRank(a)-starterRank(b));
  const visibleStories = allStories ? stories : stories.slice(0, 3);
  const currentStory = visibleStories.find(s => s.id === open);
  const percentage = view.stats.endingsTotal ? Math.min(100, Math.round(100 * view.stats.endings / view.stats.endingsTotal)) : 0;
  const referralText = !view.freeAccess ? `За друга — ${view.referralBonus} ${plural(view.referralBonus, "пропуск ожидания", "пропуска ожидания", "пропусков ожидания")}. Доступно: ${view.credits}.` : "";
  function openAccount(){
    if (accountRef.current) {
      accountRef.current.open = true;
      accountRef.current.querySelector("summary")?.focus({preventScroll:true});
      settingsRef.current?.scrollIntoView({block:"start",behavior:"auto"});
    }
  }

  return (
    <main className="library-shell library-profile reader-archive">
      <div className="library-content archive-content">
        <header className="archive-brand">
          <span className="archive-brandmark">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/polnoch-v2-192.png" width={25} height={25} alt=""/>
            <span>Полночь</span>
          </span>
          <span>Архив читателя</span>
        </header>
        <section className="archive-hero" aria-label="Ваш профиль и статистика">
          <p className="archive-eyebrow">Личный архив</p>
          <div className="archive-identity"><LibraryAvatar large name={name} photo={view.photo} /><div><h1>{name}</h1><p>Твои решения остаются здесь.</p></div></div>
          <div className="archive-achievements">
            <div className="archive-count"><strong>{view.stats.endings} <span>/ {view.stats.endingsTotal}</span></strong><p>открыто концовок</p></div>
            <div className="archive-ring" role="progressbar" aria-label="Доля открытых концовок" aria-valuenow={percentage} aria-valuemin={0} aria-valuemax={100} style={{background:`conic-gradient(#c4a1ee ${percentage}%,#54475f ${percentage}%)`}}><span>{percentage}%</span></div>
          </div>
          <div className="archive-stats"><span><strong>{view.stats.started}</strong> {plural(view.stats.started,"история начата","истории начаты","историй начато")}</span><span><strong>{view.stats.finished}</strong> {plural(view.stats.finished,"пройдена","пройдены","пройдено")}</span></div>
        </section>

        <section className="archive-collection" aria-labelledby="archive-collection-heading">
          <div className="archive-section-heading"><h2 id="archive-collection-heading">Твоя коллекция</h2>{stories.length>3&&<button type="button" aria-expanded={allStories} aria-controls={detailsId+"-grid"} onClick={()=>{haptic("select");setAllStories(!allStories);if(allStories&&!stories.slice(0,3).some(s=>s.id===open))setOpen(null);}}>{allStories?"Свернуть":"Все истории"}<Icon name="chevron" size={14} className={allStories?"archive-rotated":""}/></button>}</div>
          {stories.length ? <div id={detailsId+"-grid"} className="archive-tiles">{visibleStories.map(story=>{
            const unlocked=story.endings.filter(e=>e.unlocked).length;
            return <button type="button" key={story.id} className={`archive-tile${open===story.id?" is-open":""}`} aria-expanded={open===story.id} aria-controls={detailsId+"-endings"} onClick={()=>{haptic("select");setOpen(open===story.id?null:story.id)}}>
              <CoverArt style={story.cover_style} thumbnail priority={visibleStories.indexOf(story)<3}/>
              <span className="archive-tile-shade"/>
              <span className="archive-tile-copy"><strong>{story.title}</strong><small>{unlocked} / {story.endings.length} концовок</small></span>
            </button>
          })}</div>:<p className="library-empty-copy">Здесь появятся концовки ваших историй.</p>}
          <div id={detailsId+"-endings"} hidden={!currentStory} className="archive-endings library-panel">
            {currentStory&&<EndingsDetail story={currentStory} onClose={()=>setOpen(null)}/>}
          </div>
        </section>

        {!view.isGuest && view.shareLink ? <section className="archive-invitation">
          <button type="button" className="archive-invite" disabled={invitation.busy} aria-busy={invitation.busy} onClick={() => invitation.invite(view.shareLink!)}><span className="archive-friend-icon"><Icon name="users" size={24}/></span><span><strong>История у каждого своя</strong><small>Сравни выборы с другом</small></span><Icon name="chevron" size={18}/></button>
          {referralText && <p className="library-referral-copy">{referralText}</p>}
          {view.invited>0 && <p className="library-referral-copy">С вами уже {view.invited} {plural(view.invited,"друг","друга","друзей")}</p>}
        </section>:view.isGuest&&<button type="button" className="archive-invite archive-guest" onClick={openAccount}><span className="archive-friend-icon"><Icon name="shield" size={24}/></span><span><strong>Сохрани свои истории</strong><small>Перенеси прогресс на другое устройство</small></span><Icon name="chevron" size={18}/></button>}

        <section className="archive-settings" aria-labelledby="archive-settings-heading">
          <div className="archive-section-heading"><h2 id="archive-settings-heading">Личные настройки</h2></div>
          <div className="archive-settings-list library-panel" ref={settingsRef}>
            <details className="archive-disclosure" ref={accountRef}>
              <SettingsSummary icon="shield" title="Аккаунт и прогресс" hint="Почта, вход и синхронизация" badge={view.isGuest?"Гость":"Подключён"}/>
              <div className="archive-control-panel"><AccountPanel/></div>
            </details>
            <details className="archive-disclosure">
              <SettingsSummary icon="book" title="Как читать" hint="Текст, скорость, анимации, таймеры"/>
              <div className="archive-control-panel">
                <section className="library-settings archive-reading" aria-label="Настройки чтения">
                  <ReadingControls />
                  <h3 id="speed-label">Скорость переписки</h3>
                  <div className="library-speed" role="group" aria-labelledby="speed-label" aria-describedby="speed-hint">
                    {SPEEDS.map(option => <button key={option.id} type="button" aria-pressed={speed === option.id} onClick={() => { haptic("select"); setSpeed(option.id); }} className={speed === option.id ? "is-selected" : ""}>{option.title}</button>)}
                  </div>
                  <p id="speed-hint" className="library-setting-hint" aria-live="polite">{SPEEDS.find(option => option.id === speed)?.hint}</p>
                  <div className="library-timer-setting"><div><h3 id="timer-label">Выборы на время</h3><p id="timer-hint">{timers ? "Ограниченное время для ответа" : "Можно думать сколько угодно"}</p></div><button type="button" role="switch" aria-checked={timers} aria-labelledby="timer-label" aria-describedby="timer-hint" className={`library-switch${timers ? " is-on" : ""}`} onClick={() => { haptic("select"); setTimers(!timers); }}><span /></button></div>
                </section>
              </div>
            </details>
            <details className="archive-disclosure">
              <SettingsSummary icon="bell" title="Напоминания и устройства" hint="Установка и уведомления"/>
              <div className="archive-control-panel">
                {!view.isGuest && Number(session?.user.telegram_id)>0 && <div className="library-timer-setting archive-telegram-notice"><div><h3 id="notice-label">Новые главы</h3><p>Уведомления в Telegram, кроме 22:00–09:00</p></div><button type="button" role="switch" aria-checked={!!view.notificationsEnabled} aria-labelledby="notice-label" disabled={noticeBusy} className={`library-switch${view.notificationsEnabled?" is-on":""}`} onClick={async()=>{setNoticeBusy(true);try {const result=await setChapterNotifications(token,!view.notificationsEnabled,new Date().getTimezoneOffset());if(result.ok)load()} finally{setNoticeBusy(false)}}}><span/></button></div>}
                <PlatformPanel/>
              </div>
            </details>
          </div>
        </section>
        <footer className="library-legal archive-footer"><Link href="/support">Поддержка</Link><span> · </span><a href="/docs">Документы</a><span> · </span><a href="/oferta">Публичная оферта</a><span> · </span><a href="/contacts">Контакты</a>{session?.isAdmin && <Link href="/admin" className="library-admin-link">Студия</Link>}<p className="legal-site-seller">{SELLER_LINE}</p></footer>
      </div>
      <LibraryNav active="profile" />
    </main>
  );
}

function SettingsSummary({icon,title,hint,badge}:{icon:IconName;title:string;hint:string;badge?:string}){
  return <summary className="archive-settings-summary"><span className="archive-settings-icon"><Icon name={icon} size={19}/></span><span className="archive-settings-copy"><strong>{title}</strong><small>{hint}</small></span>{badge&&<span className={`archive-account-badge${badge==="Гость"?" is-guest":""}`}>{badge}</span>}<Icon name="chevron" size={16} className="archive-settings-arrow"/></summary>;
}

function EndingsDetail({story,onClose}:{story:ProfileStory;onClose:()=>void}){
  return <>
    <div className="archive-endings-heading"><h3>{story.title}</h3><button type="button" onClick={onClose} aria-label="Закрыть список концовок"><Icon name="close" size={19}/></button></div>
    {story.endings.length?story.endings.map(ending => <div key={ending.id} className={`library-ending-detail${ending.unlocked ? " is-found" : ""}`}><p><Icon name={ending.unlocked ? "star" : "lock"} size={14} />{ending.unlocked ? ending.title : ending.secret ? "Секретная концовка" : "Неоткрытая концовка"}</p>{ending.unlocked && ending.description ? <span>{ending.description}</span> : !ending.unlocked ? <span>{ending.secret ? "Существует. Но как до неё дойти?" : "Попробуйте другой путь в истории"}</span> : null}</div>):<p className="library-empty-copy">Концовки появятся после публикации истории.</p>}
    <Link href={`/story/${story.id}`} className="library-secondary">К истории</Link>
  </>;
}
