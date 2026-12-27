import type { NextConfig } from "next";
import {launchHeaders, PRIVATE_ROUTES} from "./src/lib/launch-headers";

const nextConfig: NextConfig = {
  // Самодостаточная сборка для Docker / своего сервера (.next/standalone)
  output: "standalone",
  serverExternalPackages: ["pg"],
  poweredByHeader: false,
  async headers() {
    return [
      {source:"/:path*",headers:launchHeaders(process.env.NODE_ENV === "production")},
      ...PRIVATE_ROUTES.map(route=>({source:`/${route}/:path*`,headers:[{key:"X-Robots-Tag",value:"noindex, nofollow, noarchive"}]})),
      {source:"/sw.js",headers:[{key:"Cache-Control",value:"no-cache"}]},
      {source:"/manifest.webmanifest",headers:[{key:"Cache-Control",value:"no-cache"}]},
    ];
  },
  // Our only dynamic metadata is a local invitation lookup. Keep it in <head>
  // for Telegram's preview crawler instead of streaming it after the page body.
  htmlLimitedBots: /.*/,
  experimental: {
    cpus: 1, // Bound build workers on a shared VPS.
    serverActions: {
      bodySizeLimit: "2mb",
    },
  },
};

export default nextConfig;
