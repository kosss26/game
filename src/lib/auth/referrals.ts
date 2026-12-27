import "server-only";
import {db} from "@/lib/supabase/server";
import {config} from "@/lib/config";
import {isInviteCode} from "@/lib/invitations";
export async function resolveReferrer(code?:string|null):Promise<string|null>{
 if(!code||!isInviteCode(code))return null;
 const client=await db();
 const query=client.from("users").select("id").eq("is_guest",false);
 const {data,error}=await(code.startsWith("r_")?query.eq("referral_code",code.slice(2)):query.eq("telegram_id",Number(code.slice(4)))).maybeSingle();
 if(error)return null;
 return data?.id||null;
}
export async function awardVerifiedReferral(userId:string):Promise<boolean>{
 const client=await db();
 const {data,error}=await client.rpc("grant_verified_referral",{p_user_id:userId,p_amount:config.referralBonus});
 return !error && data===true;
}
