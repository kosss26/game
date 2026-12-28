"use client";

import { useEffect, useState } from "react";
import { getRoboModeSetting, setRoboModeSetting } from "@/lib/actions/players";

type State = Awaited<ReturnType<typeof getRoboModeSetting>>;

export function RoboModeToggle() {
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getRoboModeSetting()
      .then(setState)
      .catch(() => setError("Не удалось загрузить режим оплаты"));
  }, []);

  const live = state?.mode === "live";
  const next: "test" | "live" = live ? "test" : "live";
  const nextReady = state ? (next === "live" ? state.passwords.live : state.passwords.test) : false;

  const toggle = async () => {
    if (!state) return;
    const text = next === "live"
      ? "Включить БОЕВУЮ оплату Robokassa? Новые счета будут выставляться с настоящими списаниями денег. Уже созданные заказы завершатся в том режиме, в котором были созданы."
      : "Вернуть ТЕСТОВУЮ оплату Robokassa? Новые счета будут тестовыми, деньги списываться не будут.";
    if (!confirm(text)) return;
    setBusy(true);
    setError(null);
    try {
      setState(await setRoboModeSetting(next));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`rounded-xl border p-4 ${live ? "border-amber-500/40 bg-amber-500/10" : "border-tg-border bg-tg-bg-secondary"}`}>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="font-medium text-tg-text">Режим оплаты Robokassa</p>
          <p className="mt-0.5 text-sm text-tg-text-hint">
            {!state
              ? "Загрузка…"
              : live
                ? "Боевой: покупатели платят настоящие деньги."
                : "Тестовый: оплата проходит без списания денег."}
          </p>
          {state && (
            <p className="mt-1 text-xs text-tg-text-hint">
              Боевые пароли: {state.passwords.live ? "заданы" : "не заданы"} · Тестовые пароли: {state.passwords.test ? "заданы" : "не заданы"}
              {state.source === "env" ? " · режим взят из настроек сервера" : ""}
            </p>
          )}
          {state?.updatedAt && state.source === "db" && (
            <p className="mt-1 text-xs text-tg-text-hint">Изменено {new Date(state.updatedAt).toLocaleString("ru-RU")}</p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-center gap-1">
          <button
            type="button"
            role="switch"
            aria-checked={live}
            aria-label="Боевой режим оплаты Robokassa"
            disabled={!state || busy}
            onClick={toggle}
            className={`relative h-8 w-14 shrink-0 rounded-full transition disabled:opacity-50 ${live ? "bg-amber-500" : "bg-tg-bg"}`}
          >
            <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${live ? "left-7" : "left-1"}`} />
          </button>
          <span className="text-xs text-tg-text-hint">{live ? "Бой" : "Тест"}</span>
        </div>
      </div>
      {state && !state.active && (
        <p className="mt-2 text-xs text-yellow-300">
          Сейчас веб-оплата в этом режиме недоступна покупателям: проверьте пароли, цены и настройки Robokassa на сервере
          {!live && !state.stagingAllowsTest ? " (тестовый режим требует POLNOCH_STAGING=true)" : ""}.
        </p>
      )}
      {state && !nextReady && (
        <p className="mt-2 text-xs text-tg-text-hint">
          Переключить на {next === "live" ? "боевой" : "тестовый"} режим нельзя, пока на сервере не заданы {next === "live" ? "боевые" : "тестовые"} пароли.
        </p>
      )}
      {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
    </section>
  );
}
