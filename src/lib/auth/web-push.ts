import "server-only";
import { sendNotification } from "web-push";
import {db} from "@/lib/supabase/server";
export function pushPublicKey(){return process.env.VAPID_PUBLIC_KEY || "";}
export function pushConfigured(){return !!pushPublicKey()&&!!process.env.VAPID_PRIVATE_KEY&&/^(mailto:|https:\/\/)/.test(process.env.VAPID_SUBJECT||"");}
export function validatePush(input:unknown):{endpoint:string;p256dh:string;auth:string}|null{
 if(!input||typeof input!=="object")return null;
 const s=input as {endpoint?:unknown;keys?:{p256dh?:unknown;auth?:unknown}};
 if(typeof s.endpoint!=="string"||s.endpoint.length>2048||!s.keys||typeof s.keys.p256dh!=="string"||typeof s.keys.auth!=="string")return null;
 try{
  const url=new URL(s.endpoint);const host=url.hostname;
  const allowed=host==="fcm.googleapis.com"||host==="updates.push.services.mozilla.com"||host==="web.push.apple.com"||host.endsWith(".push.apple.com")||host.endsWith(".notify.windows.com");
  if(!allowed||url.protocol!=="https:"||url.username||url.password||url.port||url.hash)return null;
  if(!/^[A-Za-z0-9_-]{87}$/.test(s.keys.p256dh)||!/^[A-Za-z0-9_-]{22}$/.test(s.keys.auth)||Buffer.from(s.keys.p256dh,"base64url").length!==65||Buffer.from(s.keys.auth,"base64url").length!==16)return null;
  return {endpoint:url.href,p256dh:s.keys.p256dh,auth:s.keys.auth};
 }catch{return null;}
}
export async function sendChapterPush(userId:string,title:string,path:string):Promise<"sent"|"unavailable"|"retry">{
 if(!pushConfigured())return "unavailable";
 const client=await db();
 const {data,error}=await client.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id",userId).eq("enabled",true).limit(10);
 if(error)return "retry";
 let sent=false,retry=false;
 for(const sub of data||[]){
  if(!validatePush({endpoint:sub.endpoint,keys:{p256dh:sub.p256dh,auth:sub.auth}}))continue;
  try{
   await sendNotification({endpoint:sub.endpoint,keys:{p256dh:sub.p256dh,auth:sub.auth}},JSON.stringify({title:"Полночь",body:title,url:path}),{TTL:3600,timeout:10000,vapidDetails:{subject:process.env.VAPID_SUBJECT!,publicKey:pushPublicKey(),privateKey:process.env.VAPID_PRIVATE_KEY!}});sent=true;
  }catch(e){const status=(e as {statusCode?:number}).statusCode;if(status===404||status===410)await client.from("push_subscriptions").update({enabled:false}).eq("id",sub.id);else retry=true;}
 }
 return sent?"sent":retry?"retry":"unavailable";
}
