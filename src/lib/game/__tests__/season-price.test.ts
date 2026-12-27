import {seasonQuote} from "../season-price";
import type {DayAccess} from "../access";
const day=(status:DayAccess["status"],waitHours=12):DayAccess=>({dayId:"d",dayNumber:2,title:"chapter",minutes:5,status,waitHours,unlocksAt:null,skippable:status==="waiting"});
test("remaining waits, rather than total chapters, determine the package price",()=>{
  expect(seasonQuote([day("completed",0),day("waiting"),day("locked"),day("locked"),day("locked")],15,99)).toEqual({count:4,separate:60,price:45});
  expect(seasonQuote([day("available"),day("locked",0),day("waiting")],15,99)).toEqual({count:1,separate:15,price:0});
  expect(seasonQuote(Array.from({length:6},()=>day("locked")),15,99)).toEqual({count:6,separate:90,price:69});
  expect(seasonQuote([day("waiting"),day("locked")],15,20).price).toBe(20);
});
