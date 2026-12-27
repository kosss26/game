import "server-only";
import { db } from "@/lib/supabase/server";
export type ProductKind = "open" | "story_view" | "chapter_start" | "first_choice" | "chapter_finish" | "story_finish" | "waiting" | "invoice" | "share";
export async function writeEvent(userId: string, kind: ProductKind, key: string, storyId: string | null = null, dayId: string | null = null, source = "unknown") {
  const client = await db();
  const {error} = await client.from("product_events").upsert({event_key: userId + ":" + kind + ":" + key, user_id:userId, kind, story_id:storyId, day_id:dayId, source}, {onConflict:"event_key", ignoreDuplicates:true});
  if (error) throw new Error("Event not recorded");
}
export function normalizedSource(source: unknown): string {
  return typeof source === "string" && /^[a-z0-9_-]{1,48}$/i.test(source) ? source.toLowerCase() : "unknown";
}
