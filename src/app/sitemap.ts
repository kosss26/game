import type {MetadataRoute} from "next";
import {indexedOrigin,publicStoryId} from "@/lib/launch-seo";
import {db} from "@/lib/supabase/server";
export const dynamic = "force-dynamic";
export default async function sitemap():Promise<MetadataRoute.Sitemap>{
 const origin=indexedOrigin();if(!origin)return [];
 const base:MetadataRoute.Sitemap=[{url:origin+"/"}];
 try {
  const client=await db();const {data,error}=await client.from("stories").select("id,updated_at").eq("status","published");
  if(error)return base;
  return [...base,...(data||[]).filter(s=>typeof s.id==="string"&&publicStoryId(s.id)).map(s=>({url:`${origin}/story/${s.id}`,...(s.updated_at&&Number.isFinite(Date.parse(s.updated_at))?{lastModified:new Date(s.updated_at)}:{})}))];
 } catch {return base;}
}
