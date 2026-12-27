import {db} from "@/lib/supabase/server";
import {notFound,redirect} from "next/navigation";
export const dynamic="force-dynamic";
export default async function Page({params}:{params:Promise<{slug:string}>}){
 const {slug}=await params;if(!/^[a-z0-9-]{1,60}$/.test(slug))notFound();
 const client=await db();const {data}=await client.from("stories").select("id").eq("slug",slug).eq("status","published").maybeSingle();
 if(!data)notFound();redirect(`/story/${data.id}`);
}
