"use client";

import Link from "next/link";
import { PurchaseLegalNote } from "@/components/legal/PurchaseLegalNote";
import { useRouter } from "next/navigation";
import { useInviteFriend } from "@/lib/telegram/useInviteFriend";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getChoiceStats, getStoryView, getCatalog, setChapterNotifications, type CatalogItem, type StoryView } from "@/lib/actions/player";
import { JournalPanel } from "@/components/journal/JournalPanel";
import { dismissPhoto } from "@/lib/utils/modal-scroll";
import { useApp, useBackButton } from "@/lib/telegram/TelegramProvider";
import type { Flags, HistoryEntry, SnapshotData, StoryMeta } from "@/lib/types/database";
import { foundClues } from "@/components/chat/ChatPlayer";
import { isActionChoice, stripAction } from "@/lib/engine/runtime";
import { Icon } from "@/components/ui/Icon";
import { Countdown } from "@/components/ui/Countdown";
import { CoverArt } from "@/components/ui/CoverArt";
import { formatPrice } from "@/lib/game/access-summary";
import { useUnlock } from "./useUnlock";
import { createEndingComparison, storyInvitationLink } from "@/lib/actions/comparisons";
import { makeEndingCard } from "@/lib/game/ending-card";

interface Props {
  storyId: string;
  storyTitle: string;
  storyMeta: StoryMeta;
  coverStyle: string | null;
  dayNumber: number;
  dayTitle: string;
  recap: string | null;
  teaser: string | null;
  snapshot: SnapshotData;
  history: HistoryEntry[];
  flags?: Flags;
  ending: string | null;
  isLastDay: boolean;
  onPlay: (dayNumber: number) => void;
  onStory: () => void;
  onReread: () => void;
}

interface MadeChoice {
  sceneId: string;
  choiceId: string;
  prompt: string | null;
  options: Array<{ id: string; label: string }>;
}

export function DayComplete(p: Props) {
  const { token, haptic, share } = useApp();
  const invitation = useInviteFriend();
  const router = useRouter();
  const [journal,setJournal]=useState(false);
  useBackButton(()=>{if(dismissPhoto())return;if(journal)setJournal(false);else p.onStory()});
  const [compareError,setCompareError]=useState(false);
  const [cardBusy,setCardBusy]=useState(false);
  const [recommendations, setRecommendations] = useState<CatalogItem[]>([]);
  const [view, setView] = useState<StoryView | null>(null);
  const [stats, setStats] = useState<Record<string, Record<string, number>> | null>(null);

  const made = useMemo<MadeChoice[]>(() => {
    const out: MadeChoice[] = [];
    for (const h of p.history) {
      const m = h.id.match(/^reply:([^:]+):(.+)$/);
      if (!m) continue;
      const scene = p.snapshot.scenes.find(s => s.id === m[1]);
      const options = p.snapshot.choices
        .filter(c => c.scene_id === m[1])
        .sort((a, b) => a.sort_index - b.sort_index)
        .map(c => ({ id: c.id, label: isActionChoice(c.label) ? stripAction(c.label) : c.label }));
      if (options.length > 1 && out.length < 4) out.push({ sceneId: m[1], choiceId: m[2], prompt: scene?.meta?.prompt || null, options });
    }
    return out;
  }, [p.history, p.snapshot]);

  const refresh = useCallback(() => {
    getStoryView(token, p.storyId).then(setView).catch(() => undefined);
  }, [token, p.storyId]);

  useEffect(() => {
    haptic("success");
    refresh();
    if (p.isLastDay) getCatalog(token).then(items => setRecommendations(items.filter(i => i.id !== p.storyId && i.status === "new").sort((a,b) => (a.minutesPerDay || 0)-(b.minutesPerDay || 0)))).catch(() => undefined);
    if (made.length) getChoiceStats(made.map(m => m.sceneId)).then(setStats).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const next = view?.days.find(d => d.dayNumber > p.dayNumber);
  const unlock = useUnlock(p.storyId, refresh);
  const endingMeta = p.ending ? p.storyMeta.endings?.[p.ending] : null;
  const allEndings = Object.entries(p.storyMeta.endings || {});

  return (
    <div className="px-safe pb-safe chapter-result relative min-h-[100dvh] overflow-hidden bg-ink">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[46vh] opacity-60">
        <CoverArt style={p.coverStyle} className="h-full w-full" />
        <div className="absolute inset-0 bg-gradient-to-b from-ink/30 via-ink/70 to-ink" />
      </div>

      <div className="relative mx-auto max-w-md px-5 pb-10 pt-safe">
        <div className="pt-14 text-center animate-slide-up">
          <span className="chip bg-white/10 text-fg/80">
            {p.storyTitle} · Глава {p.dayNumber}
          </span>
          <h1 className="mt-4 font-display text-[32px] font-bold leading-tight tracking-tight text-fg">
            {p.isLastDay && endingMeta ? endingMeta.title : `«${p.dayTitle}»`}
          </h1>
          <p className="mt-1 text-[15px] text-muted">{p.isLastDay ? "История завершена" : "Глава завершена"}</p>
        </div>

        {(endingMeta?.description || p.recap) && (
          <blockquote className="mt-8 rounded-3xl bg-white/[0.05] p-5 font-serif text-[17px] italic leading-relaxed text-fg/90 ring-1 ring-white/[0.06] animate-slide-up">
            {endingMeta?.description || p.recap}
          </blockquote>
        )}

        {p.isLastDay && <section className="mt-6 card p-4 space-y-3">
          <h2 className="text-lg font-display">Какая история дальше?</h2>
          {[recommendations[0], recommendations.length > 1 ? recommendations[recommendations.length-1] : undefined].filter((i): i is CatalogItem => !!i).map((item, index) => <button key={item.id} className="btn-secondary w-full text-left" onClick={()=>router.push(`/story/${item.id}`)}>{index === 0 ? "Короткое расследование" : "Глубокая история"} · {item.title} · ≈{item.minutesPerDay} мин/глава</button>)}
          <button className="btn-primary w-full" onClick={()=>router.push("/")}>Все истории</button>
          <button className="btn-secondary w-full" disabled={cardBusy} onClick={async()=>{setCardBusy(true);try{
            const file=await makeEndingCard(p.storyTitle,p.coverStyle,view?.endingsUnlocked.length||1,allEndings.length);
            const url=await storyInvitationLink(p.storyId)||`${location.origin}/story/${p.storyId}`;
            if(navigator.canShare?.({files:[file]})) {await navigator.share({files:[file],text:"А какую концовку получишь ты?",url});}
            else {const link=document.createElement("a");const blob=URL.createObjectURL(file);link.href=blob;link.download=file.name;link.click();setTimeout(()=>URL.revokeObjectURL(blob),1000);}
          } catch {share(`${location.origin}/story/${p.storyId}`, `🌙 Полночь · Я прошёл «${p.storyTitle}». А какую концовку получишь ты?`)} finally {setCardBusy(false)}}}>Карточка финала без спойлеров</button>
          <button className="btn-secondary w-full" onClick={async()=>share(await storyInvitationLink(p.storyId)||`${location.origin}/story/${p.storyId}`, `🌙 Полночь · Я прошёл «${p.storyTitle}». А какую концовку получишь ты?`)}>Пригласить в эту историю</button>
          <button className="btn-secondary w-full" disabled={cardBusy} onClick={async()=>{setCardBusy(true);setCompareError(false);try{const code=await createEndingComparison(token,p.storyId);if(!code){setCompareError(true);return;}share(await storyInvitationLink(code,true)||`${location.origin}/compare/${code}`,"🌙 Сравним наши решения? Ссылка покажет только число совпадений, без отдельных ответов и спойлеров.")}catch{setCompareError(true)}finally{setCardBusy(false)}}}>Сравнить решения с другом</button>
          {compareError&&<p role="alert" className="text-sm text-muted">Не удалось создать приглашение. Попробуйте позже.</p>}
        </section>}

        {/* Следующая глава */}
        {!p.isLastDay && (
          <section className="mt-6 card p-5 animate-slide-up" style={{ animationDelay: "120ms" }}>
            {!view ? (
              <div className="h-24 skeleton rounded-2xl" />
            ) : next ? (
              <NextDay
                next={next}
                view={view}
                teaser={p.teaser}
                busy={unlock.busy}
                error={unlock.error}
                onPlay={() => p.onPlay(next.dayNumber)}
                onCredit={() => unlock.spendCredit(next.dayNumber)}
                onBuy={() => unlock.buy("skip_day", next.dayNumber,view.prices.skipDay)}
                onPass={() => unlock.buy("season_pass",undefined,view.prices.seasonPass)}
                onArchive={() => unlock.buy("archive_pass",undefined,view.archiveQuote?.price,view.archiveQuote?.stories.map(s=>s.id))}
                onWait={p.onStory}
                onReady={refresh}
                onNotify={async()=>{await setChapterNotifications(token,true,new Date().getTimezoneOffset());refresh()}}
              />
            ) : (
              <div className="text-center">
                <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-faint">Глава {p.dayNumber + 1}</p>
                <p className="mt-2 text-[16px] font-medium text-fg">Скоро продолжение</p>
                <p className="mt-1 text-[14px] text-muted">Уведомления о новых главах можно включить в профиле.</p>
              </div>
            )}
          </section>
        )}

        {view?.isGuest&&<div className="card mt-6 p-4"><h2 className="font-display text-lg">Сохраните свою историю</h2><p className="text-sm text-muted mt-2">Привяжите почту, чтобы продолжить на другом устройстве и не потерять прогресс.</p><Link className="btn-secondary mt-3 w-full" href="/profile">Сохранить прогресс</Link></div>}
        <button className="btn-secondary mt-6 w-full" onClick={()=>setJournal(true)}><Icon name="book" size={18}/>Журнал истории</button>
        {journal&&<JournalPanel storyId={p.storyId} throughDay={p.dayNumber} onClose={()=>setJournal(false)}/>}

        {/* Улики */}
        {p.storyMeta.clues && Object.keys(p.storyMeta.clues).length > 0 && p.flags && (
          <details className="result-details mt-4 card p-5"><summary>Найденные улики</summary>
            <h2 className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-faint">
              <Icon name="search" size={16} /> Улики · {foundClues(p.flags, p.storyMeta).length}/{Object.keys(p.storyMeta.clues).length}
            </h2>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {foundClues(p.flags, p.storyMeta).map(id => (
                <span key={id} className="chip bg-warn/15 px-3 py-1.5 text-[12.5px] text-fg/90">
                  {p.storyMeta.clues![id].title}
                </span>
              ))}
            </div>
            {!p.isLastDay && <p className="mt-3 text-[13px] text-muted">Улики переходят в следующие главы. Иногда важнее то, о чём промолчали.</p>}
          </details>
        )}

        {/* Концовки */}
        {p.isLastDay && allEndings.length > 0 && (
          <details className="result-details mt-4 card p-5"><summary>Коллекция концовок</summary>
            <h2 className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-faint">
              <Icon name="trophy" size={16} /> Концовки · {new Set([...(view?.endingsUnlocked || []), ...(p.ending ? [p.ending] : [])]).size}/{allEndings.length}
            </h2>
            <ul className="mt-3 space-y-2">
              {allEndings.map(([id, e]) => {
                const got = id === p.ending || view?.endingsUnlocked.includes(id);
                return (
                  <li key={id} className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 ${got ? "bg-accent/10" : "bg-white/[0.03]"}`}>
                    <span className={`flex h-8 w-8 items-center justify-center rounded-full ${got ? "bg-accent text-white" : "bg-white/[0.06] text-faint"}`}>
                      <Icon name={got ? "star" : "lock"} size={15} />
                    </span>
                    <span className={`text-[15px] ${got ? "text-fg" : "text-faint"}`}>{got || !e.secret ? e.title : "???"}</span>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-[13px] text-muted">Другие решения ведут к другим финалам. Начните историю заново со страницы истории.</p>
          </details>
        )}

        {/* Статистика выборов */}
        {made.length > 0 && (
          <details className="result-details mt-4 card p-5"><summary>Ваши решения и выборы других</summary>
            <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em] text-faint">Как выбирали другие</h2>
            <div className="mt-4 space-y-5">
              {made.map(m => {
                const counts = stats?.[m.sceneId] || {};
                const total = Object.values(counts).reduce((a, b) => a + b, 0) || 1;
                return (
                  <div key={m.sceneId}>
                    {m.prompt && <p className="mb-2 text-[13px] text-muted">{m.prompt}</p>}
                    <div className="space-y-1.5">
                      {m.options.map(o => {
                        const pct = stats ? Math.round(((counts[o.id] || 0) / total) * 100) : 0;
                        const mine = o.id === m.choiceId;
                        return (
                          <div key={o.id} className="relative overflow-hidden rounded-xl bg-white/[0.04]">
                            <div
                              className={`absolute inset-y-0 left-0 transition-[width] duration-700 ${mine ? "bg-accent/30" : "bg-white/[0.06]"}`}
                              style={{ width: `${pct}%` }}
                            />
                            <div className="relative flex items-center justify-between gap-3 px-3 py-2">
                              <span className={`truncate text-[14px] ${mine ? "font-medium text-fg" : "text-muted"}`}>
                                {mine && <Icon name="check" size={14} className="mr-1 inline text-accent" />}
                                {o.label}
                              </span>
                              <span className="shrink-0 text-[13px] tabular-nums text-faint">{stats ? `${pct}%` : "…"}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </details>
        )}

        {/* Пригласить друга */}
        {view?.shareLink && !view.isGuest && (
          <button
            disabled={invitation.busy}
            onClick={() => invitation.invite(view.shareLink)}
            className="mt-6 flex w-full items-center gap-4 rounded-3xl bg-gradient-to-br from-accent/20 to-accent-2/10 p-4 text-left ring-1 ring-accent/25 active:scale-[0.99]"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent/25 text-accent">
              <Icon name="gift" size={22} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-fg">Позовите друга</span>
              <span className="block text-[13px] text-muted">Сравните впечатления от истории</span>
            </span>
            <Icon name="share" className="text-muted" />
          </button>
        )}

        <div className="mt-6 grid grid-cols-2 gap-2">
          <button className="btn-secondary" onClick={p.onReread}>
            <Icon name="book" size={18} /> Переписка
          </button>
          <button className="btn-secondary" onClick={p.onStory}>
            К истории
          </button>
        </div>
      </div>
    </div>
  );
}

function NextDay({
  next,
  view,
  teaser,
  busy,
  error,
  onPlay,
  onCredit,
  onBuy,
  onPass,
  onArchive,
  onWait,
  onReady,
  onNotify,
}: {
  next: StoryView["days"][number];
  view: StoryView;
  teaser: string | null;
  busy: boolean;
  error: string | null;
  onPlay: () => void;
  onCredit: () => void;
  onBuy: () => void;
  onPass: () => void;
  onArchive: () => void;
  onWait: () => void;
  onReady: () => void;
  onNotify: () => void;
}) {
  const playable = next.status === "available" || next.status === "in_progress";
  return (
    <div>
      <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-faint">Далее · Глава {next.dayNumber}</p>
      <p className="mt-1.5 text-[18px] font-semibold text-fg">{next.title}</p>
      {teaser && <p className="mt-1.5 text-[14.5px] leading-relaxed text-muted">{teaser}</p>}

      {playable && (
        <button className="btn-primary mt-4 w-full" onClick={onPlay}>
          <Icon name="play" size={16} /> Читать дальше
        </button>
      )}

      {next.status === "waiting" && next.unlocksAt && (
        <>
          <div className="mt-4 flex items-center gap-3 rounded-2xl bg-white/[0.04] px-4 py-3">
            <Icon name="clock" className="text-accent" />
            <div>
              <p className="text-[13px] text-faint">Откроется {new Date(next.unlocksAt).toLocaleString("ru-RU", {day:"numeric",month:"long",hour:"2-digit",minute:"2-digit"})} по местному времени</p>
              <p className="text-[20px] font-semibold text-fg">
                <Countdown until={next.unlocksAt} onDone={onReady} />
              </p>
            </div>
          </div>
          <div className="mt-3 space-y-2">
            {view.credits > 0 ? (
              <button className="btn-primary w-full" disabled={busy} onClick={onCredit}>
                <Icon name="gift" size={18} /> Открыть сейчас · бесплатно ({view.credits})
              </button>
            ) : view.paymentsEnabled ? (
              <button className="btn-primary w-full" disabled={busy} onClick={onBuy}>
                <Icon name="bolt" size={18} /> Не ждать · {formatPrice(view.prices.skipDay,view.currency)}
              </button>
            ) : null}
            {view.paymentsEnabled && !view.hasPass && view.prices.seasonPass > 0 && (
              <button className="btn-secondary w-full" disabled={busy} onClick={onPass}>
                Вся оставшаяся история · {formatPrice(view.prices.seasonPass,view.currency)}
              </button>
            )}
            <button type="button" className="btn-secondary w-full" onClick={onWait}>Дождаться бесплатно</button>
          </div>
          {view.paymentsEnabled && !!view.archiveQuote?.price && view.archiveQuote.stories.some(s=>s.id===view.story.id)&&<details className="mt-3 rounded-xl p-3 bg-white/[0.04]"><summary className="text-sm font-medium cursor-pointer">Все истории без ожидания · {formatPrice(view.archiveQuote.price,view.currency)}</summary><p className="mt-2 text-sm text-muted">{view.archiveQuote.stories.map(s=>s.title).join(" · ")}. Разовая покупка. Экономия {formatPrice(view.archiveQuote.separate-view.archiveQuote.price,view.currency)}.</p><button className="btn-secondary mt-2 w-full" disabled={busy} onClick={onArchive}>Открыть архив · {formatPrice(view.archiveQuote.price,view.currency)}</button></details>}
          {view.paymentsEnabled && view.currency==="RUB" && <PurchaseLegalNote />}
          {view.currency==="RUB"&&<Link className="btn-secondary mt-3 w-full" href="/profile">Настроить напоминания</Link>}
          {view.currency==="XTR"&&!view.isGuest && <button className="btn-secondary mt-3 w-full" disabled={view.notificationsEnabled || busy} onClick={onNotify}>{view.notificationsEnabled ? "Напоминания включены" : "Напомнить мне"}</button>}
        </>
      )}

      {next.status === "not_released" && next.unlocksAt && (
        <p className="mt-4 text-[14px] text-muted">
          Выход новой главы: <Countdown until={next.unlocksAt} compact onDone={onReady} />
        </p>
      )}
      {error && <p className="mt-3 text-center text-[13px] text-danger">{error}</p>}
    </div>
  );
}
