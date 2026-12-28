"use client";

import { useEffect, useState } from "react";
import { getPricingSetting, setPricingSetting, resetPricingSetting, type PricingForm } from "@/lib/actions/players";

type Key = "skip" | "pass5" | "pass7" | "archive";
const FIELDS: Array<{ key: Key; label: string; hint: string }> = [
  { key: "skip", label: "Пропуск одного ожидания", hint: "Открывает одну следующую главу" },
  { key: "pass5", label: "Вся 5-главная история", hint: "Когда впереди 4 ожидания" },
  { key: "pass7", label: "Вся 7-главная история", hint: "Когда впереди 6 ожиданий; потолок цены истории" },
  { key: "archive", label: "Архив всех платных историй", hint: "Не дороже этой суммы" },
];

const rub = (k: number) => (k > 0 ? String(k / 100) : "");

/** "29" или "29,00" → копейки; иначе NaN */
function toKopecks(text: string): number {
  const t = text.trim().replace(",", ".");
  if (!/^\d+(?:\.0{1,2})?$/.test(t)) return NaN;
  return Math.round(Number(t) * 100);
}

export function PricingSettings() {
  const [form, setForm] = useState<PricingForm | null>(null);
  const [values, setValues] = useState<Record<Key, string>>({ skip: "", pass5: "", pass7: "", archive: "" });
  const [stories, setStories] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const fill = (f: PricingForm) => {
    setForm(f);
    setValues({ skip: rub(f.skip), pass5: rub(f.pass5), pass7: rub(f.pass7), archive: rub(f.archive) });
    setStories(Object.fromEntries(f.storyList.map(s => [s.slug, f.stories[s.slug] ? rub(f.stories[s.slug]) : ""])));
  };

  useEffect(() => {
    getPricingSetting().then(fill).catch(() => setError("Не удалось загрузить цены"));
  }, []);

  const save = async () => {
    setError(null);
    setSaved(false);
    const parsed = { skip: toKopecks(values.skip), pass5: toKopecks(values.pass5), pass7: toKopecks(values.pass7), archive: toKopecks(values.archive) };
    for (const f of FIELDS) {
      const n = parsed[f.key];
      if (!Number.isSafeInteger(n) || n < 100 || n > 10000000) {
        setError(`${f.label}: укажите целую сумму от 1 до 100 000 ₽.`);
        return;
      }
    }
    const storyPrices: Record<string, number | null> = {};
    for (const [slug, text] of Object.entries(stories)) {
      if (!text.trim()) { storyPrices[slug] = null; continue; }
      const n = toKopecks(text);
      if (!Number.isSafeInteger(n) || n < 100 || n > 10000000) {
        setError("Цена отдельной истории: укажите целую сумму от 1 до 100 000 ₽ или оставьте поле пустым.");
        return;
      }
      storyPrices[slug] = n;
    }
    setBusy(true);
    try {
      fill(await setPricingSetting({ ...parsed, stories: storyPrices }));
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить");
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (!confirm("Вернуть цены из настроек сервера? Цены, заданные здесь, перестанут действовать.")) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      fill(await resetPricingSetting());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить");
    } finally {
      setBusy(false);
    }
  };

  const useDefaults = () => {
    if (!form) return;
    setValues({ skip: rub(form.defaults.skip), pass5: rub(form.defaults.pass5), pass7: rub(form.defaults.pass7), archive: rub(form.defaults.archive) });
    setSaved(false);
  };

  return (
    <section className="rounded-xl border border-tg-border bg-tg-bg-secondary p-4">
      <p className="font-medium text-tg-text">Цены веб-оплаты, ₽</p>
      <p className="mt-0.5 text-sm text-tg-text-hint">
        {!form ? "Загрузка…" : form.custom ? "Действуют цены, заданные здесь." : "Действуют цены из настроек сервера. Сохраните форму, чтобы управлять ценами отсюда."}
        {form?.updatedAt && form.custom ? ` Изменено ${new Date(form.updatedAt).toLocaleString("ru-RU")}.` : ""}
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {FIELDS.map(f => (
          <label key={f.key} className="block text-sm text-tg-text">
            {f.label}
            <input
              type="text"
              inputMode="numeric"
              value={values[f.key]}
              disabled={!form || busy}
              onChange={e => { setValues(v => ({ ...v, [f.key]: e.target.value })); setSaved(false); }}
              className="mt-1 w-full rounded-lg border border-tg-border bg-tg-bg px-3 py-2 text-tg-text"
            />
            <span className="mt-0.5 block text-xs text-tg-text-hint">{f.hint} · по умолчанию {form ? form.defaults[f.key] / 100 : ""} ₽</span>
          </label>
        ))}
      </div>
      {form && form.storyList.length > 0 && (
        <div className="mt-4">
          <p className="text-sm text-tg-text">Цена отдельной истории</p>
          <p className="text-xs text-tg-text-hint">Пусто — по тарифу количества глав. Если часть ожиданий уже прошла, цена уменьшается пропорционально.</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {form.storyList.map(s => (
              <label key={s.slug} className="flex items-center justify-between gap-2 text-sm text-tg-text">
                <span className="min-w-0 truncate">{s.title}{s.chapters ? ` · ${s.chapters} гл.` : ""}</span>
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="по тарифу"
                  value={stories[s.slug] || ""}
                  disabled={busy}
                  onChange={e => { setStories(v => ({ ...v, [s.slug]: e.target.value })); setSaved(false); }}
                  className="w-28 shrink-0 rounded-lg border border-tg-border bg-tg-bg px-3 py-2 text-tg-text"
                />
              </label>
            ))}
          </div>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" onClick={save} disabled={!form || busy} className="rounded-lg bg-tg-accent px-3 py-2 text-sm font-medium text-white disabled:opacity-50">Сохранить цены</button>
        <button type="button" onClick={useDefaults} disabled={!form || busy} className="rounded-lg bg-tg-bg px-3 py-2 text-sm text-tg-text-secondary disabled:opacity-50">Подставить 29 / 89 / 129 / 399</button>
        {form?.custom && (
          <button type="button" onClick={reset} disabled={busy} className="rounded-lg bg-tg-bg px-3 py-2 text-sm text-tg-text-secondary disabled:opacity-50">Вернуть цены сервера</button>
        )}
      </div>
      {saved && <p className="mt-2 text-xs text-green-400">Цены сохранены и уже действуют.</p>}
      {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
    </section>
  );
}
