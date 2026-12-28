import "server-only";
import { db } from "@/lib/supabase/server";

/**
 * Цены веб-оплаты в рублях (копейки), которые меняются из студии.
 * Приоритет: app_settings.robo_prices → переменные окружения ROBO_*_KOPECKS → утверждённые цены запуска.
 * Пока в app_settings нет записи, поведение полностью совпадает с прежним (цены из окружения).
 */
export const PRICING_KEY = "robo_prices";
export const PRICE_DEFAULTS = { skip: 2900, pass5: 8900, pass7: 12900, archive: 39900 } as const;
export const PRICE_MAX_KOPECKS = 10_000_000; // 100 000 ₽
export const STORY_PRICE_SLUGS = ["beliy-shum", "ne-spitsya", "otlozhennye", "petlya", "severnoe-siyanie"] as const;

export interface WebPricing {
  skip: number;
  pass5: number;
  pass7: number;
  archive: number;
  /** Индивидуальная цена пропуска истории по slug; отсутствие = по тарифу глав. */
  stories: Record<string, number>;
  /** true — цены заданы в студии; false — окружение/дефолты, расчёт как раньше. */
  custom: boolean;
  updatedAt: string | null;
}

/** Целая сумма в рублях от 1 ₽ до 100 000 ₽, хранится в копейках. */
export function validPriceKopecks(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 100 && n <= PRICE_MAX_KOPECKS && n % 100 === 0;
}

function envKopecks(name: string): number | null {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 && n <= PRICE_MAX_KOPECKS ? n : null;
}

export function fallbackPricing(mode: "test" | "live"): WebPricing {
  const archiveEnv = envKopecks("ROBO_ARCHIVE_KOPECKS");
  return {
    skip: envKopecks("ROBO_SKIP_KOPECKS") ?? 0,
    pass5: PRICE_DEFAULTS.pass5,
    pass7: envKopecks("ROBO_PASS_CAP_KOPECKS") ?? 0,
    archive: archiveEnv ?? (mode === "test" ? 0 : PRICE_DEFAULTS.archive),
    stories: {},
    custom: false,
    updatedAt: null,
  };
}

function parseStored(value: unknown): Omit<WebPricing, "custom" | "updatedAt"> | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (!validPriceKopecks(v.skip) || !validPriceKopecks(v.pass5) || !validPriceKopecks(v.pass7) || !validPriceKopecks(v.archive)) return null;
  const stories: Record<string, number> = {};
  if (v.stories && typeof v.stories === "object") {
    for (const [slug, price] of Object.entries(v.stories as Record<string, unknown>)) {
      if ((STORY_PRICE_SLUGS as readonly string[]).includes(slug) && validPriceKopecks(price)) stories[slug] = price;
    }
  }
  return { skip: v.skip, pass5: v.pass5, pass7: v.pass7, archive: v.archive, stories };
}

export async function getPricing(mode: "test" | "live"): Promise<WebPricing> {
  try {
    const client = await db();
    const { data, error } = await client.from("app_settings").select("value, updated_at").eq("key", PRICING_KEY).maybeSingle();
    const stored = error ? null : parseStored(data?.value);
    if (stored) return { ...stored, custom: true, updatedAt: (data?.updated_at as string | undefined) || null };
  } catch {
    /* база недоступна — цены из окружения */
  }
  return fallbackPricing(mode);
}

export interface PricingInput { skip: unknown; pass5: unknown; pass7: unknown; archive: unknown; stories?: Record<string, unknown> }

/** Проверка цен из формы студии. Все суммы — целые рубли. */
export function validatePricingInput(input: PricingInput): { skip: number; pass5: number; pass7: number; archive: number; stories: Record<string, number> } {
  const labels: Record<string, string> = { skip: "Пропуск одного ожидания", pass5: "Пропуск 5-главной истории", pass7: "Пропуск 7-главной истории", archive: "Архив всех платных историй" };
  const out: Record<string, number> = {};
  for (const key of ["skip", "pass5", "pass7", "archive"]) {
    const n = (input as unknown as Record<string, unknown>)[key];
    if (!validPriceKopecks(n)) throw new Error(labels[key] + ": укажите целую сумму от 1 до 100 000 ₽.");
    out[key] = n;
  }
  if (out.pass5 > out.pass7) throw new Error("Пропуск 5-главной истории не может стоить дороже пропуска 7-главной.");
  if (out.pass7 >= out.archive) throw new Error("Архив должен стоить дороже пропуска одной истории.");
  const stories: Record<string, number> = {};
  for (const [slug, price] of Object.entries(input.stories || {})) {
    if (price === null || price === undefined || price === "") continue;
    if (!(STORY_PRICE_SLUGS as readonly string[]).includes(slug)) throw new Error("Неизвестная история: " + slug);
    if (!validPriceKopecks(price)) throw new Error("Цена истории «" + slug + "»: укажите целую сумму от 1 до 100 000 ₽ или оставьте поле пустым.");
    stories[slug] = price;
  }
  return { skip: out.skip, pass5: out.pass5, pass7: out.pass7, archive: out.archive, stories };
}

export async function writePricing(input: PricingInput): Promise<void> {
  const value = validatePricingInput(input);
  const client = await db();
  const { error } = await client.from("app_settings").upsert({ key: PRICING_KEY, value, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) throw new Error(error.message);
}

/** Убрать цены студии и вернуться к ценам из окружения. */
export async function resetPricing(): Promise<void> {
  const client = await db();
  const { error } = await client.from("app_settings").delete().eq("key", PRICING_KEY);
  if (error) throw new Error(error.message);
}
