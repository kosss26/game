import "server-only";
import { db } from "@/lib/supabase/server";
import { computeAccess } from "./access";
import { seasonQuote } from "./season-price";
import { config } from "@/lib/config";
import { freeAccessForcedByEnv } from "@/lib/settings";
import { getArchiveQuote } from "./archive-price";
import type { PurchaseProduct } from "@/lib/types/database";

export interface InvoicePayload {
  product: PurchaseProduct;
  storyId: string;
  dayNumber: number | null;
  userId: string;
  archiveStoryIds?: string[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID.test(v);
}

/** Persist the exact price before asking Telegram to create the invoice. */
export async function createPaymentOrder(p: InvoicePayload, stars: number): Promise<string> {
  if (!Number.isSafeInteger(stars) || stars <= 0) throw new Error("Invalid invoice price");
  const supabase = await db();
  const { data, error } = await supabase.from("payment_orders").insert({
    user_id: p.userId, story_id: p.storyId, product: p.product, day_number: p.dayNumber, stars, ...(p.archiveStoryIds?.length?{archive_story_ids:p.archiveStoryIds}:{}),
  }).select("id").single();
  if (error || !isUuid(data?.id)) throw new Error("Could not save invoice");
  return `order:${data.id}`;
}

export async function approvePaymentOrder(raw: string, telegramId: number, currency: string, stars: number): Promise<boolean> {
  const id = raw.startsWith("order:") ? raw.slice(6) : "";
  if (!isUuid(id) || currency !== "XTR" || !Number.isSafeInteger(stars) || stars <= 0) return false;
  const supabase = await db();
  const { data: order, error } = await supabase.from("payment_orders").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error("Order lookup failed");
  if (!order || order.stars !== stars || Date.now() - Date.parse(order.created_at) > 86400000) return false;
  const { data: user, error: userError } = await supabase.from("users").select("telegram_id,meta,is_guest").eq("id", order.user_id).maybeSingle();
  if (userError) throw new Error("User lookup failed");
  if (Number(user?.telegram_id) !== telegramId || user?.is_guest || user?.meta?.free_access) return false;
  const setting=await supabase.from("app_settings").select("value").eq("key","free_access").maybeSingle();
  if(setting.error || freeAccessForcedByEnv() || setting.data?.value?.enabled) return false;
  if (order.archive_story_ids?.length) {
    const quote=await getArchiveQuote(order.user_id,"XTR");
    if (!quote.price || order.stars!==quote.price || JSON.stringify(order.archive_story_ids)!==JSON.stringify(quote.stories.map(s=>s.id))) return false;
    const {data:approved,error:saveError}=await supabase.rpc("approve_stars_order",{p_id:id,p_telegram_id:telegramId,p_stars:stars});
    if(saveError)throw Error("Order approval failed");
    return approved===true;
  }
  const [story, days, progress, existing] = await Promise.all([
    supabase.from("stories").select("status,meta").eq("id",order.story_id).maybeSingle(),
    supabase.from("days").select("*").eq("story_id",order.story_id),
    supabase.from("progresses").select("day_id,completed,completed_at").eq("story_id",order.story_id).eq("user_id",order.user_id),
    supabase.from("purchases").select("product,day_number,source").eq("user_id",order.user_id).eq("story_id",order.story_id)
  ]);
  if (story.error || days.error || progress.error || existing.error) throw new Error("Access lookup failed");
  if (story.data?.status !== "published" || story.data?.meta?.free) return false;
  const access = computeAccess({days:days.data||[],progresses:progress.data||[],purchases:(existing.data||[]).filter(p=>p.source!=="robokassa_test"||process.env.POLNOCH_STAGING==="true"),now:Date.now(),defaultWaitHours:config.defaultWaitHours});
  if (order.product === "skip_day" && !access.some(d=>d.dayNumber===order.day_number && d.status==="waiting" && d.skippable)) return false;
  if (order.product === "season_pass") {
    const quote=seasonQuote(access,config.prices.skipDay,config.prices.seasonPass);
    if (!quote.price || order.stars !== quote.price) return false;
  }
  const {data:approved,error:saveError}=await supabase.rpc("approve_stars_order",{p_id:id,p_telegram_id:telegramId,p_stars:stars});
  if (saveError) throw new Error("Order approval failed");
  return approved===true;
}

export async function acceptPayment(raw: string, chargeId: string, telegramId: number, currency: string, stars: number): Promise<"granted" | "duplicate" | "review"> {
  const supabase = await db();
  const { data, error } = await supabase.rpc("accept_stars_payment", { p_charge_id: chargeId, p_payload: raw, p_telegram_id: telegramId, p_currency: currency, p_stars: stars });
  if (error || !["granted", "duplicate", "review"].includes(data)) throw new Error("Receipt not persisted");
  return data;
}
