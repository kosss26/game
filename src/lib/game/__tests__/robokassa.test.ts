import {amountToMinor, checkoutUrl,paymentSignature,verifyResultSignature,configuredRoboMode,webPaymentMode,writeRoboMode,currentWebBasePrices} from "../robokassa";
import {db} from "@/lib/supabase/server";
import {validatePricingInput,getPricing} from "../pricing";
import {seasonQuote} from "../season-price";
jest.mock("@/lib/supabase/server",()=>({db:jest.fn()}));
jest.mock("@/lib/config",()=>({isLocalDb:()=>false}));

function settingsDb(rows:Record<string,unknown>){
 const chain:Record<string,unknown>={};
 let key="";
 chain.select=()=>chain;
 chain.eq=(_c:string,v:string)=>{key=v;return chain};
 chain.maybeSingle=async()=>({data:key in rows?{value:rows[key],updated_at:"2026-12-28T00:00:00Z"}:null,error:null});
 chain.upsert=async(row:{key:string;value:unknown})=>{rows[row.key]=row.value;return {error:null}};
 (db as jest.Mock).mockResolvedValue({from:()=>chain});
 return rows;
}

beforeEach(()=>{process.env.ROBO_MERCHANT_LOGIN="fixture";process.env.ROBO_TEST_PASSWORD1="first-fixture";process.env.ROBO_TEST_PASSWORD2="second-fixture";process.env.ROBO_HASH="sha256";process.env.ROBO_RECEIPT_TAX="none";process.env.ROBO_RECEIPT_SNO="usn_income";process.env.ROBO_RECEIPT_OBJECT="service";});
afterEach(()=>{for(const k of ["ROBO_MERCHANT_LOGIN","ROBO_TEST_PASSWORD1","ROBO_TEST_PASSWORD2","ROBO_HASH","ROBO_RECEIPT_TAX","ROBO_RECEIPT_SNO","ROBO_RECEIPT_OBJECT"])delete process.env[k]});
test("amounts are never rounded; provider zero padding is accepted",()=>{
 expect(amountToMinor("199.00")).toBe(19900);expect(amountToMinor("199.000000")).toBe(19900);expect(amountToMinor("199.001")).toBeNull();expect(amountToMinor("199,00")).toBeNull();expect(amountToMinor("1e2")).toBeNull();
});
test("test checkout has immutable amount and encoded receipt bound to signature",()=>{
 const u=new URL(checkoutUrl(42,19900,"test","Глава","reader@example.invalid"));
 expect(u.origin).toBe("https://auth.robokassa.ru");expect(u.searchParams.get("IsTest")).toBe("1");
 expect(u.searchParams.get("SignatureValue")).toBe(paymentSignature(`fixture:199.00:42:${u.searchParams.get("Receipt")}:first-fixture:Shp_mode=test`,"sha256"));
 expect(JSON.parse(decodeURIComponent(u.searchParams.get("Receipt")!)).items[0].sum).toBe(199);
});
test("callback rejects changed amount, invoice, mode and signature",()=>{
 const sign=paymentSignature("199.000000:42:second-fixture:Shp_mode=test","sha256");
 expect(verifyResultSignature("199.000000","42","test",sign)).toBe(true);
 expect(verifyResultSignature("199.01","42","test",sign)).toBe(false);
 expect(verifyResultSignature("199.000000","43","test",sign)).toBe(false);
 expect(verifyResultSignature("199.000000","42","live",sign)).toBe(false);
 expect(verifyResultSignature("199.000000","42","test",sign+"0")).toBe(false);
});

test("merchant default (including NPD) omits sno, retains tax and service and signs exact receipt",()=>{
 process.env.ROBO_RECEIPT_SNO="default";
 const u=new URL(checkoutUrl(42,100,"test","Ускорение главы","reader@example.invalid"));
 const receipt=u.searchParams.get("Receipt")!;
 const decoded=JSON.parse(decodeURIComponent(receipt));
 expect(decoded).not.toHaveProperty("sno");
 expect(decoded.items[0]).toMatchObject({tax:"none",payment_object:"service",payment_method:"full_payment",sum:1});
 expect(u.searchParams.get("SignatureValue")).toBe(paymentSignature(`fixture:1.00:42:${receipt}:first-fixture:Shp_mode=test`,"sha256"));
});
test("missing and unsupported SNO are not silently substituted",()=>{
 for(const value of ["","npd","bogus"]){
  process.env.ROBO_RECEIPT_SNO=value;
  expect(()=>checkoutUrl(42,100,"test","Ускорение","reader@example.invalid")).toThrow("Fiscalization configuration unavailable");
 }
});

describe("payment mode switch",()=>{
 const keys=["ROBO_ENABLED","ROBO_MODE","POLNOCH_STAGING","ROBO_PASSWORD1","ROBO_PASSWORD2","ROBO_SKIP_KOPECKS","ROBO_PASS_CAP_KOPECKS","ROBO_ARCHIVE_KOPECKS"];
 beforeEach(()=>{
  process.env.ROBO_MERCHANT_LOGIN="fixture";process.env.ROBO_TEST_PASSWORD1="first-fixture";process.env.ROBO_TEST_PASSWORD2="second-fixture";process.env.ROBO_HASH="sha256";process.env.ROBO_RECEIPT_TAX="none";process.env.ROBO_RECEIPT_SNO="usn_income";process.env.ROBO_RECEIPT_OBJECT="service";
  process.env.ROBO_ENABLED="true";process.env.ROBO_MODE="test";process.env.POLNOCH_STAGING="true";process.env.ROBO_SKIP_KOPECKS="2900";process.env.ROBO_PASS_CAP_KOPECKS="12900";
  delete process.env.ROBO_PASSWORD1;delete process.env.ROBO_PASSWORD2;
 });
 afterEach(()=>{for(const k of keys)delete process.env[k]});

 test("without a stored setting the mode follows ROBO_MODE, live only when explicit",async()=>{
  settingsDb({});
  expect((await configuredRoboMode()).mode).toBe("test");
  process.env.ROBO_MODE="live";
  expect((await configuredRoboMode()).mode).toBe("live");
  process.env.ROBO_MODE="production";
  expect((await configuredRoboMode()).mode).toBe("test");
  expect(await webPaymentMode()).toBeNull();
 });

 test("stored mode overrides env and switches test <-> live",async()=>{
  const rows=settingsDb({robo_mode:{mode:"test"}});
  process.env.ROBO_PASSWORD1="live-first";process.env.ROBO_PASSWORD2="live-second";
  expect(await webPaymentMode()).toBe("test");
  await writeRoboMode("live");
  expect(rows.robo_mode).toEqual({mode:"live"});
  expect(await webPaymentMode()).toBe("live");
  const live=new URL(checkoutUrl(7,2900,"live","Глава","reader@example.invalid"));
  expect(live.searchParams.get("IsTest")).toBeNull();
  expect(live.searchParams.get("SignatureValue")).toBe(paymentSignature(`fixture:29.00:7:${live.searchParams.get("Receipt")}:live-first:Shp_mode=live`,"sha256"));
  await writeRoboMode("test");
  expect(await webPaymentMode()).toBe("test");
 });

 test("switching to live is refused while live passwords are missing, and to test while test passwords are missing",async()=>{
  const rows=settingsDb({robo_mode:{mode:"test"}});
  await expect(writeRoboMode("live")).rejects.toThrow("боевые пароли");
  expect(rows.robo_mode).toEqual({mode:"test"});
  process.env.ROBO_PASSWORD1="live-first";
  await expect(writeRoboMode("live")).rejects.toThrow("боевые пароли");
  rows.robo_mode={mode:"live"};
  delete process.env.ROBO_TEST_PASSWORD2;
  await expect(writeRoboMode("test")).rejects.toThrow("тестовые пароли");
  expect(rows.robo_mode).toEqual({mode:"live"});
  await expect(writeRoboMode("prod" as "live")).rejects.toThrow("Некорректный режим");
 });

 test("result signature is bound to the order mode: a test password never signs a live order",()=>{
  process.env.ROBO_PASSWORD2="live-second";
  const testSign=paymentSignature("29.000000:42:second-fixture:Shp_mode=live","sha256");
  expect(verifyResultSignature("29.000000","42","live",testSign)).toBe(false);
  const liveSign=paymentSignature("29.000000:42:live-second:Shp_mode=live","sha256");
  expect(verifyResultSignature("29.000000","42","live",liveSign)).toBe(true);
  expect(verifyResultSignature("29.000000","42","test",liveSign)).toBe(false);
  // Тестовый заказ, созданный до переключения на бой, по-прежнему проверяется тестовым паролем.
  expect(verifyResultSignature("29.000000","42","test",paymentSignature("29.000000:42:second-fixture:Shp_mode=test","sha256"))).toBe(true);
 });
});

describe("dynamic prices",()=>{
 beforeEach(()=>{process.env.ROBO_MODE="test";process.env.ROBO_SKIP_KOPECKS="100";process.env.ROBO_PASS_CAP_KOPECKS="500";delete process.env.ROBO_ARCHIVE_KOPECKS});
 afterEach(()=>{for(const k of ["ROBO_MODE","ROBO_SKIP_KOPECKS","ROBO_PASS_CAP_KOPECKS"])delete process.env[k]});
 const chapters=(n:number)=>Array.from({length:n},()=>({dayId:"d",dayNumber:2,title:"c",minutes:5,status:"locked" as const,waitHours:12,unlocksAt:null,skippable:false}));

 test("without stored prices the env prices stay in effect",async()=>{
  settingsDb({});
  expect(await currentWebBasePrices()).toEqual({skip:100,cap:500,archive:0});
  expect((await getPricing("live")).archive).toBe(39900);
 });

 test("stored prices override env and give 29 / 89 / 129 / 399",async()=>{
  settingsDb({robo_prices:{skip:2900,pass5:8900,pass7:12900,archive:39900,stories:{petlya:9900}}});
  const base=await currentWebBasePrices();
  expect(base).toMatchObject({skip:2900,cap:12900,archive:39900});
  const ladder={pass5:base.pricing!.pass5,pass7:base.pricing!.pass7};
  expect(base.skip).toBe(2900);
  expect(seasonQuote(chapters(4),base.skip,base.cap,"RUB",ladder).price).toBe(8900);
  expect(seasonQuote(chapters(6),base.skip,base.cap,"RUB",ladder).price).toBe(12900);
  expect(seasonQuote(chapters(6),base.skip,base.cap,"RUB",{...ladder,storyPrice:base.pricing!.stories.petlya}).price).toBe(9900);
  expect(seasonQuote(chapters(4),base.skip,base.cap,"RUB",{pass5:7900,pass7:11900}).price).toBe(7900);
 });

 test("invalid stored prices fall back to env",async()=>{
  settingsDb({robo_prices:{skip:2950,pass5:8900,pass7:12900,archive:39900}});
  expect(await currentWebBasePrices()).toEqual({skip:100,cap:500,archive:0});
 });

 test("validation accepts whole rubles and rejects kopecks, zero, negative, NaN and huge values",()=>{
  expect(validatePricingInput({skip:2900,pass5:8900,pass7:12900,archive:39900,stories:{petlya:null,"beliy-shum":""}})).toEqual({skip:2900,pass5:8900,pass7:12900,archive:39900,stories:{}});
  for(const bad of [2950,0,-2900,NaN,Infinity,"2900",10000100,50]){
   expect(()=>validatePricingInput({skip:bad,pass5:8900,pass7:12900,archive:39900})).toThrow();
  }
  expect(()=>validatePricingInput({skip:2900,pass5:13900,pass7:12900,archive:39900})).toThrow("дороже");
  expect(()=>validatePricingInput({skip:2900,pass5:8900,pass7:12900,archive:12900})).toThrow("Архив");
  expect(()=>validatePricingInput({skip:2900,pass5:8900,pass7:12900,archive:39900,stories:{unknown:9900}})).toThrow("Неизвестная");
  expect(()=>validatePricingInput({skip:2900,pass5:8900,pass7:12900,archive:39900,stories:{petlya:9950}})).toThrow("petlya");
 });
});
