import "server-only";
import {db} from "@/lib/supabase/server";
import {config} from "@/lib/config";
import {computeAccess} from "./access";
import {archiveQuote,ARCHIVE_SLUGS,seasonQuote,type PaymentCurrency,type SeasonPricing} from "./season-price";
import {currentWebBasePrices} from "./robokassa";
import type {Day,Progress,Purchase,Story} from "@/lib/types/database";
/** Fixed launch catalogue, never silently includes future stories. */
export async function getArchiveQuote(userId:string,currency:PaymentCurrency){
 const client=await db();
 const web=await currentWebBasePrices();const skip=currency==="XTR"?config.prices.skipDay:web.skip;
 const limit=currency==="XTR"?config.prices.seasonPass:web.cap,cap=currency==="XTR"?config.prices.archivePass:web.archive;
 const stories=await client.from("stories").select("id,slug,title,meta,status").in("slug",[...ARCHIVE_SLUGS]).eq("status","published");
 if(stories.error)throw Error("Catalogue quote unavailable");
 const eligible=((stories.data||[]) as Story[]).filter(s=>!s.meta?.free).sort((a,b)=>a.id.localeCompare(b.id));
 if(!eligible.length||cap<=0||skip<=0)return archiveQuote([],cap,currency);
 const ids=eligible.map(s=>s.id);
 const [days,progress,purchases]=await Promise.all([
  client.from("days").select("*").in("story_id",ids),
  client.from("progresses").select("story_id,day_id,completed,completed_at").eq("user_id",userId).in("story_id",ids),
  client.from("purchases").select("story_id,product,day_number,source").eq("user_id",userId).in("story_id",ids),
 ]);
 if(days.error||progress.error||purchases.error)throw Error("Catalogue quote unavailable");
 const rows=eligible.map(s=>{
  const chapterRows=((days.data||[]) as Day[]).filter(d=>d.story_id===s.id);
  const forced=process.env.FORCE_WAIT_HOURS;
  const access=computeAccess({days:forced?chapterRows.map(d=>({...d,meta:{...d.meta,wait_hours:Number(forced)}})):chapterRows,progresses:((progress.data||[]) as Progress[]).filter(p=>p.story_id===s.id),purchases:((purchases.data||[]) as Purchase[]).filter(p=>p.story_id===s.id&&(p.source!=="robokassa_test"||process.env.POLNOCH_STAGING==="true")),now:Date.now(),defaultWaitHours:config.defaultWaitHours});
  const storyPrice=currency==="RUB"&&s.slug?web.pricing?.stories[s.slug]:undefined;
  const ladder:SeasonPricing|undefined=currency==="RUB"&&web.pricing?{pass5:web.pricing.pass5,pass7:web.pricing.pass7,...(storyPrice?{storyPrice}:{})}:undefined;
  return {id:s.id,title:s.title,...seasonQuote(access,skip,limit,currency,ladder)};
 });
 return archiveQuote(rows,cap,currency);
}
