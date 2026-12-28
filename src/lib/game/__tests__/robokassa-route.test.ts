import {POST} from "@/app/api/payments/robokassa/result/route";
import {verifyResultSignature,receiveRobokassa,storedOrderMode} from "../robokassa";
jest.mock("../robokassa",()=>({amountToMinor:(v:string)=>v==="199.00"?19900:null,verifyResultSignature:jest.fn(),receiveRobokassa:jest.fn(),storedOrderMode:jest.fn()}));
const req=(data:Record<string,string>)=>new Request("https://test.invalid/api/payments/robokassa/result",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams(data)});
const base={OutSum:"199.00",InvId:"42",SignatureValue:"hash",Shp_mode:"test"};
beforeEach(()=>{jest.clearAllMocks();(verifyResultSignature as jest.Mock).mockReturnValue(true);(storedOrderMode as jest.Mock).mockResolvedValue("test");});
test("invalid signature never calls payment grant",async()=>{(verifyResultSignature as jest.Mock).mockReturnValue(false);expect((await POST(req(base))).status).toBe(403);expect(receiveRobokassa).not.toHaveBeenCalled()});
test("database failure is retried rather than acknowledged",async()=>{(receiveRobokassa as jest.Mock).mockRejectedValueOnce(Error("offline"));expect((await POST(req(base))).status).toBe(503)});
test("a persisted receipt returns exact OK number; retry does not alter amount",async()=>{(receiveRobokassa as jest.Mock).mockResolvedValueOnce("duplicate");const res=await POST(req(base));expect(await res.text()).toBe("OK42");expect(receiveRobokassa).toHaveBeenCalledWith(42,"test",19900)});
test("callback mode must match the mode the order was created in",async()=>{
 (storedOrderMode as jest.Mock).mockResolvedValueOnce("live");
 expect((await POST(req(base))).status).toBe(403);
 expect(verifyResultSignature).not.toHaveBeenCalled();
 expect(receiveRobokassa).not.toHaveBeenCalled();
});
test("signature is checked with the stored order mode, not the current shop mode",async()=>{
 (storedOrderMode as jest.Mock).mockResolvedValueOnce("live");
 (receiveRobokassa as jest.Mock).mockResolvedValueOnce("granted");
 const res=await POST(req({...base,Shp_mode:"live"}));
 expect(await res.text()).toBe("OK42");
 expect(verifyResultSignature).toHaveBeenCalledWith("199.00","42","live","hash");
 expect(receiveRobokassa).toHaveBeenCalledWith(42,"live",19900);
});
test("unknown order keeps the callback mode and order lookup failure asks for retry",async()=>{
 (storedOrderMode as jest.Mock).mockResolvedValueOnce(null);
 (receiveRobokassa as jest.Mock).mockResolvedValueOnce("review");
 expect((await POST(req(base))).status).toBe(200);
 expect(verifyResultSignature).toHaveBeenCalledWith("199.00","42","test","hash");
 (storedOrderMode as jest.Mock).mockRejectedValueOnce(Error("offline"));
 expect((await POST(req(base))).status).toBe(503);
});
