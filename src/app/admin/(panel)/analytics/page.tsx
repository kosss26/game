import { getWebSupportQueue,replyWebSupport } from "@/lib/actions/web-support";
import { getAnalytics, getRecentErrors, getProductAnalytics, getPaymentReview,getWebPaymentReview } from "@/lib/actions/admin";
import {
  StudioHeading,
  StudioStat,
  StudioEmpty,
} from "@/components/admin/StudioUI";
export const dynamic = "force-dynamic";
export default async function AnalyticsPage() {
  const [a, errors, product, review,webReview,support] = await Promise.all([getAnalytics(), getRecentErrors(), getProductAnalytics(), getPaymentReview(),getWebPaymentReview(),getWebSupportQueue()]);
  const stageLabels:Record<string,string>={open:"Открыли",story_view:"Открыли историю",chapter_start:"Начали главу",first_choice:"Сделали выбор",chapter_finish:"Завершили главу",story_finish:"Завершили историю",waiting:"Увидели ожидание",invoice:"Создали счёт",share:"Поделились"};
  return (
    <div className="studio-page">
      <StudioHeading
        eyebrow="Читатели и истории"
        title="Что происходит в «Полночи»"
        description="Прохождения, покупки и главы, к которым возвращаются."
      />
      <section className="studio-errors">
        <h2>Продуктовые события (с момента обновления)</h2>
        {!product ? <p>Журнал недоступен. Проверьте миграции базы.</p> : <>
          <p>Уникальные читатели и события. Повторные прохождения не удаляют историю событий. Это охват этапов, не последовательная когорта.</p>
          <div className="studio-stats">{Object.entries(stageLabels).map(([kind,label])=>{const row=product.stages.find(s=>s.kind===kind);return <StudioStat key={kind} label={label} value={row?.readers||0} hint={`Событий: ${row?.events||0}`}/>})}</div>
          <h2>Повторные открытия (когорты за 30 дней, UTC)</h2>
          <p>Учитываются только полностью завершённые целевые UTC-дни. Это повторное открытие приложения, а не продолжение главы.</p>
          <div className="studio-stats">{([1,3,7] as const).map(d=>{const n=product.retention[`n${d}`];const r=product.retention[`d${d}`];return <StudioStat key={d} label={`D${d}`} value={n?`${Math.round(r/n*100)}%`:"—"} hint={`${r} из ${n} зрелых читателей`}/>})}</div>
          <h2>Источники первого открытия</h2>
          <ul>{product.sources.map(s=><li key={s.source}><strong>{s.source}</strong> · {s.readers} читателей · {s.buyers} покупали</li>)}</ul>
          <h2>Поступления по историям</h2>
          <ul>{product.storyRevenue.map(s=><li key={s.title}><strong>{s.title}</strong> · {s.purchases} покупок · {s.stars} ⭐ · {(s.rubles_kopecks||0)/100} ₽</li>)}</ul>
          <h2>Платежи, требующие проверки: {product.paymentReview}</h2>
          {product.paymentReview>0 && <><p>Сверьте журнал payment_receipts с Telegram Stars и обработайте /paysupport. Не просите игрока платить повторно.</p><details><summary>Последние обращения (только студия)</summary><ul>{review.map(r=><li key={r.charge_id}>{new Date(r.created_at).toLocaleString("ru-RU")} · {r.stars} {r.currency} · Telegram {r.telegram_id}<br/><code>{r.charge_id}</code></li>)}</ul></details></>}
        </>}
      </section>
      {support.length>0&&<section className="studio-errors"><h2>Веб-поддержка · {support.length}</h2><ul>{support.map(r=><li key={r.id}><strong>{r.kind}</strong> · {r.id}<p>{r.message}</p><small>Пользователь: {r.user_id}</small><form action={replyWebSupport}><input type="hidden" name="id" value={r.id}/><textarea name="reply" required minLength={2} maxLength={2000} placeholder="Ответ читателю" rows={3}/><button type="submit">Ответить и закрыть</button></form></li>)}</ul></section>}
      {webReview.length>0&&<section className="studio-errors"><h2>Веб-платежи на проверке</h2><ul>{webReview.map(r=><li key={r.order_id+":"+r.mode}>Заказ №{r.order_id} · {r.amount_kopecks/100} ₽ · {r.mode}</li>)}</ul></section>}
      <div className="studio-stats">
        <StudioStat label="Веб-покупки" value={`${a.rublesKopecks/100} ₽`} hint={`${a.webPurchases} покупок (без тестов)`}/>
        <StudioStat
          label="Игроков"
          value={a.users - a.guests}
          hint={a.guests ? `Ещё ${a.guests} гостей` : undefined}
        />
        <StudioStat label="Начато глав" value={a.started} />
        <StudioStat
          label="Пройдено глав"
          value={a.completed}
          hint={
            a.started
              ? `${Math.round((a.completed / a.started) * 100)}% от начатых`
              : "Пока нет прохождений"
          }
        />
        <StudioStat
          label="Покупки Stars"
          value={`${a.stars} ★`}
          hint={`${a.purchases} покупок`}
        />
      </div>
      <div className="studio-section-heading">
        <h2>Как читают истории</h2>
      </div>
      {!a.funnels.length ? (
        <StudioEmpty
          title="Статистика появится здесь"
          text="Когда читатели начнут проходить истории, вы увидите данные по каждой главе."
        />
      ) : (
        <div className="studio-analytics-grid">
          {a.funnels.map((story) => {
            const max = Math.max(1, ...story.days.map((day) => day.started));
            return (
              <section key={story.storyId} className="studio-funnel">
                <h2>{story.title}</h2>
                <p className="studio-funnel-legend">
                  Светлая полоса — завершили · тёмная — начали
                </p>
                {!story.days.length && (
                  <p className="studio-description">
                    В этой истории ещё нет глав.
                  </p>
                )}
                {story.days.map((day) => (
                  <div key={day.dayNumber} className="studio-funnel-row">
                    <div>
                      <span>
                        {day.dayNumber}. {day.title}
                      </span>
                      <b>
                        {day.completed} / {day.started}
                      </b>
                    </div>
                    <div
                      className="studio-funnel-bar"
                      role="img"
                      aria-label={`Глава ${day.dayNumber}: начали ${day.started}, завершили ${day.completed}`}
                    >
                      <span
                        style={{ width: `${(day.started / max) * 100}%` }}
                      />
                      <span
                        style={{ width: `${(day.completed / max) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      )}
      <section className="studio-errors" aria-labelledby="errors-heading">
        <h2 id="errors-heading">Ошибки за сутки</h2>
        {!errors.length ? (
          <p className="studio-errors-empty">Ошибок не было. Если что-то сломается у игрока или на сервере, оно появится здесь и придёт оповещением в Telegram.</p>
        ) : (
          <ul>
            {errors.map((e) => (
              <li key={e.fingerprint}>
                <span className={`studio-error-source is-${e.source}`}>{e.source === "client" ? "У игрока" : "Сервер"}</span>
                <strong>{e.message}</strong>
                <span className="studio-error-meta">
                  ×{e.count} · последний раз {new Date(e.last_at).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} МСК
                  {(e.detail?.route || e.detail?.url) ? ` · ${e.detail.route || e.detail.url}` : ""}
                </span>
                {e.detail?.stack && <details><summary>Стек</summary><pre>{e.detail.stack}</pre></details>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
