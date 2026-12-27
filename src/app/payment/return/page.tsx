import {PaymentReturn} from "@/components/screens/PaymentReturn";
export default async function Page({searchParams}:{searchParams:Promise<{InvId?:string;invId?:string}>}){const query=await searchParams;return <PaymentReturn id={Number(query.InvId||query.invId||0)}/>;}
