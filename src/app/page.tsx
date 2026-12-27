import type { Metadata } from "next";
import {indexedOrigin} from "@/lib/launch-seo";
import { HomeScreen } from "@/components/screens/HomeScreen";

// A fresh launch document must not point to a previous deployment's JS chunks.
export const dynamic = "force-dynamic";
export function generateMetadata():Metadata {
 const origin=indexedOrigin();
 return origin?{robots:{index:true,follow:true},alternates:{canonical:origin+"/"}}:{robots:{index:false,follow:false}};
}

export default function HomePage() {
  return <HomeScreen />;
}
