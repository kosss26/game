import type { DayAccess } from "./access";

/** Discount only on waits the reader has not already opened or bypassed. */
export function seasonQuote(days: DayAccess[], skipPrice: number, cap: number) {
  const count = days.filter(d => d.waitHours > 0 && ["waiting", "locked", "not_released"].includes(d.status)).length;
  const separate = count * skipPrice;
  const price = count >= 2 && Number.isSafeInteger(skipPrice) && skipPrice > 0
    ? Math.max(1, Math.min(cap, Math.floor(separate * (count<=4?.75:.77)), separate - 1)) : 0;
  return { count, separate, price: price < separate ? price : 0 };
}
