import type {Metadata} from "next";
import {indexedOrigin,publicStoryId} from "@/lib/launch-seo";
import {db} from "@/lib/supabase/server";
import { StoryScreen } from "@/components/screens/StoryScreen";

export const dynamic="force-dynamic";
export async function generateMetadata({params}:{params:Promise<{storyId:string}>}):Promise<Metadata>{
 const {storyId}=await params;const origin=indexedOrigin();const hidden={robots:{index:false,follow:false}};
 if(!origin||!publicStoryId(storyId))return hidden;
 try {const client=await db();const {data,error}=await client.from("stories").select("title,description").eq("id",storyId).eq("status","published").maybeSingle();
 if(error||!data)return hidden;return {title:`${data.title} — Полночь`,description:(data.description||"").split(/\n\s*\n/)[0].slice(0,200),robots:{index:true,follow:true},alternates:{canonical:`${origin}/story/${storyId}`}};}catch{return hidden;}
}

export default async function StoryPage({ params }: { params: Promise<{ storyId: string }> }) {
  const { storyId } = await params;
  return <StoryScreen storyId={storyId} />;
}
