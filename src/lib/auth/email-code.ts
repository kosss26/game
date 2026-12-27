import "server-only";
import crypto from "crypto";
import { sessionSecret, isLocalDb } from "@/lib/config";
import nodemailer from "nodemailer";

export function normalizeEmail(value:unknown):string|null {
 if(typeof value!=="string")return null;
 const email=value.trim().toLowerCase();
 return email.length<=254 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/.test(email) && !email.includes("..") ? email:null;
}
export function generateEmailCode(){return crypto.randomInt(0,1000000).toString().padStart(6,"0");}
export function hashEmailCode(challenge:string,requester:string,code:string){return crypto.createHmac("sha256",sessionSecret()).update(`email-otp:v1:${challenge}:${requester}:${code}`).digest("hex");}
export function mailConfigured(){return !isLocalDb() && !!process.env.SMTP_HOST && !!process.env.SMTP_USER && !!process.env.SMTP_PASSWORD && !!normalizeEmail(process.env.SMTP_FROM) && [465,587,2465,2587].includes(Number(process.env.SMTP_PORT||587));}
export async function sendAccountMail(email:string,subject:string,text:string){
 if(!mailConfigured())throw new Error("Mail unavailable");
 const port=Number(process.env.SMTP_PORT||587);
 const transport=nodemailer.createTransport({host:process.env.SMTP_HOST,port,secure:port===465||port===2465,requireTLS:port!==465&&port!==2465,auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD},tls:{minVersion:"TLSv1.2",rejectUnauthorized:true},connectionTimeout:8000,greetingTimeout:8000,socketTimeout:12000});
 await transport.sendMail({from:{name:"Полночь",address:process.env.SMTP_FROM!},to:email,subject,text});
}
