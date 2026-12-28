import "server-only";
import { getPricing, PRICE_DEFAULTS } from "@/lib/game/pricing";
import { configuredRoboMode, webBasePrices } from "@/lib/game/robokassa";
import { DEFAULT_LEGAL_PRICING, type LegalPricing } from "./texts";

const positive = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;

/**
 * Полная цена «Всей истории без ожидания» без записи цен в студии — тот же расчёт,
 * что и у витрины (seasonQuote без индивидуального тарифа): 4 ожидания у 5-главной истории, 6 у 7-главной.
 */
export function legacyFullPassPrice(waits: 4 | 6, skip: number, cap: number): number {
  const separate = waits * skip;
  const launchRub: Record<number, number> = { 4: 8900, 6: 12900 };
  const discounted = skip === 2900 ? launchRub[waits] : Math.floor(separate * (waits <= 4 ? 0.75 : 0.77));
  if (!(skip > 0 && cap > 0)) return 0;
  const price = Math.max(1, Math.min(cap, discounted, separate - 1));
  return price < separate ? price : 0;
}

/**
 * Цены для /docs, /oferta и /terms. Совпадают с витриной:
 * цены из app_settings.robo_prices (включая индивидуальные цены историй), иначе цены из окружения.
 * Если база недоступна или цена не задана — окружение, затем утверждённые 29 / 89 / 129 / 399 ₽.
 */
export async function getLegalPricing(): Promise<LegalPricing> {
  try {
    const mode = (await configuredRoboMode()).mode;
    const pricing = await getPricing(mode);
    if (pricing.custom) {
      return {
        skip: positive(pricing.skip) ? pricing.skip : DEFAULT_LEGAL_PRICING.skip,
        pass5: positive(pricing.pass5) ? pricing.pass5 : DEFAULT_LEGAL_PRICING.pass5,
        pass7: positive(pricing.pass7) ? pricing.pass7 : DEFAULT_LEGAL_PRICING.pass7,
        archive: positive(pricing.archive) ? pricing.archive : DEFAULT_LEGAL_PRICING.archive,
        stories: { ...pricing.stories },
      };
    }
    const base = webBasePrices(mode);
    const skip = positive(base.skip) ? base.skip : DEFAULT_LEGAL_PRICING.skip;
    const cap = positive(base.cap) ? base.cap : DEFAULT_LEGAL_PRICING.pass7;
    const pass5 = legacyFullPassPrice(4, skip, cap);
    const pass7 = legacyFullPassPrice(6, skip, cap);
    return {
      skip,
      pass5: positive(pass5) ? pass5 : PRICE_DEFAULTS.pass5,
      pass7: positive(pass7) ? pass7 : DEFAULT_LEGAL_PRICING.pass7,
      archive: positive(base.archive) ? base.archive : DEFAULT_LEGAL_PRICING.archive,
      stories: {},
    };
  } catch {
    return { ...DEFAULT_LEGAL_PRICING, stories: {} };
  }
}
