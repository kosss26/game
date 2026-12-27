"use server";
import {db} from "@/lib/supabase/server";
import {resolveUser,requireAdmin} from "@/lib/auth/session";
import {sendAccountMail,mailConfigured} from "@/lib/auth/email-code";
import {config} from "@/lib/config";
import {isUuid} from "@/lib/game/purchases";
export async function submitWebSupport(token:string|null,kind:"support"|"payment"|"privacy",message:string){
 const user=await resolveUser(token);if(!user||typeof message!=="string"||!["support","payment","privacy"].includes(kind))return {ok:false};
 const body=message.trim();if(body.length<5||body.length>2000)return {ok:false};
 const client=await db();const {data,error}=await client.rpc("reserve_support_request",{p_user_id:user.id,p_kind:kind,p_message:body});
 if(error||!isUuid(data))return {ok:false};
 if(config.supportEmail&&mailConfigured())await sendAccountMail(config.supportEmail,"Полночь: новое обращение",`В студии появилось новое обращение: ${kind}, № ${data}.`).catch(()=>undefined);
 return {ok:true,id:data};
}
export async function getWebSupportQueue(){
 await requireAdmin();const client=await db();
 const {data,error}=await client.from("web_support_requests").select("id,user_id,kind,message,created_at,status").eq("status","open").order("created_at",{ascending:false}).limit(50);
 return error?[]:data||[];
}
export async function resolveWebSupport(id:string){await requireAdmin();if(!isUuid(id))return {ok:false};const client=await db();const {error}=await client.from("web_support_requests").update({status:"resolved"}).eq("id",id);return {ok:!error}}
export async function listOwnSupport(token:string|null){
 const user=await resolveUser(token);if(!user)return [];
 const client=await db();const {data,error}=await client.from("web_support_requests").select("id,kind,message,status,reply,created_at").eq("user_id",user.id).order("created_at",{ascending:false}).limit(30);
 return error?[]:data||[];
}
export async function replyWebSupport(form:FormData){
 await requireAdmin();const id=form.get("id"),reply=form.get("reply");
 if(!isUuid(id)||typeof reply!=="string"||reply.trim().length<2||reply.length>2000)throw new Error("Некорректный ответ");
 const client=await db();const {error}=await client.from("web_support_requests").update({status:"resolved",reply:reply.trim()}).eq("id",id);
 if(error)throw new Error("Не удалось сохранить ответ");
 const {revalidatePath}=await import("next/cache");revalidatePath("/admin/analytics");
}
