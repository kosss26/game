import {GET} from "@/app/api/cron/notify/route";
import {db} from "@/lib/supabase/server";
import {sendChapterPush} from "../web-push";
import {sendAccountMail} from "../email-code";
import {sendMessage} from "@/lib/telegram/bot";
jest.mock("@/lib/config",()=>({config:{cronSecret:"fixture-cron",appUrl:"https://fixture.invalid",botToken:"fixture-bot",defaultWaitHours:12}}));
jest.mock("@/lib/supabase/server",()=>({db:jest.fn()}));
jest.mock("../web-push",()=>({sendChapterPush:jest.fn()}));
jest.mock("../email-code",()=>({mailConfigured:()=>true,sendAccountMail:jest.fn()}));
jest.mock("@/lib/telegram/bot",()=>({sendMessage:jest.fn(),escapeHtml:(s:string)=>s,webAppButton:jest.fn(),BotApiError:class extends Error{code=403}}));
jest.mock("@/lib/settings",()=>({isGlobalFree:async()=>false}));
jest.mock("@/lib/game/access",()=>({computeAccess:()=>[{dayId:"day-2",status:"available"}]}));
const storyId="11111111-1111-4111-8111-111111111111";
const row={id:"progress",user_id:"guest",story_id:storyId,day_id:"day-1",completed_at:"2026-12-26T00:00:00Z"};
const req=()=>new Request("https://fixture.invalid/api/cron/notify",{headers:{authorization:"Bearer fixture-cron"}});
const patch=jest.fn();
function fakeDb(meta:Record<string,unknown>,started=false){
 let sent=false;
 (db as jest.Mock).mockResolvedValue({
  rpc:async()=>({data:!sent,error:null}),
  from:(table:string)=>{
   let type="select",values:Record<string,unknown>={},field="";
   const chain={
    select:(v:string)=>{field=v;return chain},eq:()=>chain,is:()=>chain,lte:()=>chain,lt:()=>chain,order:()=>chain,limit:()=>chain,maybeSingle:()=>chain,delete:()=>{type="delete";return chain},
    update:(v:Record<string,unknown>)=>{type="update";values=v;return chain},
    then:(resolve:(result:unknown)=>unknown)=> {
     if(type==="update"){patch(table,values);if(values.notified_at)sent=true;return resolve({data:null,error:null})}
     if(type==="delete")return resolve({data:null,error:null});
     const data=table==="progresses"?(field.includes("user_id")?(sent?[]:[row]):started?[{day_id:"day-2",completed:false}]:[]):table==="days"?[{id:"day-1",day_number:1,status:"published"},{id:"day-2",day_number:2,status:"published"}]:table==="stories"?{id:storyId,title:"История",status:"published",meta:{}}:table==="users"?{is_guest:true,telegram_id:123,meta}:table==="purchases"?[]:table==="auth_identities"?{subject:"not-a-real-address@example.invalid"}:null;
     return resolve({data,error:null});
    }
   };return chain;
  }
 });
}
beforeEach(()=>{jest.clearAllMocks();jest.useFakeTimers().setSystemTime(new Date("2026-12-27T12:00:00Z"));(sendChapterPush as jest.Mock).mockResolvedValue("sent");});
afterEach(()=>jest.useRealTimers());
test("an opted-in guest gets one real chapter route; even malformed other-channel prefs cannot send email/Telegram",async()=>{
 fakeDb({web_push_enabled:true,email_notifications_enabled:true,notifications_enabled:true,notification_offset:0});
 expect(await (await GET(req())).json()).toMatchObject({sent:1});
 expect(sendChapterPush).toHaveBeenCalledWith("guest","История: доступна глава 2.",`/play/${storyId}/2`);
 expect(patch).toHaveBeenCalledWith("progresses",{notified_at:expect.any(String)});
 expect(sendMessage).not.toHaveBeenCalled();expect(sendAccountMail).not.toHaveBeenCalled();
 expect(await (await GET(req())).json()).toMatchObject({sent:0});expect(sendChapterPush).toHaveBeenCalledTimes(1);
});
test("guest without push consent or after opt-out is skipped",async()=>{
 fakeDb({web_push_enabled:false,email_notifications_enabled:true,notification_offset:0});
 expect(await (await GET(req())).json()).toMatchObject({sent:0});expect(sendChapterPush).not.toHaveBeenCalled();expect(sendAccountMail).not.toHaveBeenCalled();
});
test("quiet hours use local time and retry, not mark notified",async()=>{
 fakeDb({web_push_enabled:true,notification_offset:-720}); // UTC noon is midnight
 expect(await (await GET(req())).json()).toMatchObject({sent:0});expect(sendChapterPush).not.toHaveBeenCalled();expect(patch).toHaveBeenCalledWith("progresses",{notify_attempt_at:expect.any(String)});expect(patch).not.toHaveBeenCalledWith("progresses",{notified_at:expect.any(String)});
});
test("do not remind for a chapter already started",async()=>{
 fakeDb({web_push_enabled:true},true);
 expect(await (await GET(req())).json()).toMatchObject({sent:0});expect(sendChapterPush).not.toHaveBeenCalled();
});
