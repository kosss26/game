import {seasonQuote,archiveQuote,ARCHIVE_SLUGS} from "../season-price";
import type {DayAccess} from "../access";
const day=(status:DayAccess["status"],waitHours=12):DayAccess=>({dayId:"d",dayNumber:2,title:"chapter",minutes:5,status,waitHours,unlocksAt:null,skippable:status==="waiting"});
test("remaining waits, rather than total chapters, determine the package price",()=>{
  expect(seasonQuote([day("completed",0),day("waiting"),day("locked"),day("locked"),day("locked")],15,99)).toEqual({count:4,separate:60,price:45});
  expect(seasonQuote([day("available"),day("locked",0),day("waiting")],15,99)).toEqual({count:1,separate:15,price:0});
  expect(seasonQuote(Array.from({length:6},()=>day("locked")),15,99)).toEqual({count:6,separate:90,price:69});
  expect(seasonQuote([day("waiting"),day("locked")],15,20).price).toBe(20);
});

test("launch prices: exact RUB and Stars, dynamic discount, single wait never needs a pass",()=>{
 const chapters=(n:number)=>Array.from({length:n},()=>day("locked"));
 expect(seasonQuote(chapters(4),2900,12900,"RUB").price).toBe(8900);
 expect(seasonQuote(chapters(6),2900,12900,"RUB").price).toBe(12900);
 expect(seasonQuote(chapters(2),2900,12900,"RUB").price).toBe(4500);
 expect(seasonQuote(chapters(1),2900,12900,"RUB").price).toBe(0);
 expect(seasonQuote(chapters(6),15,69,"XTR").price).toBe(69);
 expect(seasonQuote(chapters(4),15,69,"XTR").price).toBe(45);
 expect(seasonQuote(chapters(4),100,500,"RUB").price).toBe(300);
});

test("archive discounts only outstanding waits; five titles are a fixed catalogue",()=>{
 const make=(skip:number,cap:number,currency:"RUB"|"XTR")=>[4,4,4,6,6].map((n,i)=>({id:String(i),title:String(i),...seasonQuote(Array.from({length:n},()=>day("locked")),skip,cap,currency)}));
 const rub=make(2900,12900,"RUB"),stars=make(15,69,"XTR");
 expect(ARCHIVE_SLUGS).not.toContain("tihiy-chas");expect(ARCHIVE_SLUGS).toHaveLength(5);
 expect(archiveQuote(rub,39900,"RUB")).toMatchObject({separate:52500,price:39900});
 expect(archiveQuote(stars,199,"XTR")).toMatchObject({separate:273,price:199});
 expect(archiveQuote([{...rub[0],count:0,separate:0,price:0},...rub.slice(1)],39900,"RUB").price).toBeLessThan(39900);
 expect(archiveQuote(rub.slice(0,1),39900,"RUB").price).toBe(0);
 expect(archiveQuote(rub,0,"RUB").price).toBe(0);
});
