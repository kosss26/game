import { CompareScreen } from "@/components/screens/CompareScreen";
export default async function Page({params}:{params:Promise<{code:string}>}) {const {code}=await params;return <CompareScreen code={code}/>;}
