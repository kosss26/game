import {requestEmailCode,verifyEmailCode} from "@/lib/actions/account";
import {resolveUser,establishUserSession,isUserAdmin} from "../session";
import {sendAccountMail,generateEmailCode,hashEmailCode} from "../email-code";
import {db} from "@/lib/supabase/server";
jest.mock("../session",()=>({resolveUser:jest.fn(),establishUserSession:jest.fn(),sessionChannel:jest.fn().mockResolvedValue("web"),isUserAdmin:jest.fn().mockResolvedValue(false),revokeUserSessions:jest.fn()}));
jest.mock("../email-code",()=>({generateEmailCode:jest.fn().mockReturnValue("012345"),hashEmailCode:jest.fn().mockReturnValue("not-plaintext-hash"),normalizeEmail:jest.fn().mockImplementation(v=>String(v).toLowerCase()),mailConfigured:jest.fn().mockReturnValue(true),sendAccountMail:jest.fn()}));
jest.mock("../referrals",()=>({awardVerifiedReferral:jest.fn().mockResolvedValue(true)}));
jest.mock("@/lib/supabase/server",()=>({db:jest.fn()}));
const userId="11111111-1111-4111-8111-111111111111";
const targetId="22222222-2222-4222-8222-222222222222";
const challenge="33333333-3333-4333-8333-333333333333";
const rpc=jest.fn();
beforeEach(()=>{jest.clearAllMocks();(resolveUser as jest.Mock).mockResolvedValue({id:userId,is_guest:true});(db as jest.Mock).mockResolvedValue({rpc});rpc.mockResolvedValue({data:true,error:null});});
test("request persists only hashed code and sends it through configured mailer",async()=>{
 const result=await requestEmailCode("fixture","READER@example.invalid");
 expect(result.ok).toBe(true);
 expect(rpc).toHaveBeenCalledWith("reserve_email_code",expect.objectContaining({p_requester:userId,p_email:"reader@example.invalid",p_hash:"not-plaintext-hash"}));
 expect(sendAccountMail).toHaveBeenCalledWith("reader@example.invalid",expect.any(String),expect.stringContaining("012345"));
 expect(JSON.stringify(result)).not.toContain("012345");
 expect(generateEmailCode).toHaveBeenCalled();
});
test("rate limit does not send an email",async()=>{rpc.mockResolvedValueOnce({data:false,error:null});expect((await requestEmailCode("fixture","reader@example.invalid")).ok).toBe(false);expect(sendAccountMail).not.toHaveBeenCalled()});
test("merge requires verified proof plus explicit confirmation",async()=>{
 rpc.mockResolvedValueOnce({data:{status:"confirm_merge"},error:null});const r=await verifyEmailCode("fixture",challenge,"012345");
 expect(r).toMatchObject({ok:false,confirmMerge:true});expect(establishUserSession).not.toHaveBeenCalled();
 rpc.mockResolvedValueOnce({data:{status:"ok",userId:targetId},error:null});(establishUserSession as jest.Mock).mockResolvedValueOnce({token:"new",user:{id:targetId}});
 expect(await verifyEmailCode("fixture",challenge,"012345",true)).toMatchObject({ok:true,session:{user:{id:targetId}}});
 expect(rpc).toHaveBeenLastCalledWith("verify_email_code",expect.objectContaining({p_requester:userId,p_merge:true}));
 expect(hashEmailCode).toHaveBeenCalledWith(challenge,userId,"012345");
});
test("administrator cannot merge into another account through email flow",async()=>{
 (isUserAdmin as jest.Mock).mockResolvedValue(true);rpc.mockResolvedValueOnce({data:{status:"confirm_merge"},error:null});
 const r=await verifyEmailCode("fixture",challenge,"012345",true);
 expect(r).toMatchObject({ok:false,confirmMerge:false});expect(rpc).toHaveBeenCalledWith("verify_email_code",expect.objectContaining({p_merge:false}));
});
