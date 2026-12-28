import type { DayAccess } from "./access";
export type PaymentCurrency = "RUB" | "XTR";
export const ARCHIVE_SLUGS = ["beliy-shum", "ne-spitsya", "otlozhennye", "petlya", "severnoe-siyanie"] as const;
export type InvoiceProduct = "skip_day" | "season_pass" | "archive_pass";
/** Only unpaid, still-locked waiting periods count. A single wait needs no separate pass. */
export interface SeasonPricing {
  /** Цена пропуска 5-главной истории (4 ожидания), копейки. */
  pass5: number;
  /** Цена пропуска 7-главной истории (6 ожиданий) и потолок пропуска истории, копейки. */
  pass7: number;
  /** Индивидуальная цена пропуска этой истории целиком, копейки. */
  storyPrice?: number;
}
const roundRuble=(n:number)=>Math.round(n/100)*100;
/** Цена пропуска истории по тарифу глав из настроек студии. */
export function ladderPrice(count:number, skipPrice:number, pricing:SeasonPricing, fullWaits:number=count){
  if(pricing.storyPrice){
    const full=Math.max(count,fullWaits);
    return count>=full?pricing.storyPrice:Math.max(100,roundRuble(pricing.storyPrice*count/full));
  }
  if(count===4)return pricing.pass5;
  if(count>=6)return pricing.pass7;
  if(count===5)return roundRuble(pricing.pass5+(pricing.pass7-pricing.pass5)/2);
  const launchRub: Record<number, number> = {2:4500,3:6500};
  if(skipPrice===2900&&pricing.pass5===8900&&launchRub[count])return launchRub[count];
  return roundRuble(pricing.pass5*count/4*0.97);
}
export function seasonQuote(days: DayAccess[], skipPrice: number, cap: number, currency: PaymentCurrency = "XTR", pricing?: SeasonPricing) {
  const count = days.filter(d => d.waitHours > 0 && ["waiting", "locked", "not_released"].includes(d.status)).length;
  const fullWaits = days.filter(d => d.waitHours > 0).length;
  const separate = count * skipPrice;
  const launchRub: Record<number, number> = {2:4500,3:6500,4:8900,5:10900,6:12900};
  const custom = currency === "RUB" && pricing ? pricing : undefined;
  const limit = custom ? (custom.storyPrice ? Math.max(cap, custom.storyPrice) : custom.pass7) : cap;
  const discounted = custom ? ladderPrice(count, skipPrice, custom, fullWaits) : currency === "RUB" && skipPrice === 2900 && launchRub[count] ? launchRub[count] : Math.floor(separate * (count<=4?.75:.77));
  const price = count >= 2 && Number.isSafeInteger(skipPrice) && skipPrice > 0 && Number.isSafeInteger(limit) && limit > 0
    ? Math.max(1, Math.min(limit, discounted, separate - 1)) : 0;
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
