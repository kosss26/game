"use server";
import crypto from "crypto";
import {db} from "@/lib/supabase/server";
import {resolveUser, establishUserSession, sessionChannel,revokeUserSessions,isUserAdmin,type SignInResult} from "@/lib/auth/session";
import {generateEmailCode,hashEmailCode,normalizeEmail,mailConfigured,sendAccountMail} from "@/lib/auth/email-code";
import {awardVerifiedReferral} from "@/lib/auth/referrals";
import {isUuid} from "@/lib/game/purchases";
export type AccountInfo={email:string|null;hasTelegram:boolean;mailAvailable:boolean};
export async function getAccountInfo(token:string|null):Promise<AccountInfo|null>{
 const user=await resolveUser(token);if(!user)return null;
 const client=await db();
 const {data,error}=await client.from("auth_identities").select("subject").eq("user_id",user.id).eq("provider","email").maybeSingle();
 if(error)throw new Error("Account unavailable");
 return {email:data?.subject||null,hasTelegram:Number(user.telegram_id)>0,mailAvailable:mailConfigured()};
}
export async function requestEmailCode(token:string|null,emailInput:string):Promise<{ok:true;challenge:string}|{ok:false;error:string}>{
 const user=await resolveUser(token);if(!user)return {ok:false,error:"Сначала откройте приложение."};
 const email=normalizeEmail(emailInput);
 if(!email)return {ok:false,error:"Проверьте адрес электронной почты."};
 if(!mailConfigured())return {ok:false,error:"Вход по почте пока не подключён."};
 const id=crypto.randomUUID(),code=generateEmailCode();
 const client=await db();
 const {data,error}=await client.rpc("reserve_email_code",{p_id:id,p_requester:user.id,p_email:email,p_hash:hashEmailCode(id,user.id,code)});
 if(error || !data)return {ok:false,error:"Слишком много запросов. Попробуйте через минуту."};
 try{
  await sendAccountMail(email,"Код входа в «Полночь»",`Ваш код: ${code}. Он действует 10 минут. Никому не сообщайте код. Если вы не запрашивали вход, проигнорируйте письмо.`);
  return {ok:true,challenge:id};
 }catch{return {ok:false,error:"Не удалось отправить письмо. Повторите позже."};}
}
export type EmailVerification={ok:true;session:SignInResult}|{ok:false;error:string;confirmMerge?:boolean};
export async function verifyEmailCode(token:string|null,challenge:string,code:string,merge=false):Promise<EmailVerification>{
 if(!isUuid(challenge)||!/^\d{6}$/.test(code)||!mailConfigured())return {ok:false,error:"Введите шестизначный код."};
 const user=await resolveUser(token);if(!user)return {ok:false,error:"Сессия истекла. Запросите новый код."};
 // An email credential never authorizes switching an existing administrator account.
 const canMerge=merge===true && !await isUserAdmin(user);
 const client=await db();
 const {data,error}=await client.rpc("verify_email_code",{p_id:challenge,p_requester:user.id,p_hash:hashEmailCode(challenge,user.id,code),p_merge:canMerge});
 if(error || !data)return {ok:false,error:"Не удалось сохранить аккаунт. Попробуйте ещё раз."};
 if(data.status==="confirm_merge")return {ok:false,confirmMerge:!await isUserAdmin(user),error:await isUserAdmin(user)?"Объединение административного аккаунта требует отдельной проверки.":"Такой аккаунт уже существует. Объединить ваши прогрессы и покупки?"};
 if(data.status==="different_email"||data.status==="manual")return {ok:false,error:"Аккаунты уже связаны с разными способами входа. Обратитесь в поддержку."};
 if(data.status!=="ok"||!isUuid(data.userId))return {ok:false,error:"Код неверный или устарел. Запросите новый."};
 await awardVerifiedReferral(data.userId).catch(()=>undefined);
 const session=await establishUserSession(data.userId,await sessionChannel(token));
 if(!session)return {ok:false,error:"Аккаунт сохранён. Откройте приложение заново."};
 return {ok:true,session};
}
export async function logoutEverywhere(token:string|null){return {ok:await revokeUserSessions(token)};}
