import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { db } from "@/lib/supabase/server";
import { BotApiError, escapeHtml, sendMessage, webAppButton } from "@/lib/telegram/bot";
import { computeAccess } from "@/lib/game/access";
import { sendChapterPush } from "@/lib/auth/web-push";
import { mailConfigured,sendAccountMail } from "@/lib/auth/email-code";
import { isGlobalFree } from "@/lib/settings";
import type { Day, Story, Progress, Purchase, User } from "@/lib/types/database";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Уведомления «открылся новый день». Запускать раз в 15–60 минут
 * (Vercel Cron, cron-job.org и т.п.) с заголовком Authorization: Bearer CRON_SECRET.
 */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  if (!config.cronSecret || auth !== `Bearer ${config.cronSecret}`) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  if (!config.appUrl) {
    return NextResponse.json({ ok: false, error: "app URL not configured" }, { status: 500 });
  }

  const supabase = await db();
  await supabase.from("email_codes").delete().lt("created_at",new Date(Date.now()-86400000).toISOString());
  const { data: rows, error: queueError } = await supabase
    .from("progresses")
    .select("id, user_id, story_id, day_id, completed_at,flags")
    .eq("completed", true)
    .is("notified_at", null)
    .lte("notify_attempt_at", new Date().toISOString())
    .order("notify_attempt_at", { ascending: true })
    .limit(300);

  if(queueError) return NextResponse.json({ok:false,error:"notification queue unavailable"},{status:503});
  const daysCache = new Map<string, Day[]>();
  const storyCache = new Map<string, Story>();
  let sent = 0;
  let skipped = 0;
  const now = Date.now();

  for (const row of (rows || []) as Array<{ id: string; user_id: string; story_id: string; day_id: string; completed_at: string | null; flags?:Record<string,unknown> }>) {
    const claim=await supabase.rpc("claim_chapter_notice",{p_progress_id:row.id});
    if (claim.error || !claim.data) continue;
    const defer=async(ms:number)=>{await supabase.from("progresses").update({notify_attempt_at:new Date(Date.now()+ms).toISOString()}).eq("id",row.id)};
    if (!daysCache.has(row.story_id)) {
      const { data: days } = await supabase.from("days").select("*").eq("story_id", row.story_id).order("day_number", { ascending: true });
      daysCache.set(row.story_id, (days || []) as Day[]);
      const { data: story } = await supabase.from("stories").select("*").eq("id", row.story_id).maybeSingle();
      if (story) storyCache.set(row.story_id, story as Story);
    }
    const days = daysCache.get(row.story_id)!;
    const idx = days.findIndex(d => d.id === row.day_id);
    const next = idx >= 0 ? days[idx + 1] : undefined;
    const story = storyCache.get(row.story_id);

    if (next && next.status !== "published") {await defer(86400000);continue;}
    // Следующего опубликованного дня нет — снимаем из очереди, чтобы не копить «хвост»
    if (!next || !story || story.status !== "published") {
      await defer(86400000);
      skipped++;
      continue;
    }

    const [{data: user,error: userError},{data: progress,error: progressError},{data: purchases,error: purchaseError}] = await Promise.all([
      supabase.from("users").select("telegram_id,is_guest,bot_blocked,meta").eq("id",row.user_id).maybeSingle(),
      supabase.from("progresses").select("day_id,completed,completed_at").eq("user_id",row.user_id).eq("story_id",row.story_id),
      supabase.from("purchases").select("product,day_number,source").eq("user_id",row.user_id).eq("story_id",row.story_id),
    ]);
    if (userError || progressError || purchaseError) continue;
    const u = user as User | null;
    const started = (progress || []).some(p => p.day_id === next.id);
    const access = computeAccess({days,progresses:(progress||[]) as Progress[],purchases:((purchases||[]) as Purchase[]).filter(p=>p.source!=="robokassa_test"||process.env.POLNOCH_STAGING==="true"),now,freeAccess:!!story.meta?.free || !!u?.meta?.free_access || await isGlobalFree(),defaultWaitHours:config.defaultWaitHours}).find(d=>d.dayId===next.id);
    if (!started && access?.status !== "available") {await defer(access?.unlocksAt ? Math.max(300000,Date.parse(access.unlocksAt)-now) : 3600000);continue;}
    if(started){await supabase.from("progresses").update({notified_at:new Date().toISOString()}).eq("id",row.id);skipped++;continue;}
    if(!u || (u.is_guest && u.meta?.web_push_enabled!==true)){await defer(86400000);continue;} // guest may opt in to Web Push
    const hour=new Date(now-(u.meta?.notification_offset||0)*60000).getUTCHours();
    if(hour>=22||hour<9){await defer(3600000);continue;}
    const path=`/play/${story.id}/${next.day_number}`;
    const generic=`${story.title}: доступна глава ${next.day_number}.`;
    let delivered=false;
    if(!u.is_guest&&config.botToken&&!u.bot_blocked&&Number(u.telegram_id)>0&&u.meta?.notifications_enabled===true){
      const custom=story.slug==="otlozhennye"&&next.day_number===2
        ? row.flags?.l1_sent?"Хранитель: первое письмо отправлено всей семье. Теперь доступно второе.":row.flags?.l1_cancelled?"Хранитель: отправку первого письма вы отменили. Теперь доступно второе.":next.meta?.push
        : next.meta?.push;
      try{
        await sendMessage(Number(u.telegram_id),custom?`<b>${escapeHtml(story.title)}</b> · Глава ${next.day_number}\n\n${escapeHtml(custom)}`:escapeHtml(generic),{reply_markup:webAppButton("Продолжить историю",path)});
        delivered=true;
      }catch(e){
        if(e instanceof BotApiError&&e.code===403)await supabase.from("users").update({bot_blocked:true}).eq("id",row.user_id);
        else if(e instanceof BotApiError&&e.code===429){await defer(900000);continue;}
        else{await defer(300000);continue;} // don't send a duplicate fallback on ambiguous network failure
      }
      await new Promise(r=>setTimeout(r,40));
    }
    if(!delivered&&u.meta?.web_push_enabled===true){
      const result=await sendChapterPush(row.user_id,generic,path);
      if(result==="sent")delivered=true;
      else if(result==="retry"){await defer(300000);continue;}
    }
    if(!delivered&&!u.is_guest&&u.meta?.email_notifications_enabled===true&&mailConfigured()){
      const {data:identity,error:identityError}=await supabase.from("auth_identities").select("subject").eq("provider","email").eq("user_id",row.user_id).maybeSingle();
      if(identityError){await defer(300000);continue;}
      if(identity?.subject){try{await sendAccountMail(identity.subject,"Новая глава в «Полночи»",`${generic}\n\nПродолжить: ${config.appUrl}${path}\n\nОтключить письма можно в профиле: ${config.appUrl}/profile`);delivered=true;}catch{await defer(300000);continue;}}
    }
    if(!delivered){await defer(86400000);skipped++;continue;}
    sent++;
    await supabase.from("progresses").update({ notified_at: new Date().toISOString() }).eq("id", row.id);
  }

  return NextResponse.json({ ok: true, sent, skipped });
}
