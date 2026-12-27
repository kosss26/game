"use server";
import {db} from "@/lib/supabase/server";
import {resolveUser} from "@/lib/auth/session";
import {validatePush,pushConfigured,pushPublicKey} from "@/lib/auth/web-push";
import {mailConfigured} from "@/lib/auth/email-code";
export async function getPlatformNotices(token:string|null){
 const user=await resolveUser(token);if(!user)return null;
 const client=await db();
 const {data}=await client.from("auth_identities").select("subject").eq("provider","email").eq("user_id",user.id).maybeSingle();
 return {pushAvailable:pushConfigured(),vapid:pushConfigured()?pushPublicKey():"",pushEnabled:!!user.meta?.web_push_enabled,emailAvailable:mailConfigured()&&!!data,emailEnabled:!!user.meta?.email_notifications_enabled};
}
export async function saveWebPush(token:string|null,subscription:unknown,offset:number){
 const user=await resolveUser(token);const s=validatePush(subscription);
 if(!user||user.is_guest||!s||!pushConfigured()||!Number.isInteger(offset)||Math.abs(offset)>840)return {ok:false};
 const client=await db();const {error}=await client.from("push_subscriptions").upsert({...s,user_id:user.id,enabled:true},{onConflict:"endpoint"});
 if(error)return {ok:false};
 const r=await client.rpc("set_notification_pref",{p_user_id:user.id,p_key:"web_push_enabled",p_value:true,p_offset:offset});
 return {ok:!r.error&&r.data===true};
}
export async function setPlatformNotice(token:string|null,kind:"web_push_enabled"|"email_notifications_enabled",enabled:boolean,offset:number){
 const user=await resolveUser(token);
 if(!user||user.is_guest||typeof enabled!=="boolean"||!["web_push_enabled","email_notifications_enabled"].includes(kind)||!Number.isInteger(offset)||Math.abs(offset)>840)return {ok:false};
 if(enabled&&kind==="web_push_enabled")return {ok:false}; // requires a valid browser subscription
 if(enabled&&kind==="email_notifications_enabled"){
  const client=await db();const {data}=await client.from("auth_identities").select("subject").eq("provider","email").eq("user_id",user.id).maybeSingle();
  if(!data||!mailConfigured())return {ok:false};
 }
 const client=await db();const r=await client.rpc("set_notification_pref",{p_user_id:user.id,p_key:kind,p_value:enabled,p_offset:offset});
 return {ok:!r.error&&r.data===true};
}
