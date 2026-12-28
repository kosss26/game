import {amountToMinor,verifyResultSignature,receiveRobokassa,storedOrderMode} from "@/lib/game/robokassa";
export const dynamic="force-dynamic";
export async function POST(req:Request){
 if(!req.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))return new Response("bad content type",{status:415});
 const raw=await req.text();if(raw.length>16000)return new Response("too large",{status:413});
 const p=new URLSearchParams(raw);
 for(const key of ["OutSum","InvId","SignatureValue","Shp_mode"])if(p.getAll(key).length!==1)return new Response("bad parameters",{status:400});
 if([...p.keys()].some(k=>/^shp_/i.test(k)&&k!=="Shp_mode"))return new Response("bad parameters",{status:400});
 const mode=p.get("Shp_mode"),id=p.get("InvId")!,sum=p.get("OutSum")!;
 const amount=amountToMinor(sum);
 if((mode!=="live"&&mode!=="test")||! /^(?:[1-9]\d{0,9})$/.test(id)||Number(id)>2147483647||amount===null)return new Response("bad parameters",{status:400});
 // Подпись проверяется паролем №2 того режима, в котором создан заказ, а не текущего режима магазина.
 // Поэтому переключение «Тест / Бой» не ломает незавершённые заказы, а тестовая подпись не проходит за боевой заказ.
 let orderMode:"test"|"live"|null;
 try{orderMode=await storedOrderMode(Number(id))}catch{return new Response("retry",{status:503})}
 if(orderMode&&orderMode!==mode)return new Response("invalid signature",{status:403});
 const verifyMode=orderMode??mode;
 if(!verifyResultSignature(sum,id,verifyMode,p.get("SignatureValue")!))return new Response("invalid signature",{status:403});
 try{await receiveRobokassa(Number(id),verifyMode,amount);return new Response("OK"+id,{headers:{"content-type":"text/plain; charset=utf-8"}})}
 catch{return new Response("retry",{status:503});}
}
