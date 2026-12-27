import type { DayAccess } from "./access";
export type PaymentCurrency = "RUB" | "XTR";
export const ARCHIVE_SLUGS = ["beliy-shum", "ne-spitsya", "otlozhennye", "petlya", "severnoe-siyanie"] as const;
export type InvoiceProduct = "skip_day" | "season_pass" | "archive_pass";
/** Only unpaid, still-locked waiting periods count. A single wait needs no separate pass. */
export function seasonQuote(days: DayAccess[], skipPrice: number, cap: number, currency: PaymentCurrency = "XTR") {
  const count = days.filter(d => d.waitHours > 0 && ["waiting", "locked", "not_released"].includes(d.status)).length;
  const separate = count * skipPrice;
  const launchRub: Record<number, number> = {2:4500,3:6500,4:8900,5:10900,6:12900};
  const discounted = currency === "RUB" && skipPrice === 2900 && launchRub[count] ? launchRub[count] : Math.floor(separate * (count<=4?.75:.77));
  const price = count >= 2 && Number.isSafeInteger(skipPrice) && skipPrice > 0 && Number.isSafeInteger(cap) && cap > 0
    ? Math.max(1, Math.min(cap, discounted, separate - 1)) : 0;
  return { count, separate, price: price < separate ? price : 0 };
}
export interface ArchiveStoryQuote { id:string; title:string; count:number; price:number; separate:number; }
export function archiveQuote(stories: ArchiveStoryQuote[], cap:number, currency:PaymentCurrency) {
  const remaining = stories.filter(s=>s.count>0 && s.separate>0);
  const separate=remaining.reduce((sum,s)=>sum+(s.price||s.separate),0);
  const units=currency==="RUB"&& cap>=10000 ? 100 : 1;
  const discounted=Math.floor(separate*(currency==="RUB"?.76:.74)/units)*units;
  const price=remaining.length>=2&&Number.isSafeInteger(cap)&&cap>0 ? Math.max(1,Math.min(cap,discounted,separate-1)):0;
  return { stories:remaining, separate, price:price<separate?price:0 };
}
