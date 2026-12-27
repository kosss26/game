import {historyExtends} from "../history-prefix";
import type {HistoryEntry} from "@/lib/types/database";
const e=(id:string,text=id,at=0):HistoryEntry=>({id,text,at,kind:"reply",speaker:"me",character:null});
test("different timestamp on a second device does not change path",()=>expect(historyExtends([e("a","hello",1)],[e("a","hello",9),e("b")])).toBe(true));
test("stale and divergent runs cannot overwrite the saved path",()=>{expect(historyExtends([e("a"),e("b")],[e("a")])).toBe(false);expect(historyExtends([e("a")],[e("x")])).toBe(false);expect(historyExtends([e("a","old")],[e("a","new")])).toBe(false)});
