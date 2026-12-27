import {saveWebPush,setPlatformNotice,getPlatformNotices} from "@/lib/actions/platform-notices";
import {resolveUser} from "../session";
import {db} from "@/lib/supabase/server";
import {pushConfigured} from "../web-push";
jest.mock("../session",()=>({resolveUser:jest.fn()}));
jest.mock("@/lib/supabase/server",()=>({db:jest.fn()}));
jest.mock("web-push",()=>({sendNotification:jest.fn()}));
jest.mock("../web-push",()=>({...jest.requireActual("../web-push"),pushConfigured:jest.fn().mockReturnValue(true),pushPublicKey:jest.fn().mockReturnValue("fixture-public-key")}));
jest.mock("../email-code",()=>({mailConfigured:jest.fn().mockReturnValue(true)}));
const userId="11111111-1111-4111-8111-111111111111";
const rpc=jest.fn();
const select=jest.fn(),eq=jest.fn(),maybeSingle=jest.fn();
const fixture={endpoint:"https://web.push.apple.com/test-fixture",keys:{p256dh:Buffer.alloc(65,1).toString("base64url"),auth:Buffer.alloc(16,2).toString("base64url")}};
beforeEach(()=>{jest.clearAllMocks();(pushConfigured as jest.Mock).mockReturnValue(true);(resolveUser as jest.Mock).mockResolvedValue({id:userId,is_guest:true,meta:{}});rpc.mockResolvedValue({data:true,error:null});select.mockReturnValue({eq});eq.mockReturnValue({eq,maybeSingle});maybeSingle.mockResolvedValue({data:null,error:null});(db as jest.Mock).mockResolvedValue({rpc,from:()=>({select})});});
test("guest sees push without attaching email",async()=>{expect(await getPlatformNotices("guest-token")).toMatchObject({pushAvailable:true,pushEnabled:false,emailAvailable:false});});
test("guest opt-in requires browser keys and commits subscription plus consent together",async()=>{
 expect(await saveWebPush("guest-token",fixture,-180)).toEqual({ok:true});
 expect(rpc).toHaveBeenCalledWith("register_web_push",{p_user_id:userId,p_endpoint:fixture.endpoint,p_p256dh:fixture.keys.p256dh,p_auth:fixture.keys.auth,p_offset:-180});
 expect(await saveWebPush("guest-token",{...fixture,endpoint:"https://example.invalid"},-180)).toEqual({ok:false});
 expect(await saveWebPush("guest-token",fixture,1000)).toEqual({ok:false});
 expect(rpc).toHaveBeenCalledTimes(1);
});
test("explicit guest opt-out is allowed; enabling without a subscription or enabling email is not",async()=>{
 expect(await setPlatformNotice("guest-token","web_push_enabled",false,-180)).toEqual({ok:true});
 expect(rpc).toHaveBeenCalledWith("set_notification_pref",{p_user_id:userId,p_key:"web_push_enabled",p_value:false,p_offset:-180});
 expect(await setPlatformNotice("guest-token","web_push_enabled",true,-180)).toEqual({ok:false});
 expect(await setPlatformNotice("guest-token","email_notifications_enabled",true,-180)).toEqual({ok:false});
 expect(rpc).toHaveBeenCalledTimes(1);
});
test("a missing or invalid session cannot register or change a subscription",async()=>{
 (resolveUser as jest.Mock).mockResolvedValue(null);
 expect(await saveWebPush(null,fixture,-180)).toEqual({ok:false});
 expect(await setPlatformNotice(null,"web_push_enabled",false,-180)).toEqual({ok:false});expect(rpc).not.toHaveBeenCalled();
});
