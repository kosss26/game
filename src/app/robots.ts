import type {MetadataRoute} from "next";
import {indexedOrigin} from "@/lib/launch-seo";
import {PRIVATE_ROUTES} from "@/lib/launch-headers";
export const dynamic = "force-dynamic";
export default function robots(): MetadataRoute.Robots {
  const origin=indexedOrigin();
  if(!origin)return {rules:{userAgent:"*",disallow:"/"}};
  return {rules:{userAgent:"*",allow:"/",disallow:PRIVATE_ROUTES.flatMap(p=>[`/${p}$`,`/${p}/`])},sitemap:origin+"/sitemap.xml"};
}
