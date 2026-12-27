"use server";
import { db } from "@/lib/supabase/server";
import { resolveUser } from "@/lib/auth/session";
import { isUuid } from "@/lib/game/purchases";
import { miniAppLink } from "@/lib/telegram/bot";
import { config } from "@/lib/config";
import { writeEvent } from "@/lib/game/product-events";

/** Compare the paths actually read in the current completed run; no names, inputs or text. */
async function finishedChoices(userId:string,storyId:string):Promise<Record<string,string>|null>{
  const client=await db();
  const [{data:days,error:de},{data:runs,error:re}]=await Promise.all([
    client.from("days").select("id,day_number").eq("story_id",storyId).eq("status","published"),
    client.from("progresses").select("day_id,completed,history").eq("user_id",userId).eq("story_id",storyId),
  ]);
  if(de||re||!days?.length||!days.every(d=>runs?.some(r=>r.day_id===d.id&&r.completed)))return null;
  const choices:Record<string,string>=Object.create(null);
  for(const row of runs||[])for(const h of row.history||[]){
    if(h.kind!=="reply"||typeof h.id!=="string")continue;
    const m=h.id.match(/^reply:([^:]+):(.+)$/);if(m)choices[row.day_id+":"+m[1]]=m[2];
  }
  return choices;
}

export async function createEndingComparison(token:string|null,storyId:string):Promise<string|null>{
  const user=await resolveUser(token);
  if(!user||!isUuid(storyId))return null;
  const choices=await finishedChoices(user.id,storyId);
  if(!choices)return null;
  const client=await db();
  const {data,error}=await client.from("ending_shares").insert({user_id:user.id,story_id:storyId,choices}).select("id").single();
  if(error||!isUuid(data?.id))return null;
  await writeEvent(user.id,"share",data.id,storyId).catch(()=>undefined);
  return data.id;
}
export async function compareEnding(token:string|null,code:string):Promise<{storyId:string;title:string;ready:boolean;same:number;total:number}|null>{
  const user=await resolveUser(token);
  if(!user||!isUuid(code))return null;
  const client=await db();
  const {data,error}=await client.from("ending_shares").select("story_id,choices,created_at").eq("id",code).maybeSingle();
  if(error||!data||Date.now()-Date.parse(data.created_at)>30*86400000)return null;
  const {data:story}=await client.from("stories").select("title,status").eq("id",data.story_id).maybeSingle();
  if(story?.status!=="published")return null;
  const mine=await finishedChoices(user.id,data.story_id);
  const own=mine||{},keys=Object.keys(data.choices||{}).filter(k=>Object.prototype.hasOwnProperty.call(own,k));
  return {storyId:data.story_id,title:story.title,ready:!!mine,same:keys.filter(k=>own[k]===data.choices[k]).length,total:keys.length};
}

export async function storyInvitationLink(storyId:string,comparison=false):Promise<string|null>{
 if(!isUuid(storyId))return null;
 const kind=comparison?"compare":"story";
 return config.botUsername ? miniAppLink(kind+"_"+storyId) : (config.appUrl ? `${config.appUrl}/${kind}/${storyId}` : null);
}
