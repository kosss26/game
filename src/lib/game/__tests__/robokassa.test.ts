import {amountToMinor, checkoutUrl,paymentSignature,verifyResultSignature} from "../robokassa";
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
