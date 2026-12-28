import "server-only";
import crypto from "crypto";
import { db } from "@/lib/supabase/server";
import { isLocalDb } from "@/lib/config";
import type { InvoicePayload } from "./purchases";
import { getPricing, type WebPricing } from "./pricing";

type Mode="test"|"live";
function receiptSno(){const sno=process.env.ROBO_RECEIPT_SNO;return sno&&["default","osn","usn_income","usn_income_outcome","esn","patent"].includes(sno)?sno:null;}
function hashAlgorithm(){const a=(process.env.ROBO_HASH||"sha256").toLowerCase();return ["md5","sha256","sha512"].includes(a)?a:null;}
function distinctSecrets(){return !(process.env.ROBO_PASSWORD1&&process.env.ROBO_PASSWORD1===process.env.ROBO_TEST_PASSWORD1)&&!(process.env.ROBO_PASSWORD2&&process.env.ROBO_PASSWORD2===process.env.ROBO_TEST_PASSWORD2)}
function shop(mode:Mode){return {login:process.env.ROBO_MERCHANT_LOGIN||"",p1:mode==="test"?process.env.ROBO_TEST_PASSWORD1||"":process.env.ROBO_PASSWORD1||"",p2:mode==="test"?process.env.ROBO_TEST_PASSWORD2||"":process.env.ROBO_PASSWORD2||""};}
export type RoboMode=Mode;
const ROBO_MODE_KEY="robo_mode";
type ModeSetting={mode:Mode;source:"db"|"env";updatedAt:string|null;envValid:boolean};
function envMode():Mode|null{const m=process.env.ROBO_MODE;return m==="live"||m==="test"?m:null;}
/** Режим оплаты: значение из app_settings (robo_mode), иначе ROBO_MODE из окружения («live» только при явном live, иначе test). */
export async function configuredRoboMode():Promise<ModeSetting>{
 const env=envMode();
 try{
  const client=await db();
  const {data,error}=await client.from("app_settings").select("value, updated_at").eq("key",ROBO_MODE_KEY).maybeSingle();
  const stored=(data?.value as {mode?:unknown}|undefined)?.mode;
  if(!error&&(stored==="live"||stored==="test"))return {mode:stored,source:"db",updatedAt:(data?.updated_at as string|undefined)||null,envValid:env!==null};
 }catch{/* база недоступна — остаёмся на значении из окружения */}
 return {mode:env??"test",source:"env",updatedAt:null,envValid:env!==null};
}
export function roboPasswordStatus(){return {live:!!(process.env.ROBO_PASSWORD1&&process.env.ROBO_PASSWORD2),test:!!(process.env.ROBO_TEST_PASSWORD1&&process.env.ROBO_TEST_PASSWORD2)};}
async function modeReady(mode:Mode){
 const s=shop(mode);
 if(!s.login||!s.p1||!s.p2||!hashAlgorithm()||!process.env.ROBO_RECEIPT_TAX||!receiptSno()||!process.env.ROBO_RECEIPT_OBJECT)return false;
 const price=await currentWebBasePrices();return price.skip>0&&price.cap>0;
}
export async function webPaymentMode():Promise<Mode|null> {
 if(isLocalDb()||process.env.ROBO_ENABLED!=="true"||!distinctSecrets())return null;
 const setting=await configuredRoboMode();
 // Без записи в app_settings сохраняем прежнее правило: неизвестный ROBO_MODE выключает оплату.
 if(setting.source==="env"&&!setting.envValid)return null;
 const mode=setting.mode;
 if(mode==="test"&&process.env.POLNOCH_STAGING!=="true")return null;
 return (await modeReady(mode))?mode:null;
}
export function webBasePrices(mode?:Mode){const skip=Number(process.env.ROBO_SKIP_KOPECKS||0),cap=Number(process.env.ROBO_PASS_CAP_KOPECKS||0);const test=mode?mode==="test":process.env.ROBO_MODE==="test";const archive=Number(process.env.ROBO_ARCHIVE_KOPECKS|| (test?0:39900));return {skip:Number.isSafeInteger(skip)&&skip>0&&skip<=10000000?skip:0,cap:Number.isSafeInteger(cap)&&cap>0&&cap<=10000000?cap:0,archive:Number.isSafeInteger(archive)&&archive>0&&archive<=10000000?archive:0};}
export interface WebBasePrices{skip:number;cap:number;archive:number;pricing?:WebPricing}
/** Цены витрины в текущем режиме оплаты (учитывает переключатель и цены из app_settings). */
export async function currentWebBasePrices():Promise<WebBasePrices>{
 const pricing=await getPricing((await configuredRoboMode()).mode);
 if(pricing.custom)return {skip:pricing.skip,cap:pricing.pass7,archive:pricing.archive,pricing};
 const base=webBasePrices((await configuredRoboMode()).mode);
 return {...base};
}
export function minorToAmount(n:number){return (n/100).toFixed(2);}
export function amountToMinor(raw:string):number|null{
 if(!/^\d{1,8}(?:\.\d{1,8})?$/.test(raw))return null;
 const [whole,fraction=""]=raw.split(".");
 if([...fraction.slice(2)].some(c=>c!=="0"))return null;
 const n=Number(whole)*100+Number(fraction.padEnd(2,"0").slice(0,2));return Number.isSafeInteger(n)&&n>0&&n<=2147483647?n:null;
}
export function paymentSignature(input:string,algorithm:string){return crypto.createHash(algorithm).update(input).digest("hex");}
export function verifyResultSignature(raw:string,id:string,mode:Mode,provided:string):boolean{
 const s=shop(mode),algorithm=hashAlgorithm();
 if(!algorithm||!s.p2||!distinctSecrets()||!/^[a-f0-9]+$/i.test(provided))return false;
 const expected=Buffer.from(paymentSignature(`${raw}:${id}:${s.p2}:Shp_mode=${mode}`,algorithm),"hex");
 const given=Buffer.from(provided,"hex");return provided.length===expected.length*2&&given.length===expected.length&&crypto.timingSafeEqual(given,expected);
}
export function checkoutUrl(id:number,amount:number,mode:Mode,description:string,email:string):string{
 const s=shop(mode),algorithm=hashAlgorithm();if(!algorithm||!s.p1||!s.login)throw Error("Payment unavailable");
 const out=minorToAmount(amount);
 const sno=receiptSno();if(!sno)throw Error("Fiscalization configuration unavailable");
 const receipt=encodeURIComponent(JSON.stringify({...(sno==="default"?{}:{sno}),items:[{name:description.slice(0,120),quantity:1,sum:Number(out),payment_method:"full_payment",payment_object:process.env.ROBO_RECEIPT_OBJECT,tax:process.env.ROBO_RECEIPT_TAX}]}));
 const signature=paymentSignature(`${s.login}:${out}:${id}:${receipt}:${s.p1}:Shp_mode=${mode}`,algorithm);
 const url=new URL("https://auth.robokassa.ru/Merchant/Index.aspx");
 url.search=new URLSearchParams({MerchantLogin:s.login,OutSum:out,InvId:String(id),Description:description.slice(0,100),Receipt:receipt,SignatureValue:signature,Email:email,Shp_mode:mode,...(mode==="test"?{IsTest:"1"}:{})}).toString();
 return url.href;
}
export async function createRobokassaOrder(p:InvoicePayload,amount:number,email:string,description:string):Promise<{url:string;id:number}>{
 const mode=await webPaymentMode();if(!mode||!Number.isSafeInteger(amount)||amount<=0)throw Error("Payment unavailable");
 const client=await db();
 const {data,error}=p.archiveStoryIds?.length ? await client.rpc("reserve_web_archive",{p_user_id:p.userId,p_story_ids:p.archiveStoryIds,p_amount:amount,p_mode:mode}) : await client.rpc("reserve_web_payment",{p_user_id:p.userId,p_story_id:p.storyId,p_product:p.product,p_day_number:p.dayNumber,p_amount:amount,p_mode:mode});
 if(error||!Number.isSafeInteger(data)||data<=0)throw Error("Order unavailable");
 return {id:data,url:checkoutUrl(data,amount,mode,description,email)};
}
export async function receiveRobokassa(id:number,mode:Mode,amount:number){
 const client=await db();const {data,error}=await client.rpc("accept_web_payment",{p_order_id:id,p_mode:mode,p_amount:amount,p_allow_test:process.env.POLNOCH_STAGING==="true"});
 if(error||!["granted","duplicate","review"].includes(data))throw Error("Receipt not persisted");
 return data as "granted"|"duplicate"|"review";
}

/** Режим, в котором был создан заказ. null — заказа нет. */
export async function storedOrderMode(id:number):Promise<Mode|null>{
 const client=await db();
 const {data,error}=await client.from("web_payment_orders").select("mode").eq("id",id).maybeSingle();
 if(error)throw Error("Order lookup failed");
 const mode=(data as {mode?:unknown}|null)?.mode;
 return mode==="live"||mode==="test"?mode:null;
}

export interface RoboModeAdminState{mode:Mode;source:"db"|"env";updatedAt:string|null;active:boolean;passwords:{live:boolean;test:boolean};stagingAllowsTest:boolean;prices:WebBasePrices}
export async function roboModeAdminState():Promise<RoboModeAdminState>{
 const setting=await configuredRoboMode();
 return {mode:setting.mode,source:setting.source,updatedAt:setting.updatedAt,active:(await webPaymentMode())===setting.mode,passwords:roboPasswordStatus(),stagingAllowsTest:process.env.POLNOCH_STAGING==="true",prices:await currentWebBasePrices()};
}
/** Переключение режима из админки. Отказ, если для целевого режима не заданы оба пароля. */
export async function writeRoboMode(mode:Mode):Promise<void>{
 if(mode!=="live"&&mode!=="test")throw Error("Некорректный режим оплаты.");
 const pw=roboPasswordStatus();
 if(mode==="live"&&!pw.live)throw Error("Нельзя включить боевой режим: боевые пароли Robokassa (ROBO_PASSWORD1 и ROBO_PASSWORD2) не заданы на сервере.");
 if(mode==="test"&&!pw.test)throw Error("Нельзя включить тестовый режим: тестовые пароли Robokassa (ROBO_TEST_PASSWORD1 и ROBO_TEST_PASSWORD2) не заданы на сервере.");
 if(!distinctSecrets())throw Error("Боевые и тестовые пароли Robokassa совпадают. Задайте разные пароли.");
 const client=await db();
 const {error}=await client.from("app_settings").upsert({key:ROBO_MODE_KEY,value:{mode},updated_at:new Date().toISOString()},{onConflict:"key"});
 if(error)throw Error(error.message);
}
